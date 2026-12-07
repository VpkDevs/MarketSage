/**
 * Content script entry point (injected into Temu / AliExpress / DHgate
 * pages per the manifest's content_scripts).
 *
 * Owns DOM extraction, SPA URL-change watching, and the optional Shadow-DOM
 * floating trust pill. Analysis runs inside the background service worker.
 */
import { PlatformDetector } from './services/platformDetector';
import { ProductExtractor } from './services/productExtractor';
import { removeTrustBadge, renderTrustBadge } from './ui/trustBadge';
import { Product } from '../common/types';

const platformDetector = new PlatformDetector();
const productExtractor = new ProductExtractor();

async function shouldShowPageBadge(): Promise<boolean> {
  try {
    const stored = await chrome.storage.local.get('settings');
    const flag = stored?.settings?.showPageBadge;
    return flag !== false;
  } catch {
    return true;
  }
}

async function extractProduct(): Promise<Product> {
  platformDetector.detectPlatform();
  return productExtractor.extract();
}

async function analyzeAndUpdateBadge(): Promise<any> {
  const product = await extractProduct();
  const response = await chrome.runtime.sendMessage({
    type: 'ANALYZE_PRODUCT',
    product
  });
  const sec = response?.data?.security;
  const looksLikeProduct = Boolean(product.title?.trim() || (product.price?.current ?? 0) > 0);
  if (response?.success && sec && looksLikeProduct && (await shouldShowPageBadge())) {
    renderTrustBadge({
      safetyScore: sec.riskScore,
      sellerTrust: sec.sellerTrust,
      warnings: Array.isArray(sec.warnings) ? sec.warnings : [],
      trueDeliveredPrice: sec.trueDeliveredPrice,
      itemPrice: product.price?.current,
      actionTip: sec.actionTip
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

// React immediately when user toggles "Show floating trust pill" in Settings
chrome.storage?.onChanged?.addListener((changes, area) => {
  if (area === 'local' && changes.settings?.newValue) {
    if (changes.settings.newValue.showPageBadge === false) {
      removeTrustBadge();
    } else if (platformDetector.isSupported()) {
      analyzeAndUpdateBadge().catch(() => {});
    }
  }
});

// SPA navigation watcher for modern Temu / AliExpress / DHgate client-side transitions
let lastObservedUrl = window.location.href;
let spaDebounceTimer: ReturnType<typeof setTimeout> | null = null;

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
    }
  });
  observer.observe(document.body, { childList: true, subtree: false });
}
