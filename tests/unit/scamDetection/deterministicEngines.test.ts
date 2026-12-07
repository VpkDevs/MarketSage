import { AnomalyDetectionEngine } from '../../../src/common/models/scamDetection/anomalyDetection';
import { ImageAnalysisEngine } from '../../../src/common/models/scamDetection/imageAnalysis';
import { SellerAnalysisEngine } from '../../../src/common/models/scamDetection/sellerAnalysis';
import { ReviewAnalyzer } from '../../../src/common/models/scamDetection/reviewAnalyzer';
import { CrossPlatformVerifier } from '../../../src/common/models/scamDetection/crossPlatformVerifier';
import { ListingTextAnalyzer } from '../../../src/common/models/scamDetection/listingTextAnalyzer';
import { SecurityAnalyzer } from '../../../src/background/services/protect/securityAnalyzer';
import { Storage } from '../../../src/common/utils/storage';
import { Platform, Product } from '../../../src/common/types';

describe('Deterministic 7-Engine Scam Detection Suite (zero Math.random)', () => {
  beforeEach(async () => {
    await chrome.storage.local.clear();
  });

  describe('AnomalyDetectionEngine', () => {
    const engine = new AnomalyDetectionEngine();

    it('detects fake strikethrough anchor inflation, shipping bait, and variant traps', async () => {
      const product: Product = {
        id: 'bait-1',
        title: 'Wireless Noise Cancelling Headphones',
        price: { current: 2.99, original: 99.99, currency: 'USD' },
        shippingCost: 18.5,
        variantPrices: [2.99, 5.49, 59.99],
        platform: Platform.ALIEXPRESS
      };

      const res = await engine.detectAnomalies(product);
      expect(res.score).toBeGreaterThanOrEqual(0.75);
      const types = res.anomalies.map(a => a.type);
      expect(types).toContain('DISCOUNT_ANOMALY');
      expect(types).toContain('HIDDEN_SHIPPING');
      expect(types).toContain('VARIANT_PRICE_TRAP');
    });

    it('flags inflated "was" price against recorded local price history', async () => {
      await Storage.savePriceHistory('hist-1', { current: 14, currency: 'USD' });
      await Storage.savePriceHistory('hist-1', { current: 15, currency: 'USD' });

      const res = await engine.detectAnomalies({
        id: 'hist-1',
        title: 'Ceramic Pour-Over Dripper',
        price: { current: 14.5, original: 49.99, currency: 'USD' },
        platform: Platform.TEMU
      });
      expect(res.anomalies.some(a => a.type === 'FAKE_ORIGINAL_PRICE')).toBe(true);
    });
  });

  describe('ImageAnalysisEngine', () => {
    const engine = new ImageAnalysisEngine();

    it('detects duplicate padded CDN photos, tiny thumbnails, and watermarked stock hosts', async () => {
      const dupes = [
        'https://cdn.example.com/item/photo1_220x220.jpg',
        'https://cdn.example.com/item/photo1_640x640.jpg',
        'https://cdn.example.com/item/photo1_800x800.jpg'
      ];
      const dupeRes = await engine.analyzeProductImages(dupes, 'Ceramic Mug');
      expect(dupeRes.issues.some(i => i.type === 'DUPLICATE_IMAGES')).toBe(true);

      const wmRes = await engine.analyzeProductImages(
        ['https://image.shutterstock.com/sample_100x100.jpg', 'https://cdn.example.com/b_100x100.jpg'],
        'Travel Backpack'
      );
      expect(wmRes.issues.some(i => i.type === 'STOCK_WATERMARK')).toBe(true);
      expect(wmRes.issues.some(i => i.type === 'LOW_IMAGE_QUALITY')).toBe(true);
    });

    it('returns identical scores across repeated runs for clean multi-angle images', async () => {
      const imgs = [
        'https://cdn.example.com/p/front.jpg',
        'https://cdn.example.com/p/side.jpg',
        'https://cdn.example.com/p/detail.jpg'
      ];
      const r1 = await engine.analyzeProductImages(imgs, 'Plain Steel Bottle');
      const r2 = await engine.analyzeProductImages(imgs, 'Plain Steel Bottle');
      expect(r1).toEqual(r2);
      expect(r1.score).toBe(0);
    });
  });

  describe('SellerAnalysisEngine (with Trusted/Blocked supplier flags)', () => {
    const engine = new SellerAnalysisEngine();

    it('flags throwaway numeric store names, low feedback %, and new high-catalog stores', async () => {
      const res = await engine.analyzeSeller('s-99', {
        id: 's-99',
        name: 'Shop1103847291 Store',
        rating: 3.2,
        positiveFeedbackPercent: 82.4,
        accountAgeDays: 12,
        listingCount: 120
      });
      expect(res.score).toBeGreaterThanOrEqual(0.82);
      expect(res.reasons.some(r => r.includes('auto-generated'))).toBe(true);
      expect(res.reasons.some(r => r.includes('positive feedback'))).toBe(true);
      expect(res.reasons.some(r => r.includes('New store'))).toBe(true);
    });

    it('honors user Blocked and Trusted seller flags deterministically', async () => {
      await Storage.setSellerFlag({
        sellerId: 'bad-vendor',
        sellerName: 'Bad Vendor Co',
        platform: 'dhgate',
        status: 'blocked',
        note: 'Never shipped replacement'
      });
      const blocked = await engine.analyzeSeller('bad-vendor');
      expect(blocked.trustFlag).toBe('blocked');
      expect(blocked.score).toBeGreaterThanOrEqual(0.95);
      expect(blocked.reasons[0]).toContain('Blocked seller');

      await Storage.setSellerFlag({
        sellerId: 'good-vendor',
        sellerName: 'Trusted Factory',
        platform: 'aliexpress',
        status: 'trusted'
      });
      const trusted = await engine.analyzeSeller('good-vendor');
      expect(trusted.trustFlag).toBe('trusted');
      expect(trusted.score).toBeLessThanOrEqual(0.1);
    });
  });

  describe('ReviewAnalyzer', () => {
    const engine = new ReviewAnalyzer();

    it('reports assessed: false when no reviews or review count exist (never fabricates warnings)', async () => {
      const res = await engine.analyzeReviews('prod-no-reviews');
      expect(res.assessed).toBe(false);
      expect(res.issues).toEqual([]);
      expect(res.score).toBe(0);
    });

    it('detects copy-pasted text, same-day review bursts, and 5-star defect contradictions', async () => {
      const res = await engine.analyzeReviews('prod-sus', [
        { text: 'Amazing product works perfectly fast delivery highly recommend', rating: 5, dateText: '2026-12-01' },
        { text: 'Amazing product works perfectly fast delivery highly recommend', rating: 5, dateText: '2026-12-01' },
        { text: 'Amazing product works perfectly fast delivery highly recommend', rating: 5, dateText: '2026-12-01' },
        { text: 'Arrived completely broken and never worked total scam refund', rating: 5, dateText: '2026-12-01' }
      ]);
      expect(res.assessed).toBe(true);
      expect(res.score).toBeGreaterThanOrEqual(0.75);
      expect(res.issues.some(i => i.includes('identical'))).toBe(true);
      expect(res.issues.some(i => i.includes('same date'))).toBe(true);
    });
  });

  describe('CrossPlatformVerifier', () => {
    const engine = new CrossPlatformVerifier();

    it('flags luxury counterfeit pricing & replica language while skipping honest accessories', async () => {
      const fakeWatch = await engine.verify({
        id: 'w1',
        title: 'Rolex Submariner Watch 1:1 Super Clone',
        price: { current: 45, currency: 'USD' },
        platform: Platform.DHGATE
      });
      expect(fakeWatch.score).toBeGreaterThanOrEqual(0.85);
      expect(fakeWatch.issues.some(i => /replica|counterfeit/i.test(i))).toBe(true);

      const phoneCase = await engine.verify({
        id: 'c1',
        title: 'Silicone Shockproof Case for iPhone 16 Pro',
        price: { current: 4.99, currency: 'USD' },
        platform: Platform.TEMU
      });
      expect(phoneCase.issues).toEqual([]);
      expect(phoneCase.score).toBe(0);
    });

    it('surfaces cheaper locally cached listings from other marketplaces', async () => {
      await Storage.cacheProduct({
        id: 'temu-cheaper',
        title: 'Insulated 40oz Stainless Steel Travel Tumbler',
        price: { current: 8.2, currency: 'USD' },
        platform: Platform.TEMU,
        url: 'https://www.temu.com/tumbler.html'
      });

      const res = await engine.verify({
        id: 'ali-pricier',
        title: 'Insulated 40oz Stainless Steel Travel Tumbler Lid',
        price: { current: 18.5, currency: 'USD' },
        platform: Platform.ALIEXPRESS
      });
      expect(res.matches).toHaveLength(1);
      expect(res.matches[0].platform).toBe('temu');
      expect(res.matches[0].price).toBe(8.2);
      expect(res.issues.some(i => i.includes('cheaper on temu'))).toBe(true);
    });
  });

  describe('ListingTextAnalyzer & end-to-end SecurityAnalyzer repeatability', () => {
    const textEngine = new ListingTextAnalyzer();

    it('catches WhatsApp off-platform payment lures and fake 16TB drives / 18650 cells / gold', () => {
      const usb: Product = {
        id: 'usb-scam',
        title: '16TB USB 3.0 Flash Drive Memory Stick',
        description: 'Contact us on WhatsApp before order for PayPal Friends & Family discount!',
        price: { current: 11.99, currency: 'USD' },
        platform: Platform.ALIEXPRESS
      };
      const descRes = textEngine.analyzeDescription(usb);
      const specRes = textEngine.analyzeSpecifications(usb);
      expect(descRes.score).toBeGreaterThanOrEqual(0.9);
      expect(specRes.score).toBeGreaterThanOrEqual(0.9);
      expect(specRes.findings[0]).toContain('16TB');

      const cellRes = textEngine.analyzeSpecifications({
        id: 'cell-1',
        title: '9900mAh 18650 Rechargeable Li-ion Battery',
        price: { current: 4.5, currency: 'USD' },
        platform: Platform.TEMU
      });
      expect(cellRes.score).toBeGreaterThanOrEqual(0.85);

      const goldRes = textEngine.analyzeSpecifications({
        id: 'gold-1',
        title: 'Solid 24K Gold Cuban Link Chain Necklace',
        price: { current: 12.0, currency: 'USD' },
        platform: Platform.DHGATE
      });
      expect(goldRes.score).toBeGreaterThanOrEqual(0.85);
    });

    it('applies hard safety-score ceiling to critical scams and produces identical scores every run', async () => {
      const analyzer = new SecurityAnalyzer();
      const scamProduct: Product = {
        id: 'scam-e2e',
        title: '16TB High Speed USB 3.0 Flash Drive!!!',
        description: 'Pay via WhatsApp or Telegram for 50% off! Do not leave photo review.',
        price: { current: 11.99, original: 149.99, currency: 'USD' },
        shippingCost: 9.5,
        images: ['https://cdn.example.com/only-one.jpg'],
        platform: Platform.ALIEXPRESS,
        seller: { id: 'pop-1', name: 'Shop1103847291 Store' }
      };

      const run1 = await analyzer.analyzeProduct(scamProduct);
      const run2 = await analyzer.analyzeProduct(scamProduct);
      expect(run1).toEqual(run2);
      expect(run1.riskScore).toBeLessThanOrEqual(25);
      expect(run1.breakdown?.verdict).toBe('high_risk');
      expect(run1.trueDeliveredPrice).toBe(21.49);
      expect(run1.evidenceCoverage?.assessed).toBeGreaterThanOrEqual(4);
    });
  });
});
