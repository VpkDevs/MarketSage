import {
  handleTabUpdate,
  handleUpdate,
  isSupportedMarketplaceUrl
} from '../../../src/background/background';
import { AI_SETTINGS_KEY } from '../../../src/background/services/protect/scamExplainer';

describe('background — URL filtering & tab update handling', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await chrome.storage.local.clear();
  });

  describe('isSupportedMarketplaceUrl', () => {
    it('accepts supported Temu, AliExpress, and DHgate HTTP/HTTPS URLs', () => {
      expect(isSupportedMarketplaceUrl('https://www.temu.com/goods.html?id=1')).toBe(true);
      expect(isSupportedMarketplaceUrl('https://temu.com/item')).toBe(true);
      expect(isSupportedMarketplaceUrl('https://www.aliexpress.com/item/123.html')).toBe(true);
      expect(isSupportedMarketplaceUrl('https://www.aliexpress.us/item/123.html')).toBe(true);
      expect(isSupportedMarketplaceUrl('https://m.dhgate.com/product/abc')).toBe(true);
    });

    it('rejects non-marketplace, spoofed, and browser-internal URLs', () => {
      expect(isSupportedMarketplaceUrl('https://google.com')).toBe(false);
      expect(isSupportedMarketplaceUrl('https://eviltemu.com/item')).toBe(false);
      expect(isSupportedMarketplaceUrl('https://temu.com.attacker.org/item')).toBe(false);
      expect(isSupportedMarketplaceUrl('chrome://extensions/')).toBe(false);
      expect(isSupportedMarketplaceUrl('javascript:alert(1)')).toBe(false);
      expect(isSupportedMarketplaceUrl('not a url')).toBe(false);
    });
  });

  describe('handleTabUpdate', () => {
    it('ignores non-marketplace URLs without messaging the tab or setting ERR badge', async () => {
      await chrome.storage.local.set({
        settings: {
          autoAnalyze: true,
          notificationsEnabled: true,
          priceAlerts: true,
          securityAlerts: true
        }
      });

      await handleTabUpdate(1, 'https://example.com/article');

      expect(chrome.tabs.sendMessage).not.toHaveBeenCalled();
      expect(chrome.action.setBadgeText).not.toHaveBeenCalled();
    });

    it('reads nested settings.autoAnalyze and updates badge on supported marketplace pages', async () => {
      await chrome.storage.local.set({
        settings: {
          autoAnalyze: true,
          notificationsEnabled: false,
          priceAlerts: true,
          securityAlerts: true
        }
      });

      (chrome.tabs.sendMessage as jest.Mock)
        .mockResolvedValueOnce({ isSupported: true, platform: 'temu' })
        .mockResolvedValueOnce({
          success: true,
          data: {
            security: {
              riskScore: 35,
              sellerTrust: 40,
              warnings: ['Price is suspiciously low compared to history']
            }
          }
        });

      await handleTabUpdate(42, 'https://www.temu.com/product-123');

      expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(42, { type: 'CHECK_PLATFORM' });
      expect(chrome.tabs.sendMessage).toHaveBeenCalledWith(42, { type: 'ANALYZE_CURRENT_PAGE' });
      expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ tabId: 42, text: '!' });
      expect(chrome.action.setBadgeBackgroundColor).toHaveBeenLastCalledWith({
        tabId: 42,
        color: '#C92A2A'
      });
    });

    it('suppresses desktop notifications when settings.securityAlerts is false', async () => {
      const createNotification = jest.fn();
      (chrome as any).notifications = { create: createNotification };

      await chrome.storage.local.set({
        settings: {
          autoAnalyze: true,
          notificationsEnabled: true,
          priceAlerts: true,
          securityAlerts: false
        }
      });

      (chrome.tabs.sendMessage as jest.Mock)
        .mockResolvedValueOnce({ isSupported: true, platform: 'temu' })
        .mockResolvedValueOnce({
          success: true,
          data: {
            security: {
              riskScore: 30,
              sellerTrust: 30,
              warnings: ['Suspicious price']
            }
          }
        });

      await handleTabUpdate(9, 'https://www.temu.com/product-9');
      expect(createNotification).not.toHaveBeenCalled();
    });

    it('preserves user API key, watchlist, cart, and settings across extension updates', async () => {
      await chrome.storage.local.set({
        [AI_SETTINGS_KEY]: { geminiApiKey: 'keep-me-on-update' },
        settings: {
          autoAnalyze: false,
          notificationsEnabled: false,
          priceAlerts: true,
          securityAlerts: false
        },
        scout_watchlist: [{ id: 'w1', title: 'Saved Item', price: 10 }],
        unified_cart: [{ id: 'c1', title: 'Cart Item', unitPrice: 5, quantity: 2 }],
        product_cache: { stale: { id: 'stale', title: 'Old' } },
        price_history_stale: [{ current: 10, timestamp: '2026-01-01T00:00:00.000Z' }]
      });

      await handleUpdate('1.1.0');

      const after = await chrome.storage.local.get(null);
      expect(after[AI_SETTINGS_KEY].geminiApiKey).toBe('keep-me-on-update');
      expect(after.settings.autoAnalyze).toBe(false);
      expect(after.scout_watchlist).toHaveLength(1);
      expect(after.unified_cart).toHaveLength(1);
      expect(after.product_cache).toBeUndefined();
      expect(after.price_history_stale).toBeUndefined();
    });

    it('skips analysis when settings.autoAnalyze is explicitly false', async () => {
      await chrome.storage.local.set({
        settings: {
          autoAnalyze: false,
          notificationsEnabled: true,
          priceAlerts: true,
          securityAlerts: true
        }
      });

      await handleTabUpdate(7, 'https://www.aliexpress.com/item/123.html');

      expect(chrome.tabs.sendMessage).not.toHaveBeenCalled();
    });

    it('resets tab badge from "..." back to "ON" on non-product marketplace pages (search/cart)', async () => {
      await chrome.storage.local.set({
        settings: {
          autoAnalyze: true,
          notificationsEnabled: true,
          priceAlerts: true,
          securityAlerts: true
        }
      });

      (chrome.tabs.sendMessage as jest.Mock)
        .mockResolvedValueOnce({ isSupported: true, platform: 'temu' })
        .mockResolvedValueOnce({
          success: true,
          data: { isProductPage: false, gimmicksHiddenCount: 2 }
        });

      await handleTabUpdate(55, 'https://www.temu.com/search_result.html?search_key=mug');

      expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ tabId: 55, text: 'ON' });
      expect(chrome.action.setBadgeBackgroundColor).toHaveBeenLastCalledWith({
        tabId: 55,
        color: '#4CAF50'
      });
    });

    it('does not flash ERR badge when content script is not attached yet', async () => {
      await chrome.storage.local.set({
        settings: {
          autoAnalyze: true,
          notificationsEnabled: false,
          priceAlerts: true,
          securityAlerts: true
        }
      });

      (chrome.tabs.sendMessage as jest.Mock).mockRejectedValueOnce(
        new Error('Could not establish connection. Receiving end does not exist.')
      );

      await handleTabUpdate(61, 'https://www.aliexpress.us/item/123.html');

      expect(chrome.action.setBadgeText).not.toHaveBeenCalledWith({
        tabId: 61,
        text: 'ERR'
      });
    });
  });
});
