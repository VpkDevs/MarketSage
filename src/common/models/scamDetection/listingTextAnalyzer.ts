/**
 * Deterministic Listing Copy, Off-Platform Scam & Impossible-Spec Analyzer.
 *
 * Powers the `product_description_analysis` and `specification_anomalies`
 * heuristics defined in `DEFAULT_HEURISTICS`. Catches the most expensive
 * real-world scams on Temu, AliExpress, and DHgate:
 * - Off-platform payment / chat redirection (WhatsApp, Telegram, WeChat, Zelle,
 *   PayPal Friends & Family, crypto wallets — voids buyer protection!)
 * - Capacity-spoofed USB flash drives / SSDs / microSD cards (e.g. "16TB $12")
 * - Physically impossible power banks (e.g. "200,000mAh" under $40)
 * - Impossible 18650 Li-ion cells (> 4,200mAh)
 * - Inflated pocket flashlight lumen claims (100,000+ lumens)
 * - Fake native 4K/8K mini projectors under $50
 * - Fake solid 14k/18k/24k gold or natural diamond jewelry under $35
 * - Manipulative dark-pattern urgency pressure & title stuffing
 */
import { Product } from '../../types';

const OFF_PLATFORM_RULES: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\b(?:whats\s*app|wa\.me\/\d)/i, label: 'WhatsApp' },
  { pattern: /\b(?:telegram|t\.me\/[a-z0-9_]+)/i, label: 'Telegram' },
  { pattern: /\bwechat\b|\bwxid_/i, label: 'WeChat' },
  { pattern: /\b(?:zelle|cash\s*app|venmo|western\s*union|moneygram|wire\s*transfer)\b/i, label: 'direct wire/cash transfer' },
  { pattern: /\b(?:friends?\s*(?:and|&)\s*family|f\s*&\s*f)\b/i, label: 'PayPal Friends & Family' },
  { pattern: /\b(?:usdt|trc20|erc20|bitcoin|btc\s*wallet|crypto\s*only)\b/i, label: 'crypto payment' }
];

const URGENCY_SCAM_PHRASES = [
  /too good to be true/i,
  /send\s+message\s+before\s+order/i,
  /do\s+not\s+leave\s+photo\s+review/i,
  /don'?t\s+post\s+pictures?\s+in\s+review/i,
  /pay\s+outside\s+the\s+platform/i,
  /free\s+gift\s+for\s+5[\s-]?star/i,
  /refund\s+for\s+5[\s-]?star/i
];

export interface SpecAndCopyResult {
  score: number;
  findings: string[];
  assessed: boolean;
}

export class ListingTextAnalyzer {
  /** Analyze description quality, off-platform contact lures, and review-bribe wording. */
  analyzeDescription(product: Product): SpecAndCopyResult {
    const findings: string[] = [];
    let score = 0;

    const title = (product.title || '').trim();
    const desc = (product.description || '').trim();
    const combined = `${title}\n${desc}`;

    if (!title && !desc) {
      return { score: 0, findings: [], assessed: false };
    }

    // 1. Off-platform payment / messaging scam lures (HIGHEST priority)
    const offPlatformHits = OFF_PLATFORM_RULES
      .filter(rule => rule.pattern.test(combined))
      .map(rule => rule.label);
    if (offPlatformHits.length > 0) {
      score = Math.max(score, 0.92);
      findings.push(
        `Off-platform contact/payment risk (${offPlatformHits.join(', ')}) — paying outside the marketplace voids buyer protection`
      );
    }

    // 2. Hidden review-suppression / 5-star bribe phrases
    if (URGENCY_SCAM_PHRASES.some(p => p.test(combined))) {
      score = Math.max(score, 0.72);
      findings.push(
        'Listing uses review-suppression or off-platform ordering language ("don\'t post photos", "5-star refund", or similar)'
      );
    }

    // 3. Description completeness
    if (desc.length === 0) {
      score = Math.max(score, 0.45);
      findings.push('Limited product description');
    } else if (desc.length < 40) {
      score = Math.max(score, 0.35);
      findings.push('Very short product description — key materials or sizing may be missing');
    }

    // 4. Excessive exclamation / ALL-CAPS clickbait title
    const exclamations = (title.match(/!/g) || []).length;
    const letters = title.replace(/[^a-zA-Z]/g, '');
    const upperLetters = title.replace(/[^A-Z]/g, '');
    if (exclamations >= 3 || (letters.length >= 16 && upperLetters.length / letters.length > 0.85)) {
      score = Math.max(score, 0.38);
      findings.push('Title uses aggressive all-caps or heavy exclamation marks');
    }

    // 5. Dark-pattern countdown pressure detected on the page
    if (product.pageSignals?.hasCountdownTimer) {
      score = Math.max(score, 0.28);
      findings.push('Page displays a flash countdown timer — take your time comparing true cost');
    }

    return { score: Math.min(1, Number(score.toFixed(3))), findings, assessed: true };
  }

  /** Detect physically impossible or notoriously spoofed specs relative to price. */
  analyzeSpecifications(product: Product): SpecAndCopyResult {
    const findings: string[] = [];
    let score = 0;

    const specText = product.specifications
      ? Object.entries(product.specifications)
          .map(([k, v]) => `${k} ${v}`)
          .join(' ')
      : '';
    const text = `${product.title || ''} ${product.description || ''} ${specText}`;
    if (!text.trim()) {
      return { score: 0, findings: [], assessed: false };
    }

    const price = product.price?.current ?? 0;

    // 1. Capacity-spoofed USB flash drives / SSDs / microSD cards
    const isStorage =
      /\b(usb|flash\s*drive|thumb\s*drive|pen\s*drive|sd\s*card|micro\s*sd|tf\s*card|ssd|hard\s*drive|nvme|memory\s*card)\b/i.test(text) &&
      !/\b(case|bag|holder|enclosure|adapter|reader|cable|dock|sleeve)\b/i.test(product.title || '');
    if (isStorage) {
      const tbMatch = text.match(/\b(\d{1,3})\s*tb\b/i);
      if (tbMatch) {
        const tb = parseInt(tbMatch[1], 10);
        if (tb >= 2 && (price === 0 || price < tb * 28)) {
          score = Math.max(score, 0.94);
          findings.push(
            `Impossible storage spec: claims ${tb}TB drive${price > 0 ? ` for $${price.toFixed(2)}` : ''} — high risk of spoofed firmware that corrupts files`
          );
        }
      }
    }

    // 2. Physically impossible power bank capacities
    const isPowerBank = /\b(power\s*bank|portable\s*charger|battery\s*pack)\b/i.test(text);
    if (isPowerBank) {
      const mahMatch = text.match(/\b(\d{2,3}[,.]?\d{3}|\d{5,7})\s*mah\b/i);
      if (mahMatch) {
        const mah = parseInt(mahMatch[1].replace(/[,.]/g, ''), 10);
        if (mah >= 50000 && (price === 0 || price < 45)) {
          score = Math.max(score, 0.84);
          findings.push(
            `Inflated battery spec: claims ${mah.toLocaleString()}mAh power bank${price > 0 ? ` for $${price.toFixed(2)}` : ''} — real cells of that size cost far more and weigh several pounds`
          );
        }
      }
    }

    // 3. Impossible single 18650 lithium cell capacity (physics max ~4,000mAh)
    if (/\b18650\b/i.test(text)) {
      const cellMatch = text.match(/\b(\d{4,5})\s*mah\b/i);
      if (cellMatch) {
        const mah = parseInt(cellMatch[1], 10);
        if (mah > 4200 && mah < 40000) {
          score = Math.max(score, 0.88);
          findings.push(
            `Impossible 18650 battery claim (${mah.toLocaleString()}mAh) — genuine 18650 cells top out around 3,600–4,000mAh`
          );
        }
      }
    }

    // 4. Absurd flashlight lumen claims (100,000+ lumens)
    if (/\b(flashlight|torch|headlamp|spotlight)\b/i.test(text)) {
      const lumenMatch = text.match(/\b(\d{1,3}(?:,\d{3})+|\d{6,})\s*(?:lm|lumens?)\b/i);
      if (lumenMatch) {
        const lumens = parseInt(lumenMatch[1].replace(/,/g, ''), 10);
        if (lumens >= 100000) {
          score = Math.max(score, 0.68);
          findings.push(
            `Exaggerated flashlight rating (${lumens.toLocaleString()} lumens) — far beyond realistic handheld LED output`
          );
        }
      }
    }

    // 5. Fake solid gold / natural diamond under realistic melt/commodity cost
    const claimsSolidPrecious =
      /\b(solid\s+(?:24|22|18|14)k\s+gold|100%\s+real\s+(?:24|18|14)k\s+gold|natural\s+diamond\s+(?:ring|necklace|bracelet|earrings?))\b/i.test(text) &&
      !/\b(plated|filled|vermeil|tone|color|look|faux|cz|zirconia|moissanite|alloy|brass)\b/i.test(text);
    if (claimsSolidPrecious && price > 0 && price < 35) {
      score = Math.max(score, 0.88);
      findings.push(
        `Precious-metal red flag: claims solid gold or natural diamond for $${price.toFixed(2)} (far below raw material value)`
      );
    }

    // 6. Fake high-wattage tiny foldable solar panels
    if (/\bsolar\s*(?:panel|charger)\b/i.test(text)) {
      const wattMatch = text.match(/\b(\d{3,4})\s*w(?:att)?s?\b/i);
      if (wattMatch) {
        const watts = parseInt(wattMatch[1], 10);
        if (watts >= 300 && price > 0 && price < 45) {
          score = Math.max(score, 0.78);
          findings.push(
            `Unrealistic solar claim: ${watts}W panel for $${price.toFixed(2)} — genuine 300W+ panels are much larger and cost significantly more`
          );
        }
      }
    }

    // 7. Fake native 4K/8K mini projectors at toy pricing
    if (
      /\bprojector\b/i.test(text) &&
      /\b(?:native\s+(?:4k|8k)|8k\s+uhd)\b/i.test(text) &&
      price > 0 &&
      price < 60
    ) {
      score = Math.max(score, 0.72);
      findings.push(
        `Inflated projector spec: claims native 4K/8K for $${price.toFixed(2)} — budget mini projectors are usually 480p–720p native`
      );
    }

    return {
      score: Math.min(1, Number(score.toFixed(3))),
      findings,
      assessed: findings.length > 0 || specText.length > 0 || (product.title?.length ?? 0) >= 8
    };
  }
}
