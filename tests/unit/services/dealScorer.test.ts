import {
  gradeFromScore,
  scoreDeal,
  summarizeCartReadiness
} from '../../../src/common/services/dealScorer';
import { SourcingCartItem } from '../../../src/common/services/sourcingCart';

describe('dealScorer', () => {
  test('grades a clean high-safety high-margin deal as A / buy', () => {
    const res = scoreDeal({
      unitPrice: 8.4,
      shippingCost: 0,
      safetyScore: 86,
      quantity: 1,
      targetResalePrice: 28
    });

    expect(res.grade).toBe('A');
    expect(res.verdict).toBe('buy');
    expect(res.isShippingBait).toBe(false);
    expect(res.estimatedMarginPct).toBeGreaterThan(50);
    expect(res.flags).toHaveLength(0);
  });

  test('detects hidden shipping-bait listings and downgrades score', () => {
    const res = scoreDeal({
      unitPrice: 2.5,
      shippingCost: 14.5,
      safetyScore: 76
    });

    expect(res.isShippingBait).toBe(true);
    expect(res.shippingSharePct).toBeGreaterThan(80);
    expect(res.score).toBeLessThan(65);
    expect(res.flags.some(f => /shipping bait/i.test(f))).toBe(true);
  });

  test('forces obvious scams to F / skip regardless of price', () => {
    const res = scoreDeal({
      unitPrice: 9.99,
      shippingCost: 0,
      safetyScore: 80,
      isObviousScam: true
    });

    expect(res.grade).toBe('F');
    expect(res.verdict).toBe('skip');
    expect(res.score).toBeLessThanOrEqual(15);
  });

  test('penalizes negative resale margin and high unverified capital outlay', () => {
    const res = scoreDeal({
      unitPrice: 20,
      shippingCost: 4,
      quantity: 5,
      safetyScore: 52,
      targetResalePrice: 22
    });

    expect(res.verdict).toBe('skip');
    expect(res.estimatedMarginPct).toBeLessThan(0);
    expect(res.flags.some(f => /net loss/i.test(f))).toBe(true);
    expect(res.flags.some(f => /batch exposure/i.test(f))).toBe(true);
  });

  test('summarizes unified cart sourcing readiness accurately', () => {
    const items: SourcingCartItem[] = [
      {
        id: '1',
        title: 'Clean Tumbler',
        platform: 'temu',
        unitPrice: 8.4,
        currency: 'USD',
        quantity: 2,
        shippingCost: 0,
        safetyScore: 88,
        targetResalePrice: 25,
        addedAt: '2026-12-20T00:00:00Z'
      },
      {
        id: '2',
        title: 'Suspicious Flash Drive',
        platform: 'aliexpress',
        unitPrice: 4,
        currency: 'USD',
        quantity: 5,
        shippingCost: 12,
        safetyScore: 30,
        addedAt: '2026-12-20T00:00:00Z'
      }
    ];

    const summary = summarizeCartReadiness(items);
    expect(summary.buyCount).toBe(1);
    expect(summary.skipCount).toBe(1);
    expect(summary.shippingBaitCount).toBe(1);
    expect(summary.highRiskCapitalUsd).toBe(32);
    expect(summary.topWarning).toContain('Suspicious Flash Drive');
    expect(gradeFromScore(summary.averageScore)).toBe(summary.overallGrade);
  });
});
