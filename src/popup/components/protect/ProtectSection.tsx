import React from 'react';
import styles from '../../styles/App.module.css';
import { SecurityMetrics } from '../../../background/services/protect/securityAnalyzer';
import { ScamExplanation } from '../../../background/services/protect/scamExplainer';
import { Product } from '../../../common/types';
import { upsertCartItem } from '../../../common/services/sourcingCart';
import { ActiveSourcingSeed } from '../source/SourceSection';

interface ProtectSectionProps {
  isActive: boolean;
  onSendToCalculator?: (seed: Omit<ActiveSourcingSeed, 'nonce'>) => void;
  onCartCountChange?: (count: number) => void;
}

export const ProtectSection: React.FC<ProtectSectionProps> = ({
  isActive,
  onSendToCalculator,
  onCartCountChange
}) => {
  const [metrics, setMetrics] = React.useState<SecurityMetrics | null>(null);
  const [product, setProduct] = React.useState<Product | null>(null);
  const [productId, setProductId] = React.useState<string | null>(null);
  const [explanation, setExplanation] = React.useState<ScamExplanation | null>(null);
  const [explaining, setExplaining] = React.useState(false);
  const [explainError, setExplainError] = React.useState<string | null>(null);
  const [savedToCart, setSavedToCart] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (isActive) {
      fetchSecurityMetrics();
    }
  }, [isActive]);

  const fetchSecurityMetrics = async () => {
    try {
      setLoading(true);
      setError(null);

      // Get current tab to analyze
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) throw new Error('No active tab found');

      // Request analysis from background service
      const response = await chrome.runtime.sendMessage({
        type: 'ANALYZE_CURRENT_PAGE'
      });

      if (!response?.success) {
        throw new Error(response?.error || 'Failed to analyze page');
      }

      setMetrics(response.data.security);
      setProduct(response.data.product ?? null);
      setProductId(response.data.product?.id ?? null);
      setExplanation(null);
      setExplainError(null);
      setSavedToCart(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
      console.error('ProtectSection Error:', err);
    } finally {
      setLoading(false);
    }
  };

  const explainRisk = async () => {
    if (!productId) return;
    try {
      setExplaining(true);
      setExplainError(null);
      const response = await chrome.runtime.sendMessage({
        type: 'EXPLAIN_RISK',
        productId
      });
      if (!response?.success) {
        throw new Error(response?.error || 'Failed to explain this listing');
      }
      setExplanation(response.data as ScamExplanation);
    } catch (err) {
      setExplainError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setExplaining(false);
    }
  };

  const handleSaveToCart = async () => {
    if (!product || !metrics) return;
    const next = await upsertCartItem({
      id: product.id,
      title: product.title || 'Marketplace Listing',
      platform: String(product.platform),
      unitPrice: product.price?.current ?? 0,
      currency: product.price?.currency || 'USD',
      safetyScore: metrics.riskScore,
      sellerName: product.seller?.name,
      url: product.url
    });
    setSavedToCart(true);
    onCartCountChange?.(next.length);
  };

  const handleCheckProfit = () => {
    if (!product || !onSendToCalculator) return;
    onSendToCalculator({
      id: product.id,
      title: product.title || 'Marketplace Listing',
      platform: String(product.platform),
      unitPrice: product.price?.current ?? 0,
      currency: product.price?.currency || 'USD',
      sellerName: product.seller?.name,
      safetyScore: metrics?.riskScore,
      url: product.url
    });
  };

  if (!isActive) return null;

  return (
    <div className={styles.section} role="tabpanel" id="panel-protect" aria-labelledby="tab-protect">
      <div className={styles.sectionHeaderRow}>
        <h2>Security Dashboard</h2>
        {!loading && !error && (
          <button
            type="button"
            className={styles.ghostButton}
            onClick={fetchSecurityMetrics}
            title="Re-scan current page"
          >
            Refresh
          </button>
        )}
      </div>

      {loading && (
        <div className={styles.loading} role="status" aria-live="polite">
          <div className={styles.spinner} aria-hidden="true"></div>
          <p>Analyzing security metrics...</p>
        </div>
      )}

      {error && (
        <div className={styles.error} role="alert">
          <p>{error}</p>
          <p className={styles.errorHint}>
            Open a product page on Temu, AliExpress, or DHgate to scan it live — or use
            the <strong>Source</strong> tab anytime to calculate profit offline.
          </p>
          <button
            type="button"
            onClick={fetchSecurityMetrics}
            className={styles.retryButton}
          >
            Retry Analysis
          </button>
        </div>
      )}

      {!loading && !error && metrics && (
        <div className={styles.protectContent}>
          {product && (product.title || product.platform) && (
            <div className={styles.productBanner}>
              <div className={styles.productBannerTop}>
                {product.platform && (
                  <span className={styles.platformBadge}>{product.platform}</span>
                )}
                {typeof product.price?.current === 'number' && product.price.current > 0 && (
                  <span className={styles.bannerPrice}>
                    ${product.price.current.toFixed(2)}
                  </span>
                )}
              </div>
              {product.title && (
                <div className={styles.productBannerTitle}>{product.title}</div>
              )}
              <div className={styles.quickActionRow}>
                {onSendToCalculator && (
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    onClick={handleCheckProfit}
                  >
                    Check Profit
                  </button>
                )}
                <button
                  type="button"
                  className={`${styles.secondaryButton} ${savedToCart ? styles.watchButtonActive : ''}`}
                  onClick={handleSaveToCart}
                >
                  {savedToCart ? '✓ In Cart' : '+ Save to Cart'}
                </button>
              </div>
            </div>
          )}

          <div className={styles.scorePair}>
            <div className={styles.metricCard}>
              <h3>Risk Assessment</h3>
              <div className={`${styles.score} ${getRiskScoreClass(metrics.riskScore)}`}>
                {metrics.riskScore}
                <span className={styles.scoreLabel}>Safety Score</span>
              </div>
            </div>

            <div className={styles.metricCard}>
              <h3>Seller Trust</h3>
              <div className={`${styles.score} ${getTrustScoreClass(metrics.sellerTrust)}`}>
                {metrics.sellerTrust}
                <span className={styles.scoreLabel}>Trust Score</span>
              </div>
            </div>
          </div>

          {metrics.breakdown && (
            <div className={styles.metricCard}>
              <h3>Signal Breakdown</h3>
              <div className={styles.breakdownList}>
                <BreakdownBar label="Scam pattern check" value={metrics.breakdown.scamCheck} />
                <BreakdownBar label="Seller rating trust" value={metrics.breakdown.sellerTrust} />
                <BreakdownBar
                  label="Price consistency"
                  value={metrics.breakdown.priceConsistency}
                />
                <BreakdownBar label="Listing completeness" value={metrics.breakdown.listingQuality} />
              </div>
            </div>
          )}

          {metrics.warnings.length > 0 && (
            <div className={styles.warningsCard} role="region" aria-label="Security Alerts">
              <h3>Security Alerts ({metrics.warnings.length})</h3>
              <ul className={styles.warningsList}>
                {metrics.warnings.map((warning, index) => (
                  <li key={index} className={styles.warningItem}>
                    <span className={styles.warningIcon} aria-hidden="true">⚠️</span>
                    {warning}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {metrics.warnings.length === 0 && (
            <div className={styles.safeCard} role="status">
              <span className={styles.safeIcon} aria-hidden="true">✓</span>
              <p>No security concerns detected</p>
            </div>
          )}

          <div className={styles.explanationCard}>
            <h3>Why this score?</h3>
            {!explanation && (
              <button
                type="button"
                className={styles.explainButton}
                onClick={explainRisk}
                disabled={explaining || !productId}
              >
                {explaining ? 'Writing explanation…' : 'Explain in plain language'}
              </button>
            )}
            {explainError && (
              <p className={styles.errorText} role="alert">
                {explainError}
              </p>
            )}
            {explanation && (
              <div role="status" aria-live="polite">
                <p className={styles.explanationSummary}>{explanation.summary}</p>
                <ul className={styles.explanationList}>
                  {explanation.points.map((point, index) => (
                    <li key={index}>{point}</li>
                  ))}
                </ul>
                <span className={styles.explanationSource}>
                  {explanation.source === 'ai'
                    ? 'Written by AI using your Gemini key'
                    : explanation.errorCode && explanation.errorCode !== 'BYOK_KEY_MISSING'
                      ? `Built-in explanation — AI unavailable (${explanation.errorCode}): ${explanation.errorMessage ?? 'Gemini request failed'}`
                      : 'Built-in explanation (no AI key set)'}
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const BreakdownBar: React.FC<{ label: string; value: number }> = ({ label, value }) => {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  const fillClass =
    clamped >= 75
      ? styles.barFillHigh
      : clamped >= 50
        ? styles.barFillMid
        : styles.barFillLow;

  return (
    <div className={styles.breakdownRow}>
      <div className={styles.breakdownMeta}>
        <span>{label}</span>
        <span className={styles.breakdownValue}>{clamped}/100</span>
      </div>
      <div
        className={styles.barTrack}
        role="progressbar"
        aria-label={label}
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className={`${styles.barFill} ${fillClass}`} style={{ width: `${clamped}%` }} />
      </div>
    </div>
  );
};

// Utility functions for styling
const getRiskScoreClass = (score: number): string => {
  if (score >= 80) return styles.scoreExcellent;
  if (score >= 60) return styles.scoreGood;
  if (score >= 40) return styles.scoreFair;
  return styles.scorePoor;
};

const getTrustScoreClass = (score: number): string => {
  if (score >= 80) return styles.scoreExcellent;
  if (score >= 60) return styles.scoreGood;
  if (score >= 40) return styles.scoreFair;
  return styles.scorePoor;
};

export default ProtectSection;
