/**
 * Smart Mobile Link, Clipboard Share-Blob & Android Share-Target Importer.
 *
 * Designed for phones where buyers browse or share links from the Temu,
 * AliExpress, or DHgate apps / mobile web:
 * - Parses pasted share messages (URL + noisy promo text + "$price" + shipping)
 * - Extracts Android PWA `share_target` query parameters cleanly
 * - Validates every URL through `isSafeHttpUrl` & `matchesMarketplaceDomain`
 * - Runs immediate deterministic scam scoring (`evaluateCatalogItem`) before
 *   adding to the calm feed or Unified Cart.
 */

import { Platform, SearchCatalogItem } from '../types';
import { isSafeHttpUrl, matchesMarketplaceDomain } from '../utils/safeUrl';
import { CollatedListing, evaluateCatalogItem } from './searchCollator';

export interface LinkOverrideInput {
  title?: string;
  platform?: Platform;
  price?: number;
  shippingCost?: number;
  sellerName?: string;
  variant?: string;
}

export interface ParsedMobileListing {
  catalogItem: SearchCatalogItem;
  evaluated: CollatedListing;
  detectedPlatformFromUrl: boolean;
}

const URL_REGEX = /https?:\/\/[^\s<>"')]+/gi;
const PRICE_REGEX = /(?:usd|\$)\s*(\d{1,5}(?:\.\d{1,2})?)/gi;
const SHIPPING_REGEX = /(?:\+\s*(?:usd|\$)?\s*(\d{1,4}(?:\.\d{1,2})?)\s*(?:ship|shipping|delivery)|(?:ship|shipping)\s*[:$]?\s*(\d{1,4}(?:\.\d{1,2})?))/i;

function fnv1aHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function detectPlatformFromUrl(url: string): Platform | null {
  if (!isSafeHttpUrl(url)) return null;
  if (matchesMarketplaceDomain(url, 'temu.com')) return Platform.TEMU;
  if (
    matchesMarketplaceDomain(url, 'aliexpress.com') ||
    matchesMarketplaceDomain(url, 'aliexpress.us')
  ) {
    return Platform.ALIEXPRESS;
  }
  if (matchesMarketplaceDomain(url, 'dhgate.com')) return Platform.DHGATE;
  return null;
}

function titleFromUrlSlug(url: string): string {
  try {
    const parsed = new URL(url);
    const searchKey =
      parsed.searchParams.get('search_key') ||
      parsed.searchParams.get('SearchText') ||
      parsed.searchParams.get('searchkey');
    if (searchKey && searchKey.trim()) {
      return searchKey.trim();
    }
    const segments = parsed.pathname
      .split('/')
      .map(s => s.trim())
      .filter(Boolean);
    const candidate = segments
      .find(seg => /[a-z]{3,}/i.test(seg) && !/^item$|^product$|^wholesale$|^p$/i.test(seg));
    if (candidate) {
      const cleaned = candidate
        .replace(/\.html?$/i, '')
        .replace(/-g-\d+$/i, '')
        .replace(/^\d+$/, '')
        .replace(/[-_]+/g, ' ')
        .trim();
      if (cleaned.length >= 3) {
        return cleaned.replace(/\b[a-z]/g, ch => ch.toUpperCase());
      }
    }
  } catch {
    // Ignore parse errors
  }
  return '';
}

function extractCleanTitle(textWithoutUrls: string, fallbackUrl: string): string {
  let cleaned = textWithoutUrls
    .replace(SHIPPING_REGEX, ' ')
    .replace(/\b(?:free\s+shipping)\b/gi, ' ')
    .replace(PRICE_REGEX, ' ')
    .replace(/\b(?:check\s+out\s+this|look\s+what\s+i\s+found(?:\s+on\s+\w+)?|found\s+on\s+\w+|only|on\s+(?:temu|aliexpress|dhgate))\b[:!]?/gi, ' ')
    .replace(/[|•—–]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  cleaned = cleaned.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9)]+$/g, '').trim();

  if (cleaned.length >= 4) {
    return cleaned.slice(0, 180);
  }
  const fromSlug = titleFromUrlSlug(fallbackUrl);
  if (fromSlug) return fromSlug.slice(0, 180);
  return 'Imported Store Listing';
}

function buildStableListingId(platform: Platform, url: string, title: string): string {
  if (url) {
    try {
      const u = new URL(url);
      return `mob-${platform}-${fnv1aHash(`${u.origin}${u.pathname}`)}`;
    } catch {
      // Fallback below
    }
  }
  return `mob-${platform}-${fnv1aHash(title.toLowerCase())}`;
}

/**
 * Parse a single pasted link or share-sheet text blob into a scored listing.
 */
export async function parseSharedListingInput(
  rawInput: string,
  overrides: LinkOverrideInput = {}
): Promise<ParsedMobileListing | null> {
  const raw = (rawInput || '').trim();
  const hasOverrideTitle = Boolean(overrides.title && overrides.title.trim().length > 0);
  if (!raw && !hasOverrideTitle) return null;

  const urlMatches = raw.match(URL_REGEX) ?? [];
  const safeUrl = urlMatches.find(candidate => isSafeHttpUrl(candidate)) ?? '';

  const detectedPlatform = safeUrl ? detectPlatformFromUrl(safeUrl) : null;
  const platform = overrides.platform ?? detectedPlatform ?? Platform.TEMU;

  // Extract shipping first so price match doesn't mistake shipping for item price
  let shippingCost =
    typeof overrides.shippingCost === 'number' && Number.isFinite(overrides.shippingCost) && overrides.shippingCost >= 0
      ? overrides.shippingCost
      : 0;
  let workingText = raw;
  const shipMatch = workingText.match(SHIPPING_REGEX);
  if (shipMatch) {
    const captured = Number(shipMatch[1] ?? shipMatch[2]);
    if (Number.isFinite(captured) && captured >= 0 && overrides.shippingCost === undefined) {
      shippingCost = captured;
    }
    workingText = workingText.replace(SHIPPING_REGEX, ' ');
  }

  let price =
    typeof overrides.price === 'number' && Number.isFinite(overrides.price) && overrides.price >= 0
      ? overrides.price
      : 0;
  if (overrides.price === undefined) {
    const priceMatch = PRICE_REGEX.exec(workingText);
    PRICE_REGEX.lastIndex = 0;
    if (priceMatch) {
      const parsed = Number(priceMatch[1]);
      if (Number.isFinite(parsed) && parsed >= 0) {
        price = parsed;
      }
    }
  }

  const textWithoutUrls = raw.replace(URL_REGEX, ' ').trim();
  const title = hasOverrideTitle
    ? overrides.title!.trim().slice(0, 180)
    : extractCleanTitle(textWithoutUrls, safeUrl);

  const nowIso = new Date().toISOString();
  const catalogItem: SearchCatalogItem = {
    id: buildStableListingId(platform, safeUrl, title),
    title,
    platform,
    price,
    shippingCost,
    currency: 'USD',
    sellerName: overrides.sellerName?.trim() || undefined,
    url: safeUrl || undefined,
    harvestedAt: nowIso
  };

  const evaluated = await evaluateCatalogItem(catalogItem);
  return {
    catalogItem,
    evaluated,
    detectedPlatformFromUrl: detectedPlatform !== null
  };
}

/**
 * Parse multiple lines (e.g. a user pasting 2-5 links from Temu, AliExpress,
 * and DHgate to compare them side-by-side).
 */
export async function parseBatchSharedLinks(
  multilineText: string
): Promise<ParsedMobileListing[]> {
  const lines = (multilineText || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l.length > 0);

  const results: ParsedMobileListing[] = [];
  for (const line of lines.slice(0, 25)) {
    const parsed = await parseSharedListingInput(line);
    if (parsed) {
      results.push(parsed);
    }
  }
  return results;
}

/**
 * Read Web Share Target query params (`?title=...&text=...&url=...`) when launched
 * from Android's native Share menu on Temu, AliExpress, or DHgate.
 */
export function extractWebShareQueryText(search: string): string | null {
  if (!search) return null;
  try {
    const params = new URLSearchParams(search);
    const title = (params.get('share_title') || params.get('title') || '').trim();
    const text = (params.get('share_text') || params.get('text') || '').trim();
    const url = (params.get('share_url') || params.get('url') || '').trim();
    const combined = [title, text, url].filter(Boolean).join(' ').trim();
    return combined.length > 0 ? combined : null;
  } catch {
    return null;
  }
}

/**
 * Rich, honest sample catalog for immediate phone walkthroughs (clearly labeled
 * as sample demo data in UI).
 */
export function buildMobileStarterCatalog(): SearchCatalogItem[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'demo-temu-tumbler',
      title: '40oz Double-Wall Insulated Stainless Steel Travel Tumbler with Straw',
      platform: Platform.TEMU,
      price: 8.4,
      originalPrice: 18.99,
      shippingCost: 0,
      currency: 'USD',
      rating: 4.7,
      orderCount: 1420,
      sellerName: 'NordicSteel Home',
      url: 'https://www.temu.com/search_result.html?search_key=40oz%20tumbler',
      queryTag: '40oz tumbler',
      harvestedAt: now
    },
    {
      id: 'demo-ali-tumbler',
      title: '40oz Double-Wall Insulated Stainless Steel Travel Tumbler Straw Lid',
      platform: Platform.ALIEXPRESS,
      price: 9.8,
      originalPrice: 21.0,
      shippingCost: 2.1,
      currency: 'USD',
      rating: 4.6,
      orderCount: 890,
      sellerName: 'Apex Drinkware Factory',
      url: 'https://www.aliexpress.com/wholesale?SearchText=40oz+tumbler',
      queryTag: '40oz tumbler',
      harvestedAt: now
    },
    {
      id: 'demo-dh-tumbler',
      title: '40oz Stainless Steel Insulated Travel Tumbler Vacuum Cup',
      platform: Platform.DHGATE,
      price: 11.2,
      shippingCost: 3.5,
      currency: 'USD',
      rating: 4.4,
      orderCount: 310,
      sellerName: 'Premier Cup Supply',
      url: 'https://www.dhgate.com/wholesale/search.do?searchkey=40oz+tumbler',
      queryTag: '40oz tumbler',
      harvestedAt: now
    },
    {
      id: 'demo-ali-lavmic',
      title: 'Wireless Clip-On Lavalier Microphone USB-C Noise Canceling Pair',
      platform: Platform.ALIEXPRESS,
      price: 13.5,
      originalPrice: 29.99,
      shippingCost: 0,
      currency: 'USD',
      rating: 4.8,
      orderCount: 2150,
      sellerName: 'SoundCraft Official',
      url: 'https://www.aliexpress.com/wholesale?SearchText=wireless+lavalier+mic',
      queryTag: 'wireless mic',
      harvestedAt: now
    },
    {
      id: 'demo-temu-lavmic',
      title: 'Wireless Clip-On Lavalier Microphone USB-C Studio Mini Dual',
      platform: Platform.TEMU,
      price: 15.2,
      originalPrice: 31.0,
      shippingCost: 0,
      currency: 'USD',
      rating: 4.5,
      orderCount: 740,
      sellerName: 'ClearAudio Direct',
      url: 'https://www.temu.com/search_result.html?search_key=wireless%20lavalier%20mic',
      queryTag: 'wireless mic',
      harvestedAt: now
    },
    {
      id: 'demo-scam-usb',
      title: '16TB High Speed USB 3.0 Flash Drive — Message WhatsApp for 90% Off!',
      platform: Platform.ALIEXPRESS,
      price: 11.99,
      originalPrice: 149.99,
      shippingCost: 9.5,
      currency: 'USD',
      rating: 3.1,
      sellerName: 'Shop1103847291 Store',
      url: 'https://www.aliexpress.com/',
      queryTag: 'usb drive',
      harvestedAt: now
    },
    {
      id: 'demo-gimmick-wheel',
      title: 'Spin the Wheel to Claim $100 Free Cash Gift Mystery Box',
      platform: Platform.TEMU,
      price: 0.01,
      currency: 'USD',
      url: 'https://www.temu.com/',
      isGimmickPromo: true,
      harvestedAt: now
    }
  ];
}
