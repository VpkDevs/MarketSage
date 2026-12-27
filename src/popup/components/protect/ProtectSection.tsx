import React from 'react';
import styles from '../../styles/App.module.css';
import { SecurityMetrics } from '../../../background/services/protect/securityAnalyzer';
import {
  ScamExplanation,
  signalsFromAnalysis
} from '../../../background/services/protect/scamExplainer';
import { Platform, Product } from '../../../common/types';
import { upsertCartItem } from '../../../common/services/sourcingCart';
import { buildResaleCompLinks } from '../../../common/services/sourcingCalculator';
import { openSafeExternalUrl } from '../../../common/utils/safeUrl';
import { ActiveSourcingSeed } from '../source/SourceSection';

interface ProtectSectionProps {
  isActive: boolean;
  onSendToCalculator?: (seed: Omit<ActiveSourcingSeed, 'nonce'>) => void;
  onCartCountChange?: (count: number) => void;
}

const SAMPLE_SCAM_DRAFT = {
  title: '16TB High Speed USB 3.0 Flash Drive — 92% OFF FLASH SALE!!!',
  price: '11.99',
  originalPrice: '149.99',
  shipping: '9.50',
  sellerName: 'Shop1103847291 Store',
  sellerRating: '',
  description: 'Message us on WhatsApp before order for discount! Do not leave photo review.'
};

const VERDICT_LABEL: Record<
  NonNullable<SecurityMetrics['breakdown']>['verdict'],
  { text: string; cls: string }
> = {
  strong: { text: 'Looks Good', cls: 'verdictStrong' },
  moderate: { text: 'Check Details', cls: 'verdictSolid' },
  caution: { text: 'Caution', cls: 'verdictThin' },
  high_risk: { text: 'High Risk', cls: 'verdictLoss' }
};

export const ProtectSection: React.FC<ProtectSectionProps> = ({
  isActive,
  onSendToCalculator,
  onCartCountChange
}) => {
  const [metrics, setMetrics] = React.useState<SecurityMetrics | null>(null);
  const [product, setProduct] = React.useState<Product | null>(null);
  const [productId, setProductId] = React.useState<string | null>(null);
  const [isManualResult, setIsManualResult] = React.useState(false);
  const [explanation, setExplanation] = React.useState<ScamExplanation | null>(null);
  const [explaining, setExplaining] = React.useState(false);
  const [explainError, setExplainError] = React.useState<string | null>(null);
  const [savedToCart, setSavedToCart] = React.useState(false);
  const [reportNotice, setReportNotice] = React.useState<string | null>(null);
  const [sellerFlag, setSellerFlag] = React.useState<'trusted' | 'blocked' | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // Offline quick-check state (lets buyers inspect ANY pasted listing even off-site)
  const [showManual, setShowManual] = React.useState(false);
  const [mTitle, setMTitle] = React.useState('');
  const [mPrice, setMPrice] = React.useState('');
  const [mOriginal, setMOriginal] = React.useState('');
  const [mShipping, setMShipping] = React.useState('');
  const [mSeller, setMSeller] = React.useState('');
  const [mRating, setMRating] = React.useState('');
  const [mDesc, setMDesc] = React.useState('');

  React.useEffect(() => {
    if (isActive) {
      fetchSecurityMetrics();
    }
  }, [isActive]);

  const fetchSecurityMetrics = async () => {
    try {
      setLoading(true);
      setError(null);
      setIsManualResult(false);

      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) throw new Error('No active tab found');

      const response = await chrome.runtime.sendMessage({
        type: 'ANALYZE_CURRENT_PAGE'
      });

      if (!response?.success) {
        throw new Error(response?.error || 'Failed to analyze page');
      }

      setMetrics(response.data.security);
      setProduct(response.data.product ?? null);
      setProductId(response.data.product?.id ?? null);
      setSellerFlag(response.data.security?.sellerFlag ?? null);
      setExplanation(null);
      setExplainError(null);
      setSavedToCart(false);
      setReportNotice(null);
      setShowManual(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'An error occurred';
      setError(
        /Receiving end does not exist|Could not establish connection/i.test(msg)
          ? 'Not on a Temu, AliExpress, or DHgate product page yet.'
          : msg
      );
    } finally {
      setLoading(false);
    }
  };

  const runManualCheck = async (override?: typeof SAMPLE_SCAM_DRAFT) => {
    const src = override ?? {
      title: mTitle,
      price: mPrice,
      originalPrice: mOriginal,
      shipping: mShipping,
      sellerName: mSeller,
      sellerRating: mRating,
      description: mDesc
    };
    const title = src.title.trim();
    const price = parseFloat(src.price);
    if (!title || !Number.isFinite(price) || price <= 0) {
      setReportNotice('Enter a product title and positive price to run Quick Check.');
      return;
    }

    const orig = parseFloat(src.originalPrice);
    const ship = parseFloat(src.shipping);
    const rat = parseFloat(src.sellerRating);

    const draftProduct: Product = {
      id: `manual-${Date.now()}`,
      title,
      description: src.description.trim() || undefined,
      price: {
        current: price,
        original: Number.isFinite(orig) && orig > price ? orig : undefined,
        currency: 'USD'
      },
      shippingCost: Number.isFinite(ship) && ship >= 0 ? ship : undefined,
      images: [],
      platform: Platform.ALIEXPRESS,
      seller: {
        id: 'manual-seller',
        name: src.sellerName.trim() || 'Unknown Seller',
        rating: Number.isFinite(rat) && rat > 0 && rat <= 5 ? rat : undefined
      }
    };

    try {
      setLoading(true);
      setError(null);
      setReportNotice(null);
      const response = await chrome.runtime.sendMessage({
        type: 'ANALYZE_MANUAL_LISTING',
        product: draftProduct
      });
      if (!response?.success) {
        throw new Error(response?.error || 'Quick check failed');
      }
      setMetrics(response.data.security);
      setProduct(draftProduct);
      setProductId(draftProduct.id);
      setIsManualResult(true);
      setSellerFlag(null);
      setExplanation(null);
      setExplainError(null);
      setSavedToCart(false);
      setShowManual(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Quick check failed');
    } finally {
      setLoading(false);
    }
  };

  const loadSampleScam = () => {
    setMTitle(SAMPLE_SCAM_DRAFT.title);
    setMPrice(SAMPLE_SCAM_DRAFT.price);
    setMOriginal(SAMPLE_SCAM_DRAFT.originalPrice);
    setMShipping(SAMPLE_SCAM_DRAFT.shipping);
    setMSeller(SAMPLE_SCAM_DRAFT.sellerName);
    setMRating(SAMPLE_SCAM_DRAFT.sellerRating);
    setMDesc(SAMPLE_SCAM_DRAFT.description);
    runManualCheck(SAMPLE_SCAM_DRAFT);
  };

  const explainRisk = async () => {
    if (!productId || !metrics) return;
    try {
      setExplaining(true);
      setExplainError(null);
      const response =
        isManualResult && product
          ? await chrome.runtime.sendMessage({
              type: 'EXPLAIN_SIGNALS',
              signals: signalsFromAnalysis(product, metrics)
            })
          : await chrome.runtime.sendMessage({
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
      shippingCost: product.shippingCost ?? 0,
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
      shippingCost: product.shippingCost,
      currency: product.price?.currency || 'USD',
      sellerName: product.seller?.name,
      safetyScore: metrics?.riskScore,
      url: product.url
    });
  };

  const handleToggleSellerFlag = async (target: 'trusted' | 'blocked') => {
    if (!product?.seller?.id || product.seller.id === 'unknown' || isManualResult) return;
    if (sellerFlag === target) {
      await chrome.runtime.sendMessage({
        type: 'REMOVE_SELLER_FLAG',
        sellerId: product.seller.id
      });
      setSellerFlag(null);
      setReportNotice('Removed seller from your list.');
    } else {
      await chrome.runtime.sendMessage({
        type: 'SET_SELLER_FLAG',
        record: {
          sellerId: product.seller.id,
          sellerName: product.seller.name || 'Seller',
          platform: String(product.platform),
          status: target
        }
      });
      setSellerFlag(target);
      setReportNotice(
        target === 'blocked'
          ? `Blocked "${product.seller.name || 'seller'}" — future listings will trigger High Risk.`
          : `Saved "${product.seller.name || 'seller'}" as a trusted supplier.`
      );
    }
    fetchSecurityMetrics();
  };

  const handleCopyReport = async () => {
    if (!metrics) return;
    const lines = [
      `MarketSage Safety Report — ${product?.title || 'Listing'}`,
      `Marketplace: ${product?.platform || 'unknown'} | Price: $${(product?.price?.current ?? 0).toFixed(2)}${
        metrics.trueDeliveredPrice ? ` ($${metrics.trueDeliveredPrice.toFixed(2)} w/ shipping)` : ''
      }`,
      `Safety Score: ${metrics.riskScore}/100 | Seller Trust: ${metrics.sellerTrust}/100`,
      metrics.warnings.length > 0
        ? `Alerts (${metrics.warnings.length}):\n${metrics.warnings.map(w => `- ${w}`).join('\n')}`
        : 'Alerts: None detected',
      metrics.actionTip ? `Tip: ${metrics.actionTip}` : ''
    ].filter(Boolean);
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setReportNotice('Safety report copied to clipboard.');
    } catch {
      setReportNotice('Clipboard unavailable in this browser.');
    }
  };

  if (!isActive) return null;

  const canFlagSeller = Boolean(
    !isManualResult && product?.seller?.id && product.seller.id !== 'unknown'
  );
  const compLinks = product?.title ? buildResaleCompLinks(product.title) : [];
  const verdictMeta = metrics?.breakdown ? VERDICT_LABEL[metrics.breakdown.verdict] : null;

  return (
    <div className={styles.section} role="tabpanel" id="panel-protect" aria-labelledby="tab-protect">
      <div className={styles.sectionHeaderRow}>
        <h2>Security Dashboard</h2>
        <div className={styles.inlineButtonGroup}>
          <button
            type="button"
            className={styles.ghostButton}
            onClick={() => setShowManual(prev => !prev)}
            title="Check any pasted listing offline"
          >
            {showManual ? 'Close Check' : 'Quick Check'}
          </button>
          {!loading && (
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
      </div>

      {showManual && (
        <div className={styles.metricCard} style={{ marginBottom: 12 }}>
          <div className={styles.sectionHeaderRow}>
            <h3>Quick Check Any Listing (Offline)</h3>
            <button
              type="button"
              className={styles.ghostButton}
              onClick={loadSampleScam}
            >
              Try Sample Scam
            </button>
          </div>
          <label className={styles.fieldLabel}>
            Listing title
            <input
              type="text"
              className={styles.fieldInput}
              placeholder="Paste title, e.g. 4TB Mini USB Flash Drive"
              value={mTitle}
              onChange={e => setMTitle(e.target.value)}
            />
          </label>
          <div className={styles.fieldGrid}>
            <label className={styles.fieldLabel}>
              Price ($)
              <input
                type="number"
                min="0"
                step="0.01"
                className={styles.fieldInput}
                placeholder="12.99"
                value={mPrice}
                onChange={e => setMPrice(e.target.value)}
              />
            </label>
            <label className={styles.fieldLabel}>
              "Was" price ($)
              <input
                type="number"
                min="0"
                step="0.01"
                className={styles.fieldInput}
                placeholder="optional"
                value={mOriginal}
                onChange={e => setMOriginal(e.target.value)}
              />
            </label>
            <label className={styles.fieldLabel}>
              Shipping ($)
              <input
                type="number"
                min="0"
                step="0.01"
                className={styles.fieldInput}
                placeholder="0.00"
                value={mShipping}
                onChange={e => setMShipping(e.target.value)}
              />
            </label>
            <label className={styles.fieldLabel}>
              Seller rating (1–5)
              <input
                type="number"
                min="0"
                max="5"
                step="0.1"
                className={styles.fieldInput}
                placeholder="optional"
                value={mRating}
                onChange={e => setMRating(e.target.value)}
              />
            </label>
          </div>
          <label className={styles.fieldLabel}>
            Store name (optional)
            <input
              type="text"
              className={styles.fieldInput}
              placeholder="e.g. Shop1103847291 Store"
              value={mSeller}
              onChange={e => setMSeller(e.target.value)}
            />
          </label>
          <label className={styles.fieldLabel}>
            Description / notes (optional)
            <textarea
              className={styles.fieldTextarea}
              rows={2}
              placeholder="Paste any description, specs, or seller messages…"
              value={mDesc}
              onChange={e => setMDesc(e.target.value)}
            />
          </label>
          <div className={styles.settingsActions}>
            <button
              type="button"
              className={styles.primaryButton}
              onClick={() => runManualCheck()}
            >
              Run 7-Engine Scan
            </button>
          </div>
        </div>
      )}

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
            Open a product page on Temu, AliExpress, or DHgate to scan it live — or test
            any listing offline below.
          </p>
          <div className={styles.centeredActions}>
            <button
              type="button"
              onClick={fetchSecurityMetrics}
              className={styles.retryButton}
            >
              Retry Analysis
            </button>
            <button
              type="button"
              onClick={loadSampleScam}
              className={styles.secondaryButton}
            >
              Try Sample Scam
            </button>
          </div>
        </div>
      )}

      {!loading && !error && metrics && (
        <div className={styles.protectContent}>
          {product && (product.title || product.platform) && (
            <div className={styles.productBanner}>
              <div className={styles.productBannerTop}>
                <div className={styles.inlineButtonGroup}>
                  <span className={styles.platformBadge}>
                    {isManualResult ? 'Quick Check' : product.platform}
                  </span>
                  {verdictMeta && (
                    <span className={`${styles.verdictBadge} ${styles[verdictMeta.cls]}`}>
                      {verdictMeta.text}
                    </span>
                  )}
                </div>
                {typeof product.price?.current === 'number' && product.price.current > 0 && (
                  <span className={styles.bannerPrice}>
                    ${product.price.current.toFixed(2)}
                  </span>
                )}
              </div>
              {product.title && (
                <div className={styles.productBannerTitle}>{product.title}</div>
              )}
              {typeof metrics.trueDeliveredPrice === 'number' && (
                <div className={styles.deliveredLine}>
                  Est. delivered (incl. ${(product.shippingCost ?? 0).toFixed(2)} shipping):{' '}
                  <strong>${metrics.trueDeliveredPrice.toFixed(2)}</strong>
                </div>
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
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={handleCopyReport}
                  title="Copy plain-text safety report"
                >
                  Copy Report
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

          {metrics.evidenceCoverage && (
            <div className={styles.evidenceStrip}>
              <span
                className={`${styles.confidenceDot} ${
                  metrics.evidenceCoverage.confidence === 'high'
                    ? styles.dotHigh
                    : metrics.evidenceCoverage.confidence === 'medium'
                      ? styles.dotMid
                      : styles.dotLow
                }`}
                aria-hidden="true"
              />
              <span>{metrics.evidenceCoverage.label}</span>
            </div>
          )}

          {canFlagSeller && (
            <div className={styles.sellerFlagRow}>
              <span className={styles.sellerNameText}>
                Store: <strong>{product?.seller?.name || 'Seller'}</strong>
              </span>
              <div className={styles.inlineButtonGroup}>
                <button
                  type="button"
                  className={`${styles.tinyButton} ${
                    sellerFlag === 'trusted' ? styles.tinyButtonTrusted : ''
                  }`}
                  onClick={() => handleToggleSellerFlag('trusted')}
                >
                  {sellerFlag === 'trusted' ? '✓ Trusted' : 'Trust'}
                </button>
                <button
                  type="button"
                  className={`${styles.tinyButton} ${
                    sellerFlag === 'blocked' ? styles.tinyButtonBlocked : ''
                  }`}
                  onClick={() => handleToggleSellerFlag('blocked')}
                >
                  {sellerFlag === 'blocked' ? '✕ Blocked' : 'Block'}
                </button>
              </div>
            </div>
          )}

          {reportNotice && (
            <p className={styles.statusNotice} role="status" aria-live="polite">
              {reportNotice}
            </p>
          )}

          {metrics.actionTip && (
            <div className={styles.tipBanner}>
              <strong>Next step:</strong> {metrics.actionTip}
            </div>
          )}

          {metrics.breakdown && (
            <div className={styles.metricCard}>
              <h3>Signal Breakdown</h3>
              <div className={styles.breakdownList}>
                <BreakdownBar label="Scam & spec check" value={metrics.breakdown.scamCheck} />
                <BreakdownBar label="Seller rating trust" value={metrics.breakdown.sellerTrust} />
                <BreakdownBar
                  label="Price consistency"
                  value={metrics.breakdown.priceConsistency}
                />
                <BreakdownBar label="Listing completeness" value={metrics.breakdown.listingQuality} />
              </div>
            </div>
          )}

          {metrics.crossPlatformMatches && metrics.crossPlatformMatches.length > 0 && (
            <div className={styles.metricCard}>
              <h3>Seen on Other Stores (Your History)</h3>
              <div className={styles.matchList}>
                {metrics.crossPlatformMatches.map(match => (
                  <div key={match.id} className={styles.matchRow}>
                    <div>
                      <span className={styles.platformBadge}>{match.platform}</span>{' '}
                      <strong className={styles.matchPrice}>${match.price.toFixed(2)}</strong>
                      <div className={styles.metricNote}>{match.title}</div>
                    </div>
                    {match.url && (
                      <button
                        type="button"
                        className={styles.ghostButton}
                        onClick={() => openSafeExternalUrl(match.url)}
                      >
                        Open ↗
                      </button>
                    )}
                  </div>
                ))}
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

          {compLinks.length > 0 && (
            <div className={styles.metricCard}>
              <h3>Check Real Resale Comps</h3>
              <div className={styles.compLinksRow}>
                {compLinks.map(link => (
                  <button
                    key={link.label}
                    type="button"
                    className={styles.compChip}
                    onClick={() => openSafeExternalUrl(link.url)}
                  >
                    {link.label} ↗
                  </button>
                ))}
              </div>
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
