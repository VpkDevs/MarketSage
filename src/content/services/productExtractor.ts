import { Product, Price } from '../../common/types';
import { DataProcessing } from '../../common/utils/dataProcessing';
import { PriceExtractor } from './priceExtractor';
import { PlatformDetector } from './platformDetector';

/**
 * What extract() actually guarantees beyond the shared Product type:
 * images is always present (possibly empty) and seller always has an id
 * and a name ('Unknown Seller' when the page exposes none). Callers and
 * tests may rely on both without optional chaining.
 */
export interface ExtractedProduct extends Product {
  images: string[];
  seller: { id: string; name: string; rating?: number };
}

export class ProductExtractor {
  private platformDetector: PlatformDetector;
  private priceExtractor: PriceExtractor;

  constructor() {
    this.platformDetector = new PlatformDetector();
    this.priceExtractor = new PriceExtractor();
  }

  async extract(): Promise<ExtractedProduct> {
    if (!this.platformDetector.isSupported()) {
      throw new Error('Unsupported platform');
    }

    const structured = this.readJsonLdProduct();
    const domPrice = await this.priceExtractor.extract();
    const price = this.mergeStructuredPrice(domPrice, structured);

    return {
      id: await this.extractProductId(structured),
      title: this.extractTitle(structured),
      description: this.extractDescription(structured),
      price,
      images: this.extractImages(structured),
      seller: await this.extractSeller(structured),
      rating: structured?.rating,
      reviewCount: structured?.reviewCount,
      platform: this.platformDetector.getCurrentPlatform(),
      url: window.location.href
    };
  }

  /**
   * Best-effort schema.org/Product JSON-LD reader for modern marketplace pages
   * whose CSS class names are hashed/obfuscated. Strictly catches malformed JSON.
   */
  private readJsonLdProduct(): {
    sku?: string;
    name?: string;
    description?: string;
    price?: number;
    currency?: string;
    images: string[];
    sellerName?: string;
    rating?: number;
    reviewCount?: number;
  } | null {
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
          const imageList = Array.isArray(node.image)
            ? node.image
            : typeof node.image === 'string'
              ? [node.image]
              : [];
          const ratingVal = parseFloat(String(node.aggregateRating?.ratingValue ?? ''));
          const reviewVal = parseInt(String(node.aggregateRating?.reviewCount ?? node.aggregateRating?.ratingCount ?? ''), 10);
          return {
            sku: typeof node.sku === 'string' || typeof node.sku === 'number'
              ? String(node.sku).trim()
              : typeof node.productID === 'string'
                ? node.productID.trim()
                : undefined,
            name: typeof node.name === 'string' ? node.name.trim() : undefined,
            description: typeof node.description === 'string' ? node.description.trim() : undefined,
            price: Number.isFinite(numericPrice) && numericPrice > 0 ? numericPrice : undefined,
            currency: typeof offers?.priceCurrency === 'string' ? offers.priceCurrency.trim().toUpperCase() : undefined,
            images: imageList.filter((u: unknown): u is string => typeof u === 'string' && u.trim().length > 0 && !u.includes('placeholder')),
            sellerName: typeof offers?.seller?.name === 'string' ? offers.seller.name.trim() : undefined,
            rating: Number.isFinite(ratingVal) && ratingVal > 0 && ratingVal <= 5 ? ratingVal : undefined,
            reviewCount: Number.isFinite(reviewVal) && reviewVal >= 0 ? reviewVal : undefined
          };
        }
      }
    } catch {
      // Ignore malformed structured data blocks
    }
    return null;
  }

  private mergeStructuredPrice(
    domPrice: Price,
    structured: ReturnType<ProductExtractor['readJsonLdProduct']>
  ): Price {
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
    return domPrice;
  }

  private async extractProductId(
    structured?: ReturnType<ProductExtractor['readJsonLdProduct']>
  ): Promise<string> {
    // Try to get ID from meta tag first
    const metaProduct = document.querySelector('meta[property="product:id"]');
    const metaId = metaProduct?.getAttribute('content')?.trim();
    if (metaId) {
      return metaId;
    }

    // Then try URL parameters
    const urlParams = new URLSearchParams(window.location.search);
    const idFromUrl =
      urlParams.get('id') || urlParams.get('productId') || urlParams.get('goods_id');
    if (idFromUrl && idFromUrl.trim()) {
      return idFromUrl.trim();
    }

    // Real-world marketplace .html URL patterns:
    // - AliExpress: /item/1005006123456789.html
    // - Temu:       /wireless-earbuds-g-601099512345678.html
    // - DHgate:     /product/title-slug/912345678.html
    const pathname = window.location.pathname;
    const aliOrDhHtmlMatch = pathname.match(/\/(?:item|product(?:\/[^/]+)?)\/([a-zA-Z0-9]+)\.html$/i);
    if (aliOrDhHtmlMatch?.[1]) {
      return aliOrDhHtmlMatch[1];
    }
    const temuHtmlMatch = pathname.match(/-g-(\d+)\.html$/i);
    if (temuHtmlMatch?.[1]) {
      return temuHtmlMatch[1];
    }
    const genericHtmlIdMatch = pathname.match(/\/(\d{5,})\.html$/i);
    if (genericHtmlIdMatch?.[1]) {
      return genericHtmlIdMatch[1];
    }

    // Try to extract bare alphanumeric final path segment
    const pathMatch = pathname.match(/[^/]+$/);
    if (pathMatch && pathMatch[0] !== 'unknown') {
      const lastSegment = pathMatch[0];
      if (/^[a-zA-Z0-9]+$/.test(lastSegment)) {
        return lastSegment;
      }
    }

    // Fallback to JSON-LD sku/productID when present
    if (structured?.sku && /^[a-zA-Z0-9_-]{1,64}$/.test(structured.sku)) {
      return structured.sku;
    }

    // Default fallback
    return 'unknown';
  }

  private extractTitle(
    structured?: ReturnType<ProductExtractor['readJsonLdProduct']>
  ): string {
    const titleSelector = this.platformDetector.getSelector('title');
    const titleElement = titleSelector ? document.querySelector(titleSelector) : null;
    const primary = DataProcessing.normalizeTitle(titleElement?.textContent || '');
    if (primary) return primary;

    if (structured?.name) {
      return DataProcessing.normalizeTitle(structured.name);
    }

    const ogTitle = document
      .querySelector('meta[property="og:title"]')
      ?.getAttribute('content');
    return DataProcessing.normalizeTitle(ogTitle || '');
  }

  private extractDescription(
    structured?: ReturnType<ProductExtractor['readJsonLdProduct']>
  ): string | undefined {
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

  private extractImages(
    structured?: ReturnType<ProductExtractor['readJsonLdProduct']>
  ): string[] {
    const images: string[] = [];
    
    // Try to find image gallery or main product image
    const selectors = [
      'img[data-role="product-image"]',
      '.product-gallery img',
      '.product-image img',
      '.gallery-image img'
    ];

    selectors.forEach(selector => {
      const elements = document.querySelectorAll<HTMLImageElement>(selector);
      elements.forEach(img => {
        const src = img.getAttribute('src');
        if (src && !src.includes('placeholder') && src.trim() !== '') {
          images.push(src);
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

    return [...new Set(images)]; // Remove duplicates
  }

  private async extractSeller(
    structured?: ReturnType<ProductExtractor['readJsonLdProduct']>
  ): Promise<{
    id: string;
    name: string;
    rating?: number;
  }> {
    const sellerSelector = this.platformDetector.getSelector('seller');
    const nameElement = sellerSelector ? document.querySelector(sellerSelector) : null;
    
    // Try to find seller rating
    const ratingSelectors = [
      '.seller-rating',
      '.store-rating',
      '.shop-rating'
    ];
    
    const ratingElement = ratingSelectors
      .map(selector => document.querySelector(selector))
      .find(element => element !== null);

    const ratingText = ratingElement?.textContent?.trim() || '';
    const rating = parseFloat(ratingText);

    return {
      id: this.extractSellerId(),
      name: nameElement?.textContent?.trim() || structured?.sellerName || 'Unknown Seller',
      rating: !isNaN(rating) && rating >= 0 && rating <= 5 ? rating : undefined
    };
  }

  private extractSellerId(): string {
    // Try to get seller ID from URL or page data
    const urlParams = new URLSearchParams(window.location.search);
    const sellerIdFromUrl = urlParams.get('seller') || urlParams.get('storeId');
    if (sellerIdFromUrl) return sellerIdFromUrl;

    // Fallback to store page URL if available
    const storeLink = document.querySelector('a[href*="store"]');
    if (storeLink) {
      const href = storeLink.getAttribute('href') || '';
      const storeIdMatch = href.match(/store\/(\d+)/);
      if (storeIdMatch) return storeIdMatch[1];
    }

    return 'unknown';
  }
}
