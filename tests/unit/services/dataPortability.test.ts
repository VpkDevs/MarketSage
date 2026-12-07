import {
  BACKUP_SCHEMA_VERSION,
  buildRedactedDiagnostics,
  exportLocalBackup,
  importLocalBackup,
  MAX_BACKUP_BYTES
} from '../../../src/common/services/dataPortability';
import { AI_SETTINGS_KEY } from '../../../src/background/services/protect/scamExplainer';
import { Storage } from '../../../src/common/utils/storage';
import { Platform } from '../../../src/common/types';

describe('dataPortability — backup, restore & diagnostics', () => {
  beforeEach(async () => {
    await chrome.storage.local.clear();
  });

  it('exports local data while strictly excluding the Gemini API key', async () => {
    await chrome.storage.local.set({
      [AI_SETTINGS_KEY]: { geminiApiKey: 'AIzaSecretShouldNeverExport', geminiModel: 'gemini-2.5-flash' },
      settings: { autoAnalyze: false, notificationsEnabled: true, priceAlerts: true, securityAlerts: false },
      scout_watchlist: [{ id: 'w1', title: 'Lamp', platform: 'temu', price: 12, priceWhenAdded: 12 }],
      unified_cart: [{ id: 'c1', title: 'Mug', platform: 'dhgate', unitPrice: 5, quantity: 2, shippingCost: 1 }]
    });
    await Storage.cacheProduct({
      id: 'p1',
      title: 'Lamp',
      price: { current: 12, currency: 'USD' },
      platform: Platform.TEMU,
      url: 'https://www.temu.com/lamp'
    });
    await Storage.savePriceHistory('p1', { current: 12, currency: 'USD' });

    const backup = await exportLocalBackup();
    const serialized = JSON.stringify(backup);

    expect(backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(serialized).not.toContain('AIzaSecretShouldNeverExport');
    expect(backup.data.watchlist).toHaveLength(1);
    expect(backup.data.sourcingCart).toHaveLength(1);
    expect(backup.data.priceHistory.p1).toHaveLength(1);
  });

  it('restores valid backups, strips prototype-pollution & unsafe URLs, and never overwrites API key', async () => {
    await chrome.storage.local.set({
      [AI_SETTINGS_KEY]: { geminiApiKey: 'keep-my-existing-key' }
    });

    const payload = JSON.stringify({
      schemaVersion: BACKUP_SCHEMA_VERSION,
      data: {
        settings: { autoAnalyze: false, injected: true },
        productCache: {
          p9: {
            id: 'p9',
            title: 'Keyboard',
            price: { current: 35, currency: 'USD' },
            platform: 'aliexpress',
            url: 'javascript:alert(1)'
          }
        },
        watchlist: [
          { id: 'w9', title: 'Mouse', price: 9, url: 'javascript:bad()' }
        ],
        sourcingCart: [
          { id: 'c9', title: 'Stand', platform: 'temu', unitPrice: 6, quantity: 3, shippingCost: 2 }
        ]
      }
    }).replace('"productCache":{', '"__proto__":{"polluted":true},"productCache":{');

    const summary = await importLocalBackup(payload);
    expect(summary.productsRestored).toBe(1);
    expect(summary.watchlistRestored).toBe(1);
    expect(summary.cartItemsRestored).toBe(1);
    expect(summary.settingsRestored).toBe(true);
    expect(({} as any).polluted).toBeUndefined();

    const stored = await chrome.storage.local.get([
      AI_SETTINGS_KEY,
      'product_cache',
      'scout_watchlist',
      'settings'
    ]);
    expect(stored[AI_SETTINGS_KEY].geminiApiKey).toBe('keep-my-existing-key');
    expect(stored.product_cache.p9.url).toBeUndefined();
    expect(stored.scout_watchlist[0].url).toBeUndefined();
    expect(stored.settings.injected).toBeUndefined();
  });

  it('rejects empty, oversized, malformed, and wrong-version backups', async () => {
    await expect(importLocalBackup('')).rejects.toThrow(/empty/i);
    await expect(importLocalBackup('{bad json')).rejects.toThrow(/valid JSON/i);
    await expect(importLocalBackup(JSON.stringify({ schemaVersion: 99, data: {} }))).rejects.toThrow(/Unsupported/i);
    await expect(importLocalBackup('x'.repeat(MAX_BACKUP_BYTES + 10))).rejects.toThrow(/5 MB/i);
  });

  it('builds redacted diagnostics with zero secret values or URLs', async () => {
    await chrome.storage.local.set({
      [AI_SETTINGS_KEY]: { geminiApiKey: 'super-secret-gemini-key', geminiModel: 'gemini-2.5-flash' }
    });
    const diag = await buildRedactedDiagnostics();
    const json = JSON.stringify(diag);
    expect(diag.hasByokGeminiKey).toBe(true);
    expect(diag.geminiModel).toBe('gemini-2.5-flash');
    expect(json).not.toContain('super-secret-gemini-key');
  });
});
