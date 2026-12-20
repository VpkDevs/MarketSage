/**
 * Deterministic Deal Quality & Sourcing Risk Scorer.
 *
 * Combines safety score, hidden shipping-bait ratio, resale margin spread,
 * and batch capital exposure into a single transparent letter grade (A-F)
 * and actionable verdict (BUY / VERIFY / SKIP) with zero external calls.
 */

import { SourcingCartItem } from './sourcingCart';

export type DealGrade = 'A' | 'B' | 'C' | 'D' | 'F';
export type DealVerdict = 'buy' | 'verify' | 'skip';

export interface DealScoreInput {
  unitPrice: number;
  shippingCost: number;
  safetyScore?: number;
  quantity?: number;
  targetResalePrice?: number;
  isObviousScam?: boolean;
}

export interface DealScoreResult {
  score: number;
  grade: DealGrade;
  verdict: DealVerdict;
  deliveredUnitCost: number;
  shippingSharePct: number;
  isShippingBait: boolean;
  estimatedMarginPct: number | null;
  flags: string[];
}

export interface CartReadinessSummary {
  averageScore: number;
  overallGrade: DealGrade;
  buyCount: number;
  verifyCount: number;
  skipCount: number;
  shippingBaitCount: number;
  highRiskCapitalUsd: number;
  topWarning: string | null;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function round1(n: number): number {
  return Math.round((n + Number.EPSILON) * 10) / 10;
}

export function gradeFromScore(score: number): DealGrade {
  if (score >= 85) return 'A';
  if (score >= 70) return 'B';
  if (score >= 55) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

/**
 * Evaluate a single marketplace listing or cart item deterministically.
 */
export function scoreDeal(input: DealScoreInput): DealScoreResult {
  const unitPrice = Number.isFinite(input.unitPrice) && input.unitPrice >= 0 ? input.unitPrice : 0;
  const shippingCost =
    Number.isFinite(input.shippingCost) && input.shippingCost >= 0 ? input.shippingCost : 0;
  const qty = Math.max(1, Math.floor(input.quantity || 1));
  const safety = clamp(
    typeof input.safetyScore === 'number' && Number.isFinite(input.safetyScore)
      ? input.safetyScore
      : 65,
    0,
    100
  );

  const deliveredUnitCost = round1((unitPrice + shippingCost / qty) * 10) / 10;
  const singleOrderDelivered = unitPrice + shippingCost;
  const shippingSharePct =
    singleOrderDelivered > 0 ? round1((shippingCost / singleOrderDelivered) * 100) : 0;
  const isShippingBait = shippingCost >= 4 && shippingSharePct >= 45;

  const flags: string[] = [];
  let score = safety;

  if (input.isObviousScam) {
    score = Math.min(score, 15);
    flags.push('Flagged as obvious scam pattern');
  }

  if (isShippingBait) {
    score -= 18;
    flags.push(`Shipping bait: ${shippingSharePct.toFixed(0)}% of delivered cost is shipping`);
  } else if (shippingSharePct >= 30 && shippingCost >= 3) {
    score -= 8;
    flags.push(`Elevated shipping share (${shippingSharePct.toFixed(0)}%)`);
  }

  let estimatedMarginPct: number | null = null;
  if (
    typeof input.targetResalePrice === 'number' &&
    Number.isFinite(input.targetResalePrice) &&
    input.targetResalePrice > 0
  ) {
    // Conservative 13.5% blended resale fee estimate for quick triage
    const estFee = input.targetResalePrice * 0.135;
    const estNet = input.targetResalePrice - estFee - deliveredUnitCost;
    estimatedMarginPct = round1((estNet / input.targetResalePrice) * 100);
    if (estimatedMarginPct < 0) {
      score -= 28;
      flags.push(`Projected net loss (${estimatedMarginPct.toFixed(0)}% margin after est. fees)`);
    } else if (estimatedMarginPct < 15) {
      score -= 12;
      flags.push(`Thin resale margin (${estimatedMarginPct.toFixed(0)}% after est. fees)`);
    } else if (estimatedMarginPct >= 35 && safety >= 70) {
      score += 8;
    }
  }

  const batchOutlay = unitPrice * qty + shippingCost;
  if (batchOutlay >= 75 && safety < 60) {
    score -= 12;
    flags.push(`$${batchOutlay.toFixed(0)} batch exposure on unverified seller`);
  }

  score = Math.round(clamp(score, 0, 100));
  const grade = gradeFromScore(score);
  const verdict: DealVerdict =
    input.isObviousScam || score < 45 ? 'skip' : score >= 72 ? 'buy' : 'verify';

  return {
    score,
    grade,
    verdict,
    deliveredUnitCost: Math.round((unitPrice + shippingCost / qty) * 100) / 100,
    shippingSharePct,
    isShippingBait,
    estimatedMarginPct,
    flags
  };
}

/**
 * Summarize overall sourcing readiness across the entire Unified Cart.
 */
export function summarizeCartReadiness(items: SourcingCartItem[]): CartReadinessSummary {
  if (!items.length) {
    return {
      averageScore: 0,
      overallGrade: 'C',
      buyCount: 0,
      verifyCount: 0,
      skipCount: 0,
      shippingBaitCount: 0,
      highRiskCapitalUsd: 0,
      topWarning: null
    };
  }

  let totalScore = 0;
  let buyCount = 0;
  let verifyCount = 0;
  let skipCount = 0;
  let shippingBaitCount = 0;
  let highRiskCapitalUsd = 0;
  let topWarning: string | null = null;

  for (const item of items) {
    const res = scoreDeal({
      unitPrice: item.unitPrice,
      shippingCost: item.shippingCost,
      safetyScore: item.safetyScore,
      quantity: item.quantity,
      targetResalePrice: item.targetResalePrice
    });
    totalScore += res.score;
    if (res.verdict === 'buy') buyCount += 1;
    else if (res.verdict === 'verify') verifyCount += 1;
    else skipCount += 1;

    if (res.isShippingBait) shippingBaitCount += 1;
    if (res.verdict === 'skip') {
      highRiskCapitalUsd += item.unitPrice * item.quantity + item.shippingCost;
    }
    if (!topWarning && res.flags.length > 0) {
      topWarning = `${item.title.slice(0, 42)}: ${res.flags[0]}`;
    }
  }

  const averageScore = Math.round(totalScore / items.length);
  return {
    averageScore,
    overallGrade: gradeFromScore(averageScore),
    buyCount,
    verifyCount,
    skipCount,
    shippingBaitCount,
    highRiskCapitalUsd: Math.round(highRiskCapitalUsd * 100) / 100,
    topWarning
  };
}
