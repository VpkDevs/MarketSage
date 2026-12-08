/**
 * Cross-marketplace Unified Pseudo-Symlink Cart.
 *
 * Looks and behaves like ONE calm, distraction-free cart inside MarketSage,
 * while every item stays linked ("pseudo-symlinked") to its real store cart
 * on Temu, AliExpress, or DHgate:
 * - Syncs items directly from real store cart pages (`inRealCart: true`)
 *   without wiping user notes, safety scores, or target resale prices.
 * - Tracks per-store checkout groups with real store cart URLs so buyers can
 *   step cleanly through checkout store-by-store without context switching.
 * - Exports formula-injection-safe CSVs.
 */

import { Storage } from '../utils/storage';
import { buildCsv, isSafeHttpUrl } from '../utils/safeUrl';
import { RealCartExtractedItem } from '../types';

export const MAX_CART_ITEMS = 200;

export const PLATFORM_CART_URLS: Record<string, string> = {
  temu: 'https://www.temu.com/cart.html',
  aliexpress: 'https://www.aliexpress.com/p/shoppingcart/index.html',
  dhgate: 'https://www.dhgate.com/viewcart.do'
};

export interface SourcingCartItem {
  id: string;
  title: string;
  platform: string;
  unitPrice: number;
  currency: string;
  quantity: number;
  shippingCost: number;
  targetResalePrice?: number;
  safetyScore?: number;
  sellerName?: string;
  variant?: string;
  imageUrl?: string;
  url?: string;
  notes?: string;
  /** True when synced from the store's real cart page; false when saved locally first. */
  inRealCart?: boolean;
  /** Real cart URL for that store so checkout is 1 click away. */
  realCartUrl?: string;
  lastSyncedAt?: string;
  addedAt: string;
}

export interface AddToCartInput {
  id: string;
  title: string;
  platform: string;
  unitPrice: number;
  currency?: string;
  quantity?: number;
  shippingCost?: number;
  targetResalePrice?: number;
  safetyScore?: number;
  sellerName?: string;
  variant?: string;
  imageUrl?: string;
  url?: string;
  notes?: string;
  inRealCart?: boolean;
}

export interface CartPlatformSummary {
  platform: string;
  itemCount: number;
  totalUnits: number;
  subtotal: number;
  shipping: number;
  landedTotal: number;
}

export interface StoreCheckoutGroup {
  platform: string;
  displayName: string;
  cartUrl: string;
  items: SourcingCartItem[];
  totalUnits: number;
  merchandiseSubtotal: number;
  shippingSubtotal: number;
  landedTotal: number;
  syncedCount: number;
  localOnlyCount: number;
}

export interface CartTotals {
  distinctItems: number;
  totalUnits: number;
  merchandiseSubtotal: number;
  shippingSubtotal: number;
  landedTotal: number;
  estimatedResaleTotal: number;
  estimatedGrossSpread: number;
  itemsWithResaleTarget: number;
  syncedInRealCartCount: number;
  byPlatform: CartPlatformSummary[];
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function clampMoney(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return roundMoney(Math.min(num, 1_000_000));
}

function clampQty(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 1) return 1;
  return Math.min(10_000, Math.floor(num));
}

function cleanText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  let out = '';
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    out += code < 32 || code === 127 ? ' ' : value[i];
  }
  return out.trim().slice(0, maxLen);
}

export function getPlatformCartUrl(platform: string): string {
  const key = (platform || '').toLowerCase().trim();
  return PLATFORM_CART_URLS[key] ?? '';
}

function formatPlatformDisplayName(platform: string): string {
  const key = (platform || '').toLowerCase();
  if (key === 'temu') return 'Temu';
  if (key === 'aliexpress') return 'AliExpress';
  if (key === 'dhgate') return 'DHgate';
  return platform ? platform.charAt(0).toUpperCase() + platform.slice(1) : 'Store';
}

/**
 * Normalize raw storage entries into validated SourcingCartItem objects,
 * silently dropping corrupted/unusable rows so the UI never crashes.
 */
export function normalizeCartItems(raw: unknown): SourcingCartItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const valid: SourcingCartItem[] = [];

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const id = cleanText(obj.id, 128);
    const title = cleanText(obj.title, 300);
    if (!id || !title || seen.has(id)) continue;
    seen.add(id);

    const platform = cleanText(obj.platform, 40).toLowerCase() || 'unknown';
    const targetRaw = obj.targetResalePrice;
    const targetResalePrice =
      targetRaw !== undefined && targetRaw !== null && targetRaw !== ''
        ? clampMoney(targetRaw)
        : undefined;
    const safetyRaw = obj.safetyScore;
    const safetyScore =
      typeof safetyRaw === 'number' && Number.isFinite(safetyRaw)
        ? Math.max(0, Math.min(100, Math.round(safetyRaw)))
        : undefined;
    const addedAt =
      typeof obj.addedAt === 'string' && !Number.isNaN(Date.parse(obj.addedAt))
        ? obj.addedAt
        : new Date().toISOString();

    valid.push({
      id,
      title,
      platform,
      unitPrice: clampMoney(obj.unitPrice),
      currency: cleanText(obj.currency, 8).toUpperCase() || 'USD',
      quantity: clampQty(obj.quantity),
      shippingCost: clampMoney(obj.shippingCost),
      targetResalePrice:
        targetResalePrice !== undefined && targetResalePrice > 0
          ? targetResalePrice
          : undefined,
      safetyScore,
      sellerName: cleanText(obj.sellerName, 120) || undefined,
      variant: cleanText(obj.variant, 120) || undefined,
      imageUrl: isSafeHttpUrl(obj.imageUrl) ? obj.imageUrl.trim() : undefined,
      url: isSafeHttpUrl(obj.url) ? obj.url.trim() : undefined,
      notes: cleanText(obj.notes, 300) || undefined,
      inRealCart: Boolean(obj.inRealCart),
      realCartUrl: isSafeHttpUrl(obj.realCartUrl)
        ? obj.realCartUrl.trim()
        : getPlatformCartUrl(platform) || undefined,
      lastSyncedAt: typeof obj.lastSyncedAt === 'string' ? obj.lastSyncedAt : undefined,
      addedAt
    });

    if (valid.length >= MAX_CART_ITEMS) break;
  }

  return valid;
}

export async function loadSourcingCart(): Promise<SourcingCartItem[]> {
  try {
    const raw = await Storage.getUnifiedCart();
    return normalizeCartItems(raw);
  } catch {
    return [];
  }
}

export async function upsertCartItem(
  input: AddToCartInput
): Promise<SourcingCartItem[]> {
  const current = await loadSourcingCart();
  const id = cleanText(input.id, 128);
  const title = cleanText(input.title, 300) || 'Untitled Listing';
  if (!id) return current;

  const platform = cleanText(input.platform, 40).toLowerCase() || 'unknown';
  const existingIndex = current.findIndex(item => item.id === id);
  const qtyToAdd = clampQty(input.quantity ?? 1);
  const nowIso = new Date().toISOString();

  if (existingIndex >= 0) {
    const existing = current[existingIndex];
    const updated: SourcingCartItem = {
      ...existing,
      title,
      unitPrice: clampMoney(input.unitPrice),
      quantity: clampQty(existing.quantity + qtyToAdd),
      shippingCost:
        input.shippingCost !== undefined
          ? clampMoney(input.shippingCost)
          : existing.shippingCost,
      targetResalePrice:
        input.targetResalePrice !== undefined && input.targetResalePrice > 0
          ? clampMoney(input.targetResalePrice)
          : existing.targetResalePrice,
      safetyScore:
        typeof input.safetyScore === 'number'
          ? Math.max(0, Math.min(100, Math.round(input.safetyScore)))
          : existing.safetyScore,
      sellerName: cleanText(input.sellerName, 120) || existing.sellerName,
      variant: cleanText(input.variant, 120) || existing.variant,
      imageUrl: isSafeHttpUrl(input.imageUrl) ? input.imageUrl.trim() : existing.imageUrl,
      url: isSafeHttpUrl(input.url) ? input.url.trim() : existing.url,
      inRealCart: input.inRealCart !== undefined ? input.inRealCart : existing.inRealCart,
      realCartUrl: getPlatformCartUrl(platform) || existing.realCartUrl,
      lastSyncedAt: input.inRealCart ? nowIso : existing.lastSyncedAt
    };
    const next = [...current];
    next[existingIndex] = updated;
    await Storage.saveUnifiedCart(next);
    return next;
  }

  const nextItem: SourcingCartItem = {
    id,
    title,
    platform,
    unitPrice: clampMoney(input.unitPrice),
    currency: cleanText(input.currency, 8).toUpperCase() || 'USD',
    quantity: qtyToAdd,
    shippingCost: clampMoney(input.shippingCost ?? 0),
    targetResalePrice:
      input.targetResalePrice !== undefined && input.targetResalePrice > 0
        ? clampMoney(input.targetResalePrice)
        : undefined,
    safetyScore:
      typeof input.safetyScore === 'number'
        ? Math.max(0, Math.min(100, Math.round(input.safetyScore)))
        : undefined,
    sellerName: cleanText(input.sellerName, 120) || undefined,
    variant: cleanText(input.variant, 120) || undefined,
    imageUrl: isSafeHttpUrl(input.imageUrl) ? input.imageUrl.trim() : undefined,
    url: isSafeHttpUrl(input.url) ? input.url.trim() : undefined,
    notes: cleanText(input.notes, 300) || undefined,
    inRealCart: Boolean(input.inRealCart),
    realCartUrl: getPlatformCartUrl(platform) || undefined,
    lastSyncedAt: input.inRealCart ? nowIso : undefined,
    addedAt: nowIso
  };

  const next = [nextItem, ...current].slice(0, MAX_CART_ITEMS);
  await Storage.saveUnifiedCart(next);
  return next;
}

/**
 * Pseudo-symlink sync: reconciles live items extracted from a real store
 * cart page (Temu / AliExpress / DHgate) into the Unified Cart while
 * preserving the user's saved target resale prices, safety scores, and notes,
 * plus keeping items saved on OTHER platforms untouched.
 */
export async function syncPlatformCartItems(
  platform: string,
  extractedItems: RealCartExtractedItem[]
): Promise<{
  items: SourcingCartItem[];
  syncedCount: number;
  removedStaleCount: number;
}> {
  const normPlatform = cleanText(platform, 40).toLowerCase() || 'unknown';
  const current = await loadSourcingCart();
  const nowIso = new Date().toISOString();

  const existingById = new Map<string, SourcingCartItem>();
  const otherOrLocalItems: SourcingCartItem[] = [];

  for (const item of current) {
    existingById.set(item.id, item);
    if (item.platform !== normPlatform || !item.inRealCart) {
      otherOrLocalItems.push(item);
    }
  }

  const syncedItems: SourcingCartItem[] = [];
  const seenSyncedIds = new Set<string>();

  for (const ext of extractedItems) {
    const id = cleanText(ext.id, 128);
    const title = cleanText(ext.title, 300);
    if (!id || !title || seenSyncedIds.has(id)) continue;
    seenSyncedIds.add(id);

    const prev = existingById.get(id);
    syncedItems.push({
      id,
      title,
      platform: normPlatform,
      unitPrice: clampMoney(ext.unitPrice),
      currency: cleanText(ext.currency, 8).toUpperCase() || prev?.currency || 'USD',
      quantity: clampQty(ext.quantity),
      shippingCost:
        ext.shippingCost !== undefined ? clampMoney(ext.shippingCost) : prev?.shippingCost ?? 0,
      targetResalePrice: prev?.targetResalePrice,
      safetyScore: prev?.safetyScore,
      sellerName: cleanText(ext.sellerName, 120) || prev?.sellerName,
      variant: cleanText(ext.variant, 120) || prev?.variant,
      imageUrl: isSafeHttpUrl(ext.imageUrl) ? ext.imageUrl.trim() : prev?.imageUrl,
      url: isSafeHttpUrl(ext.url) ? ext.url.trim() : prev?.url,
      notes: prev?.notes,
      inRealCart: true,
      realCartUrl: getPlatformCartUrl(normPlatform) || prev?.realCartUrl,
      lastSyncedAt: nowIso,
      addedAt: prev?.addedAt ?? nowIso
    });
  }

  // Keep any local-only items for this platform that weren't just matched into syncedItems
  const remainingOther = otherOrLocalItems.filter(item => !seenSyncedIds.has(item.id));
  const previousRealCountForPlatform = current.filter(
    i => i.platform === normPlatform && i.inRealCart
  ).length;
  const removedStaleCount = Math.max(0, previousRealCountForPlatform - syncedItems.length);

  const next = [...syncedItems, ...remainingOther].slice(0, MAX_CART_ITEMS);
  await Storage.saveUnifiedCart(next);
  return { items: next, syncedCount: syncedItems.length, removedStaleCount };
}

export async function updateCartItem(
  id: string,
  patch: Partial<Pick<SourcingCartItem, 'quantity' | 'shippingCost' | 'targetResalePrice' | 'notes' | 'inRealCart'>>
): Promise<SourcingCartItem[]> {
  const current = await loadSourcingCart();
  const next = current.map(item => {
    if (item.id !== id) return item;
    return {
      ...item,
      quantity: patch.quantity !== undefined ? clampQty(patch.quantity) : item.quantity,
      shippingCost:
        patch.shippingCost !== undefined
          ? clampMoney(patch.shippingCost)
          : item.shippingCost,
      targetResalePrice:
        patch.targetResalePrice !== undefined
          ? patch.targetResalePrice > 0
            ? clampMoney(patch.targetResalePrice)
            : undefined
          : item.targetResalePrice,
      notes: patch.notes !== undefined ? cleanText(patch.notes, 300) || undefined : item.notes,
      inRealCart: patch.inRealCart !== undefined ? patch.inRealCart : item.inRealCart
    };
  });
  await Storage.saveUnifiedCart(next);
  return next;
}

export async function removeCartItem(id: string): Promise<SourcingCartItem[]> {
  const current = await loadSourcingCart();
  const next = current.filter(item => item.id !== id);
  await Storage.saveUnifiedCart(next);
  return next;
}

export async function clearSourcingCart(): Promise<SourcingCartItem[]> {
  await Storage.saveUnifiedCart([]);
  return [];
}

/**
 * Group Unified Cart items into real per-store checkout cards so buyers
 * see ONE unified cart while still checking out cleanly in each real store.
 */
export function groupCartForCheckout(items: SourcingCartItem[]): StoreCheckoutGroup[] {
  const byStore = new Map<string, SourcingCartItem[]>();
  for (const item of items) {
    const key = (item.platform || 'unknown').toLowerCase();
    const arr = byStore.get(key) ?? [];
    arr.push(item);
    byStore.set(key, arr);
  }

  return Array.from(byStore.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([platform, storeItems]) => {
      let totalUnits = 0;
      let merchandiseSubtotal = 0;
      let shippingSubtotal = 0;
      let syncedCount = 0;
      let localOnlyCount = 0;

      for (const item of storeItems) {
        const qty = clampQty(item.quantity);
        totalUnits += qty;
        merchandiseSubtotal += item.unitPrice * qty;
        shippingSubtotal += item.shippingCost;
        if (item.inRealCart) syncedCount += 1;
        else localOnlyCount += 1;
      }

      return {
        platform,
        displayName: formatPlatformDisplayName(platform),
        cartUrl: getPlatformCartUrl(platform) || storeItems.find(i => i.url)?.url || '',
        items: storeItems,
        totalUnits,
        merchandiseSubtotal: roundMoney(merchandiseSubtotal),
        shippingSubtotal: roundMoney(shippingSubtotal),
        landedTotal: roundMoney(merchandiseSubtotal + shippingSubtotal),
        syncedCount,
        localOnlyCount
      };
    });
}

export function formatStoreCheckoutChecklist(group: StoreCheckoutGroup): string {
  const lines = [
    `MarketSage Order Checklist — ${group.displayName}`,
    `Items: ${group.items.length} (${group.totalUnits} units) · Est. Landed: $${group.landedTotal.toFixed(2)}`,
    ''
  ];
  group.items.forEach((item, idx) => {
    const lineTotal = roundMoney(item.unitPrice * item.quantity + item.shippingCost);
    const variantPart = item.variant ? ` [${item.variant}]` : '';
    const notePart = item.notes ? ` — Note: ${item.notes}` : '';
    lines.push(
      `${idx + 1}. Qty ${item.quantity} × ${item.title}${variantPart} ($${lineTotal.toFixed(2)})${notePart}`
    );
    if (item.url) {
      lines.push(`   Link: ${item.url}`);
    }
  });
  if (group.cartUrl) {
    lines.push('', `Store Cart: ${group.cartUrl}`);
  }
  return lines.join('\n');
}

/**
 * Pure summary totals across all cart items, grouped by marketplace.
 */
export function summarizeSourcingCart(items: SourcingCartItem[]): CartTotals {
  const groups = new Map<string, CartPlatformSummary>();
  let totalUnits = 0;
  let merchandiseSubtotal = 0;
  let shippingSubtotal = 0;
  let estimatedResaleTotal = 0;
  let itemsWithResaleTarget = 0;
  let costOfTargetedItems = 0;
  let syncedInRealCartCount = 0;

  for (const item of items) {
    const qty = clampQty(item.quantity);
    const sub = item.unitPrice * qty;
    const ship = item.shippingCost;
    const landed = sub + ship;

    totalUnits += qty;
    merchandiseSubtotal += sub;
    shippingSubtotal += ship;
    if (item.inRealCart) syncedInRealCartCount += 1;

    if (typeof item.targetResalePrice === 'number' && item.targetResalePrice > 0) {
      estimatedResaleTotal += item.targetResalePrice * qty;
      costOfTargetedItems += landed;
      itemsWithResaleTarget += 1;
    }

    const key = item.platform || 'unknown';
    const existing = groups.get(key) ?? {
      platform: key,
      itemCount: 0,
      totalUnits: 0,
      subtotal: 0,
      shipping: 0,
      landedTotal: 0
    };
    existing.itemCount += 1;
    existing.totalUnits += qty;
    existing.subtotal = roundMoney(existing.subtotal + sub);
    existing.shipping = roundMoney(existing.shipping + ship);
    existing.landedTotal = roundMoney(existing.landedTotal + landed);
    groups.set(key, existing);
  }

  const byPlatform = Array.from(groups.values()).sort((a, b) =>
    a.platform.localeCompare(b.platform)
  );

  return {
    distinctItems: items.length,
    totalUnits,
    merchandiseSubtotal: roundMoney(merchandiseSubtotal),
    shippingSubtotal: roundMoney(shippingSubtotal),
    landedTotal: roundMoney(merchandiseSubtotal + shippingSubtotal),
    estimatedResaleTotal: roundMoney(estimatedResaleTotal),
    estimatedGrossSpread: roundMoney(estimatedResaleTotal - costOfTargetedItems),
    itemsWithResaleTarget,
    syncedInRealCartCount,
    byPlatform
  };
}

/**
 * Export the sourcing cart as an RFC 4180 CSV with formula-injection protection.
 */
export function exportCartToCsv(items: SourcingCartItem[]): string {
  const headers = [
    'ID',
    'Title',
    'Marketplace',
    'Cart Link Status',
    'Seller',
    'Variant',
    'Qty',
    'Unit Price (USD)',
    'Shipping (USD)',
    'Landed Total (USD)',
    'Target Resale / Unit (USD)',
    'Est. Gross Spread (USD)',
    'Safety Score',
    'Notes',
    'URL',
    'Added At'
  ];

  const rows = items.map(item => {
    const landed = roundMoney(item.unitPrice * item.quantity + item.shippingCost);
    const spread =
      typeof item.targetResalePrice === 'number' && item.targetResalePrice > 0
        ? roundMoney(item.targetResalePrice * item.quantity - landed).toFixed(2)
        : '';
    return [
      item.id,
      item.title,
      item.platform,
      item.inRealCart ? 'Synced from real cart' : 'Saved locally',
      item.sellerName ?? '',
      item.variant ?? '',
      item.quantity,
      item.unitPrice.toFixed(2),
      item.shippingCost.toFixed(2),
      landed.toFixed(2),
      item.targetResalePrice !== undefined ? item.targetResalePrice.toFixed(2) : '',
      spread,
      item.safetyScore !== undefined ? item.safetyScore : '',
      item.notes ?? '',
      item.url ?? '',
      item.addedAt
    ];
  });

  return buildCsv(headers, rows);
}

/**
 * Export Scout watchlist snapshots as a formula-injection-safe CSV.
 */
export function exportWatchlistToCsv(
  items: Array<{
    id: string;
    title: string;
    platform: string;
    price: number;
    priceWhenAdded: number;
    rating?: number;
    url?: string;
    addedAt: string;
  }>
): string {
  const headers = [
    'ID',
    'Title',
    'Marketplace',
    'Price When Added (USD)',
    'Last Price (USD)',
    'Rating',
    'URL',
    'Added At'
  ];
  const rows = items.map(item => [
    item.id,
    item.title,
    item.platform,
    Number(item.priceWhenAdded ?? item.price ?? 0).toFixed(2),
    Number(item.price ?? 0).toFixed(2),
    typeof item.rating === 'number' ? item.rating.toFixed(1) : '',
    isSafeHttpUrl(item.url) ? item.url : '',
    item.addedAt ?? ''
  ]);
  return buildCsv(headers, rows);
}
