import {
  ExtractedImageMeta,
  ExtractedReview,
  PageRiskSignals,
  Price,
  Product
} from '../../common/types';
import { DataProcessing } from '../../common/utils/dataProcessing';
import { PriceExtractor } from './priceExtractor';
import { PlatformDetector } from './platformDetector';

/**
 * What extract() guarantees beyond the shared Product type:
 * `images` is always present (possibly empty) and `seller` always has an `id`
 * and a `name` ('Unknown Seller' when the page exposes none).
 */
export interface ExtractedProduct extends Product {
  images: string[];
  seller: {
    id: string;
    name: string;
    rating?: number;
    positiveFeedbackPercent?: number;
    accountAgeDays?: number;
    totalSales?: number;
    listingCount?: number;
  };
}

interface StructuredJsonLd {
  sku?: string;
  name?: string;
  description?: string;
  brand?: string;
  price?: number;
  currency?: string;
  shippingCost?: number;
  images: string[];
  sellerName?: string;
  rating?: number;
  reviewCount?: number;
  reviews: ExtractedReview[];
}

export class ProductExtractor {
  private platformDetector: PlatformDetector;
  private priceExtractor: PriceExtractor;

  constructor() {
    this.platformDetector = new PlatformDetector();
    this.priceExtractor = new PriceExtractor();
  }

  async extract(): Promise<ExtractedProduct> {
    this.platformDetector.detectPlatform();
    if (!this.platformDetector.isSupported()) {
      throw new Error('Unsupported platform');
    }

    const structured = this.readJsonLdProduct();
    const domPrice = await this.priceExtractor.extract();
    const price = this.mergeStructuredPrice(domPrice, structured);
    const { images, imageMetadata } = this.extractImagesWithMeta(structured);
    const shipping = this.extractShipping(structured);
    const extractedReviews = this.extractReviews(structured);
    const variantPrices = this.extractVariantPrices();
    const orderCount = this.extractOrderCount();
    const pageSignals = this.extractPageSignals();
    const seller = await this.extractSeller(structured, orderCount);

    return {
      id: await this.extractProductId(structured),
      title: this.extractTitle(structured),
      description: this.extractDescription(structured),
      brand: structured?.brand,
      price,
      shippingCost: shipping.cost,
      shippingText: shipping.text,
      images,
      imageMetadata: imageMetadata.length > 0 ? imageMetadata : undefined,
      extractedReviews: extractedReviews.length > 0 ? extractedReviews : undefined,
      orderCount,
      variantPrices: variantPrices.length >= 2 ? variantPrices : undefined,
      pageSignals,
      seller,
      rating: structured?.rating ?? this.extractAggregateRating(),
      reviewCount: structured?.reviewCount ?? this.extractReviewCount(),
      platform: this.platformDetector.getCurrentPlatform(),
      url: window.location.href
    };
  }

  /**
   * Best-effort schema.org/Product JSON-LD reader for modern marketplace pages
   * whose CSS class names are hashed/obfuscated. Strictly catches malformed JSON.
   */
  private readJsonLdProduct(): StructuredJsonLd | null {
    try {
      const scripts = document.querySelectorAll('script[type="application/ld+json"]');
      for (const script of Array.from(scripts)) {
        const raw = script.textContent?.trim();
        if (!raw || raw.length > 250_000) continue;
        let parsed: any;
        try {
          parsed = JSON.parse(raw);
        } catch {
          continue;
        }
        const candidates = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.['@graph'])
            ? parsed['@graph']
            : [parsed];
        for (const node of candidates) {
          if (!node || typeof node !== 'object') continue;
          const nodeType = Array.isArray(node['@type']) ? node['@type'] : [node['@type']];
          if (!nodeType.some((t: unknown) => typeof t === 'string' && t.toLowerCase() === 'product')) {
            continue;
          }
          const offers = Array.isArray(node.offers) ? node.offers[0] : node.offers;
          const rawPrice = offers?.price ?? offers?.lowPrice;
          const numericPrice = typeof rawPrice === 'number' ? rawPrice : parseFloat(String(rawPrice ?? ''));
          const shipRaw = offers?.shippingDetails?.shippingRate?.value;
          const shipNum = typeof shipRaw === 'number' ? shipRaw : parseFloat(String(shipRaw ?? ''));
          const imageList = Array.isArray(node.image)
            ? node.image
            : typeof node.image === 'string'
              ? [node.image]
              : [];
          const ratingVal = parseFloat(String(node.aggregateRating?.ratingValue ?? ''));
          const reviewVal = parseInt(
            String(node.aggregateRating?.reviewCount ?? node.aggregateRating?.ratingCount ?? ''),
            10
          );
          const brandName =
            typeof node.brand === 'string'
              ? node.brand.trim()
              : typeof node.brand?.name === 'string'
                ? node.brand.name.trim()
                : undefined;

          const ldReviews: ExtractedReview[] = [];
          const rawReviews = Array.isArray(node.review) ? node.review : node.review ? [node.review] : [];
          for (const rev of rawReviews.slice(0, 25)) {
            const text = typeof rev?.reviewBody === 'string' ? rev.reviewBody.trim() : '';
            if (!text) continue;
            const rVal = parseFloat(String(rev?.reviewRating?.ratingValue ?? ''));
            ldReviews.push({
              text: text.slice(0, 500),
              rating: Number.isFinite(rVal) && rVal >= 1 && rVal <= 5 ? rVal : undefined,
              dateText: typeof rev?.datePublished === 'string' ? rev.datePublished.slice(0, 10) : undefined
            });
          }

          return {
            sku:
              typeof node.sku === 'string' || typeof node.sku === 'number'
                ? String(node.sku).trim()
                : typeof node.productID === 'string'
                  ? node.productID.trim()
                  : undefined,
            name: typeof node.name === 'string' ? node.name.trim() : undefined,
            description: typeof node.description === 'string' ? node.description.trim() : undefined,
            brand: brandName || undefined,
            price: Number.isFinite(numericPrice) && numericPrice > 0 ? numericPrice : undefined,
            currency:
              typeof offers?.priceCurrency === 'string'
                ? offers.priceCurrency.trim().toUpperCase()
                : undefined,
            shippingCost:
              Number.isFinite(shipNum) && shipNum >= 0 ? Math.round(shipNum * 100) / 100 : undefined,
            images: imageList.filter(
              (u: unknown): u is string =>
                typeof u === 'string' && u.trim().length > 0 && !u.includes('placeholder')
            ),
            sellerName:
              typeof offers?.seller?.name === 'string' ? offers.seller.name.trim() : undefined,
            rating:
              Number.isFinite(ratingVal) && ratingVal > 0 && ratingVal <= 5 ? ratingVal : undefined,
            reviewCount: Number.isFinite(reviewVal) && reviewVal >= 0 ? reviewVal : undefined,
            reviews: ldReviews
          };
        }
      }
    } catch {
      // Ignore malformed structured data blocks
    }
    return null;
  }

  private mergeStructuredPrice(domPrice: Price, structured: StructuredJsonLd | null): Price {
    if (domPrice.current > 0) return domPrice;
    if (structured?.price && structured.price > 0) {
      return {
        ...domPrice,
        current: structured.price,
        currency: structured.currency || domPrice.currency || 'USD'
      };
    }
    const metaPrice = document
      .querySelector('meta[property="product:price:amount"], meta[property="og:price:amount"]')
      ?.getAttribute('content');
    if (metaPrice) {
      const parsed = parseFloat(metaPrice);
      if (Number.isFinite(parsed) && parsed > 0) {
        const metaCurrency = document
          .querySelector('meta[property="product:price:currency"], meta[property="og:price:currency"]')
          ?.getAttribute('content');
        return {
          ...domPrice,
          current: parsed,
          currency: metaCurrency?.trim().toUpperCase() || domPrice.currency || 'USD'
        };
      }
    }
    // Microdata / modern fallback selectors
    const fallbackEl = document.querySelector(
      '[itemprop="price"], [data-pl="product-price"], [class*="price--current"]'
    );
    if (fallbackEl) {
      const raw = fallbackEl.getAttribute('content') || fallbackEl.textContent || '';
      const parsed = DataProcessing.extractNumericPrice(raw);
      if (parsed > 0) {
        return { ...domPrice, current: parsed };
      }
    }
    return domPrice;
  }

  private extractShipping(structured: StructuredJsonLd | null): {
    cost?: number;
    text?: string;
  } {
    const shippingSelector = this.platformDetector.getSelector('shipping');
    const selectors = [
      ...(shippingSelector ? [shippingSelector] : []),
      '[data-pl="shipping-fee"]',
      '[class*="shipping-fee"]',
      '[class*="dynamic-shipping"]'
    ];
    for (const sel of selectors) {
      try {
        const el = document.querySelector(sel);
        const text = el?.textContent?.trim();
        if (!text) continue;
        if (/\bfree\s+shipping\b|\bfree\s+delivery\b/i.test(text)) {
          return { cost: 0, text: 'Free shipping' };
        }
        const moneyMatch = text.match(/(?:US\s*)?[$€£]\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/);
        if (moneyMatch) {
          const val = parseFloat(moneyMatch[1].replace(/,/g, ''));
          if (Number.isFinite(val) && val >= 0) {
            return { cost: Math.round(val * 100) / 100, text: text.slice(0, 80) };
          }
        }
      } catch {
        // Ignore invalid selector
      }
    }
    if (typeof structured?.shippingCost === 'number') {
      return {
        cost: structured.shippingCost,
        text: structured.shippingCost === 0 ? 'Free shipping' : `$${structured.shippingCost.toFixed(2)} shipping`
      };
    }
    return {};
  }

  private extractReviews(structured: StructuredJsonLd | null): ExtractedReview[] {
    const reviews: ExtractedReview[] = [];
    const containerSelectors = [
      '[data-review]',
      '.review-item',
      '.feedback-item',
      '[class*="review-card"]',
      '[class*="feedback--item"]'
    ];
    for (const sel of containerSelectors) {
      const nodes = document.querySelectorAll(sel);
      if (nodes.length === 0) continue;
      for (const node of Array.from(nodes).slice(0, 25)) {
        const textEl =
          node.querySelector('.review-text, .buyer-feedback, [data-review-text], p') || node;
        const text = textEl.textContent?.trim() || '';
        if (text.length < 2) continue;

        const ratingAttr =
          node.getAttribute('data-rating') ||
          node.querySelector('[data-rating]')?.getAttribute('data-rating') ||
          node.querySelector('.review-rating, .star-rating')?.textContent ||
          '';
        const ratingNum = parseFloat(ratingAttr);

        const dateText =
          node.getAttribute('data-date') ||
          node.querySelector('time, .review-date, .feedback-time')?.textContent?.trim() ||
          undefined;

        const hasVerifiedTag = node.querySelector('[data-verified], .verified-purchase, .verified-badge');
        const verifiedAttr = node.getAttribute('data-verified');
        const verified =
          verifiedAttr === 'true'
            ? true
            : verifiedAttr === 'false'
              ? false
              : hasVerifiedTag
                ? true
                : undefined;

        reviews.push({
          text: text.slice(0, 500),
          rating: Number.isFinite(ratingNum) && ratingNum >= 1 && ratingNum <= 5 ? ratingNum : undefined,
          dateText: dateText ? dateText.slice(0, 40) : undefined,
          verified
        });
      }
      if (reviews.length > 0) break;
    }

    if (reviews.length === 0 && structured?.reviews?.length) {
      return structured.reviews;
    }
    return reviews;
  }

  private extractVariantPrices(): number[] {
    const prices: number[] = [];
    const nodes = document.querySelectorAll(
      '[data-sku-price], .sku-property-item [class*="price"], .variant-option-price'
    );
    for (const node of Array.from(nodes).slice(0, 40)) {
      const raw = node.getAttribute('data-sku-price') || node.textContent || '';
      const val = DataProcessing.extractNumericPrice(raw);
      if (Number.isFinite(val) && val > 0) {
        prices.push(val);
      }
    }
    return [...new Set(prices)];
  }

  private extractOrderCount(): number | undefined {
    const el = document.querySelector(
      '.orders-count, .sold-count, [data-sold-count], [class*="reviewer--sold"]'
    );
    const text = el?.getAttribute('data-sold-count') || el?.textContent || '';
    const match = text.match(/(\d+(?:[.,]\d+)?)\s*(k|m)?\+?\s*(?:sold|orders?)?/i);
    if (!match) return undefined;
    let num = parseFloat(match[1].replace(/,/g, ''));
    if (!Number.isFinite(num)) return undefined;
    const unit = match[2]?.toLowerCase();
    if (unit === 'k') num *= 1000;
    if (unit === 'm') num *= 1_000_000;
    return Math.round(num);
  }

  private extractAggregateRating(): number | undefined {
    const el = document.querySelector('[itemprop="ratingValue"], .product-rating, .overview-rating-average');
    const raw = el?.getAttribute('content') || el?.textContent || '';
    const val = parseFloat(raw);
    return Number.isFinite(val) && val > 0 && val <= 5 ? val : undefined;
  }

  private extractReviewCount(): number | undefined {
    const el = document.querySelector('[itemprop="reviewCount"], .product-reviews-count, .review-count');
    const raw = el?.getAttribute('content') || el?.textContent || '';
    const match = raw.match(/(\d+(?:,\d{3})*)/);
    if (!match) return undefined;
    const val = parseInt(match[1].replace(/,/g, ''), 10);
    return Number.isFinite(val) && val >= 0 ? val : undefined;
  }

  private extractPageSignals(): PageRiskSignals | undefined {
    const hasCountdownTimer = Boolean(
      document.querySelector('[data-countdown], .countdown-timer, .flash-deal-timer')
    );
    if (!hasCountdownTimer) return undefined;
    return { hasCountdownTimer };
  }

  private async extractProductId(structured?: StructuredJsonLd | null): Promise<string> {
    const metaProduct = document.querySelector('meta[property="product:id"]');
    const metaId = metaProduct?.getAttribute('content')?.trim();
    if (metaId) return metaId;

    const urlParams = new URLSearchParams(window.location.search);
    const idFromUrl =
      urlParams.get('id') || urlParams.get('productId') || urlParams.get('goods_id');
    if (idFromUrl && idFromUrl.trim()) return idFromUrl.trim();

    // Real-world marketplace .html URL patterns:
    // - AliExpress: /item/1005006123456789.html
    // - Temu:       /wireless-earbuds-g-601099512345678.html
    // - DHgate:     /product/title-slug/912345678.html
    const pathname = window.location.pathname;
    const aliOrDhHtmlMatch = pathname.match(/\/(?:item|product(?:\/[^/]+)?)\/([a-zA-Z0-9]+)\.html$/i);
    if (aliOrDhHtmlMatch?.[1]) return aliOrDhHtmlMatch[1];

    const temuHtmlMatch = pathname.match(/-g-(\d+)\.html$/i);
    if (temuHtmlMatch?.[1]) return temuHtmlMatch[1];

    const genericHtmlIdMatch = pathname.match(/\/(\d{5,})\.html$/i);
    if (genericHtmlIdMatch?.[1]) return genericHtmlIdMatch[1];

    const pathMatch = pathname.match(/[^/]+$/);
    if (pathMatch && pathMatch[0] !== 'unknown') {
      const lastSegment = pathMatch[0];
      if (/^[a-zA-Z0-9]+$/.test(lastSegment)) return lastSegment;
    }

    if (structured?.sku && /^[a-zA-Z0-9_-]{1,64}$/.test(structured.sku)) {
      return structured.sku;
    }

    return 'unknown';
  }

  private extractTitle(structured?: StructuredJsonLd | null): string {
    const titleSelector = this.platformDetector.getSelector('title');
    const titleElement = titleSelector ? document.querySelector(titleSelector) : null;
    const primary = DataProcessing.normalizeTitle(titleElement?.textContent || '');
    if (primary) return primary;

    if (structured?.name) return DataProcessing.normalizeTitle(structured.name);

    const ogTitle = document.querySelector('meta[property="og:title"]')?.getAttribute('content');
    if (ogTitle?.trim()) return DataProcessing.normalizeTitle(ogTitle);

    const h1 = document.querySelector('h1[data-pl="product-title"], h1[itemprop="name"], main h1');
    return DataProcessing.normalizeTitle(h1?.textContent || '');
  }

  private extractDescription(structured?: StructuredJsonLd | null): string | undefined {
    const descriptionSelector = this.platformDetector.getSelector('description');
    const descElement = descriptionSelector ? document.querySelector(descriptionSelector) : null;
    const description = descElement?.textContent?.trim();
    if (description) return description;

    if (structured?.description) return structured.description;

    const metaDesc = document
      .querySelector('meta[property="og:description"], meta[name="description"]')
      ?.getAttribute('content')
      ?.trim();
    return metaDesc || undefined;
  }

  private extractImagesWithMeta(structured?: StructuredJsonLd | null): {
    images: string[];
    imageMetadata: ExtractedImageMeta[];
  } {
    const images: string[] = [];
    const metaMap = new Map<string, ExtractedImageMeta>();

    const selectors = [
      'img[data-role="product-image"]',
      '.product-gallery img',
      '.product-image img',
      '.gallery-image img',
      'img[itemprop="image"]'
    ];

    selectors.forEach(selector => {
      const elements = document.querySelectorAll<HTMLImageElement>(selector);
      elements.forEach(img => {
        const src = (img.getAttribute('src') || img.getAttribute('data-src') || '').trim();
        if (src && !src.includes('placeholder')) {
          images.push(src);
          if (!metaMap.has(src)) {
            const width = img.naturalWidth || parseInt(img.getAttribute('width') || '', 10) || undefined;
            const height = img.naturalHeight || parseInt(img.getAttribute('height') || '', 10) || undefined;
            metaMap.set(src, {
              src,
              width: width && width > 0 ? width : undefined,
              height: height && height > 0 ? height : undefined,
              alt: img.getAttribute('alt')?.trim() || undefined
            });
          }
        }
      });
    });

    if (images.length === 0 && structured?.images?.length) {
      images.push(...structured.images);
    }

    if (images.length === 0) {
      const ogImage = document
        .querySelector('meta[property="og:image"]')
        ?.getAttribute('content')
        ?.trim();
      if (ogImage && !ogImage.includes('placeholder')) {
        images.push(ogImage);
      }
    }

    const unique = [...new Set(images)];
    return {
      images: unique,
      imageMetadata: unique
        .map(src => metaMap.get(src))
        .filter((m): m is ExtractedImageMeta => Boolean(m && (m.width || m.height)))
    };
  }

  private async extractSeller(
    structured?: StructuredJsonLd | null,
    orderCount?: number
  ): Promise<ExtractedProduct['seller']> {
    const sellerSelector = this.platformDetector.getSelector('seller');
    const nameElement = sellerSelector ? document.querySelector(sellerSelector) : null;

    const ratingSelectors = ['.seller-rating', '.store-rating', '.shop-rating'];
    const ratingElement = ratingSelectors
      .map(selector => document.querySelector(selector))
      .find(element => element !== null);

    const ratingText = ratingElement?.textContent?.trim() || '';
    const rating = parseFloat(ratingText);

    const feedbackEl = document.querySelector(
      '.positive-feedback, .store-positive-rate, [data-positive-feedback]'
    );
    const feedbackText =
      feedbackEl?.getAttribute('data-positive-feedback') || feedbackEl?.textContent || '';
    const feedbackMatch = feedbackText.match(/(\d{1,3}(?:\.\d+)?)\s*%/);
    const positiveFeedbackPercent = feedbackMatch ? parseFloat(feedbackMatch[1]) : undefined;

    const ageEl = document.querySelector('[data-store-age-days], .store-age');
    const ageRaw = ageEl?.getAttribute('data-store-age-days') || '';
    const ageDays = ageRaw ? parseInt(ageRaw, 10) : undefined;

    return {
      id: this.extractSellerId(),
      name: nameElement?.textContent?.trim() || structured?.sellerName || 'Unknown Seller',
      rating: !isNaN(rating) && rating >= 0 && rating <= 5 ? rating : undefined,
      positiveFeedbackPercent:
        positiveFeedbackPercent !== undefined &&
        Number.isFinite(positiveFeedbackPercent) &&
        positiveFeedbackPercent <= 100
          ? positiveFeedbackPercent
          : undefined,
      accountAgeDays:
        ageDays !== undefined && Number.isFinite(ageDays) && ageDays >= 0 ? ageDays : undefined,
      totalSales: orderCount
    };
  }

  private extractSellerId(): string {
    const urlParams = new URLSearchParams(window.location.search);
    const sellerIdFromUrl = urlParams.get('seller') || urlParams.get('storeId');
    if (sellerIdFromUrl) return sellerIdFromUrl;

    const storeLink = document.querySelector('a[href*="store"]');
    if (storeLink) {
      const href = storeLink.getAttribute('href') || '';
      const storeIdMatch = href.match(/store\/(\d+)/);
      if (storeIdMatch) return storeIdMatch[1];
    }

    return 'unknown';
  }
}
