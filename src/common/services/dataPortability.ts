/**
 * Local Data Portability, Safe Restore & Redacted Diagnostics.
 *
 * Security invariants:
 * - Exports NEVER include the user's Gemini API key (`marketsage_ai_settings`).
 * - Imports enforce a strict 5 MB payload cap, strip prototype-pollution keys
 *   (`__proto__`, `constructor`, `prototype`), validate every URL as http(s),
 *   and cap collection sizes to protect `chrome.storage.local` quota.
 * - Diagnostics snapshots contain zero secrets, zero API keys, and zero full URLs.
 */

import { Storage } from '../utils/storage';
import { kvGet, kvSet } from '../utils/localKVStore';
import { normalizeCartItems, SourcingCartItem } from './sourcingCart';
import { isSafeHttpUrl } from '../utils/safeUrl';
import { AI_SETTINGS_KEY } from '../../background/services/protect/scamExplainer';

export const BACKUP_SCHEMA_VERSION = 1;
export const MAX_BACKUP_BYTES = 5 * 1024 * 1024; // 5 MiB
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface MarketSageBackup {
  schemaVersion: number;
  exportedAt: string;
  appVersion: string;
  note: string;
  data: {
    settings?: Record<string, boolean>;
    productCache: Record<string, unknown>;
    priceHistory: Record<string, Array<{ current: number; currency: string; timestamp: string }>>;
    watchlist: Array<Record<string, unknown>>;
    sourcingCart: SourcingCartItem[];
    sellerRatings: Record<string, { total: number; count: number; average: number }>;
    sellerTrustFlags?: Record<string, unknown>;
    sourcingDefaults?: Record<string, unknown>;
  };
}

export interface RestoreSummary {
  productsRestored: number;
  priceHistoriesRestored: number;
  watchlistRestored: number;
  cartItemsRestored: number;
  sellerRatingsRestored: number;
  settingsRestored: boolean;
}

export interface DiagnosticsSnapshot {
  app: 'MarketSage';
  version: string;
  capturedAt: string;
  hasByokGeminiKey: boolean;
  geminiModel: string;
  settings: Record<string, unknown>;
  storage: {
    cachedProducts: number;
    priceHistoryKeys: number;
    watchlistItems: number;
    cartItems: number;
    sellerRatings: number;
    estimatedBytes: number;
    quotaBytes: number;
    usagePercent: number;
  };
}

function getAppVersion(): string {
  try {
    return typeof chrome !== 'undefined' && chrome.runtime?.getManifest
      ? chrome.runtime.getManifest().version || '1.4.0-mobile'
      : '1.4.0-mobile';
  } catch {
    return '1.4.0-mobile';
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Strip prototype-pollution keys recursively from parsed JSON values.
 */
export function stripDangerousKeys<T>(input: T, depth = 0): T {
  if (depth > 12 || input === null || typeof input !== 'object') return input;
  if (Array.isArray(input)) {
    return input.map(item => stripDangerousKeys(item, depth + 1)) as unknown as T;
  }
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    clean[key] = stripDangerousKeys(value, depth + 1);
  }
  return clean as T;
}

/**
 * Create a portable JSON backup of the user's local MarketSage data.
 * Intentionally excludes `marketsage_ai_settings` (Gemini API key).
 */
export async function exportLocalBackup(): Promise<MarketSageBackup> {
  const all = await kvGet(null);
  const priceHistory: MarketSageBackup['data']['priceHistory'] = {};

  for (const [key, value] of Object.entries(all)) {
    if (key.startsWith('price_history_') && Array.isArray(value)) {
      const productId = key.slice('price_history_'.length);
      if (!productId || FORBIDDEN_KEYS.has(productId)) continue;
      priceHistory[productId] = value
        .filter(
          (entry): entry is { current: number; currency: string; timestamp: string } =>
            isPlainRecord(entry) &&
            typeof entry.current === 'number' &&
            Number.isFinite(entry.current)
        )
        .slice(-90)
        .map(entry => ({
          current: entry.current,
          currency: typeof entry.currency === 'string' ? entry.currency.slice(0, 8) : 'USD',
          timestamp:
            typeof entry.timestamp === 'string'
              ? entry.timestamp
              : new Date().toISOString()
        }));
    }
  }

  const settings = isPlainRecord(all.settings)
    ? Object.fromEntries(
        Object.entries(all.settings).filter(([, v]) => typeof v === 'boolean')
      ) as Record<string, boolean>
    : undefined;

  const productCache = isPlainRecord(all.product_cache) ? stripDangerousKeys(all.product_cache) : {};
  const watchlist = Array.isArray(all.scout_watchlist)
    ? all.scout_watchlist.filter(isPlainRecord).map(w => stripDangerousKeys(w))
    : [];
  const sourcingCart = normalizeCartItems(all.unified_cart);
  const sellerRatings = isPlainRecord(all.seller_ratings)
    ? (stripDangerousKeys(all.seller_ratings) as Record<
        string,
        { total: number; count: number; average: number }
      >)
    : {};
  const sellerTrustFlags = isPlainRecord(all.seller_trust_flags)
    ? stripDangerousKeys(all.seller_trust_flags)
    : undefined;
  const sourcingDefaults = isPlainRecord(all.sourcing_defaults)
    ? stripDangerousKeys(all.sourcing_defaults)
    : undefined;

  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    appVersion: getAppVersion(),
    note: 'Your optional Gemini API key is intentionally excluded from backups for your security.',
    data: {
      settings,
      productCache,
      priceHistory,
      watchlist,
      sourcingCart,
      sellerRatings,
      sellerTrustFlags,
      sourcingDefaults
    }
  };
}

/**
 * Validate and restore a MarketSage JSON backup without touching the user's
 * stored Gemini API key.
 */
export async function importLocalBackup(jsonText: string): Promise<RestoreSummary> {
  if (typeof jsonText !== 'string' || jsonText.trim().length === 0) {
    throw new Error('Backup file is empty.');
  }
  if (jsonText.length > MAX_BACKUP_BYTES) {
    throw new Error('Backup file exceeds the 5 MB safety limit.');
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(jsonText);
  } catch {
    throw new Error('Backup file is not valid JSON.');
  }

  const parsed = stripDangerousKeys(parsedRaw);
  if (!isPlainRecord(parsed) || parsed.schemaVersion !== BACKUP_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported backup format (expected schemaVersion ${BACKUP_SCHEMA_VERSION}).`
    );
  }
  if (!isPlainRecord(parsed.data)) {
    throw new Error('Backup file is missing its data section.');
  }

  const data = parsed.data;
  const toWrite: Record<string, unknown> = {};

  // 1. Settings (allowlist boolean keys only)
  const ALLOWED_SETTINGS = new Set([
    'autoAnalyze',
    'notificationsEnabled',
    'priceAlerts',
    'securityAlerts',
    'showPageBadge',
    'blockGimmicks'
  ]);
  let settingsRestored = false;
  if (isPlainRecord(data.settings)) {
    const cleanSettings: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(data.settings)) {
      if (ALLOWED_SETTINGS.has(k) && typeof v === 'boolean') {
        cleanSettings[k] = v;
      }
    }
    if (Object.keys(cleanSettings).length > 0) {
      const current = await kvGet('settings');
      toWrite.settings = {
        ...(isPlainRecord(current.settings) ? current.settings : {}),
        ...cleanSettings
      };
      settingsRestored = true;
    }
  }

  // 2. Product cache (max 100 products, sanitize URLs)
  let productsRestored = 0;
  if (isPlainRecord(data.productCache)) {
    const cleanCache: Record<string, unknown> = {};
    for (const [id, entry] of Object.entries(data.productCache).slice(0, 100)) {
      if (!id || FORBIDDEN_KEYS.has(id) || !isPlainRecord(entry)) continue;
      if (typeof entry.title !== 'string' || !isPlainRecord(entry.price)) continue;
      const sanitizedEntry = { ...entry };
      if (sanitizedEntry.url !== undefined && !isSafeHttpUrl(sanitizedEntry.url)) {
        delete sanitizedEntry.url;
      }
      cleanCache[id.slice(0, 128)] = sanitizedEntry;
      productsRestored += 1;
    }
    toWrite.product_cache = cleanCache;
  }

  // 3. Price history (max 100 products, 90 points each)
  let priceHistoriesRestored = 0;
  if (isPlainRecord(data.priceHistory)) {
    for (const [productId, points] of Object.entries(data.priceHistory).slice(0, 100)) {
      if (!productId || FORBIDDEN_KEYS.has(productId) || !Array.isArray(points)) continue;
      const cleanPoints = points
        .filter(
          (p): p is Record<string, unknown> =>
            isPlainRecord(p) &&
            typeof p.current === 'number' &&
            Number.isFinite(p.current) &&
            p.current >= 0
        )
        .slice(-90)
        .map(p => ({
          current: p.current,
          currency: typeof p.currency === 'string' ? p.currency.slice(0, 8) : 'USD',
          timestamp:
            typeof p.timestamp === 'string' && !Number.isNaN(Date.parse(p.timestamp))
              ? p.timestamp
              : new Date().toISOString()
        }));
      if (cleanPoints.length > 0) {
        toWrite[`price_history_${productId.slice(0, 128)}`] = cleanPoints;
        priceHistoriesRestored += 1;
      }
    }
  }

  // 4. Watchlist (max 200 items, sanitize URLs)
  let watchlistRestored = 0;
  if (Array.isArray(data.watchlist)) {
    const cleanWatchlist = data.watchlist
      .filter(
        (w): w is Record<string, unknown> =>
          isPlainRecord(w) &&
          typeof w.id === 'string' &&
          typeof w.title === 'string' &&
          typeof w.price === 'number' &&
          Number.isFinite(w.price)
      )
      .slice(0, 200)
      .map(w => {
        const copy = { ...w };
        if (copy.url !== undefined && !isSafeHttpUrl(copy.url)) {
          delete copy.url;
        }
        return copy;
      });
    toWrite.scout_watchlist = cleanWatchlist;
    watchlistRestored = cleanWatchlist.length;
  }

  // 5. Sourcing cart
  let cartItemsRestored = 0;
  if (Array.isArray(data.sourcingCart)) {
    const cleanCart = normalizeCartItems(data.sourcingCart);
    toWrite.unified_cart = cleanCart;
    cartItemsRestored = cleanCart.length;
  }

  // 6. Seller ratings (max 500 entries)
  let sellerRatingsRestored = 0;
  if (isPlainRecord(data.sellerRatings)) {
    const cleanRatings: Record<string, { total: number; count: number; average: number }> = {};
    for (const [sellerId, rec] of Object.entries(data.sellerRatings).slice(0, 500)) {
      if (!sellerId || FORBIDDEN_KEYS.has(sellerId) || !isPlainRecord(rec)) continue;
      if (
        typeof rec.total === 'number' &&
        typeof rec.count === 'number' &&
        typeof rec.average === 'number' &&
        rec.count > 0 &&
        rec.average >= 0 &&
        rec.average <= 5
      ) {
        cleanRatings[sellerId.slice(0, 128)] = {
          total: rec.total,
          count: Math.floor(rec.count),
          average: rec.average
        };
        sellerRatingsRestored += 1;
      }
    }
    toWrite.seller_ratings = cleanRatings;
  }

  // 7. Seller trust/blocklist flags (max 500 entries)
  if (isPlainRecord(data.sellerTrustFlags)) {
    const cleanFlags: Record<string, unknown> = {};
    for (const [sellerId, rec] of Object.entries(data.sellerTrustFlags).slice(0, 500)) {
      if (!sellerId || FORBIDDEN_KEYS.has(sellerId) || !isPlainRecord(rec)) continue;
      if (rec.status !== 'trusted' && rec.status !== 'blocked') continue;
      cleanFlags[sellerId.slice(0, 128)] = {
        sellerId: sellerId.slice(0, 128),
        sellerName: typeof rec.sellerName === 'string' ? rec.sellerName.slice(0, 120) : 'Seller',
        platform: typeof rec.platform === 'string' ? rec.platform.slice(0, 40) : 'unknown',
        status: rec.status,
        note: typeof rec.note === 'string' ? rec.note.slice(0, 200) : undefined,
        updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : new Date().toISOString()
      };
    }
    toWrite.seller_trust_flags = cleanFlags;
  }

  // 8. Saved sourcing calculator defaults
  if (isPlainRecord(data.sourcingDefaults)) {
    toWrite.sourcing_defaults = stripDangerousKeys(data.sourcingDefaults);
  }

  // Never allow a backup to overwrite the user's stored API key
  delete toWrite[AI_SETTINGS_KEY];

  if (Object.keys(toWrite).length > 0) {
    await kvSet(toWrite);
  }

  return {
    productsRestored,
    priceHistoriesRestored,
    watchlistRestored,
    cartItemsRestored,
    sellerRatingsRestored,
    settingsRestored
  };
}

/**
 * Build a privacy-safe diagnostic summary (zero keys, zero browsing URLs).
 */
export async function buildRedactedDiagnostics(): Promise<DiagnosticsSnapshot> {
  const [stats, stored] = await Promise.all([
    Storage.getStorageStats(),
    kvGet([AI_SETTINGS_KEY, 'settings'])
  ]);
  const ai = isPlainRecord(stored[AI_SETTINGS_KEY]) ? stored[AI_SETTINGS_KEY] : {};
  const hasKey =
    typeof ai.geminiApiKey === 'string' && ai.geminiApiKey.trim().length > 0;
  const geminiModel =
    typeof ai.geminiModel === 'string' && ai.geminiModel.trim().length > 0
      ? ai.geminiModel.trim()
      : 'gemini-2.0-flash';
  const settings = isPlainRecord(stored.settings) ? stripDangerousKeys(stored.settings) : {};

  return {
    app: 'MarketSage',
    version: getAppVersion(),
    capturedAt: new Date().toISOString(),
    hasByokGeminiKey: hasKey,
    geminiModel,
    settings,
    storage: stats
  };
}
