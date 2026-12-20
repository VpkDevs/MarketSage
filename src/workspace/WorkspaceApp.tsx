import React from 'react';
import styles from './Workspace.module.css';
import { Platform, SearchCatalogItem } from '../common/types';
import {
  buildMultiPlatformSearchUrls,
  CollatedListing,
  CollatedSort,
  collateSearchCatalog,
  CollationReport
} from '../common/services/searchCollator';
import {
  clearSourcingCart,
  exportCartToCsv,
  formatStoreCheckoutChecklist,
  groupCartForCheckout,
  loadSourcingCart,
  removeCartItem,
  SourcingCartItem,
  StoreCheckoutGroup,
  summarizeSourcingCart,
  updateCartItem,
  upsertCartItem
} from '../common/services/sourcingCart';
import {
  buildMobileStarterCatalog,
  extractWebShareQueryText,
  parseBatchSharedLinks,
  parseSharedListingInput,
  ParsedMobileListing
} from '../common/services/mobileShareImporter';
import { exportLocalBackup, importLocalBackup } from '../common/services/dataPortability';
import { scoreDeal, summarizeCartReadiness } from '../common/services/dealScorer';
import { Storage } from '../common/utils/storage';
import { hasExtensionRuntime } from '../common/utils/localKVStore';
import { openSafeExternalUrl, triggerTextDownload } from '../common/utils/safeUrl';
import { ActiveSourcingSeed, SourceSection } from '../popup/components/source/SourceSection';

type WorkspaceTab = 'feed' | 'import' | 'cart' | 'profit';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const SAMPLE_IMPORT_CLEAN =
  '40oz Double-Wall Insulated Stainless Steel Tumbler $8.40 + $0 shipping https://www.temu.com/40oz-tumbler-g-601099.html';
const SAMPLE_IMPORT_SCAM =
  '16TB High Speed USB 3.0 Flash Drive — Message WhatsApp for 90% Off! $11.99 + $9.50 shipping https://www.aliexpress.com/item/16tb-flash-drive.html';

export const WorkspaceApp: React.FC = () => {
  const [tab, setTab] = React.useState<WorkspaceTab>('feed');
  const [query, setQuery] = React.useState('');
  const [platformFilter, setPlatformFilter] = React.useState<'all' | Platform>('all');
  const [sortBy, setSortBy] = React.useState<CollatedSort>('best_deal');
  const [showFilteredScams, setShowFilteredScams] = React.useState(false);
  const [report, setReport] = React.useState<CollationReport | null>(null);
  const [gimmickStats, setGimmickStats] = React.useState<{ totalBlocked: number }>({
    totalBlocked: 0
  });
  const [cartItems, setCartItems] = React.useState<SourcingCartItem[]>([]);
  const [checkedOutStores, setCheckedOutStores] = React.useState<Record<string, boolean>>({});
  const [seedProduct, setSeedProduct] = React.useState<ActiveSourcingSeed | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);

  // Mobile quick link / share-text importer state
  const [pasteText, setPasteText] = React.useState('');
  const [customTitle, setCustomTitle] = React.useState('');
  const [customPlatform, setCustomPlatform] = React.useState<'auto' | Platform>('auto');
  const [customPrice, setCustomPrice] = React.useState('');
  const [customShipping, setCustomShipping] = React.useState('');
  const [customVariant, setCustomVariant] = React.useState('');
  const [parsedPreview, setParsedPreview] = React.useState<ParsedMobileListing | null>(null);
  const [batchCount, setBatchCount] = React.useState(0);
  const [installPrompt, setInstallPrompt] = React.useState<BeforeInstallPromptEvent | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const isExtension = hasExtensionRuntime();

  React.useEffect(() => {
    const handler = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const loadWorkspaceData = React.useCallback(async () => {
    setLoading(true);
    try {
      const options = {
        query: query.trim() || undefined,
        platforms: platformFilter === 'all' ? undefined : [platformFilter],
        sortBy,
        includeFilteredScams: showFilteredScams
      };

      let loadedReport: CollationReport | null = null;
      let loadedStats: { totalBlocked: number } = { totalBlocked: 0 };

      if (hasExtensionRuntime()) {
        try {
          const [collatedRes, gimmickRes] = await Promise.all([
            chrome.runtime.sendMessage({ type: 'GET_COLLATED_SEARCH', options }),
            chrome.runtime.sendMessage({ type: 'GET_GIMMICK_STATS' })
          ]);
          if (collatedRes?.success) {
            loadedReport = collatedRes.data as CollationReport;
          }
          if (gimmickRes?.success && gimmickRes.data) {
            loadedStats = gimmickRes.data as { totalBlocked: number };
          }
        } catch {
          // Fall back cleanly to local standalone catalog below
        }
      }

      if (!loadedReport) {
        const [catalog, flags, localStats] = await Promise.all([
          Storage.getSearchCatalog(),
          Storage.getSellerFlags(),
          Storage.getGimmickStats()
        ]);
        const blockedIds = new Set(
          Object.values(flags)
            .filter(f => f.status === 'blocked')
            .map(f => f.sellerId)
        );
        loadedReport = await collateSearchCatalog(catalog as SearchCatalogItem[], {
          ...options,
          blockedSellerIds: blockedIds
        });
        loadedStats = { totalBlocked: localStats.totalBlocked };
      }

      const loadedCart = await loadSourcingCart();
      setReport(loadedReport);
      setGimmickStats(loadedStats);
      setCartItems(loadedCart);
    } catch {
      // Keep UI responsive in restricted contexts
    } finally {
      setLoading(false);
    }
  }, [query, platformFilter, sortBy, showFilteredScams]);

  React.useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData]);

  // Catch links shared directly from Android's Share Sheet via PWA share_target query params
  React.useEffect(() => {
    const shared = extractWebShareQueryText(
      typeof window !== 'undefined' ? window.location.search : ''
    );
    if (!shared) return;

    let cancelled = false;
    (async () => {
      const parsed = await parseSharedListingInput(shared);
      if (cancelled || !parsed) return;
      setPasteText(shared);
      setCustomTitle(parsed.catalogItem.title);
      setCustomPlatform(parsed.catalogItem.platform);
      setCustomPrice(parsed.catalogItem.price > 0 ? String(parsed.catalogItem.price) : '');
      setCustomShipping(
        parsed.catalogItem.shippingCost && parsed.catalogItem.shippingCost > 0
          ? String(parsed.catalogItem.shippingCost)
          : ''
      );
      setParsedPreview(parsed);
      await Storage.mergeSearchCatalogItems([parsed.catalogItem]);
      setTab('import');
      setNotice(
        `Received shared listing "${parsed.catalogItem.title.slice(0, 48)}" — Safety Score ${parsed.evaluated.safetyScore}/100.`
      );
      await loadWorkspaceData();
    })();

    return () => {
      cancelled = true;
    };
  }, [loadWorkspaceData]);

  const handleInstallMobileApp = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setNotice('MarketSage added to your home screen.');
    }
    setInstallPrompt(null);
  };

  const handleLaunchTriSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      loadWorkspaceData();
      return;
    }

    if (hasExtensionRuntime()) {
      try {
        const resp = await chrome.runtime.sendMessage({
          type: 'LAUNCH_TRI_SEARCH',
          query: trimmed
        });
        if (resp?.success) {
          setNotice(
            `Opened clean search tabs for "${trimmed}" across Temu, AliExpress & DHgate. Tap Refresh once they load to pull results here.`
          );
          return;
        }
      } catch {
        // Fall through to mobile clean store links
      }
    }

    setNotice(
      `Ready to search "${trimmed}" across Temu, AliExpress & DHgate below — tap any store chip to browse cleanly, or share/paste links back here.`
    );
    await loadWorkspaceData();
  };

  const handleLoadDemo = async () => {
    await Storage.mergeSearchCatalogItems(buildMobileStarterCatalog());
    setNotice(
      'Loaded sample 3-store catalog: 1 scam & 1 spin-wheel gimmick were quietly filtered out, and cross-store deals were grouped automatically.'
    );
    await loadWorkspaceData();
  };

  const handleEvaluateLink = async (rawOverride?: string) => {
    const sourceText = rawOverride !== undefined ? rawOverride : pasteText;
    if (rawOverride !== undefined) {
      setPasteText(rawOverride);
    }

    const lines = sourceText
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean);

    if (lines.length > 1) {
      const batch = await parseBatchSharedLinks(sourceText);
      if (batch.length === 0) {
        setNotice('Could not read any links or titles from that pasted text.');
        return;
      }
      await Storage.mergeSearchCatalogItems(batch.map(b => b.catalogItem));
      setParsedPreview(batch[0]);
      setBatchCount(batch.length);
      setNotice(
        `Checked & added ${batch.length} store links to your Calm Feed. Open Shop to compare them side-by-side!`
      );
      await loadWorkspaceData();
      return;
    }

    const parsedNumPrice = customPrice.trim() ? Number(customPrice) : undefined;
    const parsedNumShip = customShipping.trim() ? Number(customShipping) : undefined;

    const result = await parseSharedListingInput(sourceText, {
      title: rawOverride !== undefined ? undefined : customTitle.trim() || undefined,
      platform:
        rawOverride !== undefined
          ? undefined
          : customPlatform === 'auto'
            ? undefined
            : customPlatform,
      price:
        rawOverride !== undefined
          ? undefined
          : parsedNumPrice !== undefined && Number.isFinite(parsedNumPrice) && parsedNumPrice >= 0
            ? parsedNumPrice
            : undefined,
      shippingCost:
        rawOverride !== undefined
          ? undefined
          : parsedNumShip !== undefined && Number.isFinite(parsedNumShip) && parsedNumShip >= 0
            ? parsedNumShip
            : undefined,
      variant: customVariant.trim() || undefined
    });

    if (!result) {
      setNotice('Paste a Temu, AliExpress, or DHgate link (or product title) first.');
      return;
    }

    setBatchCount(1);
    setParsedPreview(result);
    if (rawOverride !== undefined || !customTitle.trim()) {
      setCustomTitle(result.catalogItem.title);
    }
    if (rawOverride !== undefined || customPlatform === 'auto') {
      setCustomPlatform(result.catalogItem.platform);
    }
    if (rawOverride !== undefined || !customPrice.trim()) {
      setCustomPrice(result.catalogItem.price > 0 ? String(result.catalogItem.price) : '');
    }
    if (rawOverride !== undefined || !customShipping.trim()) {
      setCustomShipping(
        result.catalogItem.shippingCost && result.catalogItem.shippingCost > 0
          ? String(result.catalogItem.shippingCost)
          : ''
      );
    }

    setNotice(
      result.evaluated.isObviousScam
        ? `Warning: Safety Score ${result.evaluated.safetyScore}/100 — serious scam risk spotted.`
        : `Checked "${result.catalogItem.title.slice(0, 42)}" — Safety Score ${result.evaluated.safetyScore}/100.`
    );
  };

  const handleSaveParsedToFeed = async () => {
    if (!parsedPreview) return;
    await Storage.mergeSearchCatalogItems([parsedPreview.catalogItem]);
    setNotice(`Saved "${parsedPreview.catalogItem.title.slice(0, 44)}" to your Calm Feed.`);
    await loadWorkspaceData();
    setTab('feed');
  };

  const handleAddParsedToCart = async () => {
    if (!parsedPreview) return;
    const item = parsedPreview.evaluated;
    const next = await upsertCartItem({
      id: item.id,
      title: item.title,
      platform: String(item.platform),
      unitPrice: item.price,
      shippingCost: item.shippingCost,
      currency: item.currency || 'USD',
      safetyScore: item.safetyScore,
      sellerName: item.sellerName,
      variant: customVariant.trim() || undefined,
      imageUrl: item.imageUrl,
      url: item.url,
      inRealCart: false
    });
    await Storage.mergeSearchCatalogItems([parsedPreview.catalogItem]);
    setCartItems(next);
    await loadWorkspaceData();
    setNotice(`Added "${item.title.slice(0, 44)}" to your Unified Cart.`);
    setTab('cart');
  };

  const handleAddToUnifiedCart = async (item: CollatedListing) => {
    const next = await upsertCartItem({
      id: item.id,
      title: item.title,
      platform: String(item.platform),
      unitPrice: item.price,
      shippingCost: item.shippingCost,
      currency: item.currency || 'USD',
      safetyScore: item.safetyScore,
      sellerName: item.sellerName,
      imageUrl: item.imageUrl,
      url: item.url,
      inRealCart: false
    });
    setCartItems(next);
    setNotice(`Added "${item.title.slice(0, 48)}" to your Unified Cart.`);
  };

  const handleSendToProfit = (item: {
    id: string;
    title: string;
    platform: string;
    price: number;
    shippingCost?: number;
    currency?: string;
    sellerName?: string;
    safetyScore?: number;
    url?: string;
  }) => {
    setSeedProduct({
      id: item.id,
      title: item.title,
      platform: String(item.platform),
      unitPrice: item.price,
      shippingCost: item.shippingCost,
      currency: item.currency,
      sellerName: item.sellerName,
      safetyScore: item.safetyScore,
      url: item.url,
      nonce: Date.now()
    });
    setTab('profit');
  };

  const handleExportCsv = () => {
    const csv = exportCartToCsv(cartItems);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerTextDownload(`marketsage-unified-cart-${stamp}.csv`, csv, 'text/csv;charset=utf-8');
    setNotice('Exported Unified Cart CSV (formula-injection protected).');
  };

  const handleCopyStoreChecklist = async (group: StoreCheckoutGroup) => {
    const text = formatStoreCheckoutChecklist(group);
    try {
      await navigator.clipboard.writeText(text);
      setNotice(`Copied ${group.displayName} order checklist — paste or glance while checking out.`);
    } catch {
      setNotice('Clipboard unavailable in this browser context.');
    }
  };

  const handleExportBackup = async () => {
    const backup = await exportLocalBackup();
    const stamp = new Date().toISOString().slice(0, 10);
    triggerTextDownload(
      `marketsage-backup-${stamp}.json`,
      JSON.stringify(backup, null, 2),
      'application/json;charset=utf-8'
    );
    setNotice('Downloaded local JSON backup (cart, catalog, ratings & settings).');
  };

  const handleImportBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const summary = await importLocalBackup(text);
      await loadWorkspaceData();
      setNotice(
        `Restored backup: ${summary.cartItemsRestored} cart item(s), ${summary.watchlistRestored} watchlist item(s).`
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not restore that backup file.');
    } finally {
      e.target.value = '';
    }
  };

  const cartTotals = React.useMemo(() => summarizeSourcingCart(cartItems), [cartItems]);
  const cartReadiness = React.useMemo(() => summarizeCartReadiness(cartItems), [cartItems]);
  const storeGroups = React.useMemo(() => groupCartForCheckout(cartItems), [cartItems]);
  const storeSearchLinks = React.useMemo(() => buildMultiPlatformSearchUrls(query), [query]);

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <div className={styles.topbarInner}>
          <div className={styles.brandGroup}>
            <div className={styles.brandMark} aria-hidden="true">M</div>
            <div>
              <h1 className={styles.brandTitle}>MarketSage</h1>
              <div className={styles.brandSub}>
                One calm app to shop Temu, AliExpress &amp; DHgate — check out on the real stores
              </div>
            </div>
          </div>

          <div className={styles.topbarActions}>
            {installPrompt && (
              <button
                type="button"
                className={styles.installBtn}
                onClick={handleInstallMobileApp}
              >
                + Add to Phone Screen
              </button>
            )}

            <nav className={styles.navTabs} role="tablist" aria-label="Workspace sections">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'feed'}
                className={`${styles.navTab} ${tab === 'feed' ? styles.navTabActive : ''}`}
                onClick={() => setTab('feed')}
              >
                <svg className={styles.navSvg} width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
                <span>Unified Search ({report?.visible.length ?? 0})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'import'}
                className={`${styles.navTab} ${tab === 'import' ? styles.navTabActive : ''}`}
                onClick={() => setTab('import')}
              >
                <svg className={styles.navSvg} width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                <span>Check Link</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'cart'}
                className={`${styles.navTab} ${tab === 'cart' ? styles.navTabActive : ''}`}
                onClick={() => setTab('cart')}
              >
                <svg className={styles.navSvg} width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/></svg>
                <span>Unified Cart ({cartItems.length})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'profit'}
                className={`${styles.navTab} ${tab === 'profit' ? styles.navTabActive : ''}`}
                onClick={() => setTab('profit')}
              >
                <svg className={styles.navSvg} width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>
                <span>8-Channel Profit</span>
              </button>
            </nav>
          </div>
        </div>
      </header>

      <main className={styles.main}>
        <div className={styles.calmBar}>
          <div className={styles.calmStats}>
            <strong className={styles.calmTitle}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>
              Calm Mode Active:
            </strong>
            <span className={styles.statPill}>
              {report?.filteredScams.length ?? 0} obvious scams hidden
            </span>
            <span className={styles.statPill}>
              {report?.filteredGimmicks.length ?? 0} spin-wheel / cash-bait cards stripped
            </span>
            {(isExtension || gimmickStats.totalBlocked > 0) && (
              <span className={styles.statPill}>
                {gimmickStats.totalBlocked} on-page popups &amp; timers blocked
              </span>
            )}
          </div>
          <div className={styles.chipRow}>
            <button type="button" className={styles.secondaryBtn} onClick={loadWorkspaceData}>
              ↻ Refresh Feed
            </button>
            <button
              type="button"
              className={styles.ghostBtn}
              onClick={async () => {
                if (hasExtensionRuntime()) {
                  try {
                    await chrome.runtime.sendMessage({ type: 'CLEAR_SEARCH_CATALOG' });
                  } catch {
                    await Storage.clearSearchCatalog();
                  }
                } else {
                  await Storage.clearSearchCatalog();
                }
                setNotice('Cleared saved search catalog.');
                loadWorkspaceData();
              }}
            >
              Clear Feed
            </button>
          </div>
        </div>

        {notice && (
          <div className={styles.notice} role="status" aria-live="polite">
            {notice}
          </div>
        )}

        {tab === 'feed' && (
          <>
            <section className={styles.searchHero}>
              <form onSubmit={handleLaunchTriSearch} className={styles.searchRow}>
                <input
                  type="text"
                  className={styles.searchInput}
                  placeholder="Search or filter products (e.g. 40oz tumbler, wireless mic)…"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  aria-label="Search across all 3 marketplaces"
                />
                <button type="submit" className={styles.primaryBtn}>
                  {isExtension ? 'Search All 3 Stores Live ↗' : 'Search All 3 Stores'}
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => setTab('import')}
                >
                  + Paste Link
                </button>
              </form>

              {storeSearchLinks.length > 0 && (
                <div className={styles.storeLauncherRow}>
                  <span className={styles.priceMeta}>Open clean search directly:</span>
                  {storeSearchLinks.map(link => (
                    <button
                      key={link.platform}
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={() => openSafeExternalUrl(link.url)}
                    >
                      Search {link.label} ↗
                    </button>
                  ))}
                </div>
              )}

              <div className={styles.filterBar}>
                <div className={styles.chipRow} role="group" aria-label="Marketplace filter">
                  {(['all', Platform.TEMU, Platform.ALIEXPRESS, Platform.DHGATE] as const).map(
                    p => (
                      <button
                        key={p}
                        type="button"
                        className={`${styles.chip} ${platformFilter === p ? styles.chipActive : ''}`}
                        onClick={() => setPlatformFilter(p)}
                      >
                        {p === 'all'
                          ? 'All 3 Stores'
                          : `${p} (${report?.countsByPlatform[p] ?? 0})`}
                      </button>
                    )
                  )}
                </div>

                <div className={styles.chipRow}>
                  <label style={{ fontSize: 12.5, fontWeight: 600 }}>
                    Sort:{' '}
                    <select
                      value={sortBy}
                      onChange={e => setSortBy(e.target.value as CollatedSort)}
                      style={{
                        padding: '6px 8px',
                        borderRadius: 6,
                        border: '1px solid #c9c4b8'
                      }}
                    >
                      <option value="best_deal">Best Deal First</option>
                      <option value="delivered_low">Delivered Price: Low → High</option>
                      <option value="delivered_high">Delivered Price: High → Low</option>
                      <option value="safety">Highest Safety Score</option>
                      <option value="rating">Highest Rating</option>
                    </select>
                  </label>
                  <label style={{ fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={showFilteredScams}
                      onChange={e => setShowFilteredScams(e.target.checked)}
                    />
                    Show filtered scams ({report?.filteredScams.length ?? 0})
                  </label>
                </div>
              </div>
            </section>

            {report && report.comparisonClusters.length > 0 && (
              <>
                <h2 className={styles.sectionHeading}>
                  ⚖️ Side-by-Side Cross-Store Comparisons ({report.comparisonClusters.length})
                </h2>
                <div className={styles.clusterGrid}>
                  {report.comparisonClusters.slice(0, 6).map((cluster, idx) => (
                    <div key={idx} className={styles.clusterCard}>
                      <div className={styles.clusterHead}>
                        <strong style={{ fontSize: 13.5 }}>{cluster.anchorTitle}</strong>
                        {cluster.maxSavings >= 0.5 && (
                          <span className={styles.savingsBadge}>
                            Save ${cluster.maxSavings.toFixed(2)} on {cluster.cheapestPlatform}
                          </span>
                        )}
                      </div>
                      {cluster.listings.map((item, i) => (
                        <div
                          key={`${item.platform}:${item.id}`}
                          className={`${styles.clusterRow} ${i === 0 ? styles.clusterRowBest : ''}`}
                        >
                          <span>
                            {i === 0 ? '🏆 ' : ''}
                            <strong style={{ textTransform: 'capitalize' }}>{item.platform}</strong>{' '}
                            · Safety {item.safetyScore}
                          </span>
                          <span>
                            <strong>${item.deliveredPrice.toFixed(2)}</strong>{' '}
                            <button
                              type="button"
                              className={styles.ghostBtn}
                              onClick={() => handleAddToUnifiedCart(item)}
                            >
                              + Cart
                            </button>
                          </span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </>
            )}

            <h2 className={styles.sectionHeading}>
              ✨ Clean Collated Results ({report?.visible.length ?? 0})
            </h2>

            {!loading && (!report || report.visible.length === 0) ? (
              <div className={styles.emptyBox}>
                <h3>Your calm shopping workspace is ready</h3>
                <p>
                  Paste or share any product link from the Temu, AliExpress, or DHgate phone app,
                  or load the sample 3-store comparison to see scam filtering and unified cart
                  checkout in action.
                </p>
                <div className={styles.emptyActions}>
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    onClick={() => setTab('import')}
                  >
                    Paste / Check a Store Link
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={handleLoadDemo}
                  >
                    Load Sample 3-Store Comparison
                  </button>
                </div>
              </div>
            ) : (
              <div className={styles.feedGrid}>
                {(report?.visible ?? []).map(item => (
                  <article
                    key={`${item.platform}:${item.id}`}
                    className={`${styles.listingCard} ${
                      item.isObviousScam
                        ? styles.listingCardScam
                        : item.isBestDeal
                          ? styles.listingCardBest
                          : ''
                    }`}
                  >
                    <div className={styles.cardTopRow}>
                      <span className={styles.platformBadge}>{item.platform}</span>
                      {item.isBestDeal && (
                        <span className={styles.bestDealPill}>Best Deal</span>
                      )}
                      {(() => {
                        const ds = scoreDeal({
                          unitPrice: item.price,
                          shippingCost: item.shippingCost,
                          safetyScore: item.safetyScore,
                          isObviousScam: item.isObviousScam
                        });
                        const gradeClass =
                          ds.verdict === 'buy'
                            ? styles.safetyOk
                            : ds.verdict === 'verify'
                              ? styles.safetyWarn
                              : styles.safetyBad;
                        return (
                          <>
                            <span
                              className={`${styles.gradePill} ${gradeClass}`}
                              title={`Deal Score ${ds.score}/100 (${ds.verdict.toUpperCase()})`}
                            >
                              Grade {ds.grade}
                            </span>
                            {ds.isShippingBait && (
                              <span className={styles.baitPill}>
                                Ship Bait ({ds.shippingSharePct.toFixed(0)}%)
                              </span>
                            )}
                          </>
                        );
                      })()}
                      <span
                        className={`${styles.safetyBadge} ${
                          item.safetyScore >= 75
                            ? styles.safetyOk
                            : item.safetyScore >= 45
                              ? styles.safetyWarn
                              : styles.safetyBad
                        }`}
                      >
                        Safety {item.safetyScore}
                      </span>
                    </div>

                    <div className={styles.cardTitle}>{item.title}</div>

                    <div className={styles.priceRow}>
                      <span className={styles.deliveredPrice}>
                        ${item.deliveredPrice.toFixed(2)}
                      </span>
                      <span className={styles.priceMeta}>
                        {item.shippingCost > 0
                          ? `($${item.price.toFixed(2)} + $${item.shippingCost.toFixed(2)} ship)`
                          : 'Delivered / Free ship'}
                      </span>
                      {typeof item.rating === 'number' && (
                        <span className={styles.priceMeta}>★ {item.rating.toFixed(1)}</span>
                      )}
                    </div>

                    {item.bestDealReason && (
                      <div className={styles.bestReason}>{item.bestDealReason}</div>
                    )}

                    {item.isObviousScam && item.scamReasons.length > 0 && (
                      <div className={styles.scamReasonBox}>
                        <strong>Filtered reason:</strong> {item.scamReasons[0]}
                      </div>
                    )}

                    {item.crossStorePeers.length > 0 && (
                      <div className={styles.priceMeta}>
                        Also seen:{' '}
                        {item.crossStorePeers
                          .map(p => `${p.platform} $${p.deliveredPrice.toFixed(2)}`)
                          .join(' · ')}
                      </div>
                    )}

                    <div className={styles.cardActions}>
                      <button
                        type="button"
                        className={styles.primaryBtn}
                        onClick={() => handleAddToUnifiedCart(item)}
                      >
                        + Unified Cart
                      </button>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        onClick={() => handleSendToProfit(item)}
                      >
                        Check Profit
                      </button>
                      {item.url && (
                        <button
                          type="button"
                          className={styles.ghostBtn}
                          onClick={() => openSafeExternalUrl(item.url)}
                        >
                          Open ↗
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'import' && (
          <div className={styles.importLayout}>
            <section className={styles.panelCard}>
              <h2 className={styles.sectionHeading}>
                📲 Paste or Share Any Store Link
              </h2>
              <p className={styles.priceMeta} style={{ marginBottom: 12 }}>
                Tap Share inside the Temu, AliExpress, or DHgate app (or copy a link and paste it
                below). Paste multiple lines at once to compare several links side-by-side.
              </p>

              <textarea
                className={styles.textareaInput}
                rows={3}
                placeholder="Paste a link or share message from Temu, AliExpress, or DHgate (e.g. https://www.temu.com/... or 1 link per line)"
                value={pasteText}
                onChange={e => setPasteText(e.target.value)}
                aria-label="Paste marketplace link or share text"
              />

              <div className={styles.fieldGrid}>
                <label className={styles.fieldLabel}>
                  Product Title (auto-detected)
                  <input
                    type="text"
                    className={styles.textInput}
                    placeholder="Optional — filled from link"
                    value={customTitle}
                    onChange={e => setCustomTitle(e.target.value)}
                  />
                </label>

                <label className={styles.fieldLabel}>
                  Marketplace
                  <select
                    className={styles.textInput}
                    value={customPlatform}
                    onChange={e => setCustomPlatform(e.target.value as 'auto' | Platform)}
                  >
                    <option value="auto">Auto-detect from URL</option>
                    <option value={Platform.TEMU}>Temu</option>
                    <option value={Platform.ALIEXPRESS}>AliExpress</option>
                    <option value={Platform.DHGATE}>DHgate</option>
                  </select>
                </label>

                <label className={styles.fieldLabel}>
                  Item Price ($)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    className={styles.textInput}
                    placeholder="e.g. 8.40"
                    value={customPrice}
                    onChange={e => setCustomPrice(e.target.value)}
                  />
                </label>

                <label className={styles.fieldLabel}>
                  Shipping ($)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    className={styles.textInput}
                    placeholder="0.00"
                    value={customShipping}
                    onChange={e => setCustomShipping(e.target.value)}
                  />
                </label>

                <label className={styles.fieldLabel}>
                  Variant / Color / Size Note
                  <input
                    type="text"
                    className={styles.textInput}
                    placeholder="e.g. Matte Black · 40oz"
                    value={customVariant}
                    onChange={e => setCustomVariant(e.target.value)}
                  />
                </label>
              </div>

              <div className={styles.chipRow} style={{ marginTop: 12 }}>
                <button
                  type="button"
                  className={styles.primaryBtn}
                  onClick={() => handleEvaluateLink()}
                >
                  Check Safety &amp; Price
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => handleEvaluateLink(SAMPLE_IMPORT_CLEAN)}
                >
                  Try Sample Clean Link
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => handleEvaluateLink(SAMPLE_IMPORT_SCAM)}
                >
                  Try Sample Scam Link
                </button>
              </div>
            </section>

            {parsedPreview && (
              <section className={styles.panelCard}>
                <div className={styles.cardTopRow} style={{ marginBottom: 8 }}>
                  <span className={styles.platformBadge}>{parsedPreview.evaluated.platform}</span>
                  <span
                    className={`${styles.safetyBadge} ${
                      parsedPreview.evaluated.safetyScore >= 75
                        ? styles.safetyOk
                        : parsedPreview.evaluated.safetyScore >= 45
                          ? styles.safetyWarn
                          : styles.safetyBad
                    }`}
                  >
                    Safety {parsedPreview.evaluated.safetyScore}/100
                  </span>
                </div>

                <h3 style={{ margin: '0 0 6px', fontSize: 16 }}>
                  {parsedPreview.evaluated.title}
                </h3>

                <div className={styles.priceRow} style={{ marginBottom: 10 }}>
                  <span className={styles.deliveredPrice}>
                    ${parsedPreview.evaluated.deliveredPrice.toFixed(2)}
                  </span>
                  <span className={styles.priceMeta}>
                    {parsedPreview.evaluated.shippingCost > 0
                      ? `($${parsedPreview.evaluated.price.toFixed(2)} + $${parsedPreview.evaluated.shippingCost.toFixed(2)} ship)`
                      : 'Free / included shipping'}
                  </span>
                </div>

                {parsedPreview.evaluated.scamReasons.length > 0 ? (
                  <div className={styles.scamReasonBox} style={{ marginBottom: 12 }}>
                    <strong>Risk flags detected:</strong>
                    <ul style={{ margin: '6px 0 0 18px', padding: 0 }}>
                      {parsedPreview.evaluated.scamReasons.map((reason, idx) => (
                        <li key={idx}>{reason}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className={styles.bestReason} style={{ marginBottom: 12 }}>
                    ✓ No obvious storage-capacity scams, off-platform redirects, or bait signals detected.
                  </div>
                )}

                {batchCount > 1 && (
                  <p className={styles.priceMeta} style={{ marginBottom: 10 }}>
                    Showing first item from {batchCount} imported links (all saved to Unified Search).
                  </p>
                )}

                <div className={styles.chipRow}>
                  <button
                    type="button"
                    className={styles.primaryBtn}
                    onClick={handleAddParsedToCart}
                  >
                    + Add to Unified Cart
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={handleSaveParsedToFeed}
                  >
                    Save to Calm Feed
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryBtn}
                    onClick={() => handleSendToProfit(parsedPreview.evaluated)}
                  >
                    Check Resale Profit
                  </button>
                </div>
              </section>
            )}
          </div>
        )}

        {tab === 'cart' && (
          <div className={styles.cartLayout}>
            <div>
              <div className={styles.panelCard}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: 18 }}>
                      Unified Cart ({cartTotals.distinctItems} items · {cartTotals.totalUnits} units)
                    </h2>
                    <div className={styles.priceMeta}>
                      Total landed: <strong>${cartTotals.landedTotal.toFixed(2)}</strong> ·{' '}
                      {cartTotals.syncedInRealCartCount} confirmed in real store carts
                    </div>
                  </div>
                  <div className={styles.chipRow}>
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      onClick={handleExportCsv}
                      disabled={cartItems.length === 0}
                    >
                      Export CSV
                    </button>
                    {cartItems.length > 0 && (
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        onClick={async () => {
                          setCartItems(await clearSourcingCart());
                          setNotice('Cleared Unified Cart.');
                        }}
                      >
                        Clear Cart
                      </button>
                    )}
                  </div>
                </div>
                {cartItems.length > 0 && (
                  <div className={styles.readinessStrip} role="status">
                    <div className={styles.readinessStats}>
                      <span className={styles.readinessGrade}>
                        Batch Grade {cartReadiness.overallGrade} ({cartReadiness.averageScore}/100)
                      </span>
                      <span className={styles.statPill}>{cartReadiness.buyCount} Buy</span>
                      <span className={styles.statPill}>{cartReadiness.verifyCount} Verify</span>
                      {cartReadiness.skipCount > 0 && (
                        <span className={`${styles.statPill} ${styles.safetyBad}`}>
                          {cartReadiness.skipCount} Skip (${cartReadiness.highRiskCapitalUsd.toFixed(2)} at risk)
                        </span>
                      )}
                      {cartReadiness.shippingBaitCount > 0 && (
                        <span className={`${styles.statPill} ${styles.safetyWarn}`}>
                          {cartReadiness.shippingBaitCount} Shipping Bait
                        </span>
                      )}
                    </div>
                    {cartReadiness.topWarning && (
                      <div className={styles.readinessWarning}>
                        Review first: {cartReadiness.topWarning}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {cartItems.length === 0 ? (
                <div className={styles.emptyBox}>
                  <h3>Your Unified Cart is empty</h3>
                  <p>
                    Shop calmly in <strong>Unified Search</strong> or paste a store link in{' '}
                    <strong>Check Link</strong> — build one clean cart here, then tap straight into
                    Temu, AliExpress, or DHgate to check out.
                  </p>
                  <div className={styles.emptyActions}>
                    <button
                      type="button"
                      className={styles.primaryBtn}
                      onClick={() => setTab('import')}
                    >
                      + Paste / Check a Link
                    </button>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={handleLoadDemo}
                    >
                      Load Sample Items
                    </button>
                  </div>
                </div>
              ) : (
                cartItems.map(item => (
                  <div key={item.id} className={styles.panelCard}>
                    <div className={styles.cardTopRow} style={{ marginBottom: 6 }}>
                      <span className={styles.platformBadge}>{item.platform}</span>
                      <span
                        className={`${styles.symlinkTag} ${
                          item.inRealCart ? styles.symlinkSynced : styles.symlinkSaved
                        }`}
                      >
                        {item.inRealCart
                          ? '✓ Added in real store cart'
                          : '📌 Ready to add in store app'}
                      </span>
                      {typeof item.safetyScore === 'number' && (
                        <span className={`${styles.safetyBadge} ${item.safetyScore >= 60 ? styles.safetyOk : styles.safetyBad}`}>
                          Safety {item.safetyScore}
                        </span>
                      )}
                    </div>
                    <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 4 }}>
                      {item.title}
                    </div>
                    <div className={styles.priceMeta} style={{ marginBottom: 8 }}>
                      ${item.unitPrice.toFixed(2)} × {item.quantity} + ${item.shippingCost.toFixed(2)} ship ={' '}
                      <strong>${(item.unitPrice * item.quantity + item.shippingCost).toFixed(2)}</strong>
                      {item.variant ? ` · Variant: ${item.variant}` : ''}
                    </div>
                    <div className={styles.chipRow}>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        onClick={async () => {
                          if (item.quantity <= 1) {
                            setCartItems(await removeCartItem(item.id));
                          } else {
                            setCartItems(await updateCartItem(item.id, { quantity: item.quantity - 1 }));
                          }
                        }}
                      >
                        −
                      </button>
                      <strong>Qty {item.quantity}</strong>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        onClick={async () => {
                          setCartItems(await updateCartItem(item.id, { quantity: item.quantity + 1 }));
                        }}
                      >
                        +
                      </button>
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        onClick={async () => {
                          setCartItems(
                            await updateCartItem(item.id, { inRealCart: !item.inRealCart })
                          );
                        }}
                      >
                        {item.inRealCart ? '✓ In Real Cart' : 'Mark Added in Store'}
                      </button>
                      {item.url && (
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          onClick={() => openSafeExternalUrl(item.url)}
                        >
                          Open Item in Store ↗
                        </button>
                      )}
                      <button
                        type="button"
                        className={styles.secondaryBtn}
                        onClick={() =>
                          handleSendToProfit({
                            id: item.id,
                            title: item.title,
                            platform: item.platform,
                            price: item.unitPrice,
                            shippingCost: item.shippingCost,
                            currency: item.currency,
                            sellerName: item.sellerName,
                            safetyScore: item.safetyScore,
                            url: item.url
                          })
                        }
                      >
                        Profit
                      </button>
                      <button
                        type="button"
                        className={styles.ghostBtn}
                        onClick={async () => setCartItems(await removeCartItem(item.id))}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <aside className={styles.panelCard}>
              <h2 className={styles.sectionHeading}>🚀 Guided Store Checkout</h2>
              <p className={styles.priceMeta} style={{ marginBottom: 12 }}>
                Shop cleanly here in MarketSage, then open each real store below only when you are
                ready to add &amp; pay.
              </p>

              {storeGroups.length === 0 ? (
                <p className={styles.priceMeta}>Add items to see per-store checkout steps.</p>
              ) : (
                storeGroups.map((group, idx) => {
                  const done = Boolean(checkedOutStores[group.platform]);
                  return (
                    <div
                      key={group.platform}
                      className={`${styles.checkoutStepCard} ${
                        done ? styles.checkoutStepDone : ''
                      }`}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong>
                          Step {idx + 1}: {group.displayName}
                        </strong>
                        <strong>${group.landedTotal.toFixed(2)}</strong>
                      </div>
                      <div className={styles.priceMeta} style={{ margin: '4px 0 8px' }}>
                        {group.totalUnits} unit{group.totalUnits === 1 ? '' : 's'} ·{' '}
                        {group.syncedCount} in real cart / {group.localOnlyCount} waiting to add
                      </div>
                      <div className={styles.chipRow}>
                        {group.cartUrl && (
                          <button
                            type="button"
                            className={styles.primaryBtn}
                            onClick={() => openSafeExternalUrl(group.cartUrl)}
                          >
                            Open {group.displayName} Cart ↗
                          </button>
                        )}
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          onClick={() => handleCopyStoreChecklist(group)}
                        >
                          Copy Order List
                        </button>
                        <button
                          type="button"
                          className={styles.secondaryBtn}
                          onClick={() =>
                            setCheckedOutStores(prev => ({
                              ...prev,
                              [group.platform]: !done
                            }))
                          }
                        >
                          {done ? '✓ Checked Out' : 'Mark Done'}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </aside>
          </div>
        )}

        {tab === 'profit' && (
          <div className={styles.profitWrap}>
            <SourceSection
              isActive={true}
              seedProduct={seedProduct}
              onCartCountChange={() => loadWorkspaceData()}
            />

            <section className={styles.panelCard} style={{ marginTop: 16 }}>
              <h2 className={styles.sectionHeading}>💾 Phone Backup &amp; Data Safety</h2>
              <p className={styles.priceMeta} style={{ marginBottom: 10 }}>
                All data stays privately on your device. Save a backup file before clearing browser
                storage or moving to a new phone.
              </p>
              <div className={styles.chipRow}>
                <button type="button" className={styles.primaryBtn} onClick={handleExportBackup}>
                  Download Backup (.json)
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={() => fileInputRef.current?.click()}
                >
                  Restore from Backup
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  style={{ display: 'none' }}
                  onChange={handleImportBackupFile}
                />
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
};

export default WorkspaceApp;
