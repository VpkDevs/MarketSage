/**
 * Content script entry point (injected into Temu / AliExpress / DHgate
 * pages per the manifest's content_scripts).
 *
 * Owns DOM extraction, Calm-Mode gimmick blocking (hiding spin-wheels,
 * fake cash promises, and countdown timers), live search-card harvesting,
 * real-cart page syncing, SPA URL watching, and the floating Trust Pill.
 */
import { PlatformDetector } from './services/platformDetector';
import { ProductExtractor } from './services/productExtractor';
import { SearchAndCartExtractor } from './services/searchExtractor';
import { hidePageGimmicks, restorePageGimmicks } from './ui/gimmickBlocker';
import { removeTrustBadge, renderTrustBadge } from './ui/trustBadge';
import { Product } from '../common/types';

const platformDetector = new PlatformDetector();
const productExtractor = new ProductExtractor();
const searchCartExtractor = new SearchAndCartExtractor();

async function readPageFlags(): Promise<{ showPageBadge: boolean; blockGimmicks: boolean }> {
  try {
    const stored = await chrome.storage.local.get('settings');
    return {
      showPageBadge: stored?.settings?.showPageBadge !== false,
      blockGimmicks: stored?.settings?.blockGimmicks !== false
    };
  } catch {
    return { showPageBadge: true, blockGimmicks: true };
  }
}

async function applyCalmModeAndTrack(): Promise<number> {
  const { blockGimmicks } = await readPageFlags();
  if (!blockGimmicks) {
    restorePageGimmicks();
    return 0;
  }
  const { newlyHidden, totalHidden } = hidePageGimmicks();
  if (newlyHidden > 0) {
    const platform = platformDetector.getCurrentPlatform();
    chrome.runtime
      .sendMessage({ type: 'RECORD_GIMMICK_BLOCKED', platform, count: newlyHidden })
      .catch(() => {});
  }
  return totalHidden;
}

async function extractProduct(): Promise<Product> {
  platformDetector.detectPlatform();
  return productExtractor.extract();
}

async function harvestSearchIfApplicable(): Promise<number> {
  if (!searchCartExtractor.isSearchPage()) return 0;
  const items = searchCartExtractor.harvestSearchResults();
  if (items.length === 0) return 0;
  await chrome.runtime.sendMessage({
    type: 'SAVE_HARVESTED_SEARCH',
    items
  });
  return items.length;
}

async function syncCartIfApplicable(): Promise<number> {
  if (!searchCartExtractor.isCartPage()) return 0;
  const { platform, items } = searchCartExtractor.extractCartPageItems();
  if (items.length === 0) return 0;
  await chrome.runtime.sendMessage({
    type: 'SYNC_PLATFORM_CART',
    platform,
    items
  });
  return items.length;
}

function isLikelyProductPage(product: Product): boolean {
  if (searchCartExtractor.isSearchPage() || searchCartExtractor.isCartPage()) {
    return false;
  }
  const hasTitle = Boolean(product.title?.trim());
  const hasPrice = typeof product.price?.current === 'number' && product.price.current > 0;
  const hasRealId = Boolean(product.id && product.id !== 'unknown');
  const hasImages = Array.isArray(product.images) && product.images.length > 0;
  return hasTitle && (hasPrice || hasRealId || hasImages);
}

async function analyzeAndUpdateBadge(): Promise<any> {
  const gimmicksHiddenCount = await applyCalmModeAndTrack();
  await Promise.all([
    harvestSearchIfApplicable().catch(() => 0),
    syncCartIfApplicable().catch(() => 0)
  ]);

  if (searchCartExtractor.isSearchPage() || searchCartExtractor.isCartPage()) {
    removeTrustBadge();
    return {
      success: true,
      data: { isProductPage: false, gimmicksHiddenCount }
    };
  }

  const product = await extractProduct();
  if (!isLikelyProductPage(product)) {
    removeTrustBadge();
    return {
      success: true,
      data: { isProductPage: false, gimmicksHiddenCount }
    };
  }

  if (product.pageSignals) {
    product.pageSignals.gimmicksHiddenCount = gimmicksHiddenCount;
  } else if (gimmicksHiddenCount > 0) {
    product.pageSignals = { gimmicksHiddenCount };
  }

  const response = await chrome.runtime.sendMessage({
    type: 'ANALYZE_PRODUCT',
    product
  });
  const sec = response?.data?.security;
  const { showPageBadge } = await readPageFlags();

  if (response?.success && sec && showPageBadge) {
    renderTrustBadge({
      safetyScore: sec.riskScore,
      sellerTrust: sec.sellerTrust,
      warnings: Array.isArray(sec.warnings) ? sec.warnings : [],
      trueDeliveredPrice: sec.trueDeliveredPrice,
      itemPrice: product.price?.current,
      actionTip: sec.actionTip,
      gimmicksHiddenCount
    });
  }
  return response;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      switch (message?.type) {
        case 'CHECK_PLATFORM':
          platformDetector.detectPlatform();
          sendResponse({
            isSupported: platformDetector.isSupported(),
            platform: platformDetector.getCurrentPlatform()
          });
          break;

        case 'EXTRACT_PRODUCT': {
          const product = await extractProduct();
          sendResponse({ success: true, data: product });
          break;
        }

        case 'ANALYZE_CURRENT_PAGE': {
          const response = await analyzeAndUpdateBadge();
          sendResponse(response);
          break;
        }

        case 'HARVEST_SEARCH_RESULTS': {
          const items = searchCartExtractor.harvestSearchResults();
          if (items.length > 0) {
            await chrome.runtime.sendMessage({ type: 'SAVE_HARVESTED_SEARCH', items });
          }
          sendResponse({ success: true, data: { count: items.length, items } });
          break;
        }

        case 'SYNC_REAL_CART': {
          const { platform, items } = searchCartExtractor.extractCartPageItems();
          const result = await chrome.runtime.sendMessage({
            type: 'SYNC_PLATFORM_CART',
            platform,
            items
          });
          sendResponse({ success: true, data: result?.data ?? { syncedCount: items.length } });
          break;
        }

        default:
          sendResponse({ success: false, error: 'Unknown request type' });
      }
    } catch (error) {
      sendResponse({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  })();

  return true;
});

// React immediately when user toggles floating trust pill or Calm-Mode gimmick blocker
chrome.storage?.onChanged?.addListener((changes, area) => {
  if (area === 'local' && changes.settings?.newValue) {
    const s = changes.settings.newValue;
    if (s.blockGimmicks === false) {
      restorePageGimmicks();
    } else if (platformDetector.isSupported()) {
      applyCalmModeAndTrack().catch(() => {});
    }

    if (s.showPageBadge === false) {
      removeTrustBadge();
    } else if (platformDetector.isSupported()) {
      analyzeAndUpdateBadge().catch(() => {});
    }
  }
});

// SPA navigation + late promo-modal watcher on Temu / AliExpress / DHgate
let lastObservedUrl = window.location.href;
let spaDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let gimmickDebounceTimer: ReturnType<typeof setTimeout> | null = null;

function onPotentialUrlChange(): void {
  const current = window.location.href;
  if (current === lastObservedUrl) return;
  lastObservedUrl = current;
  removeTrustBadge();
  if (spaDebounceTimer) clearTimeout(spaDebounceTimer);
  spaDebounceTimer = setTimeout(async () => {
    platformDetector.detectPlatform();
    if (!platformDetector.isSupported()) return;
    try {
      const stored = await chrome.storage.local.get('settings');
      if (stored?.settings?.autoAnalyze === false) return;
      await analyzeAndUpdateBadge();
    } catch {
      // Ignore silent background transition failures
    }
  }, 1200);
}

window.addEventListener('popstate', onPotentialUrlChange);
if (typeof MutationObserver !== 'undefined' && document.body) {
  const observer = new MutationObserver(() => {
    if (window.location.href !== lastObservedUrl) {
      onPotentialUrlChange();
      return;
    }
    if (platformDetector.isSupported()) {
      if (gimmickDebounceTimer) clearTimeout(gimmickDebounceTimer);
      gimmickDebounceTimer = setTimeout(() => {
        applyCalmModeAndTrack().catch(() => {});
      }, 900);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
}

// Run Calm Mode immediately when content script loads on a supported marketplace
if (platformDetector.isSupported() && typeof document !== 'undefined') {
  applyCalmModeAndTrack().catch(() => {});
}
