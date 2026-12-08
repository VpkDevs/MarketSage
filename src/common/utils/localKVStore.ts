/**
 * Universal key-value storage backend for MarketSage.
 *
 * Uses `chrome.storage.local` when running inside the browser extension (or
 * Jest extension mocks), and falls back cleanly to `window.localStorage`
 * (or an in-memory map if localStorage is unavailable) when running as a
 * standalone Mobile Web App / PWA on Android or iOS.
 */

const MOBILE_STORAGE_PREFIX = 'marketsage_v1:';
const memoryFallback = new Map<string, unknown>();

export function hasExtensionStorage(): boolean {
  return (
    typeof chrome !== 'undefined' &&
    Boolean(chrome.storage && chrome.storage.local && typeof chrome.storage.local.get === 'function')
  );
}

export function hasExtensionRuntime(): boolean {
  return (
    typeof chrome !== 'undefined' &&
    Boolean(chrome.runtime && typeof chrome.runtime.sendMessage === 'function')
  );
}

function getWebStorage(): globalThis.Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Private browsing or sandboxed contexts may block localStorage access.
  }
  return null;
}

function cloneValue<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return value;
  }
}

export async function kvGet(
  keys?: string | string[] | null
): Promise<Record<string, any>> {
  if (hasExtensionStorage()) {
    return chrome.storage.local.get(keys ?? null) as Promise<Record<string, any>>;
  }

  const web = getWebStorage();
  const out: Record<string, any> = {};

  if (keys === null || keys === undefined) {
    if (web) {
      for (let i = 0; i < web.length; i++) {
        const rawKey = web.key(i);
        if (!rawKey || !rawKey.startsWith(MOBILE_STORAGE_PREFIX)) continue;
        const shortKey = rawKey.slice(MOBILE_STORAGE_PREFIX.length);
        try {
          const parsed = web.getItem(rawKey);
          if (parsed !== null) {
            out[shortKey] = JSON.parse(parsed);
          }
        } catch {
          // Skip corrupted JSON entry gracefully
        }
      }
    } else {
      for (const [k, v] of memoryFallback.entries()) {
        out[k] = cloneValue(v);
      }
    }
    return out;
  }

  const requested = Array.isArray(keys) ? keys : [keys];
  for (const key of requested) {
    if (web) {
      const raw = web.getItem(`${MOBILE_STORAGE_PREFIX}${key}`);
      if (raw !== null) {
        try {
          out[key] = JSON.parse(raw);
        } catch {
          // Ignore malformed value
        }
      }
    } else if (memoryFallback.has(key)) {
      out[key] = cloneValue(memoryFallback.get(key));
    }
  }
  return out;
}

export async function kvSet(items: Record<string, unknown>): Promise<void> {
  if (hasExtensionStorage()) {
    await chrome.storage.local.set(items);
    return;
  }

  const web = getWebStorage();
  for (const [key, value] of Object.entries(items)) {
    if (value === undefined) continue;
    if (web) {
      web.setItem(`${MOBILE_STORAGE_PREFIX}${key}`, JSON.stringify(value));
    } else {
      memoryFallback.set(key, cloneValue(value));
    }
  }
}

export async function kvRemove(keys: string | string[]): Promise<void> {
  if (hasExtensionStorage()) {
    await chrome.storage.local.remove(keys);
    return;
  }

  const web = getWebStorage();
  const list = Array.isArray(keys) ? keys : [keys];
  for (const key of list) {
    if (web) {
      web.removeItem(`${MOBILE_STORAGE_PREFIX}${key}`);
    } else {
      memoryFallback.delete(key);
    }
  }
}

export async function kvClear(): Promise<void> {
  if (hasExtensionStorage()) {
    await chrome.storage.local.clear();
    return;
  }

  const web = getWebStorage();
  if (web) {
    const toRemove: string[] = [];
    for (let i = 0; i < web.length; i++) {
      const rawKey = web.key(i);
      if (rawKey && rawKey.startsWith(MOBILE_STORAGE_PREFIX)) {
        toRemove.push(rawKey);
      }
    }
    for (const key of toRemove) {
      web.removeItem(key);
    }
  } else {
    memoryFallback.clear();
  }
}
