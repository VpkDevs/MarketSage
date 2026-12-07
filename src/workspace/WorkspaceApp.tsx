import React from 'react';
import styles from './Workspace.module.css';
import { Platform, SearchCatalogItem } from '../common/types';
import {
  CollatedListing,
  CollatedSort,
  CollationReport
} from '../common/services/searchCollator';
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
} from '../common/services/sourcingCart';
import { Storage } from '../common/utils/storage';
import { openSafeExternalUrl, triggerTextDownload } from '../common/utils/safeUrl';
import { ActiveSourcingSeed, SourceSection } from '../popup/components/source/SourceSection';

type WorkspaceTab = 'feed' | 'cart' | 'profit';

const SAMPLE_MULTI_STORE_CATALOG: SearchCatalogItem[] = [
  {
    id: 'demo-temu-tumbler',
    title: '40oz Double-Wall Insulated Stainless Steel Travel Tumbler with Straw',
    platform: Platform.TEMU,
    price: 8.4,
    originalPrice: 18.99,
    shippingCost: 0,
    currency: 'USD',
    rating: 4.7,
    orderCount: 1420,
    sellerName: 'NordicSteel Home',
    url: 'https://www.temu.com/search_result.html?search_key=40oz%20tumbler',
    queryTag: '40oz tumbler',
    harvestedAt: new Date().toISOString()
  },
  {
    id: 'demo-ali-tumbler',
    title: '40oz Double-Wall Insulated Stainless Steel Travel Tumbler Straw Lid',
    platform: Platform.ALIEXPRESS,
    price: 9.8,
    originalPrice: 21.0,
    shippingCost: 2.1,
    currency: 'USD',
    rating: 4.6,
    orderCount: 890,
    sellerName: 'Apex Drinkware Factory',
    url: 'https://www.aliexpress.com/wholesale?SearchText=40oz+tumbler',
    queryTag: '40oz tumbler',
    harvestedAt: new Date().toISOString()
  },
  {
    id: 'demo-dh-tumbler',
    title: '40oz Stainless Steel Insulated Travel Tumbler Vacuum Cup',
    platform: Platform.DHGATE,
    price: 11.2,
    shippingCost: 3.5,
    currency: 'USD',
    rating: 4.4,
    orderCount: 310,
    sellerName: 'Premier Cup Supply',
    url: 'https://www.dhgate.com/wholesale/search.do?searchkey=40oz+tumbler',
    queryTag: '40oz tumbler',
    harvestedAt: new Date().toISOString()
  },
  {
    id: 'demo-scam-usb',
    title: '16TB High Speed USB 3.0 Flash Drive — Message WhatsApp for 90% Off!',
    platform: Platform.ALIEXPRESS,
    price: 11.99,
    originalPrice: 149.99,
    shippingCost: 9.5,
    currency: 'USD',
    rating: 3.1,
    sellerName: 'Shop1103847291 Store',
    url: 'https://www.aliexpress.com/',
    queryTag: '40oz tumbler',
    harvestedAt: new Date().toISOString()
  },
  {
    id: 'demo-gimmick-wheel',
    title: 'Spin the Wheel to Claim $100 Free Cash Gift Mystery Box',
    platform: Platform.TEMU,
    price: 0.01,
    currency: 'USD',
    url: 'https://www.temu.com/',
    isGimmickPromo: true,
    harvestedAt: new Date().toISOString()
  }
];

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

  const loadWorkspaceData = React.useCallback(async () => {
    setLoading(true);
    try {
      const [collatedRes, gimmickRes, loadedCart] = await Promise.all([
        chrome.runtime.sendMessage({
          type: 'GET_COLLATED_SEARCH',
          options: {
            query: query.trim() || undefined,
            platforms: platformFilter === 'all' ? undefined : [platformFilter],
            sortBy,
            includeFilteredScams: showFilteredScams
          }
        }),
        chrome.runtime.sendMessage({ type: 'GET_GIMMICK_STATS' }),
        loadSourcingCart()
      ]);

      if (collatedRes?.success) {
        setReport(collatedRes.data as CollationReport);
      }
      if (gimmickRes?.success && gimmickRes.data) {
        setGimmickStats(gimmickRes.data);
      }
      setCartItems(loadedCart);
    } catch {
      // Keep UI responsive in standalone/test contexts
    } finally {
      setLoading(false);
    }
  }, [query, platformFilter, sortBy, showFilteredScams]);

  React.useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData]);

  const handleLaunchTriSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) {
      loadWorkspaceData();
      return;
    }
    try {
      const resp = await chrome.runtime.sendMessage({
        type: 'LAUNCH_TRI_SEARCH',
        query: trimmed
      });
      if (resp?.success) {
        setNotice(
          `Opened clean search tabs for "${trimmed}" across Temu, AliExpress & DHgate. Click Refresh once they finish loading to pull all results into this screen.`
        );
      }
    } catch {
      setNotice('Could not launch tabs in this browser context.');
    }
  };

  const handleLoadDemo = async () => {
    await Storage.mergeSearchCatalogItems(SAMPLE_MULTI_STORE_CATALOG);
    setNotice(
      'Loaded sample 3-store catalog: 1 scam & 1 spin-wheel gimmick were quietly filtered out, and the 3-store comparison was grouped automatically.'
    );
    await loadWorkspaceData();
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

  const handleSendToProfit = (item: CollatedListing) => {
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

  const cartTotals = React.useMemo(() => summarizeSourcingCart(cartItems), [cartItems]);
  const storeGroups = React.useMemo(() => groupCartForCheckout(cartItems), [cartItems]);

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <div className={styles.topbarInner}>
          <div className={styles.brandGroup}>
            <div className={styles.brandMark} aria-hidden="true">M</div>
            <div>
              <h1 className={styles.brandTitle}>MarketSage Unified Workspace</h1>
              <div className={styles.brandSub}>
                One calm screen for Temu, AliExpress &amp; DHgate — zero spin wheels, zero fake timers, zero obvious scams
              </div>
            </div>
          </div>

          <nav className={styles.navTabs} role="tablist" aria-label="Workspace sections">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'feed'}
              className={`${styles.navTab} ${tab === 'feed' ? styles.navTabActive : ''}`}
              onClick={() => setTab('feed')}
            >
              🔍 Unified Search ({report?.visible.length ?? 0})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'cart'}
              className={`${styles.navTab} ${tab === 'cart' ? styles.navTabActive : ''}`}
              onClick={() => setTab('cart')}
            >
              🛒 Unified Cart ({cartItems.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'profit'}
              className={`${styles.navTab} ${tab === 'profit' ? styles.navTabActive : ''}`}
              onClick={() => setTab('profit')}
            >
              📊 8-Channel Profit
            </button>
          </nav>
        </div>
      </header>

      <main className={styles.main}>
        <div className={styles.calmBar}>
          <div className={styles.calmStats}>
            <strong>🛡️ Calm Mode Active:</strong>
            <span className={styles.statPill}>
              {report?.filteredScams.length ?? 0} obvious scams hidden
            </span>
            <span className={styles.statPill}>
              {report?.filteredGimmicks.length ?? 0} spin-wheel / cash-bait cards stripped
            </span>
            <span className={styles.statPill}>
              {gimmickStats.totalBlocked} on-page popups &amp; timers blocked
            </span>
          </div>
          <div className={styles.chipRow}>
            <button type="button" className={styles.secondaryBtn} onClick={loadWorkspaceData}>
              ↻ Refresh Feed
            </button>
            <button
              type="button"
              className={styles.ghostBtn}
              onClick={async () => {
                await chrome.runtime.sendMessage({ type: 'CLEAR_SEARCH_CATALOG' });
                setNotice('Cleared search catalog cache.');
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
                  placeholder="Search across Temu, AliExpress & DHgate (e.g. 40oz tumbler, mechanical keyboard)…"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  aria-label="Search across all 3 marketplaces"
                />
                <button type="submit" className={styles.primaryBtn}>
                  Search All 3 Stores Live ↗
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  onClick={loadWorkspaceData}
                >
                  Filter Saved
                </button>
              </form>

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
                        padding: '5px 8px',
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
                <h3>No collated search cards yet</h3>
                <p>
                  Enter any product above and click <strong>Search All 3 Stores Live ↗</strong>,
                  or browse search pages on Temu, AliExpress, and DHgate — MarketSage
                  automatically pulls clean results here and strips scams &amp; spin wheels.
                </p>
                <div style={{ marginTop: 14 }}>
                  <button type="button" className={styles.primaryBtn} onClick={handleLoadDemo}>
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
                        <span className={styles.bestDealPill}>🏆 Best Deal</span>
                      )}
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

        {tab === 'cart' && (
          <div className={styles.cartLayout}>
            <div>
              <div className={styles.panelCard}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: 18 }}>
                      Unified Pseudo-Symlink Cart ({cartTotals.distinctItems} items · {cartTotals.totalUnits} units)
                    </h2>
                    <div className={styles.priceMeta}>
                      Total landed: <strong>${cartTotals.landedTotal.toFixed(2)}</strong> ·{' '}
                      {cartTotals.syncedInRealCartCount} synced directly from real store carts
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
              </div>

              {cartItems.length === 0 ? (
                <div className={styles.emptyBox}>
                  <h3>Your Unified Cart is empty</h3>
                  <p>
                    Add items from <strong>Unified Search</strong> above, or visit your real cart
                    on Temu, AliExpress, or DHgate and MarketSage will mirror them here
                    automatically.
                  </p>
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
                          ? '🔗 Synced with real store cart'
                          : '📌 Saved symlink (open store to add)'}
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
                Items stay safely inside their real store carts. Step through each store below
                without losing track:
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
                        {group.syncedCount} synced / {group.localOnlyCount} saved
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
          <div style={{ maxWidth: 680 }}>
            <SourceSection
              isActive={true}
              seedProduct={seedProduct}
              onCartCountChange={() => loadWorkspaceData()}
            />
          </div>
        )}
      </main>
    </div>
  );
};

export default WorkspaceApp;
