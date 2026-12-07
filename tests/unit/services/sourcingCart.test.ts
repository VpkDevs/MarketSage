import {
  clearSourcingCart,
  exportCartToCsv,
  loadSourcingCart,
  normalizeCartItems,
  removeCartItem,
  summarizeSourcingCart,
  updateCartItem,
  upsertCartItem
} from '../../../src/common/services/sourcingCart';

describe('sourcingCart', () => {
  beforeEach(async () => {
    await chrome.storage.local.clear();
  });

  it('adds items, increments quantity on repeat upsert, updates, removes, and clears', async () => {
    await upsertCartItem({
      id: 'item-1',
      title: 'Stainless Tumbler',
      platform: 'aliexpress',
      unitPrice: 8.5,
      shippingCost: 3,
      targetResalePrice: 24,
      safetyScore: 82,
      url: 'https://www.aliexpress.com/item/123.html'
    });

    let items = await upsertCartItem({
      id: 'item-1',
      title: 'Stainless Tumbler',
      platform: 'aliexpress',
      unitPrice: 8.5,
      quantity: 2
    });
    expect(items).toHaveLength(1);
    expect(items[0].quantity).toBe(3);

    items = await updateCartItem('item-1', { quantity: 5, shippingCost: 6 });
    expect(items[0].quantity).toBe(5);
    expect(items[0].shippingCost).toBe(6);

    items = await removeCartItem('item-1');
    expect(items).toEqual([]);

    await upsertCartItem({ id: 'item-2', title: 'Cable', platform: 'temu', unitPrice: 2 });
    expect(await clearSourcingCart()).toEqual([]);
  });

  it('drops corrupted rows and strips unsafe URLs when normalizing storage', () => {
    const normalized = normalizeCartItems([
      null,
      { id: '', title: 'Missing ID' },
      {
        id: 'ok-1',
        title: 'Clean Item',
        platform: 'TEMU',
        unitPrice: 9.99,
        quantity: 2,
        shippingCost: -4,
        url: 'javascript:alert(1)'
      },
      { id: 'ok-1', title: 'Duplicate ID should drop', unitPrice: 1 }
    ]);

    expect(normalized).toHaveLength(1);
    expect(normalized[0].platform).toBe('temu');
    expect(normalized[0].shippingCost).toBe(0);
    expect(normalized[0].url).toBeUndefined();
  });

  it('summarizes totals grouped by marketplace and exports formula-safe CSV', async () => {
    await upsertCartItem({
      id: 'a1',
      title: '=DANGEROUS_FORMULA()',
      platform: 'aliexpress',
      unitPrice: 10,
      quantity: 2,
      shippingCost: 5,
      targetResalePrice: 25
    });
    await upsertCartItem({
      id: 't1',
      title: 'Ceramic Mug',
      platform: 'temu',
      unitPrice: 4,
      quantity: 3,
      shippingCost: 0
    });

    const items = await loadSourcingCart();
    const totals = summarizeSourcingCart(items);

    expect(totals.distinctItems).toBe(2);
    expect(totals.totalUnits).toBe(5);
    expect(totals.merchandiseSubtotal).toBe(32);
    expect(totals.shippingSubtotal).toBe(5);
    expect(totals.landedTotal).toBe(37);
    expect(totals.itemsWithResaleTarget).toBe(1);
    expect(totals.estimatedGrossSpread).toBe(25); // 50 - 25
    expect(totals.byPlatform.map(p => p.platform)).toEqual(['aliexpress', 'temu']);

    const csv = exportCartToCsv(items);
    expect(csv).toContain("'=DANGEROUS_FORMULA()");
    expect(csv).toContain('Ceramic Mug');
  });
});
