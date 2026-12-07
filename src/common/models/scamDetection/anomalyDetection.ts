/**
 * Deterministic Price Anomaly, Fake-Discount & Bait-and-Switch Detector.
 *
 * Uses strictly real observed inputs (current price, listed original price,
 * explicit or peer-cached market reference, recorded per-product history,
 * extracted shipping cost, and visible variant prices). Zero randomness.
 */
import { Anomaly, Product } from '../../types';
import { Storage } from '../../utils/storage';
import { isSimilarTitle } from '../../utils/similarity';

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

export class AnomalyDetectionEngine {
  async detectAnomalies(product: Product): Promise<{
    score: number;
    anomalies: Anomaly[];
  }> {
    const anomalies: Anomaly[] = [];
    let score = 0;

    const current = product.price?.current;
    if (typeof current !== 'number' || !Number.isFinite(current) || current <= 0) {
      return { score: 0, anomalies };
    }

    // 1. Explicit market reference OR local peer-group median (>= 2 other similar viewed listings)
    let referencePrice =
      typeof product.price.market === 'number' &&
      Number.isFinite(product.price.market) &&
      product.price.market > 0
        ? product.price.market
        : null;
    let referenceLabel = 'market price';

    if (referencePrice === null) {
      try {
        const cache = await Storage.getProductCache();
        const peerPrices = Object.values(cache)
          .filter(
            p =>
              p &&
              p.id !== product.id &&
              typeof p.price?.current === 'number' &&
              p.price.current > 0 &&
              isSimilarTitle(p.title, product.title)
          )
          .map(p => p.price.current);

        if (peerPrices.length >= 2) {
          referencePrice = median(peerPrices);
          referenceLabel = `median of ${peerPrices.length} similar viewed listings ($${referencePrice.toFixed(2)})`;
        }
      } catch {
        // Storage optional in isolated tests
      }
    }

    if (referencePrice !== null && referencePrice > 0) {
      const priceRatio = current / referencePrice;
      if (priceRatio < 0.35) {
        score = Math.max(score, 0.9);
        anomalies.push({
          type: 'PRICE_ANOMALY',
          severity: 0.9,
          description: `Price is drastically low (${Math.round(priceRatio * 100)}% of ${referenceLabel})`
        });
      } else if (priceRatio < 0.5) {
        score = Math.max(score, 0.8);
        anomalies.push({
          type: 'PRICE_ANOMALY',
          severity: 0.8,
          description: `Price is suspiciously low (${Math.round(priceRatio * 100)}% of ${referenceLabel})`
        });
      } else if (priceRatio > 1.75) {
        score = Math.max(score, 0.65);
        anomalies.push({
          type: 'PRICE_ANOMALY',
          severity: 0.65,
          description: `Price is unusually high (${Math.round(priceRatio * 100)}% of ${referenceLabel})`
        });
      } else if (priceRatio > 1.5) {
        score = Math.max(score, 0.5);
        anomalies.push({
          type: 'PRICE_ANOMALY',
          severity: 0.5,
          description: `Price is above typical range (${Math.round(priceRatio * 100)}% of ${referenceLabel})`
        });
      }
    }

    // 2. Fake strikethrough / anchor-price inflation check
    const original = product.price.original;
    if (typeof original === 'number' && Number.isFinite(original) && original > current) {
      const discountRatio = 1 - current / original;
      const discountPct = Math.round(discountRatio * 100);
      if (discountRatio >= 0.85) {
        score = Math.max(score, 0.78);
        anomalies.push({
          type: 'DISCOUNT_ANOMALY',
          severity: 0.78,
          description: `Extreme strikethrough discount (${discountPct}% off $${original.toFixed(2)}) — classic fake anchor pricing`
        });
      } else if (discountRatio > 0.7) {
        score = Math.max(score, 0.65);
        anomalies.push({
          type: 'DISCOUNT_ANOMALY',
          severity: 0.65,
          description: `Unusually high discount (${discountPct}% off $${original.toFixed(2)}) — verify the "original" price is real`
        });
      }
    }

    // 3. Compare listed "original" price & current price against recorded local history
    if (product.id && product.id !== 'unknown') {
      try {
        const history = await Storage.getPriceHistory(product.id);
        const pastPrices = history
          .map(h => h.current)
          .filter(n => typeof n === 'number' && Number.isFinite(n) && n > 0);
        if (pastPrices.length >= 2) {
          const histMax = Math.max(...pastPrices);
          const histMed = median(pastPrices);

          if (original && original > histMax * 1.5 && original - histMax >= 5) {
            score = Math.max(score, 0.72);
            anomalies.push({
              type: 'FAKE_ORIGINAL_PRICE',
              severity: 0.72,
              description: `Inflated strikethrough price: listed "was $${original.toFixed(2)}" is ${Math.round((original / histMax) * 100)}% of the highest price recorded on your device ($${histMax.toFixed(2)})`
            });
          }

          if (current < histMed * 0.5) {
            score = Math.max(score, 0.75);
            anomalies.push({
              type: 'HISTORY_CRASH',
              severity: 0.75,
              description: `Sharp price drop: $${current.toFixed(2)} is ${Math.round((current / histMed) * 100)}% of your recorded median ($${histMed.toFixed(2)})`
            });
          } else if (current > histMed * 1.8) {
            score = Math.max(score, 0.55);
            anomalies.push({
              type: 'HISTORY_SPIKE',
              severity: 0.55,
              description: `Sharp price spike: $${current.toFixed(2)} is ${Math.round((current / histMed) * 100)}% of your recorded median ($${histMed.toFixed(2)})`
            });
          }
        }
      } catch {
        // Storage optional in isolated tests
      }
    }

    // 4. Hidden shipping fee bait-and-switch (e.g. $1.99 item + $18.00 shipping)
    if (
      typeof product.shippingCost === 'number' &&
      Number.isFinite(product.shippingCost) &&
      product.shippingCost >= 5
    ) {
      const shipRatio = product.shippingCost / current;
      if (shipRatio >= 1.5) {
        score = Math.max(score, 0.72);
        anomalies.push({
          type: 'HIDDEN_SHIPPING',
          severity: 0.72,
          description: `Shipping fee bait: $${product.shippingCost.toFixed(2)} shipping is ${shipRatio.toFixed(1)}× the $${current.toFixed(2)} item price ($${(current + product.shippingCost).toFixed(2)} delivered)`
        });
      } else if (shipRatio >= 0.75) {
        score = Math.max(score, 0.52);
        anomalies.push({
          type: 'HIGH_SHIPPING',
          severity: 0.52,
          description: `High shipping markup: $${product.shippingCost.toFixed(2)} shipping brings true delivered cost to $${(current + product.shippingCost).toFixed(2)}`
        });
      }
    }

    // 5. Accessory / variant price trap (e.g. headline shows $1.99 cable on a $60 headphone listing)
    if (Array.isArray(product.variantPrices) && product.variantPrices.length >= 2) {
      const valid = product.variantPrices.filter(v => Number.isFinite(v) && v > 0);
      if (valid.length >= 2) {
        const minV = Math.min(...valid);
        const maxV = Math.max(...valid);
        if (maxV >= 15 && maxV / minV >= 4) {
          score = Math.max(score, 0.62);
          anomalies.push({
            type: 'VARIANT_PRICE_TRAP',
            severity: 0.62,
            description: `Variant price trap: options range from $${minV.toFixed(2)} to $${maxV.toFixed(2)} — check that the selected option is the full product, not a spare part or case`
          });
        }
      }
    }

    return { score: Math.min(1, Number(score.toFixed(3))), anomalies };
  }
}
