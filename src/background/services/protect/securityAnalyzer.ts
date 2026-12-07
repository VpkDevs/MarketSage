import { Storage } from "../../../common/utils/storage";
import { Product } from "../../../common/types";
import { ScamDetectionModel } from "../../../common/models/scamDetectionModel";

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

export interface SecurityMetrics {
  /** 0..100 Safety Score (higher = safer). Retained as `riskScore` for API compatibility. */
  riskScore: number;
  warnings: string[];
  sellerTrust: number;
  /** Component-level signal breakdown shown transparently in Protect UI. */
  breakdown?: SecurityBreakdown;
}

export class SecurityAnalyzer {
  private static readonly SAFETY_WEIGHTS = {
    SCAM_HEURISTICS: 0.4,
    SELLER_TRUST: 0.35,
    PRICE_CONSISTENCY: 0.15,
    LISTING_QUALITY: 0.1
  };

  private static readonly SCAM_KEYWORDS = [
    "scam",
    "fraud",
    "fake",
    "offer",
    "money",
    "guarantee",
    "win",
    "prize",
    "urgent",
    "risk",
  ];

  private scamDetector: ScamDetectionModel;

  constructor() {
    this.scamDetector = new ScamDetectionModel();
  }

  async analyzeProduct(product: Product): Promise<SecurityMetrics> {
    const [scamAnalysis, sellerTrust, priceRisk, listingRisk, generatedWarnings] = await Promise.all([
      this.scamDetector.analyze({
        title: product.title,
        description: product.description ?? '',
        price: product.price.current,
        marketPrice: product.price.market,
        images: product.images,
        sellerId: product.seller?.id
      }),
      this.calculateSellerTrust(product.seller?.id ?? '', product.seller?.rating),
      this.analyzePriceRisk(product),
      this.analyzeListingQuality(product),
      this.generateWarnings(product)
    ]);

    const safetyScoreNormalized = this.calculateOverallSafety(
      scamAnalysis.probability,
      sellerTrust,
      priceRisk,
      listingRisk
    );
    const riskScore = Math.max(0, Math.min(100, Math.round(safetyScoreNormalized * 100)));
    const warnings = [...new Set([...scamAnalysis.riskFactors, ...generatedWarnings])];

    const verdict: SecurityBreakdown['verdict'] =
      riskScore >= 80 && warnings.length === 0
        ? 'strong'
        : riskScore >= 60
          ? 'moderate'
          : riskScore >= 40
            ? 'caution'
            : 'high_risk';

    return {
      riskScore,
      warnings,
      sellerTrust: Math.max(0, Math.min(100, Math.round(sellerTrust * 100))),
      breakdown: {
        scamCheck: Math.max(0, Math.min(100, Math.round((1 - scamAnalysis.probability) * 100))),
        sellerTrust: Math.max(0, Math.min(100, Math.round(sellerTrust * 100))),
        priceConsistency: Math.max(0, Math.min(100, Math.round((1 - priceRisk) * 100))),
        listingQuality: Math.max(0, Math.min(100, Math.round((1 - listingRisk) * 100))),
        verdict
      }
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
        : typeof pageRating === 'number' && Number.isFinite(pageRating) && pageRating > 0 && pageRating <= 5
          ? pageRating
          : null;

    if (effectiveRating === null) return 0.5; // Neutral default trust score for new/unrated sellers

    // Convert 0..5 star rating to 0..1 scale
    return Math.min(Math.max(effectiveRating / 5, 0), 1);
  }

  private async analyzePriceRisk(product: Product): Promise<number> {
    const priceHistory = await Storage.getPriceHistory(product.id);

    // Check for price anomalies against recorded history
    if (priceHistory.length > 0) {
      const prices = priceHistory
        .map((p) => p.current)
        .filter((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0);
      if (prices.length === 0) return 0.25;

      const avg = prices.reduce((a, b) => a + b, 0) / prices.length;
      const stdDev = Math.sqrt(
        prices.reduce((sq, n) => sq + Math.pow(n - avg, 2), 0) / prices.length
      );

      // Calculate z-score of current price; higher means more anomalous (0..1)
      const zScore = Math.abs((product.price.current - avg) / (stdDev || 1));
      return Math.min(zScore / 3, 1);
    }

    return 0.25; // Modest uncertainty for first-time products without history yet
  }

  private async analyzeListingQuality(product: Product): Promise<number> {
    let riskFactors = 0;
    const totalFactors = 5; // Increased total factors to include text scam keywords

    // Check for complete product information
    if (!product.description || product.description.length < 50) riskFactors++;
    if (!product.images || product.images.length === 0) riskFactors++;
    if (!product.title || product.title.length < 10) riskFactors++;

    // Check for suspicious patterns in text
    const suspiciousPatterns = [
      /too good to be true/i,
      /limited time only/i,
      /act now/i,
      /clearance sale/i,
    ];

    const text = `${product.title} ${product.description}`.toLowerCase();
    if (suspiciousPatterns.some((pattern) => pattern.test(text))) riskFactors++;

    const textScamKeywordsRisk = this.analyzeTextForScamKeywords(text);

    return (riskFactors + textScamKeywordsRisk) / totalFactors;
  }

  private analyzeTextForScamKeywords(text: string): number {
    let scamKeywordRiskFactor = 0;
    const scamKeywordMatches = SecurityAnalyzer.SCAM_KEYWORDS.filter(
      (keyword) => text.includes(keyword)
    ).length;
    scamKeywordRiskFactor = Math.min(
      1,
      scamKeywordMatches / SecurityAnalyzer.SCAM_KEYWORDS.length
    );
    return scamKeywordRiskFactor;
  }

  /**
   * Weighted 0..1 Safety Score where every term is monotonically aligned:
   * lower scam probability, higher seller trust, lower price anomaly risk,
   * and lower listing quality risk all raise the resulting score.
   */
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

    // Seller warnings (only when the product carries seller info)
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
        warnings.push("New seller with no rating history");
      } else if (effectiveRating < 4.0) {
        warnings.push("Seller has below average ratings");
      }
    }

    // Price warnings
    const priceHistory = await Storage.getPriceHistory(product.id);
    if (priceHistory.length > 0) {
      const avgPrice =
        priceHistory.reduce((sum, p) => sum + p.current, 0) /
        priceHistory.length;
      if (product.price.current < avgPrice * 0.5) {
        warnings.push("Price is suspiciously low compared to history");
      }
    }

    // Listing quality warnings
    if (!product.description || product.description.length < 50) {
      warnings.push("Limited product description");
    }
    if (!product.images || product.images.length === 0) {
      warnings.push("No product images available");
    }

    return warnings;
  }
}
