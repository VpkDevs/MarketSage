import { ScamDetectionPreferences } from './scamDetection/userPreferences';
import {
  ExtractedImageMeta,
  ExtractedReview,
  PageRiskSignals,
  Platform,
  Product,
  ScamAnalysisResult,
  ScamHeuristic,
  Seller
} from '../types';

import { AnomalyDetectionEngine } from './scamDetection/anomalyDetection';
import { ImageAnalysisEngine } from './scamDetection/imageAnalysis';
import { SellerAnalysisEngine } from './scamDetection/sellerAnalysis';
import { CrossPlatformMatch, CrossPlatformVerifier } from './scamDetection/crossPlatformVerifier';
import { ReviewAnalyzer } from './scamDetection/reviewAnalyzer';
import { ListingTextAnalyzer } from './scamDetection/listingTextAnalyzer';

export interface ScamModelInput {
  id?: string;
  title: string;
  description: string;
  price: number;
  originalPrice?: number;
  marketPrice?: number;
  currency?: string;
  shippingCost?: number;
  variantPrices?: number[];
  images?: string[];
  imageMetadata?: ExtractedImageMeta[];
  extractedReviews?: ExtractedReview[];
  rating?: number;
  reviewCount?: number;
  orderCount?: number;
  sellerId?: string;
  seller?: Seller;
  brand?: string;
  platform?: Platform;
  specifications?: Record<string, string | number>;
  pageSignals?: PageRiskSignals;
  categoryId?: string;
  userId?: string;
}

export interface ExtendedScamAnalysisResult extends ScamAnalysisResult {
  assessedCount?: number;
  enabledCount?: number;
  maxSignal?: number;
  crossPlatformMatches?: CrossPlatformMatch[];
  sellerTrustFlag?: 'trusted' | 'blocked';
}

export class ScamDetectionModel {
  private anomalyDetector: AnomalyDetectionEngine;
  private imageAnalyzer: ImageAnalysisEngine;
  private sellerAnalyzer: SellerAnalysisEngine;
  private crossPlatformVerifier: CrossPlatformVerifier;
  private reviewAnalyzer: ReviewAnalyzer;
  private listingTextAnalyzer: ListingTextAnalyzer;
  private preferences: ScamDetectionPreferences;

  constructor() {
    this.anomalyDetector = new AnomalyDetectionEngine();
    this.imageAnalyzer = new ImageAnalysisEngine();
    this.sellerAnalyzer = new SellerAnalysisEngine();
    this.crossPlatformVerifier = new CrossPlatformVerifier();
    this.reviewAnalyzer = new ReviewAnalyzer();
    this.listingTextAnalyzer = new ListingTextAnalyzer();
    this.preferences = ScamDetectionPreferences.getInstance();
  }

  async analyze(data: ScamModelInput): Promise<ExtendedScamAnalysisResult> {
    const userId = data.userId || 'default';
    const userPrefs = await this.preferences.getUserPreferences(userId);
    const product: Product = this.prepareProductData(data);

    const { results: internalResults, crossPlatformMatches, sellerTrustFlag } =
      await this.runEnabledHeuristics(product, userPrefs.heuristics);

    const { probability, riskFactors, maxSignal, assessedCount, enabledCount } =
      this.calculateOverallProbability(internalResults, userPrefs.globalThreshold);

    const overallRiskLevel = this.determineRiskLevel(probability, maxSignal);
    const detailedResults = internalResults.map(({ assessed: _assessed, ...rest }) => rest);

    return {
      probability,
      riskFactors,
      detailedResults,
      overallRiskLevel,
      assessedCount,
      enabledCount,
      maxSignal,
      crossPlatformMatches,
      sellerTrustFlag
    };
  }

  private prepareProductData(data: ScamModelInput): Product {
    const seller: Seller | undefined = data.seller
      ? { ...data.seller, id: data.seller.id || data.sellerId || 'unknown' }
      : data.sellerId
        ? { id: data.sellerId }
        : undefined;

    return {
      id: data.id || `product-${Date.now()}`,
      title: data.title,
      description: data.description,
      price: {
        current: data.price,
        original: data.originalPrice,
        market: data.marketPrice,
        currency: data.currency || 'USD'
      },
      shippingCost: data.shippingCost,
      variantPrices: data.variantPrices,
      images: data.images || [],
      imageMetadata: data.imageMetadata,
      extractedReviews: data.extractedReviews,
      rating: data.rating,
      reviewCount: data.reviewCount,
      orderCount: data.orderCount,
      brand: data.brand,
      specifications: data.specifications,
      pageSignals: data.pageSignals,
      platform: data.platform || Platform.ALIEXPRESS,
      seller,
      categoryId: data.categoryId
    };
  }

  private async runEnabledHeuristics(
    product: Product,
    heuristics: ScamHeuristic[]
  ): Promise<{
    results: Array<{
      heuristicId: string;
      name: string;
      score: number;
      enabled: boolean;
      weight: number;
      findings: string[];
      assessed: boolean;
    }>;
    crossPlatformMatches: CrossPlatformMatch[];
    sellerTrustFlag?: 'trusted' | 'blocked';
  }> {
    let crossPlatformMatches: CrossPlatformMatch[] = [];
    let sellerTrustFlag: 'trusted' | 'blocked' | undefined;

    const results = await Promise.all(
      heuristics.map(async heuristic => {
        if (!heuristic.enabled) {
          return {
            heuristicId: heuristic.id,
            name: heuristic.name,
            score: 0,
            enabled: false,
            weight: heuristic.weight,
            findings: [],
            assessed: false
          };
        }
        const out = await this.runHeuristic(product, heuristic);
        if (out.matches && out.matches.length > 0) {
          crossPlatformMatches = out.matches;
        }
        if (out.trustFlag) {
          sellerTrustFlag = out.trustFlag;
        }
        return out.entry;
      })
    );

    return { results, crossPlatformMatches, sellerTrustFlag };
  }

  private async runHeuristic(
    product: Product,
    heuristic: ScamHeuristic
  ): Promise<{
    entry: {
      heuristicId: string;
      name: string;
      score: number;
      enabled: boolean;
      weight: number;
      findings: string[];
      assessed: boolean;
    };
    matches?: CrossPlatformMatch[];
    trustFlag?: 'trusted' | 'blocked';
  }> {
    let score = 0;
    let findings: string[] = [];
    let assessed = false;
    let matches: CrossPlatformMatch[] | undefined;
    let trustFlag: 'trusted' | 'blocked' | undefined;

    switch (heuristic.id) {
      case 'price_anomaly': {
        const result = await this.anomalyDetector.detectAnomalies(product);
        score = result.score;
        findings = result.anomalies.map(a => a.description);
        assessed = true;
        break;
      }
      case 'image_quality_analysis': {
        if (product.images && product.images.length > 0) {
          const result = await this.imageAnalyzer.analyzeProductImages(
            product.images,
            product.title,
            product.brand,
            product.imageMetadata
          );
          score = result.score;
          findings = result.issues.map(i => i.description);
          assessed = true;
        }
        break;
      }
      case 'seller_history_analysis': {
        if (product.seller?.id || product.seller?.name || product.seller?.rating) {
          const result = await this.sellerAnalyzer.analyzeSeller(
            product.seller?.id ?? '',
            product.seller
          );
          score = result.score;
          findings = result.reasons;
          trustFlag = result.trustFlag;
          assessed = true;
        }
        break;
      }
      case 'new_seller_large_inventory': {
        const age = product.seller?.accountAgeDays;
        const count = product.seller?.listingCount;
        if (typeof age === 'number' && typeof count === 'number') {
          assessed = true;
          if (age < 30 && count >= 50) {
            score = 0.85;
            findings = [
              `New store (${age} days old) with unusually large catalog (${count} listings)`
            ];
          }
        }
        break;
      }
      case 'review_pattern_analysis': {
        if (product.id) {
          const result = await this.reviewAnalyzer.analyzeReviews(
            product.id,
            product.extractedReviews,
            { rating: product.rating, reviewCount: product.reviewCount }
          );
          score = result.score;
          findings = result.issues;
          // Preserve compatibility with mocked ReviewAnalyzer tests that omit `assessed`
          assessed = (result as { assessed?: boolean }).assessed !== false;
        }
        break;
      }
      case 'cross_platform_verification': {
        const result = await this.crossPlatformVerifier.verify(product);
        score = result.score;
        findings = result.issues;
        matches = (result as { matches?: CrossPlatformMatch[] }).matches;
        assessed = (result as { assessed?: boolean }).assessed !== false;
        break;
      }
      case 'product_description_analysis': {
        const result = this.listingTextAnalyzer.analyzeDescription(product);
        score = result.score;
        findings = result.findings;
        assessed = result.assessed;
        break;
      }
      case 'specification_anomalies': {
        const result = this.listingTextAnalyzer.analyzeSpecifications(product);
        score = result.score;
        findings = result.findings;
        assessed = result.assessed;
        break;
      }
    }

    return {
      entry: {
        heuristicId: heuristic.id,
        name: heuristic.name,
        score,
        enabled: true,
        weight: heuristic.weight,
        findings,
        assessed
      },
      matches,
      trustFlag
    };
  }

  private calculateOverallProbability(
    results: Array<{
      heuristicId: string;
      name: string;
      score: number;
      enabled: boolean;
      weight: number;
      findings: string[];
      assessed: boolean;
    }>,
    globalThreshold: number
  ): {
    probability: number;
    riskFactors: string[];
    maxSignal: number;
    assessedCount: number;
    enabledCount: number;
  } {
    const enabledCount = results.filter(r => r.enabled).length;
    const assessedResults = results.filter(r => r.enabled && r.assessed);

    if (assessedResults.length === 0) {
      return {
        probability: 0,
        riskFactors: [],
        maxSignal: 0,
        assessedCount: 0,
        enabledCount
      };
    }

    let weightedSum = 0;
    let totalWeight = 0;

    for (const result of assessedResults) {
      weightedSum += result.score * result.weight;
      totalWeight += result.weight;
    }

    let probability = totalWeight > 0 ? weightedSum / totalWeight : 0;
    const thresholdFactor = globalThreshold / 70;
    probability = Math.min(1, probability * thresholdFactor);

    const riskFactors = [
      ...new Set(
        assessedResults
          .filter(r => r.score >= 0.45)
          .flatMap(r => r.findings)
      )
    ];

    const maxSignal = Math.max(...assessedResults.map(r => r.score));

    return {
      probability,
      riskFactors,
      maxSignal,
      assessedCount: assessedResults.length,
      enabledCount
    };
  }

  private determineRiskLevel(
    probability: number,
    maxSignal: number
  ): 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' {
    if (maxSignal >= 0.92) return 'CRITICAL';
    if (maxSignal >= 0.8 && probability < 0.6) return 'HIGH';
    if (probability < 0.3) return 'LOW';
    if (probability < 0.6) return 'MEDIUM';
    if (probability < 0.8) return 'HIGH';
    return 'CRITICAL';
  }
}
