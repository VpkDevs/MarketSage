/**
 * Deterministic Review Pattern & Manipulation Analyzer.
 *
 * Inspects real visible reviews extracted from the product page:
 * - Repetitive / copy-pasted text (Jaccard word overlap >= 0.75)
 * - Same-day review bursts (>= 60% of 4+ reviews on identical date text)
 * - Rating vs. sentiment contradiction (4–5 star ratings with defect words)
 * - Low verified-purchase ratio (< 40% verified across 4+ tagged reviews)
 * - Generic ultra-short praise flood (<= 3 words across >= 75% of 4+ reviews)
 * - Tiny sample caveat (5.0 average from 1–3 reviews)
 *
 * When a listing has zero extracted reviews and no review count, reports
 * `assessed: false` instead of fabricating fake alerts. Zero `Math.random()`.
 */
import { ExtractedReview } from '../../types';
import { titleSimilarity } from '../../utils/similarity';

const NEGATIVE_DEFECT_PATTERN =
  /\b(scam|fake|counterfeit|broken|damaged|garbage|trash|useless|terrible|worst|refund|never arrived|did not arrive|didn'?t arrive|empty box|wrong item|doesn'?t work|does not work|stopped working|ripoff|rip-off|fraud|poor quality|cheap plastic)\b/i;

function wordCount(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.length;
}

export class ReviewAnalyzer {
  async analyzeReviews(
    _productId: string,
    reviews?: ExtractedReview[],
    aggregate?: { rating?: number; reviewCount?: number }
  ): Promise<{
    score: number;
    issues: string[];
    assessed: boolean;
  }> {
    const issues: string[] = [];
    let score = 0;

    const validReviews = Array.isArray(reviews)
      ? reviews.filter(r => r && typeof r.text === 'string' && r.text.trim().length > 0)
      : [];

    const hasAggregate =
      typeof aggregate?.reviewCount === 'number' &&
      Number.isFinite(aggregate.reviewCount) &&
      aggregate.reviewCount >= 0;

    if (validReviews.length === 0 && !hasAggregate) {
      return { score: 0, issues: [], assessed: false };
    }

    // 1. Aggregate rating/count sanity checks
    if (hasAggregate) {
      const count = aggregate!.reviewCount!;
      const rating = aggregate?.rating;
      if (count === 0) {
        score = Math.max(score, 0.45);
        issues.push('This listing has zero customer reviews so far');
      } else if (typeof rating === 'number' && rating >= 4.95 && count <= 3) {
        score = Math.max(score, 0.35);
        issues.push(`Near-perfect ${rating.toFixed(1)}★ rating rests on only ${count} review${count === 1 ? '' : 's'}`);
      } else if (typeof rating === 'number' && rating > 0 && rating < 3.4 && count >= 5) {
        score = Math.max(score, 0.78);
        issues.push(`Low product rating (${rating.toFixed(1)}★ across ${count} reviews)`);
      }
    }

    // 2. Duplicate / copy-pasted review text check (pairwise similarity)
    if (validReviews.length >= 3) {
      const sample = validReviews.slice(0, 25);
      let duplicatePairs = 0;
      const flagged = new Set<number>();

      for (let i = 0; i < sample.length; i++) {
        const a = sample[i].text.trim().toLowerCase();
        if (wordCount(a) < 4) continue;
        for (let j = i + 1; j < sample.length; j++) {
          const b = sample[j].text.trim().toLowerCase();
          if (wordCount(b) < 4) continue;
          if (a === b || titleSimilarity(a, b) >= 0.75) {
            duplicatePairs += 1;
            flagged.add(i);
            flagged.add(j);
          }
        }
      }

      if (duplicatePairs >= 2 || flagged.size >= 3) {
        score = Math.max(score, 0.78);
        issues.push(
          `${flagged.size} of ${sample.length} visible reviews use identical or near-identical wording`
        );
      } else if (duplicatePairs === 1) {
        score = Math.max(score, 0.48);
        issues.push('Two visible reviews share nearly identical text');
      }
    }

    // 3. Same-day review burst check
    const dated = validReviews
      .map(r => r.dateText?.trim().toLowerCase())
      .filter((d): d is string => Boolean(d && d.length >= 4));
    if (dated.length >= 4) {
      const counts = new Map<string, number>();
      for (const d of dated) {
        counts.set(d, (counts.get(d) ?? 0) + 1);
      }
      const maxSameDay = Math.max(...counts.values());
      const ratio = maxSameDay / dated.length;
      if (maxSameDay >= 4 && ratio >= 0.6) {
        score = Math.max(score, 0.76);
        issues.push(
          `Review burst: ${maxSameDay} of ${dated.length} visible reviews were posted on the exact same date`
        );
      }
    }

    // 4. Rating vs. text sentiment mismatch (high stars praising nothing / describing defects)
    const mismatched = validReviews.filter(
      r =>
        typeof r.rating === 'number' &&
        r.rating >= 4 &&
        NEGATIVE_DEFECT_PATTERN.test(r.text)
    );
    if (mismatched.length >= 2 || (mismatched.length === 1 && validReviews.length <= 3)) {
      score = Math.max(score, 0.64);
      issues.push(
        `${mismatched.length} high-star review${mismatched.length === 1 ? '' : 's'} describe defects or delivery problems`
      );
    }

    // 5. Verified purchase ratio check (only when the page exposes verified tags)
    const tagged = validReviews.filter(r => typeof r.verified === 'boolean');
    if (tagged.length >= 4) {
      const verifiedCount = tagged.filter(r => r.verified === true).length;
      if (verifiedCount / tagged.length < 0.4) {
        score = Math.max(score, 0.56);
        issues.push(
          `Low verified-purchase share (${verifiedCount} of ${tagged.length} tagged reviews)`
        );
      }
    }

    // 6. Generic ultra-short praise flood
    if (validReviews.length >= 4) {
      const shortCount = validReviews.filter(r => wordCount(r.text) <= 3).length;
      if (shortCount / validReviews.length >= 0.75) {
        score = Math.max(score, 0.42);
        issues.push(
          `${shortCount} of ${validReviews.length} visible reviews are 3 words or shorter — little real buyer detail`
        );
      }
    }

    return {
      score: Math.min(1, Number(score.toFixed(3))),
      issues,
      assessed: true
    };
  }
}
