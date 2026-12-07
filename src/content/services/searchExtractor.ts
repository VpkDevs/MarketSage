/**
 * Search Result Harvester & Real-Cart Page Extractor for Temu, AliExpress & DHgate.
 *
 * 1. On marketplace search result pages, extracts visible product cards cleanly
 *    into `SearchCatalogItem[]` so MarketSage's Unified Workspace can collate
 *    results across all 3 platforms onto one calm screen.
 * 2. On marketplace cart pages, extracts live cart items into
 *    `RealCartExtractedItem[]` so MarketSage's Pseudo-Symlink Unified Cart
 *    mirrors the buyer's real carts seamlessly.
 */

import {
  Platform,
  RealCartExtractedItem,
  SearchCatalogItem
} from '../../common/types';
import { DataProcessing } from '../../common/utils/dataProcessing';
import { isSafeHttpUrl } from '../../common/utils/safeUrl';
import { PlatformDetector } from './platformDetector';

const SEARCH_URL_PATTERN =
  /search|wholesale|SearchText|search_key|searchkey|gallery|category|browse/i;
const CART_URL_PATTERN = /\/(?:cart|shoppingcart|shopping_cart|viewcart)/i;

const GIMMICK_CARD_PATTERN =
  /\b(spin\s+(?:the\s+)?wheel|lucky\s+(?:spin|draw)|free\s+cash|claim\s+\$?\d+\s*(?:cash|credit|reward)|mystery\s+box|0\.00\s+free\s+gift)\b/i;

function extractIdFromHref(href: string, fallbackIdx: number): string {
  try {
    const u = new URL(href, window.location.origin);
    const paramId =
      u.searchParams.get('id') ||
      u.searchParams.get('productId') ||
      u.searchParams.get('goods_id');
    if (paramId) return paramId.trim();

    const m1 = u.pathname.match(/\/(?:item|product(?:\/[^/]+)?)\/([a-zA-Z0-9]+)\.html/i);
    if (m1?.[1]) return m1[1];

    const m2 = u.pathname.match(/-g-(\d+)\.html/i);
    if (m2?.[1]) return m2[1];

    const m3 = u.pathname.match(/\/(\d{5,})\.html/i);
    if (m3?.[1]) return m3[1];

    const slug = u.pathname.replace(/\/+$/, '').split('/').pop();
    if (slug && /^[a-zA-Z0-9_-]{3,}$/.test(slug)) return slug;
  } catch {
    // Ignore invalid href
  }
  return `card-${Date.now().toString(36)}-${fallbackIdx}`;
}

function parseShippingFromText(text: string): number | undefined {
  if (!text) return undefined;
  if (/\bfree\s+shipping\b|\bfree\s+delivery\b/i.test(text)) return 0;
  const m = text.match(/(?:US\s*)?[$€£]\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/);
  if (!m) return undefined;
  const val = parseFloat(m[1].replace(/,/g, ''));
  return Number.isFinite(val) && val >= 0 ? Math.round(val * 100) / 100 : undefined;
}

export class SearchAndCartExtractor {
  private detector = new PlatformDetector();

  isSearchPage(url: string = window.location.href): boolean {
    return SEARCH_URL_PATTERN.test(url);
  }

  isCartPage(url: string = window.location.href): boolean {
    return CART_URL_PATTERN.test(url);
  }

  getSearchQueryFromUrl(url: string = window.location.href): string {
    try {
      const u = new URL(url);
      return (
        u.searchParams.get('search_key') ||
        u.searchParams.get('SearchText') ||
        u.searchParams.get('searchkey') ||
        u.searchParams.get('q') ||
        ''
      ).trim();
    } catch {
      return '';
    }
  }

  /**
   * Harvest visible product cards on a Temu / AliExpress / DHgate search page.
   */
  harvestSearchResults(maxCards = 40): SearchCatalogItem[] {
    this.detector.detectPlatform();
    const platform = this.detector.getCurrentPlatform();
    if (platform === Platform.UNKNOWN) return [];

    const queryTag = this.getSearchQueryFromUrl();
    const cardSelectors = [
      '[data-search-card]',
      '[data-product-id]',
      '.search-card-item',
      '.product-card',
      '.gallery-item',
      '[class*="search-item"]',
      '[class*="product-item"]'
    ];

    let cardNodes: Element[] = [];
    for (const sel of cardSelectors) {
      const found = Array.from(document.querySelectorAll(sel));
      if (found.length > 0) {
        cardNodes = found;
        break;
      }
    }

    const nowIso = new Date().toISOString();
    const seen = new Set<string>();
    const results: SearchCatalogItem[] = [];

    for (let i = 0; i < cardNodes.length && results.length < maxCards; i++) {
      const card = cardNodes[i];
      const anchor = card.querySelector<HTMLAnchorElement>('a[href]');
      const rawHref = anchor?.getAttribute('href') || '';
      const resolvedUrl = rawHref
        ? new URL(rawHref, window.location.origin).href
        : window.location.href;

      const id =
        card.getAttribute('data-product-id')?.trim() ||
        extractIdFromHref(resolvedUrl, i);
      if (!id || seen.has(id)) continue;

      const titleEl =
        card.querySelector('[data-title], .product-title, .item-title, h2, h3, a[title]') ||
        anchor;
      const title = DataProcessing.normalizeTitle(
        titleEl?.getAttribute('title') || titleEl?.textContent || ''
      );
      if (!title || title.length < 3) continue;

      const priceEl = card.querySelector(
        '[data-price], .price, .product-price, .price-now, [class*="price--current"]'
      );
      const priceText = priceEl?.getAttribute('data-price') || priceEl?.textContent || '';
      const price = DataProcessing.extractNumericPrice(priceText);
      if (!(price > 0) && !GIMMICK_CARD_PATTERN.test(title)) continue;

      const origEl = card.querySelector('.original-price, .old-price, del, s');
      const origVal = origEl ? DataProcessing.extractNumericPrice(origEl.textContent || '') : 0;

      const shipEl = card.querySelector('.shipping, .shipping-info, [data-shipping]');
      const shipVal = shipEl
        ? parseShippingFromText(shipEl.getAttribute('data-shipping') || shipEl.textContent || '')
        : undefined;

      const ratingEl = card.querySelector('.rating, .star-rating, [data-rating]');
      const ratingNum = parseFloat(
        ratingEl?.getAttribute('data-rating') || ratingEl?.textContent || ''
      );

      const ordersEl = card.querySelector('.sold, .orders, [data-sold]');
      const ordersText = ordersEl?.getAttribute('data-sold') || ordersEl?.textContent || '';
      const ordersMatch = ordersText.match(/(\d+)/);

      const sellerEl = card.querySelector('.seller-name, .store-name, .shop-name');
      const sellerName = sellerEl?.textContent?.trim() || undefined;
      const sellerId = card.getAttribute('data-seller-id')?.trim() || undefined;

      const imgEl = card.querySelector<HTMLImageElement>('img');
      const imgSrc = (imgEl?.getAttribute('src') || imgEl?.getAttribute('data-src') || '').trim();

      seen.add(id);
      results.push({
        id,
        title,
        platform,
        price: price > 0 ? price : 0,
        originalPrice: origVal > price ? origVal : undefined,
        shippingCost: shipVal,
        currency: 'USD',
        rating: Number.isFinite(ratingNum) && ratingNum > 0 && ratingNum <= 5 ? ratingNum : undefined,
        orderCount: ordersMatch ? parseInt(ordersMatch[1], 10) : undefined,
        imageUrl: isSafeHttpUrl(imgSrc) ? imgSrc : undefined,
        url: isSafeHttpUrl(resolvedUrl) ? resolvedUrl : undefined,
        sellerName,
        sellerId,
        queryTag: queryTag || undefined,
        harvestedAt: nowIso,
        isGimmickPromo: GIMMICK_CARD_PATTERN.test(card.textContent || '')
      });
    }

    return results;
  }

  /**
   * Read live items currently sitting inside the user's real Temu / AliExpress /
   * DHgate shopping cart page so MarketSage can mirror them in the Unified Cart.
   */
  extractCartPageItems(): {
    platform: Platform;
    items: RealCartExtractedItem[];
  } {
    this.detector.detectPlatform();
    const platform = this.detector.getCurrentPlatform();
    if (platform === Platform.UNKNOWN) {
      return { platform, items: [] };
    }

    const rowSelectors = [
      '[data-cart-item]',
      '.cart-item',
      '.shopping-cart-item',
      '.cart-product-item',
      '[class*="cart-item"]'
    ];

    let rows: Element[] = [];
    for (const sel of rowSelectors) {
      const found = Array.from(document.querySelectorAll(sel));
      if (found.length > 0) {
        rows = found;
        break;
      }
    }

    const items: RealCartExtractedItem[] = [];
    const seen = new Set<string>();

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const anchor = row.querySelector<HTMLAnchorElement>('a[href]');
      const rawHref = anchor?.getAttribute('href') || '';
      const resolvedUrl = rawHref
        ? new URL(rawHref, window.location.origin).href
        : undefined;

      const id =
        row.getAttribute('data-item-id')?.trim() ||
        row.getAttribute('data-product-id')?.trim() ||
        (resolvedUrl ? extractIdFromHref(resolvedUrl, i) : `cart-${platform}-${i}`);

      if (!id || seen.has(id)) continue;

      const titleEl =
        row.querySelector('[data-title], .item-title, .product-title, .cart-item-title, h3, a') ||
        anchor;
      const title = DataProcessing.normalizeTitle(titleEl?.textContent || '');
      if (!title) continue;

      const priceEl = row.querySelector(
        '[data-price], .item-price, .product-price, .cart-price, [class*="price"]'
      );
      const unitPrice = DataProcessing.extractNumericPrice(
        priceEl?.getAttribute('data-price') || priceEl?.textContent || ''
      );

      const qtyInput = row.querySelector<HTMLInputElement>('input[type="number"], input[name*="qty"], input.qty-input');
      const qtyAttr = row.getAttribute('data-qty') || qtyInput?.value || row.querySelector('.qty, .quantity')?.textContent || '1';
      const qtyParsed = parseInt(String(qtyAttr).replace(/\D/g, ''), 10);
      const quantity = Number.isFinite(qtyParsed) && qtyParsed >= 1 ? qtyParsed : 1;

      const shipEl = row.querySelector('.shipping, .shipping-fee, [data-shipping]');
      const shippingCost = shipEl
        ? parseShippingFromText(shipEl.getAttribute('data-shipping') || shipEl.textContent || '')
        : undefined;

      const variantEl = row.querySelector('.sku-attr, .variant, .item-sku');
      const variant = variantEl?.textContent?.trim() || undefined;
      const sellerEl = row.querySelector('.store-name, .shop-name, .seller-name');
      const sellerName = sellerEl?.textContent?.trim() || undefined;
      const imgEl = row.querySelector<HTMLImageElement>('img');
      const imgSrc = (imgEl?.getAttribute('src') || imgEl?.getAttribute('data-src') || '').trim();

      seen.add(id);
      items.push({
        id,
        title,
        platform,
        unitPrice,
        quantity,
        shippingCost,
        variant,
        currency: 'USD',
        imageUrl: isSafeHttpUrl(imgSrc) ? imgSrc : undefined,
        url: resolvedUrl && isSafeHttpUrl(resolvedUrl) ? resolvedUrl : undefined,
        sellerName
      });
    }

    return { platform, items };
  }
}
