import { Storage } from '../../../src/common/utils/storage';
import { Product, Price, Seller, Platform } from '../../../src/common/types';

describe('Storage', () => {
  beforeEach(async () => {
    await Storage.clearAll(); // Clear storage before each test
  });

  describe('Price History Methods', () => {
    it('should save and retrieve price history', async () => {
      const productId = 'product1';
      const price: Price = { current: 10.0, currency: 'USD' }; // Updated to include 'current'
      await Storage.savePriceHistory(productId, price);
      const history = await Storage.getPriceHistory(productId);
      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject(price);
    });

    it('should return an empty array if no price history exists', async () => {
      const history = await Storage.getPriceHistory('nonexistentProduct');
      expect(history).toEqual([]);
    });

    it('should clear price history', async () => {
      const productId = 'product1';
      const price: Price = { current: 10.0, currency: 'USD' }; // Updated to include 'current'
      await Storage.savePriceHistory(productId, price);
      await Storage.clearPriceHistory();
      const history = await Storage.getPriceHistory(productId);
      expect(history).toEqual([]);
    });
  });

  describe('Product Cache Methods', () => {
    it('should cache and retrieve a product', async () => {
      const product: Product = {
        id: 'product1',
        title: 'Test Product',
        price: { current: 10.0, currency: 'USD' }, // Updated to include 'current'
        seller: { id: 'seller1', name: 'Test Seller' }, // Added seller details
        platform: Platform.TEMU,
        url: 'http://example.com/product1',
        images: ['image1.jpg'],
      };
      await Storage.cacheProduct(product);
      const cachedProduct = await Storage.getCachedProduct('product1');
      expect(cachedProduct).toMatchObject(product);
    });

    it('should limit cache to the last 100 products', async () => {
      for (let i = 0; i < 105; i++) {
        await Storage.cacheProduct({ 
          id: `product${i}`, 
          title: `Test Product ${i}`, 
          price: { current: 10.0, currency: 'USD' }, // Updated to include 'current'
          seller: { id: `seller${i}`, name: `Test Seller ${i}` }, // Added seller details
          platform: Platform.TEMU,
          url: `http://example.com/product${i}`,
          images: ['image1.jpg'],
        });
      }
      const cache = await Storage.getProductCache();
      expect(Object.keys(cache)).toHaveLength(100);
    });

    it('should return null for a nonexistent cached product', async () => {
      const cachedProduct = await Storage.getCachedProduct('nonexistentProduct');
      expect(cachedProduct).toBeNull();
    });
  });

  describe('Seller Ratings Methods', () => {
    it('should save and retrieve seller ratings', async () => {
      await Storage.saveSellerRating('seller1', 5);
      const rating = await Storage.getSellerRating('seller1');
      expect(rating).toBe(5);
    });

    it('should return null if no ratings exist for a seller', async () => {
      const rating = await Storage.getSellerRating('nonexistentSeller');
      expect(rating).toBeNull();
    });

    it('should calculate average ratings correctly', async () => {
      await Storage.saveSellerRating('seller1', 5);
      await Storage.saveSellerRating('seller1', 3);
      const rating = await Storage.getSellerRating('seller1');
      expect(rating).toBe(4); // Average of 5 and 3
    });
  });

  describe('Utility Methods', () => {
    it('should clear all storage', async () => {
      await Storage.saveSellerRating('seller1', 5);
      await Storage.clearAll();
      const rating = await Storage.getSellerRating('seller1');
      expect(rating).toBeNull();
    });

    it('caps per-product price history at 90 entries', async () => {
      for (let i = 0; i < 105; i++) {
        await Storage.savePriceHistory('capped-prod', { current: i + 1, currency: 'USD' });
      }
      const history = await Storage.getPriceHistory('capped-prod');
      expect(history).toHaveLength(90);
      expect(history[0].current).toBe(16);
      expect(history[89].current).toBe(105);
    });

    it('clearAnalysisCacheOnly preserves API key, watchlist, cart, and settings', async () => {
      await chrome.storage.local.set({
        marketsage_ai_settings: { geminiApiKey: 'keep-key' },
        scout_watchlist: [{ id: 'w1' }],
        unified_cart: [{ id: 'c1' }],
        settings: { autoAnalyze: false }
      });
      await Storage.cacheProduct({
        id: 'p1',
        title: 'Cached',
        price: { current: 5, currency: 'USD' },
        platform: Platform.TEMU
      });
      await Storage.savePriceHistory('p1', { current: 5, currency: 'USD' });

      await Storage.clearAnalysisCacheOnly();

      expect(await Storage.getCachedProduct('p1')).toBeNull();
      expect(await Storage.getPriceHistory('p1')).toEqual([]);
      const kept = await chrome.storage.local.get([
        'marketsage_ai_settings',
        'scout_watchlist',
        'unified_cart',
        'settings'
      ]);
      expect(kept.marketsage_ai_settings.geminiApiKey).toBe('keep-key');
      expect(kept.scout_watchlist).toHaveLength(1);
      expect(kept.unified_cart).toHaveLength(1);
      expect(kept.settings.autoAnalyze).toBe(false);
    });
  });
});
