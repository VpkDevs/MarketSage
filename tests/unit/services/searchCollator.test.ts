import {
  buildMultiPlatformSearchUrls,
  collateSearchCatalog,
  evaluateCatalogItem
} from '../../../src/common/services/searchCollator';
import { Platform, SearchCatalogItem } from '../../../src/common/types';

describe('searchCollator — unified calm feed & cross-store comparison', () => {
  it('builds clean multi-platform search URLs for Temu, AliExpress, and DHgate', () => {
    const urls = buildMultiPlatformSearchUrls('40oz tumbler');
    expect(urls).toHaveLength(3);
    expect(urls.map(u => u.platform)).toEqual([
      Platform.TEMU,
      Platform.ALIEXPRESS,
      Platform.DHGATE
    ]);
    expect(urls.every(u => u.url.startsWith('https://'))).toBe(true);
    expect(urls[0].url).toContain('40oz%20tumbler');
  });

  it('quietly filters obvious scams & spin-wheel gimmicks while clustering 3-store best deals', async () => {
    const now = '2026-12-07T00:00:00.000Z';
    const catalog: SearchCatalogItem[] = [
      {
        id: 't1',
        title: '40oz Double-Wall Insulated Stainless Steel Travel Tumbler',
        platform: Platform.TEMU,
        price: 8.5,
        shippingCost: 0,
        currency: 'USD',
        rating: 4.7,
        orderCount: 900,
        harvestedAt: now
      },
      {
        id: 'a1',
        title: '40oz Double-Wall Insulated Stainless Steel Travel Tumbler Lid',
        platform: Platform.ALIEXPRESS,
        price: 10.5,
        shippingCost: 2.0,
        currency: 'USD',
        rating: 4.6,
        orderCount: 500,
        harvestedAt: now
      },
      {
        id: 'd1',
        title: '40oz Double-Wall Insulated Stainless Steel Travel Tumbler Cup',
        platform: Platform.DHGATE,
        price: 12.0,
        shippingCost: 3.0,
        currency: 'USD',
        rating: 4.4,
        harvestedAt: now
      },
      {
        id: 'scam-usb',
        title: '16TB USB 3.0 Flash Drive — Message WhatsApp for 90% Off!',
        platform: Platform.ALIEXPRESS,
        price: 11.99,
        originalPrice: 149.99,
        shippingCost: 9.5,
        currency: 'USD',
        rating: 3.0,
        harvestedAt: now
      },
      {
        id: 'gimmick-1',
        title: 'Spin the Wheel to Claim $100 Free Cash Gift',
        platform: Platform.TEMU,
        price: 0.01,
        currency: 'USD',
        harvestedAt: now
      }
    ];

    const report = await collateSearchCatalog(catalog);

    expect(report.filteredGimmicks).toHaveLength(1);
    expect(report.filteredGimmicks[0].id).toBe('gimmick-1');

    expect(report.filteredScams).toHaveLength(1);
    expect(report.filteredScams[0].id).toBe('scam-usb');

    expect(report.visible.map(v => v.id)).toEqual(['t1', 'a1', 'd1']);
    expect(report.comparisonClusters).toHaveLength(1);
    expect(report.comparisonClusters[0].cheapestPlatform).toBe(Platform.TEMU);
    expect(report.comparisonClusters[0].maxSavings).toBe(6.5); // $15.00 - $8.50

    const best = report.visible.find(v => v.id === 't1')!;
    expect(best.isBestDeal).toBe(true);
    expect(best.bestDealReason).toContain('Save $6.50'.replace('S', 's'));
  });

  it('can reveal filtered scams when includeFilteredScams is true and honors blocked sellers', async () => {
    const blockedItem: SearchCatalogItem = {
      id: 'b1',
      title: 'Stainless Steel Coffee Grinder Manual',
      platform: Platform.DHGATE,
      price: 18,
      currency: 'USD',
      sellerId: 'bad-shop-42',
      sellerName: 'Bad Shop',
      harvestedAt: '2026-12-07T00:00:00.000Z'
    };

    const evaluated = await evaluateCatalogItem(blockedItem, new Set(['bad-shop-42']));
    expect(evaluated.isObviousScam).toBe(true);
    expect(evaluated.safetyScore).toBeLessThanOrEqual(20);

    const revealed = await collateSearchCatalog([blockedItem], {
      blockedSellerIds: new Set(['bad-shop-42']),
      includeFilteredScams: true
    });
    expect(revealed.filteredScams).toHaveLength(1);
    expect(revealed.visible).toHaveLength(1);
  });
});
