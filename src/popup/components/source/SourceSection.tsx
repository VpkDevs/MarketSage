import React from 'react';
import styles from '../../styles/App.module.css';
import {
  buildResaleCompLinks,
  buildSupplierNegotiationMessage,
  calculateSourcingProfit,
  compareAllResaleChannels,
  formatSourcingSummary,
  ProfitVerdict,
  RESALE_CHANNEL_LIST,
  RESALE_CHANNEL_PRESETS,
  ResaleChannelId,
  solveMaxSupplierPrice
} from '../../../common/services/sourcingCalculator';
import {
  clearSourcingCart,
  exportCartToCsv,
  groupCartForCheckout,
  loadSourcingCart,
  removeCartItem,
  SourcingCartItem,
  summarizeSourcingCart,
  updateCartItem,
  upsertCartItem
} from '../../../common/services/sourcingCart';
import { Storage } from '../../../common/utils/storage';
import { openSafeExternalUrl, triggerTextDownload } from '../../../common/utils/safeUrl';
import { hasExtensionRuntime } from '../../../common/utils/localKVStore';

export interface ActiveSourcingSeed {
  id: string;
  title: string;
  platform: string;
  unitPrice: number;
  shippingCost?: number;
  currency?: string;
  sellerName?: string;
  safetyScore?: number;
  url?: string;
  nonce: number;
}

interface SourceSectionProps {
  isActive: boolean;
  seedProduct?: ActiveSourcingSeed | null;
  onCartCountChange?: (count: number) => void;
}

type SourceSubTab = 'calculator' | 'compare' | 'cart';

const VERDICT_META: Record<ProfitVerdict, { label: string; badgeClass: string }> = {
  strong: { label: 'Strong Margin', badgeClass: 'verdictStrong' },
  solid: { label: 'Solid Margin', badgeClass: 'verdictSolid' },
  thin: { label: 'Thin Margin', badgeClass: 'verdictThin' },
  loss: { label: 'Net Loss', badgeClass: 'verdictLoss' },
  no_resale_price: { label: 'Enter Target Price', badgeClass: 'verdictNeutral' }
};

function parseNum(value: string): number {
  const n = parseFloat(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export const SourceSection: React.FC<SourceSectionProps> = ({
  isActive,
  seedProduct,
  onCartCountChange
}) => {
  const [subTab, setSubTab] = React.useState<SourceSubTab>('calculator');
  const [itemTitle, setItemTitle] = React.useState('');
  const [unitPrice, setUnitPrice] = React.useState('12.00');
  const [quantity, setQuantity] = React.useState('1');
  const [inboundShipping, setInboundShipping] = React.useState('0');
  const [dutyPercent, setDutyPercent] = React.useState('0');
  const [taxPercent, setTaxPercent] = React.useState('0');
  const [packaging, setPackaging] = React.useState('0.50');
  const [outboundShipping, setOutboundShipping] = React.useState('0');
  const [targetResale, setTargetResale] = React.useState('29.99');
  const [desiredMargin, setDesiredMargin] = React.useState('35');
  const [channelId, setChannelId] = React.useState<ResaleChannelId>('fb_local');
  const [customFeePct, setCustomFeePct] = React.useState('10');
  const [customFlatFee, setCustomFlatFee] = React.useState('0.30');
  const [notice, setNotice] = React.useState<string | null>(null);
  const [confirmClear, setConfirmClear] = React.useState(false);
  const [cartItems, setCartItems] = React.useState<SourcingCartItem[]>([]);

  const refreshCart = React.useCallback(async () => {
    const items = await loadSourcingCart();
    setCartItems(items);
    onCartCountChange?.(items.length);
  }, [onCartCountChange]);

  React.useEffect(() => {
    if (isActive) {
      refreshCart();
      Storage.getSourcingDefaults()
        .then(saved => {
          if (!saved) return;
          if (typeof saved.channelId === 'string' && saved.channelId in RESALE_CHANNEL_PRESETS) {
            setChannelId(saved.channelId as ResaleChannelId);
          }
          if (typeof saved.dutyPercent === 'number') setDutyPercent(String(saved.dutyPercent));
          if (typeof saved.purchaseTaxPercent === 'number') {
            setTaxPercent(String(saved.purchaseTaxPercent));
          }
          if (typeof saved.packagingPerUnit === 'number') {
            setPackaging(saved.packagingPerUnit.toFixed(2));
          }
          if (typeof saved.outboundShippingPerUnit === 'number') {
            setOutboundShipping(saved.outboundShippingPerUnit.toFixed(2));
          }
          if (typeof saved.targetMarginPercent === 'number') {
            setDesiredMargin(String(saved.targetMarginPercent));
          }
        })
        .catch(() => {});
    }
  }, [isActive, refreshCart]);

  React.useEffect(() => {
    if (seedProduct) {
      setItemTitle(seedProduct.title || '');
      if (seedProduct.unitPrice > 0) {
        setUnitPrice(seedProduct.unitPrice.toFixed(2));
        setTargetResale((seedProduct.unitPrice * 2.5).toFixed(2));
      }
      if (typeof seedProduct.shippingCost === 'number' && seedProduct.shippingCost >= 0) {
        setInboundShipping(seedProduct.shippingCost.toFixed(2));
      }
      setSubTab('calculator');
      setNotice(null);
    }
  }, [seedProduct]);

  const baseNumericInput = React.useMemo(
    () => ({
      unitPrice: parseNum(unitPrice),
      quantity: Math.max(1, Math.floor(parseNum(quantity) || 1)),
      inboundShippingTotal: parseNum(inboundShipping),
      dutyPercent: parseNum(dutyPercent),
      purchaseTaxPercent: parseNum(taxPercent),
      packagingPerUnit: parseNum(packaging),
      outboundShippingPerUnit: parseNum(outboundShipping),
      targetResalePrice: parseNum(targetResale),
      customFeePercent: parseNum(customFeePct),
      customFlatFee: parseNum(customFlatFee)
    }),
    [
      unitPrice,
      quantity,
      inboundShipping,
      dutyPercent,
      taxPercent,
      packaging,
      outboundShipping,
      targetResale,
      customFeePct,
      customFlatFee
    ]
  );

  const result = React.useMemo(
    () => calculateSourcingProfit({ ...baseNumericInput, channelId }),
    [baseNumericInput, channelId]
  );

  const allChannels = React.useMemo(
    () => compareAllResaleChannels(baseNumericInput),
    [baseNumericInput]
  );

  const maxBuy = React.useMemo(
    () =>
      solveMaxSupplierPrice({
        targetResalePrice: baseNumericInput.targetResalePrice,
        desiredMarginPercent: parseNum(desiredMargin),
        quantity: baseNumericInput.quantity,
        inboundShippingTotal: baseNumericInput.inboundShippingTotal,
        dutyPercent: baseNumericInput.dutyPercent,
        purchaseTaxPercent: baseNumericInput.purchaseTaxPercent,
        packagingPerUnit: baseNumericInput.packagingPerUnit,
        outboundShippingPerUnit: baseNumericInput.outboundShippingPerUnit,
        channelId,
        customFeePercent: baseNumericInput.customFeePercent,
        customFlatFee: baseNumericInput.customFlatFee
      }),
    [baseNumericInput, desiredMargin, channelId]
  );

  const compLinks = React.useMemo(() => buildResaleCompLinks(itemTitle), [itemTitle]);
  const totals = React.useMemo(() => summarizeSourcingCart(cartItems), [cartItems]);
  const storeGroups = React.useMemo(() => groupCartForCheckout(cartItems), [cartItems]);

  const handleSyncActiveCart = async () => {
    if (!hasExtensionRuntime()) {
      setNotice(
        'Standalone mobile mode: use "Check Link" or tap the store link on any saved cart item.'
      );
      return;
    }
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'SYNC_ACTIVE_TAB_CART' });
      if (!resp?.success) {
        throw new Error(resp?.error || 'Open a Temu, AliExpress, or DHgate cart page first.');
      }
      await refreshCart();
      setNotice(
        `Synced ${resp.data?.syncedCount ?? 0} real store cart item(s) into your Unified Cart.`
      );
    } catch (err) {
      setNotice(
        err instanceof Error
          ? err.message
          : 'Open your Temu, AliExpress, or DHgate cart page first to sync.'
      );
    }
  };

  const handleCopySummary = async () => {
    const text = formatSourcingSummary(itemTitle, result, baseNumericInput.targetResalePrice);
    try {
      await navigator.clipboard.writeText(text);
      setNotice('Deal summary copied.');
    } catch {
      setNotice('Clipboard unavailable in this browser context.');
    }
  };

  const handleCopyRfq = async () => {
    const msg = buildSupplierNegotiationMessage({
      itemTitle,
      quantity: baseNumericInput.quantity,
      listedUnitPrice: baseNumericInput.unitPrice,
      targetUnitPrice: maxBuy.maxUnitPrice
    });
    try {
      await navigator.clipboard.writeText(msg);
      setNotice('Supplier bulk inquiry message copied — paste straight into store chat.');
    } catch {
      setNotice('Clipboard unavailable in this browser context.');
    }
  };

  const handleSaveDefaults = async () => {
    await Storage.saveSourcingDefaults({
      channelId,
      dutyPercent: baseNumericInput.dutyPercent,
      purchaseTaxPercent: baseNumericInput.purchaseTaxPercent,
      packagingPerUnit: baseNumericInput.packagingPerUnit,
      outboundShippingPerUnit: baseNumericInput.outboundShippingPerUnit,
      targetMarginPercent: parseNum(desiredMargin)
    });
    setNotice('Default channel, tariff, tax & packaging saved for next time.');
  };

  const handleAddCalculatedToCart = async () => {
    const id =
      seedProduct?.id ||
      `manual-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const next = await upsertCartItem({
      id,
      title: itemTitle.trim() || 'Sourced Item',
      platform: seedProduct?.platform || 'custom',
      unitPrice: baseNumericInput.unitPrice,
      currency: seedProduct?.currency || 'USD',
      quantity: baseNumericInput.quantity,
      shippingCost: baseNumericInput.inboundShippingTotal,
      targetResalePrice:
        baseNumericInput.targetResalePrice > 0 ? baseNumericInput.targetResalePrice : undefined,
      safetyScore: seedProduct?.safetyScore,
      sellerName: seedProduct?.sellerName,
      url: seedProduct?.url
    });
    setCartItems(next);
    onCartCountChange?.(next.length);
    setNotice('Saved to your cross-store cart.');
  };

  const handleQtyDelta = async (item: SourcingCartItem, delta: number) => {
    const nextQty = item.quantity + delta;
    if (nextQty <= 0) {
      const next = await removeCartItem(item.id);
      setCartItems(next);
      onCartCountChange?.(next.length);
      return;
    }
    const next = await updateCartItem(item.id, { quantity: nextQty });
    setCartItems(next);
    onCartCountChange?.(next.length);
  };

  const handleShippingChange = async (id: string, value: string) => {
    const next = await updateCartItem(id, { shippingCost: parseNum(value) });
    setCartItems(next);
  };

  const handleTargetChange = async (id: string, value: string) => {
    const next = await updateCartItem(id, { targetResalePrice: parseNum(value) });
    setCartItems(next);
  };

  const handleRemove = async (id: string) => {
    const next = await removeCartItem(id);
    setCartItems(next);
    onCartCountChange?.(next.length);
  };

  const handleClearCart = async () => {
    const next = await clearSourcingCart();
    setCartItems(next);
    onCartCountChange?.(0);
    setConfirmClear(false);
  };

  const handleExportCsv = () => {
    const csv = exportCartToCsv(cartItems);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerTextDownload(`marketsage-sourcing-cart-${stamp}.csv`, csv, 'text/csv;charset=utf-8');
  };

  if (!isActive) return null;

  const verdictMeta = VERDICT_META[result.verdict];

  return (
    <div className={styles.section} role="tabpanel" id="panel-source" aria-labelledby="tab-source">
      <div className={styles.sectionHeaderRow}>
        <h2>Sourcing &amp; Profit</h2>
        <span className={styles.subtleTag}>100% Local Math</span>
      </div>

      <div className={styles.subNav} role="tablist" aria-label="Sourcing views">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'calculator'}
          className={`${styles.subTab} ${subTab === 'calculator' ? styles.subTabActive : ''}`}
          onClick={() => setSubTab('calculator')}
        >
          Profit Calc
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'compare'}
          className={`${styles.subTab} ${subTab === 'compare' ? styles.subTabActive : ''}`}
          onClick={() => setSubTab('compare')}
        >
          Compare 8
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'cart'}
          className={`${styles.subTab} ${subTab === 'cart' ? styles.subTabActive : ''}`}
          onClick={() => setSubTab('cart')}
        >
          Unified Cart ({cartItems.length})
        </button>
      </div>

      {subTab === 'calculator' && (
        <div className={styles.protectContent}>
          <div className={styles.metricCard}>
            <div className={styles.verdictRow}>
              <div>
                <div className={styles.eyebrow}>Net Profit / Unit</div>
                <div
                  className={`${styles.bigFigure} ${
                    result.netProfitPerUnit < 0
                      ? styles.scorePoor
                      : result.verdict === 'strong' || result.verdict === 'solid'
                        ? styles.scoreExcellent
                        : styles.scoreFair
                  }`}
                >
                  {result.netProfitPerUnit < 0 ? '-' : ''}$
                  {Math.abs(result.netProfitPerUnit).toFixed(2)}
                </div>
              </div>
              <span className={`${styles.verdictBadge} ${styles[verdictMeta.badgeClass]}`}>
                {verdictMeta.label}
              </span>
            </div>

            <div className={styles.kpiGrid}>
              <div className={styles.kpiCell}>
                <span className={styles.kpiLabel}>Landed / unit</span>
                <strong className={styles.kpiValue}>${result.landedUnitCost.toFixed(2)}</strong>
              </div>
              <div className={styles.kpiCell}>
                <span className={styles.kpiLabel}>Platform fee</span>
                <strong className={styles.kpiValue}>${result.platformFeePerUnit.toFixed(2)}</strong>
              </div>
              <div className={styles.kpiCell}>
                <span className={styles.kpiLabel}>Margin</span>
                <strong className={styles.kpiValue}>
                  {result.marginPercent !== null ? `${result.marginPercent}%` : '—'}
                </strong>
              </div>
              <div className={styles.kpiCell}>
                <span className={styles.kpiLabel}>ROI</span>
                <strong className={styles.kpiValue}>
                  {result.roiPercent !== null ? `${result.roiPercent}%` : '—'}
                </strong>
              </div>
            </div>

            {result.quantity > 1 && (
              <div className={styles.batchBanner}>
                <span>
                  Batch ({result.quantity} units): <strong>${result.batchLandedCost.toFixed(2)}</strong> landed
                </span>
                <span>
                  Est. net:{' '}
                  <strong>
                    {result.batchNetProfit < 0 ? '-' : ''}${Math.abs(result.batchNetProfit).toFixed(2)}
                  </strong>
                </span>
              </div>
            )}

            <p className={styles.metricNote}>
              Break-even:{' '}
              <strong>
                {result.breakEvenResalePrice !== null
                  ? `$${result.breakEvenResalePrice.toFixed(2)}`
                  : 'N/A'}
              </strong>
              {result.priceFor30Margin !== null && (
                <> · 30% margin: <strong>${result.priceFor30Margin.toFixed(2)}</strong></>
              )}
              {result.priceFor50Margin !== null && (
                <> · 50% margin: <strong>${result.priceFor50Margin.toFixed(2)}</strong></>
              )}
            </p>
          </div>

          <div className={styles.maxBuyCard}>
            <div className={styles.maxBuyRow}>
              <label className={styles.miniInputLabel}>
                Goal margin %
                <input
                  type="number"
                  min="1"
                  max="90"
                  step="1"
                  className={styles.miniInput}
                  value={desiredMargin}
                  onChange={e => setDesiredMargin(e.target.value)}
                  aria-label="Target profit margin percent"
                />
              </label>
              <div className={styles.maxBuyResult}>
                <span className={styles.kpiLabel}>Max supplier price</span>
                <strong>
                  {maxBuy.maxUnitPrice !== null ? `$${maxBuy.maxUnitPrice.toFixed(2)}/ea` : 'Raise resale $'}
                </strong>
              </div>
            </div>
          </div>

          <div className={styles.metricCard}>
            <div className={styles.sectionHeaderRow}>
              <h3>Costs &amp; Resale Channel</h3>
              <button
                type="button"
                className={styles.ghostButton}
                onClick={handleSaveDefaults}
                title="Save your default channel, tax, tariff & packaging"
              >
                Save Defaults
              </button>
            </div>
            <label className={styles.fieldLabel}>
              Item name (optional)
              <input
                type="text"
                className={styles.fieldInput}
                placeholder="e.g. Stainless Tumbler 40oz"
                value={itemTitle}
                onChange={e => setItemTitle(e.target.value)}
              />
            </label>

            <label className={styles.fieldLabel}>
              Where you plan to resell
              <select
                className={styles.fieldSelect}
                value={channelId}
                onChange={e => setChannelId(e.target.value as ResaleChannelId)}
                aria-label="Resale channel"
              >
                {RESALE_CHANNEL_LIST.map(preset => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </select>
              <span className={styles.fieldHint}>{result.feeSummary}</span>
            </label>

            {channelId === 'custom' && (
              <div className={styles.fieldGrid}>
                <label className={styles.fieldLabel}>
                  Fee %
                  <input
                    type="number"
                    min="0"
                    max="99"
                    step="0.1"
                    className={styles.fieldInput}
                    value={customFeePct}
                    onChange={e => setCustomFeePct(e.target.value)}
                  />
                </label>
                <label className={styles.fieldLabel}>
                  Flat fee ($)
                  <input
                    type="number"
                    min="0"
                    step="0.05"
                    className={styles.fieldInput}
                    value={customFlatFee}
                    onChange={e => setCustomFlatFee(e.target.value)}
                  />
                </label>
              </div>
            )}

            <div className={styles.fieldGrid}>
              <label className={styles.fieldLabel}>
                Unit price ($)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  className={styles.fieldInput}
                  value={unitPrice}
                  onChange={e => setUnitPrice(e.target.value)}
                />
              </label>
              <label className={styles.fieldLabel}>
                Target resale ($)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  className={styles.fieldInput}
                  value={targetResale}
                  onChange={e => setTargetResale(e.target.value)}
                />
              </label>
              <label className={styles.fieldLabel}>
                Batch qty
                <input
                  type="number"
                  min="1"
                  step="1"
                  className={styles.fieldInput}
                  value={quantity}
                  onChange={e => setQuantity(e.target.value)}
                />
              </label>
              <label className={styles.fieldLabel}>
                Order shipping ($)
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  className={styles.fieldInput}
                  value={inboundShipping}
                  onChange={e => setInboundShipping(e.target.value)}
                />
              </label>
              <label className={styles.fieldLabel}>
                Duty / tariff (%)
                <input
                  type="number"
                  min="0"
                  max="200"
                  step="0.5"
                  className={styles.fieldInput}
                  value={dutyPercent}
                  onChange={e => setDutyPercent(e.target.value)}
                />
              </label>
              <label className={styles.fieldLabel}>
                Buy tax (%)
                <input
                  type="number"
                  min="0"
                  max="50"
                  step="0.25"
                  className={styles.fieldInput}
                  value={taxPercent}
                  onChange={e => setTaxPercent(e.target.value)}
                />
              </label>
              <label className={styles.fieldLabel}>
                Packaging / unit ($)
                <input
                  type="number"
                  min="0"
                  step="0.05"
                  className={styles.fieldInput}
                  value={packaging}
                  onChange={e => setPackaging(e.target.value)}
                />
              </label>
              <label className={styles.fieldLabel}>
                Your ship-out ($)
                <input
                  type="number"
                  min="0"
                  step="0.05"
                  className={styles.fieldInput}
                  value={outboundShipping}
                  onChange={e => setOutboundShipping(e.target.value)}
                />
              </label>
            </div>

            <div className={styles.settingsActions}>
              <button
                type="button"
                className={styles.primaryButton}
                onClick={handleAddCalculatedToCart}
              >
                + Save to Cart
              </button>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={handleCopySummary}
              >
                Copy Summary
              </button>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={handleCopyRfq}
                title="Copy a polite bulk price quote message for the seller"
              >
                Copy Supplier RFQ
              </button>
            </div>

            {compLinks.length > 0 && (
              <div className={styles.compSection}>
                <span className={styles.fieldHint}>Check real comps:</span>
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

            {notice && (
              <p className={styles.statusNotice} role="status" aria-live="polite">
                {notice}
              </p>
            )}
          </div>
          <p className={styles.basisNote}>
            Standard fee presets are approximate US baselines — confirm exact category fees
            on your selling platform before purchasing inventory.
          </p>
        </div>
      )}

      {subTab === 'compare' && (
        <div className={styles.protectContent}>
          <p className={styles.basisNote}>
            Ranked best-to-worst for <strong>${baseNumericInput.unitPrice.toFixed(2)}</strong> cost →{' '}
            <strong>${baseNumericInput.targetResalePrice.toFixed(2)}</strong> resale (qty{' '}
            {baseNumericInput.quantity}). Tap any row to use it in the calculator.
          </p>
          {allChannels.map(row => (
            <button
              key={row.channelId}
              type="button"
              className={`${styles.compareRow} ${row.isBest ? styles.compareRowBest : ''}`}
              onClick={() => {
                setChannelId(row.channelId);
                setSubTab('calculator');
              }}
            >
              <div className={styles.compareLeft}>
                <div className={styles.compareTitle}>
                  {row.isBest && <span className={styles.bestTag}>🏆 Best</span>}
                  {row.label}
                </div>
                <div className={styles.compareSub}>
                  Fee ${row.platformFeePerUnit.toFixed(2)} · Margin{' '}
                  {row.marginPercent !== null ? `${row.marginPercent}%` : '—'} · ROI{' '}
                  {row.roiPercent !== null ? `${row.roiPercent}%` : '—'}
                </div>
              </div>
              <div className={styles.compareRight}>
                <strong
                  className={
                    row.netProfitPerUnit < 0 ? styles.scorePoor : styles.scoreExcellent
                  }
                >
                  {row.netProfitPerUnit < 0 ? '-' : ''}$
                  {Math.abs(row.netProfitPerUnit).toFixed(2)}
                </strong>
                <span className={styles.compareSub}>
                  {row.isBest
                    ? baseNumericInput.quantity > 1
                      ? `$${row.batchNetProfit.toFixed(2)} batch`
                      : 'top net'
                    : `${row.deltaVsBestPerUnit.toFixed(2)}/ea`}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}

      {subTab === 'cart' && (
        <div className={styles.protectContent}>
          {cartItems.length === 0 ? (
            <div className={styles.emptyState}>
              <p>
                Your cross-store sourcing cart is empty. Save listings from{' '}
                <strong>Protect</strong>, <strong>Scout</strong>, or the{' '}
                <strong>Profit Calc</strong> to compare landed totals across Temu,
                AliExpress, and DHgate in one spreadsheet-ready list.
              </p>
            </div>
          ) : (
            <>
              <div className={styles.metricCard}>
                <div className={styles.kpiGrid}>
                  <div className={styles.kpiCell}>
                    <span className={styles.kpiLabel}>Total landed</span>
                    <strong className={styles.kpiValue}>${totals.landedTotal.toFixed(2)}</strong>
                  </div>
                  <div className={styles.kpiCell}>
                    <span className={styles.kpiLabel}>Total units</span>
                    <strong className={styles.kpiValue}>{totals.totalUnits}</strong>
                  </div>
                  <div className={styles.kpiCell}>
                    <span className={styles.kpiLabel}>Items subtotal</span>
                    <strong className={styles.kpiValue}>
                      ${totals.merchandiseSubtotal.toFixed(2)}
                    </strong>
                  </div>
                  <div className={styles.kpiCell}>
                    <span className={styles.kpiLabel}>Shipping total</span>
                    <strong className={styles.kpiValue}>
                      ${totals.shippingSubtotal.toFixed(2)}
                    </strong>
                  </div>
                </div>
                {totals.itemsWithResaleTarget > 0 && (
                  <p className={styles.metricNote}>
                    Est. gross spread on {totals.itemsWithResaleTarget} targeted item
                    {totals.itemsWithResaleTarget === 1 ? '' : 's'} (before selling fees):{' '}
                    <strong>
                      {totals.estimatedGrossSpread < 0 ? '-' : ''}$
                      {Math.abs(totals.estimatedGrossSpread).toFixed(2)}
                    </strong>
                  </p>
                )}
                {totals.byPlatform.length > 0 && (
                  <div className={styles.platformSummaryRow}>
                    {totals.byPlatform.map(group => (
                      <span key={group.platform} className={styles.platformChip}>
                        {group.platform}: ${group.landedTotal.toFixed(2)} ({group.totalUnits})
                      </span>
                    ))}
                  </div>
                )}
                <div className={styles.settingsActions}>
                  <button
                    type="button"
                    className={styles.primaryButton}
                    onClick={handleExportCsv}
                  >
                    Export CSV
                  </button>
                  {hasExtensionRuntime() && (
                    <>
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        onClick={handleSyncActiveCart}
                        title="Read items from the active Temu/AliExpress/DHgate cart page"
                      >
                        Sync Store Cart
                      </button>
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        onClick={() => chrome.runtime.sendMessage({ type: 'OPEN_WORKSPACE' })}
                      >
                        Full View ↗
                      </button>
                    </>
                  )}
                  {!confirmClear ? (
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      onClick={() => setConfirmClear(true)}
                    >
                      Clear Cart
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className={styles.dangerButton}
                        onClick={handleClearCart}
                      >
                        Confirm Clear
                      </button>
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        onClick={() => setConfirmClear(false)}
                      >
                        Cancel
                      </button>
                    </>
                  )}
                </div>
                {notice && (
                  <p className={styles.statusNotice} role="status" aria-live="polite">
                    {notice}
                  </p>
                )}
              </div>

              {storeGroups.length > 0 && (
                <div className={styles.metricCard}>
                  <h3>Guided Store Checkout ({storeGroups.length} store{storeGroups.length === 1 ? '' : 's'})</h3>
                  <div className={styles.matchList}>
                    {storeGroups.map(group => (
                      <div key={group.platform} className={styles.matchRow}>
                        <div>
                          <strong>{group.displayName}</strong> · ${group.landedTotal.toFixed(2)} ({group.totalUnits})
                          <div className={styles.fieldHint}>
                            {group.syncedCount} synced · {group.localOnlyCount} saved locally
                          </div>
                        </div>
                        {group.cartUrl && (
                          <button
                            type="button"
                            className={styles.ghostButton}
                            onClick={() => openSafeExternalUrl(group.cartUrl)}
                          >
                            Checkout ↗
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {cartItems.map(item => {
                const itemLanded = item.unitPrice * item.quantity + item.shippingCost;
                return (
                  <div key={item.id} className={styles.resultCard}>
                    <div className={styles.resultTitle}>{item.title}</div>
                    <div className={styles.resultMeta}>
                      <span className={styles.platformBadge}>{item.platform}</span>
                      <span
                        className={`${styles.safetyPill} ${
                          item.inRealCart ? styles.safetyPillOk : styles.subtleTag
                        }`}
                      >
                        {item.inRealCart ? '🔗 In real cart' : '📌 Saved symlink'}
                      </span>
                      <span className={styles.relevanceChip}>
                        ${item.unitPrice.toFixed(2)}/ea · Landed ${itemLanded.toFixed(2)}
                      </span>
                      {typeof item.safetyScore === 'number' && (
                        <span
                          className={`${styles.safetyPill} ${
                            item.safetyScore >= 60 ? styles.safetyPillOk : styles.safetyPillWarn
                          }`}
                        >
                          Safety {item.safetyScore}
                        </span>
                      )}
                    </div>
                    <div className={styles.cartControlsRow}>
                      <div className={styles.qtyStepper} aria-label={`Quantity for ${item.title}`}>
                        <button
                          type="button"
                          className={styles.stepButton}
                          onClick={() => handleQtyDelta(item, -1)}
                          aria-label="Decrease quantity"
                        >
                          −
                        </button>
                        <span className={styles.qtyValue}>{item.quantity}</span>
                        <button
                          type="button"
                          className={styles.stepButton}
                          onClick={() => handleQtyDelta(item, 1)}
                          aria-label="Increase quantity"
                        >
                          +
                        </button>
                      </div>
                      <label className={styles.miniInputLabel}>
                        Ship $
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          className={styles.miniInput}
                          defaultValue={item.shippingCost.toFixed(2)}
                          onBlur={e => handleShippingChange(item.id, e.target.value)}
                          aria-label={`Shipping for ${item.title}`}
                        />
                      </label>
                      <label className={styles.miniInputLabel}>
                        Resale $
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          className={styles.miniInput}
                          placeholder="—"
                          defaultValue={
                            item.targetResalePrice !== undefined
                              ? item.targetResalePrice.toFixed(2)
                              : ''
                          }
                          onBlur={e => handleTargetChange(item.id, e.target.value)}
                          aria-label={`Target resale for ${item.title}`}
                        />
                      </label>
                    </div>
                    <div className={styles.resultActions}>
                      {item.url && (
                        <button
                          type="button"
                          className={styles.viewButton}
                          onClick={() => openSafeExternalUrl(item.url)}
                        >
                          Open Listing
                        </button>
                      )}
                      <button
                        type="button"
                        className={styles.watchButton}
                        onClick={() => handleRemove(item.id)}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default SourceSection;
