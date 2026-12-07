import {
  buildCleanCompQuery,
  buildResaleCompLinks,
  buildSupplierNegotiationMessage,
  calculateSourcingProfit,
  compareAllResaleChannels,
  computeChannelFee,
  formatSourcingSummary,
  solveMaxSupplierPrice,
  solveTargetResalePrice
} from '../../../src/common/services/sourcingCalculator';

describe('sourcingCalculator', () => {
  describe('computeChannelFee', () => {
    it('computes 0 fee for Facebook Marketplace local cash', () => {
      expect(computeChannelFee(45, 'fb_local')).toBe(0);
    });

    it('enforces $0.80 minimum floor for Facebook Marketplace shipped', () => {
      expect(computeChannelFee(5, 'fb_shipped')).toBe(0.8);
      expect(computeChannelFee(25, 'fb_shipped')).toBe(2.5);
    });

    it('applies Poshmark flat $2.95 under $15 and 20% at $15+', () => {
      expect(computeChannelFee(12, 'poshmark')).toBe(2.95);
      expect(computeChannelFee(15, 'poshmark')).toBe(3);
      expect(computeChannelFee(50, 'poshmark')).toBe(10);
    });

    it('computes eBay, Mercari, Depop, Whatnot, Shopify, and custom presets', () => {
      expect(computeChannelFee(100, 'ebay_standard')).toBe(13.55);
      expect(computeChannelFee(40, 'mercari')).toBe(4);
      expect(computeChannelFee(100, 'depop')).toBe(3.75);
      expect(computeChannelFee(100, 'whatnot')).toBe(11.2);
      expect(computeChannelFee(100, 'shopify')).toBe(3.2);
      expect(computeChannelFee(100, 'custom', 7.5, 0.5)).toBe(8);
    });
  });

  describe('calculateSourcingProfit', () => {
    it('calculates landed cost, fees, margin, ROI, and batch totals accurately', () => {
      const res = calculateSourcingProfit({
        unitPrice: 8.5,
        quantity: 10,
        inboundShippingTotal: 15,
        dutyPercent: 10,
        purchaseTaxPercent: 0,
        packagingPerUnit: 0.65,
        outboundShippingPerUnit: 0,
        targetResalePrice: 25,
        channelId: 'mercari'
      });

      // Landed/unit = 8.50 + 1.50 + 0.85 + 0.65 = 11.50
      expect(res.landedUnitCost).toBe(11.5);
      expect(res.batchLandedCost).toBe(115);
      expect(res.platformFeePerUnit).toBe(2.5);
      expect(res.netProfitPerUnit).toBe(11);
      expect(res.batchNetProfit).toBe(110);
      expect(res.marginPercent).toBe(44);
      expect(res.roiPercent).toBe(95.7);
      expect(res.verdict).toBe('strong');
    });

    it('flags a net loss clearly when costs exceed resale proceeds', () => {
      const res = calculateSourcingProfit({
        unitPrice: 20,
        quantity: 1,
        inboundShippingTotal: 5,
        dutyPercent: 0,
        purchaseTaxPercent: 0,
        packagingPerUnit: 1,
        outboundShippingPerUnit: 4,
        targetResalePrice: 25,
        channelId: 'ebay_standard'
      });
      expect(res.netProfitPerUnit).toBeLessThan(0);
      expect(res.verdict).toBe('loss');
    });

    it('handles zero resale price and negative/NaN inputs safely', () => {
      const res = calculateSourcingProfit({
        unitPrice: -5,
        quantity: 0,
        inboundShippingTotal: Number.NaN,
        dutyPercent: 0,
        purchaseTaxPercent: 0,
        packagingPerUnit: 0,
        outboundShippingPerUnit: 0,
        targetResalePrice: 0,
        channelId: 'fb_local'
      });
      expect(res.quantity).toBe(1);
      expect(res.landedUnitCost).toBe(0);
      expect(res.marginPercent).toBeNull();
      expect(res.roiPercent).toBeNull();
      expect(res.verdict).toBe('no_resale_price');
    });
  });

  describe('solveTargetResalePrice', () => {
    it('solves break-even price so net profit is >= 0', () => {
      const be = solveTargetResalePrice(12, 0, 'ebay_standard');
      expect(be).not.toBeNull();
      const fee = computeChannelFee(be!, 'ebay_standard');
      expect(be! - fee - 12).toBeGreaterThanOrEqual(-0.01);
    });

    it('returns null when fee% + target margin >= 100%', () => {
      expect(solveTargetResalePrice(10, 0.6, 'custom', 45, 0)).toBeNull();
    });
  });

  it('formats a readable copyable deal summary', () => {
    const res = calculateSourcingProfit({
      unitPrice: 10,
      quantity: 2,
      inboundShippingTotal: 4,
      dutyPercent: 0,
      purchaseTaxPercent: 0,
      packagingPerUnit: 0,
      outboundShippingPerUnit: 0,
      targetResalePrice: 30,
      channelId: 'fb_local'
    });
    const text = formatSourcingSummary('Travel Mug', res, 30);
    expect(text).toContain('Travel Mug');
    expect(text).toContain('Landed/unit: $12.00');
    expect(text).toContain('Net profit/unit: $18.00');
  });

  describe('v1.3 reseller tools: Compare 8, Max Buy, RFQ & Comps', () => {
    it('ranks all 8 selling channels from highest net profit to lowest', () => {
      const rows = compareAllResaleChannels({
        unitPrice: 8.5,
        quantity: 10,
        inboundShippingTotal: 15,
        dutyPercent: 10,
        purchaseTaxPercent: 0,
        packagingPerUnit: 0.65,
        outboundShippingPerUnit: 0,
        targetResalePrice: 25
      });

      expect(rows).toHaveLength(8);
      expect(rows[0].isBest).toBe(true);
      expect(rows[0].channelId).toBe('fb_local');
      expect(rows[0].deltaVsBestPerUnit).toBe(0);
      for (let i = 1; i < rows.length; i++) {
        expect(rows[i].netProfitPerUnit).toBeLessThanOrEqual(rows[i - 1].netProfitPerUnit);
      }
    });

    it('solves reverse Max Supplier Price matching the requested margin goal', () => {
      const solved = solveMaxSupplierPrice({
        targetResalePrice: 30,
        desiredMarginPercent: 35,
        quantity: 10,
        inboundShippingTotal: 10,
        dutyPercent: 10,
        purchaseTaxPercent: 0,
        packagingPerUnit: 0.5,
        outboundShippingPerUnit: 0,
        channelId: 'mercari'
      });

      expect(solved.maxUnitPrice).not.toBeNull();
      const verified = calculateSourcingProfit({
        unitPrice: solved.maxUnitPrice!,
        quantity: 10,
        inboundShippingTotal: 10,
        dutyPercent: 10,
        purchaseTaxPercent: 0,
        packagingPerUnit: 0.5,
        outboundShippingPerUnit: 0,
        targetResalePrice: 30,
        channelId: 'mercari'
      });
      expect(verified.marginPercent!).toBeGreaterThanOrEqual(34.9);
    });

    it('builds a polite supplier RFQ and clean HTTPS resale comp links', () => {
      const msg = buildSupplierNegotiationMessage({
        itemTitle: '40oz Steel Tumbler',
        quantity: 15,
        listedUnitPrice: 9.5,
        targetUnitPrice: 7.25
      });
      expect(msg).toContain('40oz Steel Tumbler');
      expect(msg).toContain('$7.25/unit');
      expect(msg).toContain('inside the marketplace');

      expect(buildCleanCompQuery('2026 NEW HOT SALE Stainless Steel Tumbler 40oz Free Shipping!')).toBe(
        'stainless steel tumbler 40oz'
      );
      const links = buildResaleCompLinks('2026 HOT Stainless Steel Tumbler 40oz');
      expect(links.length).toBe(5);
      expect(links.every(l => l.url.startsWith('https://'))).toBe(true);
      expect(links[0].label).toBe('eBay Sold');
    });
  });
});
