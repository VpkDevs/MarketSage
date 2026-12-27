import { ProductExtractor } from '../../../src/content/services/productExtractor';
import { Platform, Product } from '../../../src/common/types';

describe('ProductExtractor', () => {
  let extractor: ProductExtractor;
  let mockHtml: string;

  beforeEach(() => {
    // Mock window.location
    delete (window as any).location;
    window.location = new URL('https://www.temu.com/product-123') as any;

    // Setup mock HTML
    mockHtml = `
      <div>
        <meta property="product:id" content="123456" />
        <h1 class="product-title">Test Product</h1>
        <div class="product-price">$29.99</div>
        <div class="original-price">$39.99</div>
        <div class="product-description">Product description text</div>
        <div class="seller-name">Test Seller</div>
        <div class="seller-rating">4.5</div>
        <div class="product-gallery">
          <img src="image1.jpg" alt="Product Image 1" />
          <img src="image2.jpg" alt="Product Image 2" />
        </div>
        <a href="/store/12345">Visit Store</a>
      </div>
    `;

    document.body.innerHTML = mockHtml;
    extractor = new ProductExtractor();
  });

  describe('extract', () => {
    it('should extract complete product information', async () => {
      const product = await extractor.extract();

      expect(product).toBeDefined();
      expect(product.id).toBe('123456');
      expect(product.title).toBeTruthy();
      expect(product.price).toBeDefined();
      expect(product.price.current).toBeGreaterThan(0);
      expect(product.images.length).toBeGreaterThan(0);
      expect(product.seller).toBeDefined();
      expect(product.platform).toBe(Platform.TEMU);
      expect(product.url).toBe('https://www.temu.com/product-123');
    });

    it('should handle missing product information gracefully', async () => {
      document.body.innerHTML = '<div></div>';
      const product = await extractor.extract();

      expect(product).toBeDefined();
      expect(product.id).toBe('unknown');
      expect(product.title).toBe('');
      expect(product.price.current).toBe(0);
      expect(product.images).toEqual([]);
      expect(product.seller.name).toBe('Unknown Seller');
    });

    it('should throw error for unsupported platforms', async () => {
      window.location = new URL('https://www.unsupported.com/product') as any;
      extractor = new ProductExtractor();

      await expect(extractor.extract()).rejects.toThrow('Unsupported platform');
    });
  });

  describe('extractProductId', () => {
    it('should extract ID from meta tag', async () => {
      const product = await extractor.extract();
      expect(product.id).toBe('123456');
    });

    it('should extract ID from URL parameters', async () => {
      document.body.innerHTML = '<div></div>'; // Remove meta tag
      window.location = new URL('https://www.temu.com/product?id=789') as any;
      const product = await extractor.extract();
      expect(product.id).toBe('789');
    });

    it('should extract ID from pathname', async () => {
      document.body.innerHTML = '<div></div>'; // Remove meta tag
      window.location = new URL('https://www.temu.com/product/abc123') as any;
      const product = await extractor.extract();
      expect(product.id).toBe('abc123');
    });

    it('should extract real-world .html product IDs for AliExpress, Temu, and DHgate', async () => {
      document.body.innerHTML = '<div></div>';

      window.location = new URL('https://www.aliexpress.com/item/1005006123456789.html') as any;
      extractor = new ProductExtractor();
      expect((await extractor.extract()).id).toBe('1005006123456789');

      window.location = new URL('https://www.temu.com/wireless-earbuds-g-601099512345678.html') as any;
      extractor = new ProductExtractor();
      expect((await extractor.extract()).id).toBe('601099512345678');

      window.location = new URL('https://www.dhgate.com/product/travel-mug/912345678.html') as any;
      extractor = new ProductExtractor();
      expect((await extractor.extract()).id).toBe('912345678');
    });

    it('falls back to schema.org/Product JSON-LD when CSS selectors are absent', async () => {
      window.location = new URL('https://www.aliexpress.com/item/777888999.html') as any;
      document.body.innerHTML = `
        <script type="application/ld+json">
          {
            "@type": "Product",
            "sku": "SKU-777",
            "name": "JSON-LD Insulated Flask",
            "description": "Double-wall insulated bottle made from stainless steel for daily use.",
            "image": ["https://cdn.example.com/flask.jpg"],
            "offers": { "price": "19.50", "priceCurrency": "USD", "seller": { "name": "Flask Factory" } },
            "aggregateRating": { "ratingValue": "4.7", "reviewCount": 412 }
          }
        </script>
      `;
      extractor = new ProductExtractor();
      const product = await extractor.extract();
      expect(product.id).toBe('777888999');
      expect(product.title).toBe('JSON-LD Insulated Flask');
      expect(product.price.current).toBe(19.5);
      expect(product.seller.name).toBe('Flask Factory');
      expect(product.images).toEqual(['https://cdn.example.com/flask.jpg']);
      expect(product.rating).toBe(4.7);
      expect(product.reviewCount).toBe(412);
    });
  });

  describe('extractSeller', () => {
    it('should extract seller information', async () => {
      const product = await extractor.extract();
      
      expect(product.seller).toBeDefined();
      expect(product.seller.name).toBe('Test Seller');
      expect(product.seller.rating).toBe(4.5);
    });

    it('should extract seller ID from store link', async () => {
      const product = await extractor.extract();
      expect(product.seller.id).toBe('12345');
    });
  });

  describe('extractImages', () => {
    it('should extract unique image URLs', async () => {
      const product = await extractor.extract();
      
      expect(product.images).toHaveLength(2);
      expect(product.images).toContain('image1.jpg');
      expect(product.images).toContain('image2.jpg');
    });

    it('should filter out placeholder images', async () => {
      document.body.innerHTML = `
        <div class="product-gallery">
          <img src="image1.jpg" />
          <img src="placeholder.jpg" />
          <img src="" />
        </div>
      `;

      const product = await extractor.extract();
      expect(product.images).toHaveLength(1);
      expect(product.images[0]).toBe('image1.jpg');
    });
  });

  describe('v1.3 enriched signal extraction', () => {
    it('extracts shipping cost, visible reviews, variant price range, feedback %, and countdown', async () => {
      window.location = new URL('https://www.aliexpress.com/item/100500999888.html') as any;
      document.body.innerHTML = `
        <h1 class="product-title-text">Insulated Travel Mug 40oz</h1>
        <span class="product-price-value">$6.50</span>
        <div class="product-shipping-info">+ $12.99 shipping to US</div>
        <div class="shop-name">Nordic Cup Store</div>
        <div class="positive-feedback">94.5% Positive feedback</div>
        <div class="orders-count">1.2k+ sold</div>
        <div class="countdown-timer">00:12:45</div>
        <span data-sku-price="2.50">Lid only</span>
        <span data-sku-price="24.99">Full 40oz Mug</span>
        <div class="review-item" data-rating="5" data-date="2026-12-01" data-verified="true">
          <p class="review-text">Solid stainless build and keeps drinks cold all day.</p>
        </div>
      `;
      extractor = new ProductExtractor();
      const product = await extractor.extract();

      expect(product.shippingCost).toBe(12.99);
      expect(product.seller.positiveFeedbackPercent).toBe(94.5);
      expect(product.orderCount).toBe(1200);
      expect(product.pageSignals?.hasCountdownTimer).toBe(true);
      expect(product.variantPrices).toEqual([2.5, 24.99]);
      expect(product.extractedReviews).toHaveLength(1);
      expect(product.extractedReviews![0].verified).toBe(true);
    });

    it('re-detects platform on SPA URL change including US AliExpress (.us)', async () => {
      // Reuse existing extractor constructed on Temu without reinstantiating
      window.location = new URL('https://www.aliexpress.us/item/100500555444.html') as any;
      document.body.innerHTML = `
        <h1 class="product-title-text">Mechanical Keyboard Switch Tester</h1>
        <span class="product-price-value">$14.99</span>
        <div class="shop-name">KeyLab Official</div>
      `;

      const product = await extractor.extract();
      expect(product.platform).toBe(Platform.ALIEXPRESS);
      expect(product.id).toBe('100500555444');
      expect(product.price.current).toBe(14.99);
    });
  });
});
