import { ServiceManager } from './services/serviceManager';
import { isSupportedMarketplaceUrl } from '../common/utils/safeUrl';
import { DEFAULT_SETTINGS, ExtensionSettings } from '../common/types/settings';

export { DEFAULT_SETTINGS, isSupportedMarketplaceUrl };
export type { ExtensionSettings };

// Get the singleton instance (this registers the single runtime.onMessage listener)
const serviceManager = ServiceManager.getInstance();

async function readSettings(): Promise<ExtensionSettings> {
  const stored = await chrome.storage.local.get('settings');
  const nested = stored?.settings;
  if (nested && typeof nested === 'object') {
    return { ...DEFAULT_SETTINGS, ...nested };
  }
  return DEFAULT_SETTINGS;
}

// Initialize extension settings and data
export async function initializeExtension(): Promise<void> {
  try {
    // Set default extension settings
    await chrome.storage.local.set({
      settings: { ...DEFAULT_SETTINGS }
    });

    // Clear any existing analysis cache
    await serviceManager.clearAnalysisCache();

    // Set extension badge
    await chrome.action.setBadgeBackgroundColor({ color: '#4CAF50' });
    await chrome.action.setBadgeText({ text: 'ON' });

  } catch (error) {
    console.error('MarketSage: Initialization error:', error);
    await chrome.action.setBadgeBackgroundColor({ color: '#F44336' });
    await chrome.action.setBadgeText({ text: 'ERR' });
  }
}

// Handle extension updates
export async function handleUpdate(previousVersion: string | undefined): Promise<void> {
  try {
    console.log('MarketSage: Updating from version', previousVersion);

    // Backfill any newly added default settings without clobbering user choices,
    // API key, watchlist, or sourcing cart.
    const mergedSettings = await readSettings();
    await chrome.storage.local.set({ settings: mergedSettings });

    // Clear outdated browsing analysis cache only (preserves user data & key)
    await serviceManager.clearAnalysisCache();

    // Update badge
    await chrome.action.setBadgeBackgroundColor({ color: '#4CAF50' });
    await chrome.action.setBadgeText({ text: 'ON' });

  } catch (error) {
    console.error('MarketSage: Update error:', error);
    await chrome.action.setBadgeBackgroundColor({ color: '#F44336' });
    await chrome.action.setBadgeText({ text: 'ERR' });
  }
}

// Handle tab updates
export async function handleTabUpdate(tabId: number, url: string): Promise<void> {
  if (!isSupportedMarketplaceUrl(url)) {
    return;
  }

  try {
    const settings = await readSettings();
    if (!settings.autoAnalyze) return;

    // Ask the injected content script whether this tab is a supported page
    const platformDetector = await chrome.tabs.sendMessage(tabId, {
      type: 'CHECK_PLATFORM'
    });

    if (platformDetector?.isSupported) {
      // Update per-tab badge to show analysis is in progress
      await chrome.action.setBadgeBackgroundColor({ tabId, color: '#FFC107' });
      await chrome.action.setBadgeText({ tabId, text: '...' });

      // Analyze the page (content script responds with the standard
      // { success, data } envelope; data.security holds the metrics on
      // product pages, while search/cart/home pages omit security)
      const analysis = await chrome.tabs.sendMessage(tabId, {
        type: 'ANALYZE_CURRENT_PAGE'
      });
      const security = analysis?.data?.security;
      if (!security) {
        await chrome.action.setBadgeBackgroundColor({ tabId, color: '#4CAF50' });
        await chrome.action.setBadgeText({ tabId, text: 'ON' });
        return;
      }

      // Update per-tab badge so sibling tabs never overwrite each other's alerts
      if (security.riskScore < 50) {
        await chrome.action.setBadgeBackgroundColor({ tabId, color: '#C92A2A' });
        await chrome.action.setBadgeText({ tabId, text: '!' });
      } else {
        await chrome.action.setBadgeBackgroundColor({ tabId, color: '#2D6A4F' });
        await chrome.action.setBadgeText({ tabId, text: '✓' });
      }

      // Show notification only when both master notifications AND securityAlerts are enabled
      if (
        settings.notificationsEnabled &&
        settings.securityAlerts &&
        Array.isArray(security.warnings) &&
        security.warnings.length > 0 &&
        chrome.notifications?.create
      ) {
        chrome.notifications.create({
          type: 'basic',
          iconUrl: 'icons/icon128.png',
          title: 'MarketSage Security Alert',
          message: String(security.warnings[0]).slice(0, 200),
          priority: 2
        });
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error ?? '');
    // Normal MV3 lifecycle: tab closed, navigated away, or opened before extension install
    if (/Receiving end does not exist|Could not establish connection|No tab with id/i.test(message)) {
      return;
    }
    console.error('MarketSage: Tab update error:', error);
    await chrome.action.setBadgeBackgroundColor({ tabId, color: '#C92A2A' });
    await chrome.action.setBadgeText({ tabId, text: 'ERR' });
  }
}

// Register MV3 lifecycle listeners when running inside the extension runtime.
// Note: chrome.runtime.onMessage is registered once by ServiceManager.getInstance().
if (typeof chrome !== 'undefined') {
  chrome.runtime?.onInstalled?.addListener(async (details) => {
    if (details.reason === 'install') {
      console.log('MarketSage: Extension installed');
      await initializeExtension();
    } else if (details.reason === 'update') {
      console.log('MarketSage: Extension updated');
      await handleUpdate(details.previousVersion);
    }
  });

  chrome.tabs?.onUpdated?.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' && tab.url) {
      handleTabUpdate(tabId, tab.url);
    }
  });
}
