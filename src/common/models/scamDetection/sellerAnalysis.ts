/**
 * Deterministic Seller Trust & Store Risk Analyzer.
 *
 * Evaluates real persisted seller ratings, live extracted store metrics
 * (rating, positive feedback %, account age, total sales, catalog size,
 * dispute rate), user's local Trusted/Blocked seller flags, and generic
 * auto-generated throwaway store names (`Shop1103847291 Store`).
 * Zero `Math.random()`.
 */
import { Seller } from '../../types';
import { Storage } from '../../utils/storage';

const GENERIC_SHOP_NAME_PATTERN = /^(?:shop|store|seller|user|merchant)[\s_-]*\d{5,}(?:\s+store)?$/i;

export class SellerAnalysisEngine {
  async analyzeSeller(
    sellerId: string,
    seller?: Seller
  ): Promise<{
    score: number;
    reasons: string[];
    trustFlag?: 'trusted' | 'blocked';
  }> {
    let score = 0;
    const reasons: string[] = [];
    const normalizedId = (sellerId || seller?.id || '').trim();

    // 1. User's own Trusted / Blocked supplier list takes immediate priority
    if (normalizedId && normalizedId !== 'unknown') {
      try {
        const flag = await Storage.getSellerFlag(normalizedId);
        if (flag?.status === 'blocked') {
          return {
            score: 0.98,
            reasons: [
              `Blocked seller: you previously flagged "${flag.sellerName}" as a seller to avoid${flag.note ? ` (${flag.note})` : ''}`
            ],
            trustFlag: 'blocked'
          };
        }
        if (flag?.status === 'trusted') {
          return {
            score: 0.05,
            reasons: [],
            trustFlag: 'trusted'
          };
        }
      } catch {
        // Storage optional in isolated tests
      }
    }

    // 2. Resolve real rating from local history or live extracted seller object
    let storedRating: number | null = null;
    if (normalizedId && normalizedId !== 'unknown') {
      try {
        storedRating = await Storage.getSellerRating(normalizedId);
      } catch {
        storedRating = null;
      }
    }

    const liveRating =
      typeof seller?.rating === 'number' &&
      Number.isFinite(seller.rating) &&
      seller.rating > 0 &&
      seller.rating <= 5
        ? seller.rating
        : null;

    const effectiveRating =
      typeof storedRating === 'number' && storedRating > 0 ? storedRating : liveRating;

    if (effectiveRating === null) {
      score = Math.max(score, 0.55);
      reasons.push('New seller with no rating history');
    } else if (effectiveRating < 3.5) {
      score = Math.max(score, 0.78);
      reasons.push(`Seller has a low rating (${effectiveRating.toFixed(1)} out of 5)`);
    } else if (effectiveRating < 4.0) {
      score = Math.max(score, 0.52);
      reasons.push(`Seller has below-average rating (${effectiveRating.toFixed(1)} out of 5)`);
    } else if (
      effectiveRating === 5.0 &&
      typeof seller?.reviewCount === 'number' &&
      seller.reviewCount > 0 &&
      seller.reviewCount <= 5
    ) {
      score = Math.max(score, 0.35);
      reasons.push(`Perfect 5.0 rating is based on only ${seller.reviewCount} review${seller.reviewCount === 1 ? '' : 's'} (very small sample)`);
    }

    // 3. Real positive feedback % (AliExpress / DHgate baseline)
    if (
      typeof seller?.positiveFeedbackPercent === 'number' &&
      Number.isFinite(seller.positiveFeedbackPercent) &&
      seller.positiveFeedbackPercent >= 0 &&
      seller.positiveFeedbackPercent <= 100
    ) {
      if (seller.positiveFeedbackPercent < 85) {
        score = Math.max(score, 0.82);
        reasons.push(`Low store positive feedback (${seller.positiveFeedbackPercent.toFixed(1)}% — look for 93%+ when possible)`);
      } else if (seller.positiveFeedbackPercent < 91) {
        score = Math.max(score, 0.55);
        reasons.push(`Below-typical store positive feedback (${seller.positiveFeedbackPercent.toFixed(1)}%)`);
      }
    }

    // 4. Real account age & catalog-flood check
    let accountAgeDays =
      typeof seller?.accountAgeDays === 'number' && Number.isFinite(seller.accountAgeDays)
        ? seller.accountAgeDays
        : null;

    if (accountAgeDays === null && seller?.joinDate) {
      const joinMs = new Date(seller.joinDate).getTime();
      if (!Number.isNaN(joinMs)) {
        accountAgeDays = Math.max(0, Math.floor((Date.now() - joinMs) / 86_400_000));
      }
    }

    if (accountAgeDays !== null && accountAgeDays < 30) {
      score = Math.max(score, 0.58);
      reasons.push(`Seller account is only ${accountAgeDays} day${accountAgeDays === 1 ? '' : 's'} old (< 30 days)`);

      if (typeof seller?.listingCount === 'number' && seller.listingCount >= 50) {
        score = Math.max(score, 0.85);
        reasons.push(`New store (< 30 days) carrying ${seller.listingCount} listings — common pop-up scam pattern`);
      }
    }

    // 5. Generic auto-generated numeric store name (common AliExpress/DHgate throwaway pattern)
    const storeName = (seller?.name || '').trim();
    if (storeName && GENERIC_SHOP_NAME_PATTERN.test(storeName)) {
      const hasStrongSales = typeof seller?.totalSales === 'number' && seller.totalSales >= 500;
      if (!hasStrongSales) {
        score = Math.max(score, 0.56);
        reasons.push(`Generic auto-generated store name ("${storeName}") — common on unverified pop-up shops`);
      }
    }

    // 6. Dispute rate when reported
    if (typeof seller?.disputeRate === 'number' && seller.disputeRate > 0.05) {
      score = Math.max(score, 0.72);
      reasons.push(`Elevated seller dispute rate (${Math.round(seller.disputeRate * 100)}%)`);
    }

    return { score: Math.min(1, Number(score.toFixed(3))), reasons };
  }
}
