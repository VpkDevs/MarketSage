import React from 'react';
import styles from '../../styles/App.module.css';
import {
  ScoutDiscovery,
  ScoutResult
} from '../../../background/services/scout/productDiscovery';
import { openSafeExternalUrl, triggerTextDownload } from '../../../common/utils/safeUrl';
import { exportWatchlistToCsv, upsertCartItem } from '../../../common/services/sourcingCart';

interface ScoutSectionProps {
  isActive: boolean;
  onCartCountChange?: (count: number) => void;
}

type ScoutTab = 'results' | 'deals' | 'watchlist';
type SortBy = 'relevance' | 'price_low' | 'price_high' | 'rating' | 'discount';

interface WatchlistItem extends ScoutResult {
  addedAt: string;
  priceWhenAdded: number;
}

const WATCHLIST_KEY = 'scout_watchlist';

const MODE_LABELS: Record<ScoutDiscovery['mode'], string> = {
  search: 'Search results from your viewed products',
  similar: 'Similar to the product you are viewing',
  value: 'Best value from your viewed products'
};

/**
 * Scout — discovery over the products MarketSage has already seen in
 * this browser (extracted on Temu / AliExpress / DHgate product pages
 * and kept in local storage). The background DISCOVER_PRODUCTS handler
 * ranks that local history; Scout has no catalog and makes no network
 * requests, so an empty history honestly produces an empty Scout.
 */
export const ScoutSection: React.FC<ScoutSectionProps> = ({
  isActive,
  onCartCountChange
}) => {
  const [discovery, setDiscovery] = React.useState<ScoutDiscovery | null>(null);
  const [watchlist, setWatchlist] = React.useState<WatchlistItem[]>([]);
  const [cartAddedIds, setCartAddedIds] = React.useState<Record<string, boolean>>({});
  const [tab, setTab] = React.useState<ScoutTab>('results');
  const [query, setQuery] = React.useState('');
  const [platform, setPlatform] = React.useState('all');
  const [onlyDeals, setOnlyDeals] = React.useState(false);
  const [sortBy, setSortBy] = React.useState<SortBy>('relevance');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const discover = React.useCallback(async (searchQuery?: string) => {
    try {
      setLoading(true);
      setError(null);
      const response = await chrome.runtime.sendMessage({
        type: 'DISCOVER_PRODUCTS',
        options: {
          query: searchQuery?.trim() ? searchQuery.trim() : undefined,
          filters: {
            platforms: platform === 'all' ? undefined : [platform],
            onlyDeals,
            sortBy
          },
          maxResults: 20
        }
      });
      if (!response?.success) {
        throw new Error(response?.error || 'Product discovery failed');
      }
      setDiscovery(response.data as ScoutDiscovery);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setLoading(false);
    }
  }, [platform, onlyDeals, sortBy]);

  const loadWatchlist = React.useCallback(async () => {
    try {
      const result = await chrome.storage.local.get(WATCHLIST_KEY);
      setWatchlist(Array.isArray(result[WATCHLIST_KEY]) ? result[WATCHLIST_KEY] : []);
    } catch {
      setWatchlist([]);
    }
  }, []);

  React.useEffect(() => {
    if (isActive) {
      discover();
      loadWatchlist();
    }
    // Initial load only; filter changes re-run via the Apply button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive]);

  const toggleWatch = async (result: ScoutResult) => {
    const exists = watchlist.some(item => item.id === result.id);
    const next = exists
      ? watchlist.filter(item => item.id !== result.id)
      : [
          ...watchlist,
          { ...result, addedAt: new Date().toISOString(), priceWhenAdded: result.price }
        ];
    setWatchlist(next);
    await chrome.storage.local.set({ [WATCHLIST_KEY]: next });
  };

  const addToCart = async (result: ScoutResult) => {
    const next = await upsertCartItem({
      id: result.id,
      title: result.title,
      platform: result.platform,
      unitPrice: result.price,
      currency: result.currency || 'USD',
      sellerName: result.sellerName,
      url: result.url
    });
    setCartAddedIds(prev => ({ ...prev, [result.id]: true }));
    onCartCountChange?.(next.length);
  };

  const handleExportWatchlist = () => {
    const csv = exportWatchlistToCsv(watchlist);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerTextDownload(`marketsage-watchlist-${stamp}.csv`, csv, 'text/csv;charset=utf-8');
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setTab('results');
    discover(query);
  };

  if (!isActive) return null;

  const deals = (discovery?.results ?? []).filter(
    r => (r.discountPercent ?? 0) > 0 || (r.priceDropPercent ?? 0) >= 5
  );

  return (
    <div className={styles.section} role="tabpanel" id="panel-scout" aria-labelledby="tab-scout">
      <h2>Product Scout</h2>
      <p className={styles.basisNote}>
        {discovery?.basis ??
          'From products MarketSage has seen in your browser on supported marketplaces — stored only on this device.'}
      </p>

      <form onSubmit={handleSearch} className={styles.searchForm}>
        <input
          type="text"
          className={styles.searchInput}
          placeholder="Search products you have viewed…"
          value={query}
          onChange={e => setQuery(e.target.value)}
          aria-label="Search your viewed products"
        />
        <button type="submit" className={styles.searchButton} disabled={loading}>
          Search
        </button>
      </form>

      <div className={styles.filterRow}>
        <label className={styles.filterLabel}>
          Marketplace
          <select
            className={styles.filterSelect}
            value={platform}
            onChange={e => setPlatform(e.target.value)}
          >
            <option value="all">All</option>
            <option value="temu">Temu</option>
            <option value="aliexpress">AliExpress</option>
            <option value="dhgate">DHgate</option>
          </select>
        </label>
        <label className={styles.filterLabel}>
          Sort
          <select
            className={styles.filterSelect}
            value={sortBy}
            onChange={e => setSortBy(e.target.value as SortBy)}
          >
            <option value="relevance">Relevance</option>
            <option value="price_low">Price: low to high</option>
            <option value="price_high">Price: high to low</option>
            <option value="rating">Rating</option>
            <option value="discount">Biggest discount</option>
          </select>
        </label>
        <label className={styles.checkboxLabel}>
          <input
            type="checkbox"
            checked={onlyDeals}
            onChange={e => setOnlyDeals(e.target.checked)}
          />
          Deals only
        </label>
        <button
          type="button"
          className={styles.secondaryButton}
          onClick={() => discover(query)}
          disabled={loading}
        >
          Apply
        </button>
      </div>

      <div className={styles.subNav}>
        <button
          type="button"
          className={`${styles.subTab} ${tab === 'results' ? styles.subTabActive : ''}`}
          onClick={() => setTab('results')}
        >
          Results{discovery ? ` (${discovery.results.length})` : ''}
        </button>
        <button
          type="button"
          className={`${styles.subTab} ${tab === 'deals' ? styles.subTabActive : ''}`}
          onClick={() => setTab('deals')}
        >
          Deals ({deals.length})
        </button>
        <button
          type="button"
          className={`${styles.subTab} ${tab === 'watchlist' ? styles.subTabActive : ''}`}
          onClick={() => setTab('watchlist')}
        >
          Watchlist ({watchlist.length})
        </button>
      </div>

      {loading && (
        <div className={styles.loading} role="status" aria-live="polite">
          <div className={styles.spinner} aria-hidden="true"></div>
          <p>Searching your viewed products…</p>
        </div>
      )}

      {error && (
        <div className={styles.error} role="alert">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => discover(query)}
            className={styles.retryButton}
          >
            Retry
          </button>
        </div>
      )}

      {!loading && !error && tab !== 'watchlist' && discovery && (
        <>
          <p className={styles.modeNote}>
            {MODE_LABELS[discovery.mode]} · drawn from {discovery.totalCandidates}{' '}
            viewed product{discovery.totalCandidates === 1 ? '' : 's'}
          </p>
          {(tab === 'results' ? discovery.results : deals).length === 0 ? (
            <div className={styles.emptyState}>
              {discovery.totalCandidates === 0 ? (
                <p>
                  Scout has nothing to work with yet. Open a few product pages on
                  Temu, AliExpress or DHgate first — MarketSage remembers what you
                  view (on this device only), and Scout searches that history.
                </p>
              ) : (
                <p>
                  Nothing matches. Try a different search, or browse more product
                  pages to grow the history Scout draws from.
                </p>
              )}
            </div>
          ) : (
            (tab === 'results' ? discovery.results : deals).map(result => (
              <ResultCard
                key={result.id}
                result={result}
                watched={watchlist.some(item => item.id === result.id)}
                inCart={Boolean(cartAddedIds[result.id])}
                onToggleWatch={toggleWatch}
                onAddToCart={addToCart}
              />
            ))
          )}
        </>
      )}

      {!loading && tab === 'watchlist' && (
        <>
          {watchlist.length === 0 ? (
            <div className={styles.emptyState}>
              <p>
                Your watchlist is empty. Tap “Watch” on any Scout result to keep it
                here with the price it had when you added it.
              </p>
            </div>
          ) : (
            <>
              <div className={styles.watchlistToolbar}>
                <span className={styles.modeNote}>
                  {watchlist.length} saved item{watchlist.length === 1 ? '' : 's'}
                </span>
                <button
                  type="button"
                  className={styles.ghostButton}
                  onClick={handleExportWatchlist}
                >
                  Export CSV
                </button>
              </div>
              {watchlist.map(item => (
                <div key={item.id} className={styles.resultCard}>
                  <div className={styles.resultTitle}>{item.title}</div>
                  <div className={styles.resultMeta}>
                    <span className={styles.platformBadge}>{item.platform}</span>
                    <span className={styles.watchlistNote}>
                      ${item.priceWhenAdded.toFixed(2)} when added ·{' '}
                      {new Date(item.addedAt).toLocaleDateString()}
                    </span>
                  </div>
                  <div className={styles.resultActions}>
                    {item.url && (
                      <button
                        type="button"
                        className={styles.viewButton}
                        onClick={() => openSafeExternalUrl(item.url)}
                      >
                        View product
                      </button>
                    )}
                    <button
                      type="button"
                      className={styles.watchButton}
                      onClick={() => addToCart(item)}
                    >
                      {cartAddedIds[item.id] ? '✓ Cart' : '+ Cart'}
                    </button>
                    <button
                      type="button"
                      className={styles.watchButton}
                      onClick={() => toggleWatch(item)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </>
          )}
        </>
      )}
    </div>
  );
};

const ResultCard: React.FC<{
  result: ScoutResult;
  watched: boolean;
  inCart: boolean;
  onToggleWatch: (result: ScoutResult) => void;
  onAddToCart: (result: ScoutResult) => void;
}> = ({ result, watched, inCart, onToggleWatch, onAddToCart }) => (
  <div className={styles.resultCard}>
    <div className={styles.resultTitle}>{result.title}</div>
    <div className={styles.resultMeta}>
      <span className={styles.platformBadge}>{result.platform}</span>
      {typeof result.rating === 'number' && (
        <span className={styles.ratingText}>
          ★ {result.rating.toFixed(1)}
          {typeof result.reviewCount === 'number' && ` (${result.reviewCount})`}
        </span>
      )}
      <span className={styles.relevanceChip}>
        {result.relevanceScore}% · {result.relevanceBasis}
      </span>
    </div>
    <div className={styles.resultPriceRow}>
      <span className={styles.resultPrice}>${result.price.toFixed(2)}</span>
      {result.originalPrice && result.originalPrice > result.price && (
        <span className={styles.originalPrice}>${result.originalPrice.toFixed(2)}</span>
      )}
      {result.discountPercent && (
        <span className={styles.discountBadge}>-{result.discountPercent}%</span>
      )}
    </div>
    {typeof result.priceDropPercent === 'number' && result.priceDropPercent > 0 && (
      <p className={styles.dropNote}>
        ↓ {result.priceDropPercent}% since MarketSage first recorded this price
      </p>
    )}
    {typeof result.priceDropPercent === 'number' && result.priceDropPercent < 0 && (
      <p className={styles.riseNote}>
        ↑ {Math.abs(result.priceDropPercent)}% since MarketSage first recorded this price
      </p>
    )}
    <div className={styles.resultActions}>
      {result.url && (
        <button
          type="button"
          className={styles.viewButton}
          onClick={() => openSafeExternalUrl(result.url)}
        >
          View product
        </button>
      )}
      <button
        type="button"
        className={`${styles.watchButton} ${watched ? styles.watchButtonActive : ''}`}
        onClick={() => onToggleWatch(result)}
      >
        {watched ? '👁 Watching' : '👁 Watch'}
      </button>
      <button
        type="button"
        className={`${styles.watchButton} ${inCart ? styles.watchButtonActive : ''}`}
        onClick={() => onAddToCart(result)}
      >
        {inCart ? '✓ Cart' : '+ Cart'}
      </button>
    </div>
  </div>
);

export default ScoutSection;
