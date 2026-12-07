import { Product, Price } from '../types';
import { UserScamDetectionPreferences, CheckoutSession } from '../types';

export class Storage {
  private static readonly PRICE_HISTORY_KEY = 'price_history';
  private static readonly PRODUCT_CACHE_KEY = 'product_cache';
  private static readonly SELLER_RATINGS_KEY = 'seller_ratings';
  private static readonly USER_SCAM_PREFS_KEY = 'user_scam_preferences';
  private static readonly UNIFIED_CART_KEY = 'unified_cart';
  private static readonly CHECKOUT_SESSION_KEY = 'checkout_session';
  private static readonly CATEGORIES_KEY = 'categories';
  private static readonly CURRENT_USER_KEY = 'current_user';

  private static readonly MAX_PRICE_HISTORY_PER_PRODUCT = 90;
  private static readonly MAX_CACHED_PRODUCTS = 100;
  private static readonly STORAGE_QUOTA_BYTES = 10 * 1024 * 1024; // 10 MiB chrome.storage.local quota

  // Price History Methods
  static async savePriceHistory(productId: string, price: Price): Promise<void> {
    const history = await this.getPriceHistory(productId);
    history.push({
      ...price,
      timestamp: new Date().toISOString()
    });
    const trimmed =
      history.length > this.MAX_PRICE_HISTORY_PER_PRODUCT
        ? history.slice(-this.MAX_PRICE_HISTORY_PER_PRODUCT)
        : history;

    await chrome.storage.local.set({
      [`${this.PRICE_HISTORY_KEY}_${productId}`]: trimmed
    });
  }

  static async getPriceHistory(productId: string): Promise<(Price & { timestamp: string })[]> {
    const result = await chrome.storage.local.get(`${this.PRICE_HISTORY_KEY}_${productId}`);
    const raw = result[`${this.PRICE_HISTORY_KEY}_${productId}`];
    return Array.isArray(raw) ? raw : [];
  }

  // Product Cache Methods
  static async cacheProduct(product: Product): Promise<void> {
    const cache = await this.getProductCache();
    cache[product.id] = {
      ...product,
      timestamp: new Date().toISOString()
    };

    // Remove old entries if cache gets too large (keep last 100 products)
    // and garbage-collect their orphaned price_history_* keys to prevent quota bloat.
    const entries = Object.entries(cache);
    if (entries.length > this.MAX_CACHED_PRODUCTS) {
      const sortedEntries = entries.sort((a, b) =>
        new Date(b[1].timestamp).getTime() - new Date(a[1].timestamp).getTime()
      );
      const kept = sortedEntries.slice(0, this.MAX_CACHED_PRODUCTS);
      const evicted = sortedEntries.slice(this.MAX_CACHED_PRODUCTS);
      const newCache = Object.fromEntries(kept);
      await chrome.storage.local.set({ [this.PRODUCT_CACHE_KEY]: newCache });

      if (evicted.length > 0) {
        const orphanKeys = evicted.map(([id]) => `${this.PRICE_HISTORY_KEY}_${id}`);
        await chrome.storage.local.remove(orphanKeys);
      }
    } else {
      await chrome.storage.local.set({ [this.PRODUCT_CACHE_KEY]: cache });
    }
  }

  static async getProductCache(): Promise<Record<string, Product & { timestamp: string }>> {
    const result = await chrome.storage.local.get(this.PRODUCT_CACHE_KEY);
    const raw = result[this.PRODUCT_CACHE_KEY];
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  }

  static async getCachedProduct(productId: string): Promise<(Product & { timestamp: string }) | null> {
    const cache = await this.getProductCache();
    return cache[productId] || null;
  }

  // Seller Ratings Methods
  static async saveSellerRating(sellerId: string, rating: number): Promise<void> {
    const ratings = await this.getSellerRatings();
    if (!ratings[sellerId]) {
      ratings[sellerId] = {
        total: rating,
        count: 1,
        average: rating
      };
    } else {
      ratings[sellerId].total += rating;
      ratings[sellerId].count += 1;
      ratings[sellerId].average = ratings[sellerId].total / ratings[sellerId].count;
    }

    await chrome.storage.local.set({ [this.SELLER_RATINGS_KEY]: ratings });
  }

  static async getSellerRatings(): Promise<Record<string, {
    total: number;
    count: number;
    average: number;
  }>> {
    const result = await chrome.storage.local.get(this.SELLER_RATINGS_KEY);
    return result[this.SELLER_RATINGS_KEY] || {};
  }

  static async getSellerRating(sellerId: string): Promise<number | null> {
    const ratings = await this.getSellerRatings();
    return ratings[sellerId]?.average || null;
  }

  // Seller Watch / Trusted & Blocked List (persisted safely across cache clears)
  private static readonly SELLER_FLAGS_KEY = 'seller_trust_flags';
  private static readonly SOURCING_DEFAULTS_KEY = 'sourcing_defaults';

  static async getSellerFlags(): Promise<Record<string, {
    sellerId: string;
    sellerName: string;
    platform: string;
    status: 'trusted' | 'blocked';
    note?: string;
    updatedAt: string;
  }>> {
    const result = await chrome.storage.local.get(this.SELLER_FLAGS_KEY);
    const raw = result[this.SELLER_FLAGS_KEY];
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  }

  static async getSellerFlag(sellerId: string): Promise<{
    sellerId: string;
    sellerName: string;
    platform: string;
    status: 'trusted' | 'blocked';
    note?: string;
    updatedAt: string;
  } | null> {
    if (!sellerId || sellerId === 'unknown') return null;
    const flags = await this.getSellerFlags();
    return flags[sellerId] ?? null;
  }

  static async setSellerFlag(record: {
    sellerId: string;
    sellerName: string;
    platform: string;
    status: 'trusted' | 'blocked';
    note?: string;
  }): Promise<void> {
    const id = record.sellerId.trim().slice(0, 128);
    if (!id || id === 'unknown') return;
    const flags = await this.getSellerFlags();
    flags[id] = {
      sellerId: id,
      sellerName: (record.sellerName || 'Seller').trim().slice(0, 120),
      platform: (record.platform || 'unknown').trim().toLowerCase().slice(0, 40),
      status: record.status === 'blocked' ? 'blocked' : 'trusted',
      note: record.note ? record.note.trim().slice(0, 200) : undefined,
      updatedAt: new Date().toISOString()
    };
    // Cap at 500 flagged sellers (newest kept)
    const entries = Object.entries(flags);
    if (entries.length > 500) {
      entries.sort((a, b) => Date.parse(b[1].updatedAt) - Date.parse(a[1].updatedAt));
      await chrome.storage.local.set({ [this.SELLER_FLAGS_KEY]: Object.fromEntries(entries.slice(0, 500)) });
      return;
    }
    await chrome.storage.local.set({ [this.SELLER_FLAGS_KEY]: flags });
  }

  static async removeSellerFlag(sellerId: string): Promise<void> {
    const flags = await this.getSellerFlags();
    if (sellerId in flags) {
      delete flags[sellerId];
      await chrome.storage.local.set({ [this.SELLER_FLAGS_KEY]: flags });
    }
  }

  static async getSourcingDefaults(): Promise<Record<string, unknown> | null> {
    const result = await chrome.storage.local.get(this.SOURCING_DEFAULTS_KEY);
    const raw = result[this.SOURCING_DEFAULTS_KEY];
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
  }

  static async saveSourcingDefaults(defaults: Record<string, unknown>): Promise<void> {
    await chrome.storage.local.set({ [this.SOURCING_DEFAULTS_KEY]: defaults });
  }

  // Collated Multi-Platform Search Catalog & Gimmick Shield Counter
  private static readonly SEARCH_CATALOG_KEY = 'search_collation_catalog';
  private static readonly GIMMICK_STATS_KEY = 'gimmick_shield_stats';
  private static readonly MAX_SEARCH_CATALOG_ITEMS = 300;

  static async getSearchCatalog(): Promise<any[]> {
    const result = await chrome.storage.local.get(this.SEARCH_CATALOG_KEY);
    const raw = result[this.SEARCH_CATALOG_KEY];
    return Array.isArray(raw) ? raw : [];
  }

  static async mergeSearchCatalogItems(items: any[]): Promise<any[]> {
    if (!Array.isArray(items) || items.length === 0) {
      return this.getSearchCatalog();
    }
    const existing = await this.getSearchCatalog();
    const byKey = new Map<string, any>();

    for (const item of existing) {
      if (item?.id && item?.platform) {
        byKey.set(`${item.platform}:${item.id}`, item);
      }
    }
    for (const item of items) {
      if (item?.id && item?.platform) {
        byKey.set(`${item.platform}:${item.id}`, item);
      }
    }

    const merged = Array.from(byKey.values())
      .sort((a, b) => Date.parse(b.harvestedAt || '') - Date.parse(a.harvestedAt || ''))
      .slice(0, this.MAX_SEARCH_CATALOG_ITEMS);

    await chrome.storage.local.set({ [this.SEARCH_CATALOG_KEY]: merged });
    return merged;
  }

  static async clearSearchCatalog(): Promise<void> {
    await chrome.storage.local.remove(this.SEARCH_CATALOG_KEY);
  }

  static async getGimmickStats(): Promise<{ totalBlocked: number; byPlatform: Record<string, number> }> {
    const result = await chrome.storage.local.get(this.GIMMICK_STATS_KEY);
    const raw = result[this.GIMMICK_STATS_KEY];
    if (raw && typeof raw === 'object' && typeof raw.totalBlocked === 'number') {
      return {
        totalBlocked: raw.totalBlocked,
        byPlatform: raw.byPlatform && typeof raw.byPlatform === 'object' ? raw.byPlatform : {}
      };
    }
    return { totalBlocked: 0, byPlatform: {} };
  }

  static async incrementGimmickStats(platform: string, count: number): Promise<{ totalBlocked: number; byPlatform: Record<string, number> }> {
    const safeCount = Math.max(0, Math.floor(count));
    const current = await this.getGimmickStats();
    if (safeCount === 0) return current;
    const key = (platform || 'unknown').toLowerCase();
    const next = {
      totalBlocked: current.totalBlocked + safeCount,
      byPlatform: {
        ...current.byPlatform,
        [key]: (current.byPlatform[key] || 0) + safeCount
      }
    };
    await chrome.storage.local.set({ [this.GIMMICK_STATS_KEY]: next });
    return next;
  }

  // User Scam Detection Preferences Methods
  static async getUserScamPreferences(userId: string): Promise<UserScamDetectionPreferences | null> {
    const result = await chrome.storage.local.get(`${this.USER_SCAM_PREFS_KEY}_${userId}`);
    return result[`${this.USER_SCAM_PREFS_KEY}_${userId}`] || null;
  }

  static async setUserScamPreferences(userId: string, preferences: UserScamDetectionPreferences): Promise<void> {
    await chrome.storage.local.set({
      [`${this.USER_SCAM_PREFS_KEY}_${userId}`]: preferences
    });
  }

  // Scout Watchlist Methods
  // Snapshots of Scout results the user chose to watch (title, price and
  // platform at the moment they were added), stored as plain objects —
  // the same pattern as the unified cart below.
  private static readonly SCOUT_WATCHLIST_KEY = 'scout_watchlist';

  static async getScoutWatchlist(): Promise<any[]> {
    const result = await chrome.storage.local.get(this.SCOUT_WATCHLIST_KEY);
    return result[this.SCOUT_WATCHLIST_KEY] || [];
  }

  static async saveScoutWatchlist(items: any[]): Promise<void> {
    await chrome.storage.local.set({
      [this.SCOUT_WATCHLIST_KEY]: items
    });
  }

  // Unified Cart Methods
  static async saveUnifiedCart(cartItems: any[]): Promise<void> {
    await chrome.storage.local.set({
      [this.UNIFIED_CART_KEY]: cartItems
    });
  }

  static async getUnifiedCart(): Promise<any[]> {
    const result = await chrome.storage.local.get(this.UNIFIED_CART_KEY);
    return result[this.UNIFIED_CART_KEY] || [];
  }

  // Checkout Session Methods
  static async saveCheckoutSession(session: CheckoutSession): Promise<void> {
    await chrome.storage.local.set({
      [`${this.CHECKOUT_SESSION_KEY}_${session.sessionId}`]: session
    });
  }

  static async getCheckoutSession(sessionId: string): Promise<CheckoutSession | null> {
    const result = await chrome.storage.local.get(`${this.CHECKOUT_SESSION_KEY}_${sessionId}`);
    return result[`${this.CHECKOUT_SESSION_KEY}_${sessionId}`] || null;
  }

  // Category Methods
  static async getCategories(): Promise<any[]> {
    const result = await chrome.storage.local.get(this.CATEGORIES_KEY);
    return result[this.CATEGORIES_KEY] || [];
  }

  static async getProductsByCategory(categoryId: string): Promise<Product[]> {
    const cache = await this.getProductCache();
    return Object.values(cache)
      .filter(product => product.categoryId === categoryId)
      .map(product => ({
        ...product,
        timestamp: undefined // Remove timestamp from returned products
      }));
  }

  // User Methods
  static async getCurrentUser(): Promise<any | null> {
    const result = await chrome.storage.local.get(this.CURRENT_USER_KEY);
    return result[this.CURRENT_USER_KEY] || null;
  }

  static async setCurrentUser(user: any): Promise<void> {
    await chrome.storage.local.set({
      [this.CURRENT_USER_KEY]: user
    });
  }

  // Auth Persistence Methods (users, sessions, security events, device id)
  // Used by core/auth/EnhancedAuthProvider. Records are stored as plain
  // objects in chrome.storage.local, mirroring the checkout-session style.

  private static readonly AUTH_USERS_KEY = 'auth_users';
  private static readonly AUTH_SESSION_KEY_PREFIX = 'auth_session_';
  private static readonly SECURITY_EVENTS_KEY = 'security_events';
  private static readonly DEVICE_ID_KEY = 'device_id';

  static async getUserByIdentifier(identifier: string): Promise<any | null> {
    const result = await chrome.storage.local.get(this.AUTH_USERS_KEY);
    const users: any[] = result[this.AUTH_USERS_KEY] || [];
    return (
      users.find(
        (u) => u.id === identifier || u.email === identifier || u.username === identifier
      ) || null
    );
  }

  static async createUser(user: any): Promise<void> {
    const result = await chrome.storage.local.get(this.AUTH_USERS_KEY);
    const users: any[] = result[this.AUTH_USERS_KEY] || [];
    const existingIndex = users.findIndex((u) => u.id === user.id);
    if (existingIndex >= 0) {
      users[existingIndex] = user;
    } else {
      users.push(user);
    }
    await chrome.storage.local.set({ [this.AUTH_USERS_KEY]: users });
  }

  static async saveSession(session: any): Promise<void> {
    await chrome.storage.local.set({
      [`${this.AUTH_SESSION_KEY_PREFIX}${session.sessionId}`]: session
    });
  }

  static async getSession(sessionId: string): Promise<any | null> {
    const key = `${this.AUTH_SESSION_KEY_PREFIX}${sessionId}`;
    const result = await chrome.storage.local.get(key);
    return result[key] || null;
  }

  static async updateSession(session: any): Promise<void> {
    await this.saveSession(session);
  }

  static async deleteSession(sessionId: string): Promise<void> {
    await chrome.storage.local.remove(`${this.AUTH_SESSION_KEY_PREFIX}${sessionId}`);
  }

  static async saveSecurityEvent(event: any): Promise<void> {
    const result = await chrome.storage.local.get(this.SECURITY_EVENTS_KEY);
    const events: any[] = result[this.SECURITY_EVENTS_KEY] || [];
    events.push(event);
    // Keep only the most recent 200 events
    await chrome.storage.local.set({
      [this.SECURITY_EVENTS_KEY]: events.slice(-200)
    });
  }

  static async getDeviceId(): Promise<string | null> {
    const result = await chrome.storage.local.get(this.DEVICE_ID_KEY);
    return result[this.DEVICE_ID_KEY] || null;
  }

  static async setDeviceId(deviceId: string): Promise<void> {
    await chrome.storage.local.set({ [this.DEVICE_ID_KEY]: deviceId });
  }

  // Utility Methods
  static async clearAll(): Promise<void> {
    await chrome.storage.local.clear();
  }

  /**
   * Clear ONLY transient browsing analysis caches (`product_cache` and
   * `price_history_*`). Intentionally preserves the user's BYOK Gemini API
   * key, extension settings, Scout watchlist, unified sourcing cart, and
   * seller ratings — safe to run on extension updates or user cache resets.
   */
  static async clearAnalysisCacheOnly(): Promise<void> {
    const keys = await this.getAllKeys();
    const cacheKeys = keys.filter(
      key =>
        key === this.PRODUCT_CACHE_KEY ||
        key.startsWith(`${this.PRICE_HISTORY_KEY}_`)
    );
    if (cacheKeys.length > 0) {
      await chrome.storage.local.remove(cacheKeys);
    }
  }

  static async clearPriceHistory(): Promise<void> {
    const keys = await this.getAllKeys();
    const priceHistoryKeys = keys.filter(key => key.startsWith(this.PRICE_HISTORY_KEY));
    if (priceHistoryKeys.length > 0) {
      await chrome.storage.local.remove(priceHistoryKeys);
    }
  }

  static async getStorageStats(): Promise<{
    cachedProducts: number;
    priceHistoryKeys: number;
    watchlistItems: number;
    cartItems: number;
    sellerRatings: number;
    estimatedBytes: number;
    quotaBytes: number;
    usagePercent: number;
  }> {
    const all = await chrome.storage.local.get(null);
    const cache =
      all[this.PRODUCT_CACHE_KEY] && typeof all[this.PRODUCT_CACHE_KEY] === 'object'
        ? all[this.PRODUCT_CACHE_KEY]
        : {};
    const priceHistoryKeys = Object.keys(all).filter(k =>
      k.startsWith(`${this.PRICE_HISTORY_KEY}_`)
    ).length;
    const watchlistItems = Array.isArray(all[this.SCOUT_WATCHLIST_KEY])
      ? all[this.SCOUT_WATCHLIST_KEY].length
      : 0;
    const cartItems = Array.isArray(all[this.UNIFIED_CART_KEY])
      ? all[this.UNIFIED_CART_KEY].length
      : 0;
    const sellerRatings =
      all[this.SELLER_RATINGS_KEY] && typeof all[this.SELLER_RATINGS_KEY] === 'object'
        ? Object.keys(all[this.SELLER_RATINGS_KEY]).length
        : 0;

    let estimatedBytes = 0;
    try {
      estimatedBytes = new TextEncoder().encode(JSON.stringify(all)).length;
    } catch {
      estimatedBytes = JSON.stringify(all).length;
    }

    const usagePercent = Math.min(
      100,
      Math.round((estimatedBytes / this.STORAGE_QUOTA_BYTES) * 1000) / 10
    );

    return {
      cachedProducts: Object.keys(cache).length,
      priceHistoryKeys,
      watchlistItems,
      cartItems,
      sellerRatings,
      estimatedBytes,
      quotaBytes: this.STORAGE_QUOTA_BYTES,
      usagePercent
    };
  }

  private static async getAllKeys(): Promise<string[]> {
    const storage = await chrome.storage.local.get(null);
    return Object.keys(storage);
  }
}
