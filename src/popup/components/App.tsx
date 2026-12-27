import React from 'react';
import styles from '../styles/App.module.css';
import { ErrorBoundary } from './ErrorBoundary';
import { ProtectSection } from './protect/ProtectSection';
import { InsightSection } from './insight/InsightSection';
import { ScoutSection } from './scout/ScoutSection';
import { ActiveSourcingSeed, SourceSection } from './source/SourceSection';
import {
  AI_SETTINGS_KEY,
  ALLOWED_GEMINI_MODELS,
  AllowedGeminiModel,
  DEFAULT_GEMINI_MODEL,
  resolveAllowedGeminiModel
} from '../../background/services/protect/scamExplainer';
import { DEFAULT_SETTINGS, ExtensionSettings } from '../../common/types/settings';
import { Storage } from '../../common/utils/storage';
import { loadSourcingCart } from '../../common/services/sourcingCart';
import {
  buildRedactedDiagnostics,
  exportLocalBackup,
  importLocalBackup
} from '../../common/services/dataPortability';
import { triggerTextDownload } from '../../common/utils/safeUrl';

type ActiveTab = 'protect' | 'insight' | 'scout' | 'source';

const TABS: Array<{ id: ActiveTab; label: string; icon: string }> = [
  { id: 'protect', label: 'Protect', icon: '🛡️' },
  { id: 'insight', label: 'Insight', icon: '💡' },
  { id: 'scout', label: 'Scout', icon: '🔍' },
  { id: 'source', label: 'Source', icon: '📦' }
];

/**
 * The MarketSage popup: four local-first workspaces over Temu, AliExpress,
 * and DHgate — Protect (scam signals + signal breakdown), Insight (recorded
 * price analytics + sparkline), Scout (local discovery + watchlist), and
 * Source (reseller landed-cost profit calculator + unified cross-store cart).
 */
const App: React.FC = () => {
  const [activeTab, setActiveTab] = React.useState<ActiveTab>('protect');
  const [showSettings, setShowSettings] = React.useState(false);
  const [cartCount, setCartCount] = React.useState(0);
  const [seedProduct, setSeedProduct] = React.useState<ActiveSourcingSeed | null>(null);
  const tabRefs = React.useRef<Array<HTMLButtonElement | null>>([]);

  const version = React.useMemo(() => {
    try {
      return chrome.runtime.getManifest().version;
    } catch {
      return '';
    }
  }, []);

  React.useEffect(() => {
    loadSourcingCart()
      .then(items => setCartCount(items.length))
      .catch(() => setCartCount(0));
  }, []);

  const handleSendToCalculator = React.useCallback(
    (seed: Omit<ActiveSourcingSeed, 'nonce'>) => {
      setSeedProduct({ ...seed, nonce: Date.now() });
      setShowSettings(false);
      setActiveTab('source');
    },
    []
  );

  const handleTabKeyDown = (e: React.KeyboardEvent, index: number) => {
    let nextIndex: number | null = null;
    if (e.key === 'ArrowRight') nextIndex = (index + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') nextIndex = (index - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') nextIndex = 0;
    else if (e.key === 'End') nextIndex = TABS.length - 1;

    if (nextIndex !== null) {
      e.preventDefault();
      setActiveTab(TABS[nextIndex].id);
      tabRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <ErrorBoundary>
      <div className={styles.container}>
        <header className={styles.header}>
          <div className={styles.headerRow}>
            <div className={styles.brandMark} aria-hidden="true">M</div>
            <h1 className={styles.logoTitle}>MarketSage</h1>
            {version && <span className={styles.versionBadge}>v{version}</span>}
            <button
              type="button"
              className={styles.workspaceButton}
              onClick={() => chrome.runtime.sendMessage({ type: 'OPEN_WORKSPACE' })}
              title="Open full-tab Unified Search & Cart Workspace"
            >
              Unified View ↗
            </button>
            <button
              type="button"
              className={`${styles.settingsButton} ${showSettings ? styles.settingsButtonActive : ''}`}
              onClick={() => setShowSettings(prev => !prev)}
              aria-label="Settings"
              aria-expanded={showSettings}
              title="Settings, backup & AI key"
            >
              ⚙️
            </button>
          </div>
          <nav className={styles.nav} role="tablist" aria-label="MarketSage sections">
            {TABS.map((tab, index) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={el => {
                    tabRefs.current[index] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`tab-${tab.id}`}
                  aria-selected={selected}
                  aria-controls={`panel-${tab.id}`}
                  tabIndex={selected ? 0 : -1}
                  className={`${styles.tab} ${selected ? styles.tabActive : ''}`}
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={e => handleTabKeyDown(e, index)}
                >
                  <span aria-hidden="true">{tab.icon}</span>{' '}
                  <span>{tab.label}</span>
                  {tab.id === 'source' && cartCount > 0 && (
                    <span className={styles.tabBadge} aria-label={`${cartCount} items in cart`}>
                      {cartCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </header>

        {showSettings && (
          <SettingsDrawer
            onClose={() => setShowSettings(false)}
            onDataChanged={() => {
              loadSourcingCart()
                .then(items => setCartCount(items.length))
                .catch(() => setCartCount(0));
            }}
          />
        )}

        <main className={styles.content}>
          <ProtectSection
            isActive={activeTab === 'protect'}
            onSendToCalculator={handleSendToCalculator}
            onCartCountChange={setCartCount}
          />
          <InsightSection
            isActive={activeTab === 'insight'}
            onSendToCalculator={handleSendToCalculator}
          />
          <ScoutSection
            isActive={activeTab === 'scout'}
            onCartCountChange={setCartCount}
          />
          <SourceSection
            isActive={activeTab === 'source'}
            seedProduct={seedProduct}
            onCartCountChange={setCartCount}
          />
        </main>

        <footer className={styles.footer}>
          <span>Local-only · No tracking · Temu · AliExpress · DHgate</span>
        </footer>
      </div>
    </ErrorBoundary>
  );
};

interface StorageStatsState {
  cachedProducts: number;
  watchlistItems: number;
  cartItems: number;
  estimatedBytes: number;
  usagePercent: number;
}

/**
 * Unified Settings panel:
 * 1. Bring-your-own-key Gemini API settings & model selector
 * 2. Alert & auto-analyze toggles (honored by background service worker)
 * 3. Local storage meter, JSON backup/restore (never exports API key),
 *    redacted diagnostics copy, and safe cache clearing.
 */
const SettingsDrawer: React.FC<{
  onClose: () => void;
  onDataChanged: () => void;
}> = ({ onClose, onDataChanged }) => {
  const [keyInput, setKeyInput] = React.useState('');
  const [hasKey, setHasKey] = React.useState(false);
  const [model, setModel] = React.useState<AllowedGeminiModel>(DEFAULT_GEMINI_MODEL);
  const [prefs, setPrefs] = React.useState<ExtensionSettings>({ ...DEFAULT_SETTINGS });
  const [sellerFlags, setSellerFlags] = React.useState<
    Array<{ sellerId: string; sellerName: string; platform: string; status: 'trusted' | 'blocked' }>
  >([]);
  const [stats, setStats] = React.useState<StorageStatsState | null>(null);
  const [status, setStatus] = React.useState<string | null>(null);
  const [statusError, setStatusError] = React.useState<string | null>(null);
  const [confirmClearCache, setConfirmClearCache] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const loadAll = React.useCallback(async () => {
    try {
      const [stored, storageStats, flags] = await Promise.all([
        chrome.storage.local.get([AI_SETTINGS_KEY, 'settings']),
        Storage.getStorageStats(),
        Storage.getSellerFlags()
      ]);
      const ai = stored[AI_SETTINGS_KEY];
      setHasKey(typeof ai?.geminiApiKey === 'string' && ai.geminiApiKey.trim().length > 0);
      setModel(resolveAllowedGeminiModel(ai?.geminiModel));
      if (stored.settings && typeof stored.settings === 'object') {
        setPrefs({ ...DEFAULT_SETTINGS, ...stored.settings });
      }
      setSellerFlags(Object.values(flags));
      setStats(storageStats);
    } catch {
      // Keep safe defaults
    }
  }, []);

  React.useEffect(() => {
    loadAll();
  }, [loadAll]);

  const setNotice = (msg: string | null, err: string | null = null) => {
    setStatus(msg);
    setStatusError(err);
  };

  const saveKey = async () => {
    const trimmed = keyInput.trim();
    if (!trimmed) return;
    if (!/^[\x21-\x7E]+$/.test(trimmed)) {
      setNotice(
        null,
        'API key contains invalid whitespace or non-ASCII characters. Paste the raw Gemini key without spaces.'
      );
      return;
    }
    await chrome.storage.local.set({
      [AI_SETTINGS_KEY]: { geminiApiKey: trimmed, geminiModel: model }
    });
    setKeyInput('');
    setHasKey(true);
    setNotice('Saved. Explanations will be written with your Gemini key.');
    loadAll();
  };

  const handleModelChange = async (nextModel: AllowedGeminiModel) => {
    setModel(nextModel);
    const stored = await chrome.storage.local.get(AI_SETTINGS_KEY);
    const existingKey = stored[AI_SETTINGS_KEY]?.geminiApiKey || '';
    await chrome.storage.local.set({
      [AI_SETTINGS_KEY]: { geminiApiKey: existingKey, geminiModel: nextModel }
    });
    setNotice(`Model updated to ${nextModel}.`);
  };

  const removeKey = async () => {
    await chrome.storage.local.set({
      [AI_SETTINGS_KEY]: { geminiApiKey: '', geminiModel: model }
    });
    setHasKey(false);
    setNotice('Key removed. Explanations will use the built-in writer.');
    loadAll();
  };

  const togglePref = async (key: keyof ExtensionSettings) => {
    const next = { ...prefs, [key]: !prefs[key] };
    setPrefs(next);
    await chrome.storage.local.set({ settings: next });
    setNotice('Preferences updated.');
  };

  const handleExportBackup = async () => {
    try {
      const backup = await exportLocalBackup();
      const stamp = new Date().toISOString().slice(0, 10);
      triggerTextDownload(
        `marketsage-backup-${stamp}.json`,
        JSON.stringify(backup, null, 2),
        'application/json;charset=utf-8'
      );
      setNotice('Backup downloaded (your Gemini API key was excluded for safety).');
    } catch (err) {
      setNotice(null, err instanceof Error ? err.message : 'Export failed.');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const summary = await importLocalBackup(text);
      setNotice(
        `Restored ${summary.productsRestored} products, ${summary.watchlistRestored} watchlist, and ${summary.cartItemsRestored} cart items.`
      );
      onDataChanged();
      loadAll();
    } catch (err) {
      setNotice(null, err instanceof Error ? err.message : 'Import failed.');
    }
  };

  const handleCopyDiagnostics = async () => {
    try {
      const diag = await buildRedactedDiagnostics();
      await navigator.clipboard.writeText(JSON.stringify(diag, null, 2));
      setNotice('Redacted diagnostics copied (no keys or browsing URLs included).');
    } catch {
      setNotice(null, 'Could not access clipboard in this context.');
    }
  };

  const handleClearCache = async () => {
    await Storage.clearAnalysisCacheOnly();
    setConfirmClearCache(false);
    setNotice('Browsing cache cleared. Your API key, watchlist, and cart were kept.');
    loadAll();
  };

  return (
    <section className={styles.settingsPanel} aria-label="Settings">
      <div className={styles.sectionHeaderRow}>
        <h3>Settings</h3>
        <button
          type="button"
          className={styles.ghostButton}
          onClick={onClose}
          aria-label="Close settings"
        >
          Done
        </button>
      </div>

      <div className={styles.settingsBlock}>
        <h4>AI explanations (optional · BYOK)</h4>
        <p className={styles.settingsText}>
          Add your own Google Gemini API key for AI-written risk explanations. Without
          one, the built-in plain-language explainer runs offline. Your key stays in this
          browser and is sent only to Google when you press explain.
        </p>
        {hasKey && (
          <p className={styles.keyStatusOk}>✓ A Gemini key is currently saved locally.</p>
        )}
        <input
          type="password"
          className={styles.keyInput}
          placeholder="Paste your Gemini API key"
          value={keyInput}
          onChange={e => setKeyInput(e.target.value)}
          aria-label="Gemini API key"
          autoComplete="off"
        />
        <label className={styles.fieldLabel}>
          Gemini model
          <select
            className={styles.fieldSelect}
            value={model}
            onChange={e => handleModelChange(e.target.value as AllowedGeminiModel)}
            aria-label="Gemini model"
          >
            {ALLOWED_GEMINI_MODELS.map(m => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <div className={styles.settingsActions}>
          <button
            type="button"
            className={styles.primaryButton}
            onClick={saveKey}
            disabled={!keyInput.trim()}
          >
            Save key
          </button>
          {hasKey && (
            <button type="button" className={styles.secondaryButton} onClick={removeKey}>
              Remove key
            </button>
          )}
        </div>
      </div>

      <div className={styles.settingsBlock}>
        <h4>Alerts &amp; scanning</h4>
        <label className={styles.toggleRow}>
          <input
            type="checkbox"
            checked={prefs.autoAnalyze}
            onChange={() => togglePref('autoAnalyze')}
          />
          <span>Auto-scan Temu, AliExpress &amp; DHgate pages</span>
        </label>
        <label className={styles.toggleRow}>
          <input
            type="checkbox"
            checked={prefs.blockGimmicks}
            onChange={() => togglePref('blockGimmicks')}
          />
          <span>Calm Mode: hide spin wheels, cash popups &amp; timers</span>
        </label>
        <label className={styles.toggleRow}>
          <input
            type="checkbox"
            checked={prefs.showPageBadge}
            onChange={() => togglePref('showPageBadge')}
          />
          <span>Show floating trust pill on store pages</span>
        </label>
        <label className={styles.toggleRow}>
          <input
            type="checkbox"
            checked={prefs.notificationsEnabled}
            onChange={() => togglePref('notificationsEnabled')}
          />
          <span>Enable desktop notifications</span>
        </label>
        <label className={styles.toggleRow}>
          <input
            type="checkbox"
            checked={prefs.securityAlerts}
            disabled={!prefs.notificationsEnabled}
            onChange={() => togglePref('securityAlerts')}
          />
          <span>Notify on listing security warnings</span>
        </label>
      </div>

      {sellerFlags.length > 0 && (
        <div className={styles.settingsBlock}>
          <h4>Saved sellers ({sellerFlags.length})</h4>
          <div className={styles.matchList}>
            {sellerFlags.slice(0, 8).map(flag => (
              <div key={flag.sellerId} className={styles.matchRow}>
                <span>
                  <span
                    className={`${styles.safetyPill} ${
                      flag.status === 'trusted' ? styles.safetyPillOk : styles.safetyPillWarn
                    }`}
                  >
                    {flag.status}
                  </span>{' '}
                  {flag.sellerName}
                </span>
                <button
                  type="button"
                  className={styles.ghostButton}
                  onClick={async () => {
                    await Storage.removeSellerFlag(flag.sellerId);
                    setNotice(`Removed "${flag.sellerName}" from saved sellers.`);
                    loadAll();
                  }}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className={styles.settingsBlock}>
        <h4>Local data &amp; backup</h4>
        {stats && (
          <p className={styles.settingsText}>
            {stats.cachedProducts} viewed products · {stats.watchlistItems} watched ·{' '}
            {stats.cartItems} in cart ·{' '}
            {(stats.estimatedBytes / 1024).toFixed(1)} KB used ({stats.usagePercent}%)
          </p>
        )}
        <div className={styles.settingsActions}>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={handleExportBackup}
          >
            Export Backup
          </button>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => fileInputRef.current?.click()}
          >
            Restore Backup
          </button>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={handleCopyDiagnostics}
          >
            Copy Diagnostics
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className={styles.hiddenInput}
            onChange={handleImportFile}
            aria-label="Import MarketSage backup file"
          />
        </div>
        <div className={styles.cacheResetRow}>
          {!confirmClearCache ? (
            <button
              type="button"
              className={styles.ghostDangerButton}
              onClick={() => setConfirmClearCache(true)}
            >
              Clear browsing cache (keeps key, watchlist &amp; cart)
            </button>
          ) : (
            <div className={styles.settingsActions}>
              <button
                type="button"
                className={styles.dangerButton}
                onClick={handleClearCache}
              >
                Confirm Clear Cache
              </button>
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => setConfirmClearCache(false)}
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {status && (
        <p className={styles.statusNotice} role="status" aria-live="polite">
          {status}
        </p>
      )}
      {statusError && (
        <p className={styles.errorText} role="alert">
          {statusError}
        </p>
      )}
    </section>
  );
};

export default App;
