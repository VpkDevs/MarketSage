import {
  clearSourcingCart,
  exportCartToCsv,
  groupCartForCheckout,
  loadSourcingCart,
  normalizeCartItems,
  removeCartItem,
  summarizeSourcingCart,
  syncPlatformCartItems,
  updateCartItem,
  upsertCartItem
} from '../../../src/common/services/sourcingCart';
import { Platform } from '../../../src/common/types';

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

  it('syncs real store cart items (pseudo-symlink) while preserving resale targets and other stores', async () => {
    await upsertCartItem({
      id: 'ali-1',
      title: 'Mechanical Keyboard Switches',
      platform: 'aliexpress',
      unitPrice: 15,
      quantity: 1,
      targetResalePrice: 32,
      safetyScore: 88,
      inRealCart: true
    });
    await upsertCartItem({
      id: 'temu-1',
      title: 'Desk Mat XL',
      platform: 'temu',
      unitPrice: 7,
      quantity: 2,
      inRealCart: false
    });

    const synced = await syncPlatformCartItems('aliexpress', [
      {
        id: 'ali-1',
        title: 'Mechanical Keyboard Switches',
        platform: Platform.ALIEXPRESS,
        unitPrice: 14.5,
        quantity: 3,
        variant: 'Tactile'
      }
    ]);

    expect(synced.syncedCount).toBe(1);
    expect(synced.items).toHaveLength(2);
    const ali = synced.items.find(i => i.id === 'ali-1')!;
    expect(ali.quantity).toBe(3);
    expect(ali.unitPrice).toBe(14.5);
    expect(ali.targetResalePrice).toBe(32); // Preserved user profit target
    expect(ali.safetyScore).toBe(88);
    expect(ali.inRealCart).toBe(true);

    const groups = groupCartForCheckout(synced.items);
    expect(groups.map(g => g.platform)).toEqual(['aliexpress', 'temu']);
    expect(groups[0].cartUrl).toContain('aliexpress.com');
    expect(groups[1].cartUrl).toContain('temu.com');
  });
});
