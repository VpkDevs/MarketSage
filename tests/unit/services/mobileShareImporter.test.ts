import {
  buildMobileStarterCatalog,
  detectPlatformFromUrl,
  extractWebShareQueryText,
  parseBatchSharedLinks,
  parseSharedListingInput
} from '../../../src/common/services/mobileShareImporter';
import { kvClear, kvGet, kvRemove, kvSet } from '../../../src/common/utils/localKVStore';
import { Platform } from '../../../src/common/types';

describe('mobileShareImporter & localKVStore', () => {
  it('detects supported marketplace domains strictly without false positives', () => {
    expect(detectPlatformFromUrl('https://www.temu.com/tumbler.html')).toBe(Platform.TEMU);
    expect(detectPlatformFromUrl('https://a.aliexpress.com/_ms12345')).toBe(Platform.ALIEXPRESS);
    expect(detectPlatformFromUrl('https://m.dhgate.com/product/abc/123.html')).toBe(Platform.DHGATE);
    expect(detectPlatformFromUrl('https://eviltemu.com/phishing')).toBeNull();
    expect(detectPlatformFromUrl('javascript:alert(1)')).toBeNull();
  });

  it('parses noisy Temu share text and evaluates clean vs scam listings accurately', async () => {
    const clean = await parseSharedListingInput(
      'Check out this 40oz Insulated Stainless Tumbler! Only $8.40 + $2.10 shipping on Temu https://www.temu.com/40oz-tumbler-g-123.html'
    );
    expect(clean).not.toBeNull();
    expect(clean!.catalogItem.platform).toBe(Platform.TEMU);
    expect(clean!.catalogItem.price).toBe(8.4);
    expect(clean!.catalogItem.shippingCost).toBe(2.1);
    expect(clean!.evaluated.deliveredPrice).toBe(10.5);
    expect(clean!.evaluated.isObviousScam).toBe(false);

    const scam = await parseSharedListingInput(
      '16TB High Speed USB 3.0 Flash Drive Message WhatsApp for 90% Off! $11.99 https://www.aliexpress.com/item/999.html'
    );
    expect(scam).not.toBeNull();
    expect(scam!.catalogItem.platform).toBe(Platform.ALIEXPRESS);
    expect(scam!.evaluated.isObviousScam).toBe(true);
    expect(scam!.evaluated.safetyScore).toBeLessThan(50);
  });

  it('rejects unsafe javascript/data URLs while parsing multi-line batch pastes', async () => {
    const batch = await parseBatchSharedLinks(
      [
        '40oz Travel Mug $9.00 https://www.temu.com/40oz-mug.html',
        'Sketchy Link javascript:alert(1)',
        'Wireless Mic Pair $13.50 https://www.aliexpress.com/item/mic.html'
      ].join('\n')
    );
    expect(batch).toHaveLength(3);
    expect(batch[0].catalogItem.url).toBe('https://www.temu.com/40oz-mug.html');
    expect(batch[1].catalogItem.url).toBeUndefined();
    expect(batch[2].catalogItem.platform).toBe(Platform.ALIEXPRESS);
  });

  it('extracts Android Web Share Target parameters cleanly', () => {
    expect(
      extractWebShareQueryText(
        '?share_title=Nice+Tumbler&share_text=Only+%248.40&share_url=https%3A%2F%2Fwww.temu.com%2Fp.html'
      )
    ).toBe('Nice Tumbler Only $8.40 https://www.temu.com/p.html');
    expect(extractWebShareQueryText('')).toBeNull();
  });

  it('includes comparison clusters, scam, and gimmick tiles in starter catalog', () => {
    const starter = buildMobileStarterCatalog();
    expect(starter.length).toBeGreaterThanOrEqual(7);
    expect(starter.some(i => i.isGimmickPromo)).toBe(true);
    expect(starter.some(i => i.title.includes('16TB'))).toBe(true);
  });

  it('falls back cleanly to window.localStorage when chrome.storage is absent', async () => {
    const originalChrome = (globalThis as any).chrome;
    try {
      (globalThis as any).chrome = undefined;
      await kvClear();
      await kvSet({ unified_cart: [{ id: 'mob-1', title: 'Test Item' }] });
      const loaded = await kvGet('unified_cart');
      expect(loaded.unified_cart).toEqual([{ id: 'mob-1', title: 'Test Item' }]);
      await kvRemove('unified_cart');
      const afterRemove = await kvGet('unified_cart');
      expect(afterRemove.unified_cart).toBeUndefined();
    } finally {
      (globalThis as any).chrome = originalChrome;
    }
  });
});
