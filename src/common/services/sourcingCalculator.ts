/**
 * Deterministic Reseller Landed-Cost & Resale Profit Calculator.
 *
 * Designed for shoppers comparing true delivered cost and resellers/importers
 * sourcing on Temu, AliExpress, or DHgate to resell across local and online
 * marketplaces. Pure arithmetic — no external requests, no invented market
 * prices, no forecasts. All fee rates are labeled transparently and remain
 * editable via the Custom preset.
 */

export type ResaleChannelId =
  | 'fb_local'
  | 'fb_shipped'
  | 'mercari'
  | 'ebay_standard'
  | 'poshmark'
  | 'depop'
  | 'whatnot'
  | 'shopify'
  | 'custom';

export interface ResaleChannelPreset {
  id: ResaleChannelId;
  label: string;
  /** Standard variable percentage fee applied to resale price (0..100). */
  feePercent: number;
  /** Fixed per-order fee in USD. */
  flatFee: number;
  /** Optional minimum fee floor (e.g. FB Marketplace Shipped $0.80). */
  minFee?: number;
  /** Optional Poshmark-style threshold: flat fee applies strictly below this resale price. */
  flatBelowThreshold?: { threshold: number; fee: number };
  /** Short honest note shown in the UI explaining the estimate. */
  feeSummary: string;
}

export const RESALE_CHANNEL_PRESETS: Record<ResaleChannelId, ResaleChannelPreset> = {
  fb_local: {
    id: 'fb_local',
    label: 'Facebook Marketplace (Local Cash)',
    feePercent: 0,
    flatFee: 0,
    feeSummary: '0% platform fee (local cash pickup)'
  },
  fb_shipped: {
    id: 'fb_shipped',
    label: 'Facebook Marketplace (Shipped)',
    feePercent: 10,
    flatFee: 0,
    minFee: 0.8,
    feeSummary: '10% selling fee ($0.80 minimum)'
  },
  mercari: {
    id: 'mercari',
    label: 'Mercari',
    feePercent: 10,
    flatFee: 0,
    feeSummary: '10% seller fee estimate'
  },
  ebay_standard: {
    id: 'ebay_standard',
    label: 'eBay (Standard Category)',
    feePercent: 13.25,
    flatFee: 0.3,
    feeSummary: '13.25% + $0.30 final value fee estimate'
  },
  poshmark: {
    id: 'poshmark',
    label: 'Poshmark',
    feePercent: 20,
    flatFee: 0,
    flatBelowThreshold: { threshold: 15, fee: 2.95 },
    feeSummary: '$2.95 flat under $15, or 20% for $15+'
  },
  depop: {
    id: 'depop',
    label: 'Depop (US)',
    feePercent: 3.3,
    flatFee: 0.45,
    feeSummary: '3.3% + $0.45 payment processing estimate'
  },
  whatnot: {
    id: 'whatnot',
    label: 'Whatnot',
    feePercent: 10.9,
    flatFee: 0.3,
    feeSummary: '8% commission + 2.9% + $0.30 processing'
  },
  shopify: {
    id: 'shopify',
    label: 'Shopify / Direct Card',
    feePercent: 2.9,
    flatFee: 0.3,
    feeSummary: '2.9% + $0.30 card processing estimate'
  },
  custom: {
    id: 'custom',
    label: 'Custom Fee',
    feePercent: 10,
    flatFee: 0.3,
    feeSummary: 'Your custom fee percentage and flat fee'
  }
};

export const RESALE_CHANNEL_LIST: ResaleChannelPreset[] = Object.values(
  RESALE_CHANNEL_PRESETS
);

export interface SourcingInput {
  /** Listed item unit price on Temu / AliExpress / DHgate. */
  unitPrice: number;
  /** Number of units ordered in this batch (integer >= 1). */
  quantity: number;
  /** Total inbound shipping paid for the whole order. */
  inboundShippingTotal: number;
  /** Import tariff / duty rate in percent (0..200). */
  dutyPercent: number;
  /** Sales tax / VAT paid at purchase in percent (0..50). */
  purchaseTaxPercent: number;
  /** Packaging, labels, bubble mailers, prep per unit. */
  packagingPerUnit: number;
  /** Outbound shipping covered by the seller per unit (0 if buyer pays). */
  outboundShippingPerUnit: number;
  /** Expected resale price per unit. */
  targetResalePrice: number;
  /** Channel preset for selling fees. */
  channelId: ResaleChannelId;
  /** Used only when channelId === 'custom'. */
  customFeePercent?: number;
  /** Used only when channelId === 'custom'. */
  customFlatFee?: number;
}

export type ProfitVerdict = 'strong' | 'solid' | 'thin' | 'loss' | 'no_resale_price';

export interface SourcingResult {
  quantity: number;
  unitPrice: number;
  inboundShippingPerUnit: number;
  dutyPerUnit: number;
  taxPerUnit: number;
  packagingPerUnit: number;
  outboundShippingPerUnit: number;
  /** Total acquisition + prep cost per unit before selling fees and outbound shipping. */
  landedUnitCost: number;
  /** Landed unit cost + seller-paid outbound shipping. */
  totalSellerCostPerUnit: number;
  /** Total acquisition cost across the full batch. */
  batchLandedCost: number;
  /** Selling/processing fee on a single unit at targetResalePrice. */
  platformFeePerUnit: number;
  /** Net profit per unit after all costs and platform fees. */
  netProfitPerUnit: number;
  /** Net profit across all units in the batch. */
  batchNetProfit: number;
  /** Net profit / resale price * 100 (null when resale price <= 0). */
  marginPercent: number | null;
  /** Net profit / total seller cost * 100 (null when total cost <= 0). */
  roiPercent: number | null;
  /** Minimum resale price to net $0.00 profit after platform fee. */
  breakEvenResalePrice: number | null;
  /** Resale price needed to clear a 30% net profit margin. */
  priceFor30Margin: number | null;
  /** Resale price needed to clear a 50% net profit margin. */
  priceFor50Margin: number | null;
  /** Plain-language summary band. */
  verdict: ProfitVerdict;
  /** Channel label + fee summary used for this computation. */
  channelLabel: string;
  feeSummary: string;
}

function clampNonNegative(value: number, max = 1_000_000): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.min(value, max);
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function roundPct(value: number): number {
  return Math.round((value + Number.EPSILON) * 10) / 10;
}

/**
 * Compute platform selling fee for a given resale price and preset.
 */
export function computeChannelFee(
  resalePrice: number,
  channelId: ResaleChannelId,
  customFeePercent?: number,
  customFlatFee?: number
): number {
  const price = clampNonNegative(resalePrice);
  if (price === 0) return 0;

  const preset = RESALE_CHANNEL_PRESETS[channelId] ?? RESALE_CHANNEL_PRESETS.custom;
  if (channelId === 'custom') {
    const pct = clampNonNegative(customFeePercent ?? preset.feePercent, 99);
    const flat = clampNonNegative(customFlatFee ?? preset.flatFee);
    return roundMoney(price * (pct / 100) + flat);
  }

  if (preset.flatBelowThreshold && price < preset.flatBelowThreshold.threshold) {
    return roundMoney(preset.flatBelowThreshold.fee);
  }

  let fee = price * (preset.feePercent / 100) + preset.flatFee;
  if (typeof preset.minFee === 'number') {
    fee = Math.max(fee, preset.minFee);
  }
  return roundMoney(fee);
}

/**
 * Solve for the minimum resale price `P` such that:
 *   P - fee(P) - totalCost >= targetMarginRatio * P
 * Returns null if fee% + targetMarginRatio >= 100% (mathematically unreachable).
 */
export function solveTargetResalePrice(
  totalCost: number,
  targetMarginRatio: number,
  channelId: ResaleChannelId,
  customFeePercent?: number,
  customFlatFee?: number
): number | null {
  const cost = clampNonNegative(totalCost);
  if (cost === 0) return 0;

  const preset = RESALE_CHANNEL_PRESETS[channelId] ?? RESALE_CHANNEL_PRESETS.custom;
  const pct =
    channelId === 'custom'
      ? clampNonNegative(customFeePercent ?? preset.feePercent, 99) / 100
      : preset.feePercent / 100;
  const flat =
    channelId === 'custom'
      ? clampNonNegative(customFlatFee ?? preset.flatFee)
      : preset.flatFee;

  // Poshmark-style below-threshold flat fee check
  if (preset.flatBelowThreshold) {
    const denomFlat = 1 - targetMarginRatio;
    if (denomFlat > 0) {
      const candidateFlat = (cost + preset.flatBelowThreshold.fee) / denomFlat;
      if (candidateFlat < preset.flatBelowThreshold.threshold) {
        return roundMoney(candidateFlat);
      }
    }
  }

  const denom = 1 - pct - targetMarginRatio;
  if (denom <= 0.0001) return null;

  let candidate = (cost + flat) / denom;

  // Handle minimum fee floor (e.g. FB Marketplace Shipped $0.80)
  if (typeof preset.minFee === 'number' && candidate * pct + flat < preset.minFee) {
    const denomMin = 1 - targetMarginRatio;
    if (denomMin <= 0.0001) return null;
    candidate = (cost + preset.minFee) / denomMin;
  }

  // If Poshmark threshold pushed us into the percentage tier, ensure >= threshold
  if (preset.flatBelowThreshold && candidate < preset.flatBelowThreshold.threshold) {
    candidate = preset.flatBelowThreshold.threshold;
  }

  return roundMoney(Math.ceil(candidate * 100) / 100);
}

/**
 * Run the full deterministic landed-cost and resale profit breakdown.
 */
export function calculateSourcingProfit(input: SourcingInput): SourcingResult {
  const quantity = Math.max(1, Math.min(100_000, Math.floor(Number(input.quantity) || 1)));
  const unitPrice = clampNonNegative(input.unitPrice);
  const inboundShippingTotal = clampNonNegative(input.inboundShippingTotal);
  const dutyPercent = clampNonNegative(input.dutyPercent, 200);
  const purchaseTaxPercent = clampNonNegative(input.purchaseTaxPercent, 50);
  const packagingPerUnit = clampNonNegative(input.packagingPerUnit);
  const outboundShippingPerUnit = clampNonNegative(input.outboundShippingPerUnit);
  const targetResalePrice = clampNonNegative(input.targetResalePrice);

  const preset =
    RESALE_CHANNEL_PRESETS[input.channelId] ?? RESALE_CHANNEL_PRESETS.fb_local;

  const inboundShippingPerUnit = inboundShippingTotal / quantity;
  const dutyPerUnit = unitPrice * (dutyPercent / 100);
  const taxPerUnit = unitPrice * (purchaseTaxPercent / 100);
  const landedUnitCostRaw =
    unitPrice + inboundShippingPerUnit + dutyPerUnit + taxPerUnit + packagingPerUnit;
  const totalSellerCostRaw = landedUnitCostRaw + outboundShippingPerUnit;

  const platformFeePerUnit = computeChannelFee(
    targetResalePrice,
    preset.id,
    input.customFeePercent,
    input.customFlatFee
  );

  const netProfitRaw =
    targetResalePrice > 0
      ? targetResalePrice - platformFeePerUnit - totalSellerCostRaw
      : 0;

  const marginPercent =
    targetResalePrice > 0 ? roundPct((netProfitRaw / targetResalePrice) * 100) : null;
  const roiPercent =
    targetResalePrice > 0 && totalSellerCostRaw > 0
      ? roundPct((netProfitRaw / totalSellerCostRaw) * 100)
      : null;

  const breakEvenResalePrice = solveTargetResalePrice(
    totalSellerCostRaw,
    0,
    preset.id,
    input.customFeePercent,
    input.customFlatFee
  );
  const priceFor30Margin = solveTargetResalePrice(
    totalSellerCostRaw,
    0.3,
    preset.id,
    input.customFeePercent,
    input.customFlatFee
  );
  const priceFor50Margin = solveTargetResalePrice(
    totalSellerCostRaw,
    0.5,
    preset.id,
    input.customFeePercent,
    input.customFlatFee
  );

  let verdict: ProfitVerdict;
  if (targetResalePrice <= 0) {
    verdict = 'no_resale_price';
  } else if (netProfitRaw < 0) {
    verdict = 'loss';
  } else if ((marginPercent ?? 0) >= 35 && (roiPercent ?? 0) >= 60) {
    verdict = 'strong';
  } else if ((marginPercent ?? 0) >= 20) {
    verdict = 'solid';
  } else {
    verdict = 'thin';
  }

  const feeSummary =
    preset.id === 'custom'
      ? `${clampNonNegative(input.customFeePercent ?? preset.feePercent, 99)}% + $${clampNonNegative(input.customFlatFee ?? preset.flatFee).toFixed(2)} custom fee`
      : preset.feeSummary;

  return {
    quantity,
    unitPrice: roundMoney(unitPrice),
    inboundShippingPerUnit: roundMoney(inboundShippingPerUnit),
    dutyPerUnit: roundMoney(dutyPerUnit),
    taxPerUnit: roundMoney(taxPerUnit),
    packagingPerUnit: roundMoney(packagingPerUnit),
    outboundShippingPerUnit: roundMoney(outboundShippingPerUnit),
    landedUnitCost: roundMoney(landedUnitCostRaw),
    totalSellerCostPerUnit: roundMoney(totalSellerCostRaw),
    batchLandedCost: roundMoney(landedUnitCostRaw * quantity),
    platformFeePerUnit,
    netProfitPerUnit: roundMoney(netProfitRaw),
    batchNetProfit: roundMoney(netProfitRaw * quantity),
    marginPercent,
    roiPercent,
    breakEvenResalePrice,
    priceFor30Margin,
    priceFor50Margin,
    verdict,
    channelLabel: preset.label,
    feeSummary
  };
}

/**
 * Plain-text deal summary suitable for copying into notes or spreadsheets.
 */
export function formatSourcingSummary(
  title: string,
  result: SourcingResult,
  targetResalePrice: number
): string {
  const safeTitle = title.trim() || 'Untitled item';
  const lines = [
    `MarketSage Sourcing Check — ${safeTitle}`,
    `Channel: ${result.channelLabel} (${result.feeSummary})`,
    `Qty: ${result.quantity} | Unit price: $${result.unitPrice.toFixed(2)} | Landed/unit: $${result.landedUnitCost.toFixed(2)}`,
    `Batch landed cost: $${result.batchLandedCost.toFixed(2)}`
  ];
  if (targetResalePrice > 0) {
    lines.push(
      `Target resale: $${targetResalePrice.toFixed(2)} | Fee: $${result.platformFeePerUnit.toFixed(2)} | Net profit/unit: $${result.netProfitPerUnit.toFixed(2)}`,
      `Margin: ${result.marginPercent ?? 0}% | ROI: ${result.roiPercent ?? 0}% | Batch net: $${result.batchNetProfit.toFixed(2)}`
    );
  }
  if (result.breakEvenResalePrice !== null) {
    lines.push(
      `Break-even: $${result.breakEvenResalePrice.toFixed(2)}` +
        (result.priceFor30Margin !== null
          ? ` | 30% margin: $${result.priceFor30Margin.toFixed(2)}`
          : '')
    );
  }
  return lines.join('\n');
}
