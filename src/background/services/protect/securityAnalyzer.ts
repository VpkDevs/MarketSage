import { Storage } from '../../../common/utils/storage';
import { Product } from '../../../common/types';
import { ScamDetectionModel } from '../../../common/models/scamDetectionModel';
import { CrossPlatformMatch } from '../../../common/models/scamDetection/crossPlatformVerifier';

export interface SecurityBreakdown {
  /** 0..100, higher = fewer scam heuristic patterns detected. */
  scamCheck: number;
  /** 0..100, higher = more trusted seller rating. */
  sellerTrust: number;
  /** 0..100, higher = price is consistent with recorded history. */
  priceConsistency: number;
  /** 0..100, higher = complete description, images, and clean copy. */
  listingQuality: number;
  /** Plain-language overall safety verdict derived from the score and warnings. */
  verdict: 'strong' | 'moderate' | 'caution' | 'high_risk';
}

export interface EvidenceCoverage {
  assessed: number;
  total: number;
  confidence: 'high' | 'medium' | 'limited';
  label: string;
}

export interface SecurityMetrics {
  /** 0..100 Safety Score (higher = safer). Retained as `riskScore` for API compatibility. */
  riskScore: number;
  warnings: string[];
  sellerTrust: number;
  /** Component-level signal breakdown shown transparently in Protect UI. */
  breakdown?: SecurityBreakdown;
  /** How many real checks had data on this listing. */
  evidenceCoverage?: EvidenceCoverage;
  /** Similar items previously viewed on OTHER marketplaces (strictly local). */
  crossPlatformMatches?: CrossPlatformMatch[];
  /** User's own saved seller flag if set. */
  sellerFlag?: 'trusted' | 'blocked' | null;
  /** Current price + extracted shipping cost when shipping is known. */
  trueDeliveredPrice?: number;
  /** One-line actionable guidance tailored to the strongest finding. */
  actionTip?: string;
}

export class SecurityAnalyzer {
  private static readonly SAFETY_WEIGHTS = {
    SCAM_HEURISTICS: 0.4,
    SELLER_TRUST: 0.35,
    PRICE_CONSISTENCY: 0.15,
    LISTING_QUALITY: 0.1
  };

  private static readonly SCAM_KEYWORDS = [
    'scam',
    'fraud',
    'fake',
    'offer',
    'money',
    'guarantee',
    'win',
    'prize',
    'urgent',
    'risk'
  ];

  private scamDetector: ScamDetectionModel;

  constructor() {
    this.scamDetector = new ScamDetectionModel();
  }

  async analyzeProduct(product: Product): Promise<SecurityMetrics> {
    const [scamAnalysis, sellerTrust, priceRisk, listingRisk, generatedWarnings] =
      await Promise.all([
        this.scamDetector.analyze({
          id: product.id,
          title: product.title,
          description: product.description ?? '',
          price: product.price.current,
          originalPrice: product.price.original,
          marketPrice: product.price.market,
          currency: product.price.currency,
          shippingCost: product.shippingCost,
          variantPrices: product.variantPrices,
          images: product.images,
          imageMetadata: product.imageMetadata,
          extractedReviews: product.extractedReviews,
          rating: product.rating,
          reviewCount: product.reviewCount,
          orderCount: product.orderCount,
          sellerId: product.seller?.id,
          seller: product.seller,
          brand: product.brand,
          platform: product.platform,
          specifications: product.specifications,
          pageSignals: product.pageSignals,
          categoryId: product.categoryId
        }),
        this.calculateSellerTrust(product.seller?.id ?? '', product.seller?.rating),
        this.analyzePriceRisk(product),
        this.analyzeListingQuality(product),
        this.generateWarnings(product)
      ]);

    const effectiveSellerTrust =
      scamAnalysis.sellerTrustFlag === 'blocked'
        ? 0.05
        : scamAnalysis.sellerTrustFlag === 'trusted'
          ? Math.max(sellerTrust, 0.9)
          : sellerTrust;

    const safetyScoreNormalized = this.calculateOverallSafety(
      scamAnalysis.probability,
      effectiveSellerTrust,
      priceRisk,
      listingRisk
    );
    let riskScore = Math.max(0, Math.min(100, Math.round(safetyScoreNormalized * 100)));

    // Hard safety-score ceiling when a critical scam indicator fires (e.g.
    // blocked seller, WhatsApp off-platform payment, fake 16TB USB drive,
    // counterfeit luxury brand at toy pricing, replica code-words).
    const maxSignal = scamAnalysis.maxSignal ?? 0;
    if (scamAnalysis.sellerTrustFlag === 'blocked') {
      riskScore = Math.min(riskScore, 15);
    } else if (maxSignal >= 0.92) {
      riskScore = Math.min(riskScore, 24);
    } else if (maxSignal >= 0.84) {
      riskScore = Math.min(riskScore, 38);
    }

    const warnings = [...new Set([...scamAnalysis.riskFactors, ...generatedWarnings])];

    const verdict: SecurityBreakdown['verdict'] =
      riskScore >= 80 && warnings.length === 0
        ? 'strong'
        : riskScore >= 60
          ? 'moderate'
          : riskScore >= 40
            ? 'caution'
            : 'high_risk';

    const assessed = scamAnalysis.assessedCount ?? 0;
    const total = Math.max(1, scamAnalysis.enabledCount ?? 7);
    const confidence: EvidenceCoverage['confidence'] =
      assessed >= 5 ? 'high' : assessed >= 3 ? 'medium' : 'limited';
    const evidenceCoverage: EvidenceCoverage = {
      assessed,
      total,
      confidence,
      label:
        confidence === 'high'
          ? `Strong page data (${assessed}/${total} checks read)`
          : confidence === 'medium'
            ? `Moderate page data (${assessed}/${total} checks read)`
            : `Limited page data (${assessed}/${total} checks read)`
    };

    const trueDeliveredPrice =
      typeof product.shippingCost === 'number' &&
      Number.isFinite(product.shippingCost) &&
      product.shippingCost > 0
        ? Math.round((product.price.current + product.shippingCost) * 100) / 100
        : undefined;

    return {
      riskScore,
      warnings,
      sellerTrust: Math.max(0, Math.min(100, Math.round(effectiveSellerTrust * 100))),
      breakdown: {
        scamCheck: Math.max(0, Math.min(100, Math.round((1 - Math.max(scamAnalysis.probability, maxSignal * 0.7)) * 100))),
        sellerTrust: Math.max(0, Math.min(100, Math.round(effectiveSellerTrust * 100))),
        priceConsistency: Math.max(0, Math.min(100, Math.round((1 - priceRisk) * 100))),
        listingQuality: Math.max(0, Math.min(100, Math.round((1 - listingRisk) * 100))),
        verdict
      },
      evidenceCoverage,
      crossPlatformMatches: scamAnalysis.crossPlatformMatches ?? [],
      sellerFlag: scamAnalysis.sellerTrustFlag ?? null,
      trueDeliveredPrice,
      actionTip: buildActionTip(verdict, warnings, trueDeliveredPrice)
    };
  }

  private async calculateSellerTrust(
    sellerId: string,
    pageRating?: number
  ): Promise<number> {
    const storedRating = sellerId ? await Storage.getSellerRating(sellerId) : null;
    const effectiveRating =
      typeof storedRating === 'number' && storedRating > 0
        ? storedRating
        : typeof pageRating === 'number' &&
            Number.isFinite(pageRating) &&
            pageRating > 0 &&
            pageRating <= 5
          ? pageRating
          : null;

    if (effectiveRating === null) return 0.5;
    return Math.min(Math.max(effectiveRating / 5, 0), 1);
  }

  private async analyzePriceRisk(product: Product): Promise<number> {
    const priceHistory = await Storage.getPriceHistory(product.id);

    if (priceHistory.length > 0) {
      const prices = priceHistory
        .map(p => p.current)
        .filter(n => typeof n === 'number' && Number.isFinite(n) && n >= 0);
      if (prices.length === 0) return 0.25;

      const avg = prices.reduce((a, b) => a + b, 0) / prices.length;
      const stdDev = Math.sqrt(
        prices.reduce((sq, n) => sq + Math.pow(n - avg, 2), 0) / prices.length
      );

      const zScore = Math.abs((product.price.current - avg) / (stdDev || 1));
      return Math.min(zScore / 3, 1);
    }

    return 0.2;
  }

  private async analyzeListingQuality(product: Product): Promise<number> {
    let riskFactors = 0;
    const totalFactors = 5;

    if (!product.description || product.description.length < 50) riskFactors++;
    if (!product.images || product.images.length === 0) riskFactors++;
    if (!product.title || product.title.length < 10) riskFactors++;

    const suspiciousPatterns = [
      /too good to be true/i,
      /limited time only/i,
      /act now/i,
      /clearance sale/i
    ];

    const text = `${product.title} ${product.description ?? ''}`.toLowerCase();
    if (suspiciousPatterns.some(pattern => pattern.test(text))) riskFactors++;

    const textScamKeywordsRisk = this.analyzeTextForScamKeywords(text);
    return Math.min(1, (riskFactors + textScamKeywordsRisk) / totalFactors);
  }

  private analyzeTextForScamKeywords(text: string): number {
    const scamKeywordMatches = SecurityAnalyzer.SCAM_KEYWORDS.filter(keyword =>
      text.includes(keyword)
    ).length;
    return Math.min(1, scamKeywordMatches / SecurityAnalyzer.SCAM_KEYWORDS.length);
  }

  private calculateOverallSafety(
    scamProbability: number,
    sellerTrust: number,
    priceAnomalyRisk: number,
    listingQualityRisk: number
  ): number {
    const clamp01 = (v: number) => Math.min(Math.max(Number.isFinite(v) ? v : 0, 0), 1);
    return (
      (1 - clamp01(scamProbability)) * SecurityAnalyzer.SAFETY_WEIGHTS.SCAM_HEURISTICS +
      clamp01(sellerTrust) * SecurityAnalyzer.SAFETY_WEIGHTS.SELLER_TRUST +
      (1 - clamp01(priceAnomalyRisk)) * SecurityAnalyzer.SAFETY_WEIGHTS.PRICE_CONSISTENCY +
      (1 - clamp01(listingQualityRisk)) * SecurityAnalyzer.SAFETY_WEIGHTS.LISTING_QUALITY
    );
  }

  private async generateWarnings(product: Product): Promise<string[]> {
    const warnings: string[] = [];

    if (product.seller) {
      const storedRating = await Storage.getSellerRating(product.seller.id);
      const effectiveRating =
        typeof storedRating === 'number' && storedRating > 0
          ? storedRating
          : typeof product.seller.rating === 'number' &&
              Number.isFinite(product.seller.rating) &&
              product.seller.rating > 0 &&
              product.seller.rating <= 5
            ? product.seller.rating
            : null;
      if (effectiveRating === null) {
        warnings.push('New seller with no rating history');
      } else if (effectiveRating < 4.0) {
        warnings.push('Seller has below average ratings');
      }
    }

    const priceHistory = await Storage.getPriceHistory(product.id);
    if (priceHistory.length > 0) {
      const avgPrice =
        priceHistory.reduce((sum, p) => sum + p.current, 0) / priceHistory.length;
      if (product.price.current < avgPrice * 0.5) {
        warnings.push('Price is suspiciously low compared to history');
      }
    }

    if (!product.description || product.description.length < 50) {
      warnings.push('Limited product description');
    }
    if (!product.images || product.images.length === 0) {
      warnings.push('No product images available');
    }

    return warnings;
  }
}

function buildActionTip(
  verdict: SecurityBreakdown['verdict'],
  warnings: string[],
  trueDeliveredPrice?: number
): string {
  const joined = warnings.join(' ').toLowerCase();
  if (joined.includes('blocked seller')) {
    return 'Skip this listing — you previously added this seller to your blocklist.';
  }
  if (joined.includes('off-platform')) {
    return 'Never pay via WhatsApp, Telegram, Zelle, or crypto — keep checkout inside the marketplace for buyer protection.';
  }
  if (joined.includes('impossible storage') || joined.includes('spoofed firmware')) {
    return 'Avoid ultra-cheap multi-TB drives — spoofed chips overwrite and destroy real files.';
  }
  if (joined.includes('counterfeit') || joined.includes('replica')) {
    return 'Verify official brand authorization before paying or reselling (counterfeits risk account bans).';
  }
  if (joined.includes('variant price trap')) {
    return 'Click the exact product option you want to confirm the real full-item price.';
  }
  if (trueDeliveredPrice !== undefined && joined.includes('shipping')) {
    return `Judge this deal by its $${trueDeliveredPrice.toFixed(2)} delivered price, not the headline price.`;
  }
  if (verdict === 'high_risk') {
    return 'Pause before buying — order a single low-risk sample or compare another verified store first.';
  }
  if (verdict === 'caution') {
    return 'Double-check buyer photo reviews and return terms before ordering.';
  }
  if (verdict === 'moderate') {
    return 'Solid baseline signals — review shipping time and exact variant sizing before checkout.';
  }
  return 'Clean baseline checks — still verify return window and seller sizing chart before paying.';
}
