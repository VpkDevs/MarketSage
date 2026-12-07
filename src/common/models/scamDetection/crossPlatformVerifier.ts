/**
 * Deterministic Cross-Platform Verifier & Counterfeit Brand Guard.
 *
 * 1. Compares the listing against REAL similar items you have viewed on the
 *    OTHER supported marketplaces (stored locally in `Storage.getProductCache()`).
 *    Surfaces concrete price savings/overpays with exact platform names & prices.
 * 2. Detects high-risk counterfeit / trademark claims using a deterministic
 *    brand floor table and replica terminology (`1:1`, `AAA+`, `super clone`).
 *
 * Zero `Math.random()`. Never claims cross-store discrepancies unless backed by
 * real locally cached listings.
 */
import { Product } from '../../types';
import { Storage } from '../../utils/storage';
import { titleSimilarity } from '../../utils/similarity';

export interface CrossPlatformMatch {
  id: string;
  title: string;
  platform: string;
  price: number;
  url?: string;
  similarity: number;
}

/** Realistic minimum authentic US retail floor prices for frequently counterfeited brands. */
const BRAND_AUTHENTIC_FLOOR_USD: Array<{ pattern: RegExp; label: string; minFloor: number }> = [
  { pattern: /\brolex\b/i, label: 'Rolex', minFloor: 3000 },
  { pattern: /\bpatek\s+philippe\b/i, label: 'Patek Philippe', minFloor: 8000 },
  { pattern: /\bcartier\b/i, label: 'Cartier', minFloor: 400 },
  { pattern: /\blouis\s+vuitton\b/i, label: 'Louis Vuitton', minFloor: 250 },
  { pattern: /\bchanel\b/i, label: 'Chanel', minFloor: 250 },
  { pattern: /\bherm[eè]s\b/i, label: 'Hermès', minFloor: 250 },
  { pattern: /\bgucci\b/i, label: 'Gucci', minFloor: 160 },
  { pattern: /\bprada\b/i, label: 'Prada', minFloor: 160 },
  { pattern: /\bbalenciaga\b/i, label: 'Balenciaga', minFloor: 180 },
  { pattern: /\bdior\b/i, label: 'Dior', minFloor: 160 },
  { pattern: /\bdyson\b/i, label: 'Dyson', minFloor: 140 },
  { pattern: /\biphone\s*(?:1[2-9]|2\d|pro|max)\b/i, label: 'iPhone', minFloor: 180 },
  { pattern: /\bairpods\s*(?:pro|max)?\b/i, label: 'AirPods', minFloor: 65 },
  { pattern: /\bnintendo\s+switch\b/i, label: 'Nintendo Switch', minFloor: 130 },
  { pattern: /\bmakita\b|\bdewalt\b|\bmilwaukee\b/i, label: 'Pro power tool brand', minFloor: 45 },
  { pattern: /\bbose\b/i, label: 'Bose', minFloor: 65 },
  { pattern: /\bray[\s-]?ban\b/i, label: 'Ray-Ban', minFloor: 65 },
  { pattern: /\boakley\b/i, label: 'Oakley', minFloor: 55 },
  { pattern: /\bair\s+jordan\b|\byeezy\b/i, label: 'Jordan/Yeezy', minFloor: 70 },
  { pattern: /\bthe\s+north\s+face\b/i, label: 'The North Face', minFloor: 50 },
  { pattern: /\bstanley\s+(?:quencher|tumbler|cup)\b/i, label: 'Stanley', minFloor: 22 }
];

/** Compatible-accessory phrases so a "$5 case for iPhone 16" is NOT falsely flagged as a fake iPhone. */
const ACCESSORY_EXCLUSION =
  /\b(case|cover|sleeve|protector|screen\s*guard|cable|charger|cord|adapter|strap|band|skin|sticker|decal|replacement\s*(?:part|filter|brush|pad|tip|lid|straw|battery|ear\s*tip)|stand|dock|mount|holder|bag|pouch|for\s+(?:iphone|airpods|apple|dyson|nintendo|switch|stanley|makita|dewalt|milwaukee|samsung|sony|bose|rolex)|compatible\s+with|fits?)\b/i;

const REPLICA_LANGUAGE =
  /\b(1\s*:\s*1\s*(?:copy|quality|rep|replica|grade)?|aaa\+?\s*(?:quality|grade|replica)?|super\s*clone|mirror\s*(?:quality|copy)|ua\s+batch|high\s+copy|top\s+grade\s+replica|knock[\s-]?off|with\s+original\s+logo\s+box|hidden\s+link)\b/i;

export class CrossPlatformVerifier {
  async verify(product: Product): Promise<{
    score: number;
    issues: string[];
    matches: CrossPlatformMatch[];
    assessed: boolean;
  }> {
    const issues: string[] = [];
    const matches: CrossPlatformMatch[] = [];
    let score = 0;
    let assessed = false;

    const current = product.price?.current ?? 0;
    const text = `${product.brand ?? ''} ${product.title ?? ''} ${product.description ?? ''}`;

    // 1. Replica / counterfeit language check
    if (REPLICA_LANGUAGE.test(text)) {
      assessed = true;
      score = Math.max(score, 0.85);
      issues.push(
        'Listing text uses replica/counterfeit terminology (e.g. "1:1", "AAA+", "super clone", or "hidden link")'
      );
    }

    // 2. Major brand vs. authentic price floor (skipping clear accessories like "case for iPhone")
    const titleAndBrand = `${product.brand ?? ''} ${product.title ?? ''}`;
    if (current > 0 && !ACCESSORY_EXCLUSION.test(titleAndBrand)) {
      for (const rule of BRAND_AUTHENTIC_FLOOR_USD) {
        if (rule.pattern.test(titleAndBrand) && current < rule.minFloor) {
          assessed = true;
          score = Math.max(score, 0.86);
          issues.push(
            `Counterfeit risk: claims "${rule.label}" for $${current.toFixed(2)} (well below typical authentic floor of ~$${rule.minFloor}+)`
          );
          break;
        }
      }
    }

    if (
      product.brand &&
      current > 0 &&
      current < 50 &&
      product.brand.toLowerCase().includes('luxury') &&
      score < 0.8
    ) {
      assessed = true;
      score = Math.max(score, 0.85);
      issues.push(
        `Product claims to be "${product.brand}" at $${current.toFixed(2)} — verify authenticity before buying`
      );
    }

    // 3. Compare against REAL locally cached items on other marketplaces
    try {
      const cache = await Storage.getProductCache();
      const crossPeers = Object.values(cache)
        .filter(
          p =>
            p &&
            p.id !== product.id &&
            String(p.platform) !== String(product.platform) &&
            typeof p.price?.current === 'number' &&
            p.price.current > 0
        )
        .map(p => ({
          product: p,
          similarity: titleSimilarity(p.title, product.title)
        }))
        .filter(entry => entry.similarity >= 0.35)
        .sort((a, b) => a.product.price.current - b.product.price.current);

      if (crossPeers.length > 0 && current > 0) {
        assessed = true;
        for (const entry of crossPeers.slice(0, 3)) {
          matches.push({
            id: entry.product.id,
            title: entry.product.title,
            platform: String(entry.product.platform),
            price: entry.product.price.current,
            url: entry.product.url,
            similarity: Math.round(entry.similarity * 100)
          });
        }

        const peerPrices = crossPeers.map(e => e.product.price.current).sort((a, b) => a - b);
        const mid = Math.floor(peerPrices.length / 2);
        const peerMedian =
          peerPrices.length % 2 === 0
            ? (peerPrices[mid - 1] + peerPrices[mid]) / 2
            : peerPrices[mid];

        const cheapest = crossPeers[0];
        if (current < peerMedian * 0.45) {
          score = Math.max(score, 0.68);
          issues.push(
            `Priced ${Math.round((1 - current / peerMedian) * 100)}% below similar listings you viewed on other marketplaces (median $${peerMedian.toFixed(2)})`
          );
        } else if (current > cheapest.product.price.current * 1.4 && current - cheapest.product.price.current >= 3) {
          score = Math.max(score, 0.45);
          issues.push(
            `You previously saw a similar listing cheaper on ${String(cheapest.product.platform)} ($${cheapest.product.price.current.toFixed(2)} vs $${current.toFixed(2)} here)`
          );
        }
      }
    } catch {
      // Storage optional in isolated tests
    }

    return {
      score: Math.min(1, Number(score.toFixed(3))),
      issues,
      matches,
      assessed
    };
  }
}
