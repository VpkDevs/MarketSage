/**
 * Unified Multi-Platform Search Collator & Calm-Feed Filter.
 *
 * Takes real harvested search cards (plus locally viewed products) across
 * Temu, AliExpress, and DHgate and produces ONE clean, distraction-free screen:
 * 1. Quietly filters out gimmick/spin-wheel/cash-reward promo tiles.
 * 2. Runs MarketSage's deterministic scam, impossible-spec, fake-discount,
 *    and blocked-seller checks on every card and quietly hides obvious scams
 *    (while keeping an honest count + optional toggle to inspect hidden ones).
 * 3. Clusters matching products across Temu, AliExpress, and DHgate so users
 *    can compare true delivered price side-by-side without switching tabs.
 * 4. Highlights genuine Best Deals (lowest delivered price vs. peers, strong
 *    seller rating, or recorded price drops).
 */

import { Platform, Product, SearchCatalogItem } from '../types';
import { ListingTextAnalyzer } from '../models/scamDetection/listingTextAnalyzer';
import { CrossPlatformVerifier } from '../models/scamDetection/crossPlatformVerifier';
import { titleSimilarity, tokenizeTitle } from '../utils/similarity';

const GIMMICK_PROMO_PATTERN =
  /\b(spin\s+(?:the\s+)?wheel|lucky\s+(?:spin|draw|wheel)|free\s+cash|claim\s+\$?\d+\s*(?:cash|credit|reward)|cash\s+back\s+wheel|mystery\s+box|pick\s+\d+\s+free|hat\s*trick|farmland|fishland|temu\s+credit|invite\s+friends\s+to\s+win|0\.00\s+free\s+gift)\b/i;

export type CollatedSort = 'best_deal' | 'delivered_low' | 'delivered_high' | 'rating' | 'safety';

export interface CollatedListing {
  id: string;
  title: string;
  platform: Platform;
  price: number;
  originalPrice?: number;
  shippingCost: number;
  deliveredPrice: number;
  currency: string;
  discountPercent?: number;
  rating?: number;
  reviewCount?: number;
  orderCount?: number;
  imageUrl?: string;
  url?: string;
  sellerName?: string;
  sellerId?: string;
  /** Deterministic 0..100 card safety score. */
  safetyScore: number;
  scamReasons: string[];
  isObviousScam: boolean;
  isGimmickPromo: boolean;
  /** True when this listing is the best delivered value among clean results or cross-store peers. */
  isBestDeal: boolean;
  bestDealReason?: string;
  /** Similar clean listings on the OTHER marketplaces for side-by-side comparison. */
  crossStorePeers: Array<{
    id: string;
    platform: Platform;
    title: string;
    deliveredPrice: number;
    savingsDelta: number;
    url?: string;
  }>;
  /** Composite 0..100 deal quality rank used for default sorting. */
  dealRankScore: number;
}

export interface CollationOptions {
  query?: string;
  platforms?: Platform[];
  sortBy?: CollatedSort;
  includeFilteredScams?: boolean;
  blockedSellerIds?: Set<string>;
}

export interface CollationReport {
  visible: CollatedListing[];
  filteredScams: CollatedListing[];
  filteredGimmicks: CollatedListing[];
  bestDeals: CollatedListing[];
  comparisonClusters: Array<{
    anchorTitle: string;
    cheapestPlatform: Platform;
    cheapestDelivered: number;
    priciestDelivered: number;
    maxSavings: number;
    listings: CollatedListing[];
  }>;
  totalScanned: number;
  countsByPlatform: Record<string, number>;
}

const textAnalyzer = new ListingTextAnalyzer();

function roundMoney(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Build clean cross-store search URLs so users can open all 3 stores in 1 click. */
export function buildMultiPlatformSearchUrls(query: string): Array<{
  platform: Platform;
  label: string;
  url: string;
}> {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const encoded = encodeURIComponent(trimmed);
  return [
    {
      platform: Platform.TEMU,
      label: 'Temu',
      url: `https://www.temu.com/search_result.html?search_key=${encoded}`
    },
    {
      platform: Platform.ALIEXPRESS,
      label: 'AliExpress',
      url: `https://www.aliexpress.com/wholesale?SearchText=${encoded}`
    },
    {
      platform: Platform.DHGATE,
      label: 'DHgate',
      url: `https://www.dhgate.com/wholesale/search.do?searchkey=${encoded}`
    }
  ];
}

/**
 * Evaluate a single raw catalog item deterministically (zero storage/network).
 */
export async function evaluateCatalogItem(
  item: SearchCatalogItem,
  blockedSellerIds?: Set<string>
): Promise<CollatedListing> {
  const shippingCost =
    typeof item.shippingCost === 'number' && Number.isFinite(item.shippingCost) && item.shippingCost >= 0
      ? roundMoney(item.shippingCost)
      : 0;
  const price =
    typeof item.price === 'number' && Number.isFinite(item.price) && item.price >= 0
      ? roundMoney(item.price)
      : 0;
  const deliveredPrice = roundMoney(price + shippingCost);

  const isGimmickPromo =
    Boolean(item.isGimmickPromo) || GIMMICK_PROMO_PATTERN.test(item.title || '');

  const product: Product = {
    id: item.id,
    title: item.title,
    price: {
      current: price,
      original: item.originalPrice,
      currency: item.currency || 'USD'
    },
    shippingCost,
    platform: item.platform,
    rating: item.rating,
    reviewCount: item.reviewCount,
    orderCount: item.orderCount,
    url: item.url,
    seller: item.sellerId || item.sellerName
      ? { id: item.sellerId || 'unknown', name: item.sellerName }
      : undefined
  };

  const descCheck = textAnalyzer.analyzeDescription(product);
  const specCheck = textAnalyzer.analyzeSpecifications(product);
  const brandVerifier = new CrossPlatformVerifier();
  // Pure counterfeit & replica check (without calling storage in unit-pure mode if unavailable)
  const brandRes = await brandVerifier.verify(product);

  const reasons: string[] = [];
  let maxRisk = Math.max(descCheck.score, specCheck.score, brandRes.score);

  for (const f of specCheck.findings) reasons.push(f);
  for (const f of descCheck.findings) {
    if (!f.includes('Limited product description')) reasons.push(f);
  }
  for (const f of brandRes.issues) reasons.push(f);

  if (item.sellerId && blockedSellerIds?.has(item.sellerId)) {
    maxRisk = 0.98;
    reasons.unshift(`Blocked seller: ${item.sellerName || item.sellerId}`);
  }

  let discountPercent: number | undefined;
  if (item.originalPrice && item.originalPrice > price && price > 0) {
    discountPercent = Math.round(((item.originalPrice - price) / item.originalPrice) * 100);
    if (discountPercent >= 88) {
      maxRisk = Math.max(maxRisk, 0.72);
      reasons.push(`Extreme ${discountPercent}% fake-anchor discount`);
    }
  }

  if (shippingCost >= 5 && price > 0 && shippingCost / price >= 1.5) {
    maxRisk = Math.max(maxRisk, 0.72);
    reasons.push(`Shipping bait ($${price.toFixed(2)} + $${shippingCost.toFixed(2)} ship)`);
  }

  if (typeof item.rating === 'number' && item.rating > 0 && item.rating < 3.4) {
    maxRisk = Math.max(maxRisk, 0.7);
    reasons.push(`Low rating (${item.rating.toFixed(1)}★)`);
  }

  const dedupedReasons = [...new Set(reasons)];
  const safetyScore = Math.max(5, Math.min(98, Math.round((1 - maxRisk * 0.9) * 100)));
  const isObviousScam =
    maxRisk >= 0.78 ||
    (dedupedReasons.length >= 2 && maxRisk >= 0.68);

  const ratingBonus = typeof item.rating === 'number' ? (item.rating / 5) * 35 : 15;
  const orderBonus =
    typeof item.orderCount === 'number' && item.orderCount > 0
      ? Math.min(20, Math.log10(item.orderCount + 1) * 6)
      : 0;
  const discountBonus =
    typeof discountPercent === 'number' && discountPercent > 0 && discountPercent < 75
      ? Math.min(15, discountPercent * 0.25)
      : 0;
  const dealRankScore = Math.round(
    safetyScore * 0.45 + ratingBonus + orderBonus + discountBonus
  );

  return {
    id: item.id,
    title: item.title,
    platform: item.platform,
    price,
    originalPrice: item.originalPrice,
    shippingCost,
    deliveredPrice,
    currency: item.currency || 'USD',
    discountPercent,
    rating: item.rating,
    reviewCount: item.reviewCount,
    orderCount: item.orderCount,
    imageUrl: item.imageUrl,
    url: item.url,
    sellerName: item.sellerName,
    sellerId: item.sellerId,
    safetyScore,
    scamReasons: dedupedReasons,
    isObviousScam,
    isGimmickPromo,
    isBestDeal: false,
    crossStorePeers: [],
    dealRankScore
  };
}

/**
 * Collate, clean, compare across stores, and highlight best deals.
 */
export async function collateSearchCatalog(
  rawItems: SearchCatalogItem[],
  options: CollationOptions = {}
): Promise<CollationReport> {
  const query = options.query?.trim() || '';
  const queryTokens = query ? tokenizeTitle(query) : null;

  const matchingQuery = rawItems.filter(item => {
    if (options.platforms && options.platforms.length > 0 && !options.platforms.includes(item.platform)) {
      return false;
    }
    if (!queryTokens || queryTokens.size === 0) return true;
    const titleTokens = tokenizeTitle(item.title);
    let hits = 0;
    for (const tok of queryTokens) {
      if (titleTokens.has(tok) || item.title.toLowerCase().includes(tok)) hits++;
    }
    return hits > 0;
  });

  const evaluated = await Promise.all(
    matchingQuery.map(item => evaluateCatalogItem(item, options.blockedSellerIds))
  );

  const filteredGimmicks = evaluated.filter(e => e.isGimmickPromo);
  const nonGimmick = evaluated.filter(e => !e.isGimmickPromo);
  const filteredScams = nonGimmick.filter(e => e.isObviousScam);
  const clean = nonGimmick.filter(e => !e.isObviousScam);

  // Cross-platform matching across clean items
  const comparisonClusters: CollationReport['comparisonClusters'] = [];
  const clusteredIds = new Set<string>();

  for (let i = 0; i < clean.length; i++) {
    const a = clean[i];
    const peers: CollatedListing['crossStorePeers'] = [];

    for (let j = 0; j < clean.length; j++) {
      if (i === j) continue;
      const b = clean[j];
      if (b.platform === a.platform) continue;
      if (titleSimilarity(a.title, b.title) >= 0.45) {
        peers.push({
          id: b.id,
          platform: b.platform,
          title: b.title,
          deliveredPrice: b.deliveredPrice,
          savingsDelta: roundMoney(a.deliveredPrice - b.deliveredPrice),
          url: b.url
        });
      }
    }

    peers.sort((x, y) => x.deliveredPrice - y.deliveredPrice);
    a.crossStorePeers = peers.slice(0, 3);

    if (peers.length > 0 && !clusteredIds.has(`${a.platform}:${a.id}`)) {
      const groupMembers = [a];
      clusteredIds.add(`${a.platform}:${a.id}`);
      for (const p of peers) {
        const matchObj = clean.find(c => c.id === p.id && c.platform === p.platform);
        if (matchObj && !clusteredIds.has(`${matchObj.platform}:${matchObj.id}`)) {
          groupMembers.push(matchObj);
          clusteredIds.add(`${matchObj.platform}:${matchObj.id}`);
        }
      }

      if (groupMembers.length >= 2) {
        groupMembers.sort((x, y) => x.deliveredPrice - y.deliveredPrice);
        const cheapest = groupMembers[0];
        const priciest = groupMembers[groupMembers.length - 1];
        const maxSavings = roundMoney(priciest.deliveredPrice - cheapest.deliveredPrice);

        if (maxSavings >= 0.5) {
          cheapest.isBestDeal = true;
          cheapest.bestDealReason = `Lowest across ${groupMembers.length} stores (save $${maxSavings.toFixed(2)})`;
          cheapest.dealRankScore += 18;
        }

        comparisonClusters.push({
          anchorTitle: cheapest.title,
          cheapestPlatform: cheapest.platform,
          cheapestDelivered: cheapest.deliveredPrice,
          priciestDelivered: priciest.deliveredPrice,
          maxSavings,
          listings: groupMembers
        });
      }
    }
  }

  // Highlight top overall value cards among clean items even when single-store
  if (clean.length > 0) {
    const sortedByDeal = [...clean].sort((a, b) => b.dealRankScore - a.dealRankScore);
    for (const top of sortedByDeal.slice(0, 3)) {
      if (!top.isBestDeal && top.safetyScore >= 75 && top.deliveredPrice > 0) {
        top.isBestDeal = true;
        top.bestDealReason =
          top.discountPercent && top.discountPercent >= 15
            ? `Clean ${top.discountPercent}% deal · Safety ${top.safetyScore}`
            : `Top safety & rating (${top.safetyScore}/100)`;
      }
    }
  }

  const pool = options.includeFilteredScams ? [...clean, ...filteredScams] : [...clean];
  const sortBy = options.sortBy ?? 'best_deal';
  pool.sort((a, b) => {
    switch (sortBy) {
      case 'delivered_low':
        return a.deliveredPrice - b.deliveredPrice || b.safetyScore - a.safetyScore;
      case 'delivered_high':
        return b.deliveredPrice - a.deliveredPrice || b.safetyScore - a.safetyScore;
      case 'rating':
        return (b.rating ?? -1) - (a.rating ?? -1) || a.deliveredPrice - b.deliveredPrice;
      case 'safety':
        return b.safetyScore - a.safetyScore || a.deliveredPrice - b.deliveredPrice;
      case 'best_deal':
      default:
        return (
          (b.isBestDeal ? 1 : 0) - (a.isBestDeal ? 1 : 0) ||
          b.dealRankScore - a.dealRankScore ||
          a.deliveredPrice - b.deliveredPrice
        );
    }
  });

  const countsByPlatform: Record<string, number> = {
    temu: 0,
    aliexpress: 0,
    dhgate: 0
  };
  for (const item of clean) {
    countsByPlatform[item.platform] = (countsByPlatform[item.platform] || 0) + 1;
  }

  comparisonClusters.sort((a, b) => b.maxSavings - a.maxSavings);

  return {
    visible: pool,
    filteredScams,
    filteredGimmicks,
    bestDeals: clean.filter(c => c.isBestDeal),
    comparisonClusters,
    totalScanned: matchingQuery.length,
    countsByPlatform
  };
}
