import { SecurityAnalyzer, SecurityMetrics } from './protect/securityAnalyzer';
import {
  explainScamSignals,
  getStoredGeminiApiKey,
  getStoredGeminiModel,
  signalsFromAnalysis,
  ScamExplanation,
  ScamSignals
} from './protect/scamExplainer';
import { PriceAnalyzer, PriceAnalytics } from './insight/priceAnalyzer';
import { buildPriceInsights, PriceInsight } from './insight/priceInsights';
import {
  ProductDiscoveryService,
  ScoutDiscovery,
  ScoutOptions
} from './scout/productDiscovery';
import { Storage } from '../../common/utils/storage';
import { Platform, Product, RealCartExtractedItem, SearchCatalogItem } from '../../common/types';
import {
  buildMultiPlatformSearchUrls,
  collateSearchCatalog,
  CollationOptions,
  CollationReport
} from '../../common/services/searchCollator';
import { syncPlatformCartItems } from '../../common/services/sourcingCart';

export class ServiceManager {
  private static instance: ServiceManager;
  private securityAnalyzer: SecurityAnalyzer;
  private priceAnalyzer: PriceAnalyzer;
  private productDiscovery: ProductDiscoveryService;

  private constructor() {
    this.securityAnalyzer = new SecurityAnalyzer();
    this.priceAnalyzer = new PriceAnalyzer();
    this.productDiscovery = new ProductDiscoveryService();
    this.initializeMessageListeners();
  }

  /**
   * Get the singleton instance of ServiceManager
   */
  static getInstance(): ServiceManager {
    if (!ServiceManager.instance) {
      ServiceManager.instance = new ServiceManager();
    }
    return ServiceManager.instance;
  }

  private initializeMessageListeners(): void {
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
      this.handleMessage(request, sender, sendResponse);
      return true; // Keep the message channel open for async response
    });
  }

  // Changed from private to public
  public async handleMessage(
    request: any,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response: any) => void
  ): Promise<void> {
    try {
      if (!request || typeof request !== 'object') {
        sendResponse({ success: false, error: 'Invalid request payload' });
        return;
      }

      switch (request.type) {
        case 'ANALYZE_CURRENT_PAGE': {
          const analysis = await this.analyzeCurrentPage();
          sendResponse({ success: true, data: analysis });
          break;
        }

        case 'ANALYZE_PRODUCT': {
          // Sent by the content script, which extracted the product from
          // the page DOM (the service worker has no DOM access).
          if (!request.product) {
            sendResponse({ success: false, error: 'No product supplied' });
            break;
          }
          const productAnalysis = await this.analyzeProduct(request.product as Product);
          sendResponse({ success: true, data: productAnalysis });
          break;
        }

        case 'GET_SECURITY_METRICS': {
          const securityMetrics = await this.getSecurityMetrics(request.productId);
          sendResponse({ success: true, data: securityMetrics });
          break;
        }

        case 'GET_PRICE_ANALYTICS': {
          const priceAnalytics = await this.getPriceAnalytics(request.productId);
          sendResponse({ success: true, data: priceAnalytics });
          break;
        }

        case 'EXPLAIN_RISK': {
          const explanation = await this.explainRisk(request.productId);
          sendResponse({ success: true, data: explanation });
          break;
        }

        case 'EXPLAIN_SIGNALS': {
          if (!request.signals || typeof request.signals !== 'object') {
            sendResponse({ success: false, error: 'No scam signals supplied' });
            break;
          }
          const explanation = await this.explainSignals(request.signals as ScamSignals);
          sendResponse({ success: true, data: explanation });
          break;
        }

        case 'DISCOVER_PRODUCTS': {
          const discovery = await this.discoverProducts(request.options ?? {});
          sendResponse({ success: true, data: discovery });
          break;
        }

        case 'ANALYZE_PRICE_DATA': {
          const priceData = await this.analyzePriceData();
          sendResponse({ success: true, data: priceData });
          break;
        }

        case 'CLEAR_ANALYSIS_CACHE': {
          await this.clearAnalysisCache();
          sendResponse({ success: true });
          break;
        }

        case 'ANALYZE_MANUAL_LISTING': {
          if (!request.product || typeof request.product !== 'object') {
            sendResponse({ success: false, error: 'No listing details provided' });
            break;
          }
          const manualProduct = request.product as Product;
          const security = await this.securityAnalyzer.analyzeProduct(manualProduct);
          sendResponse({ success: true, data: { product: manualProduct, security } });
          break;
        }

        case 'SET_SELLER_FLAG': {
          const rec = request.record;
          if (!rec?.sellerId || (rec.status !== 'trusted' && rec.status !== 'blocked')) {
            sendResponse({ success: false, error: 'Invalid seller flag payload' });
            break;
          }
          await Storage.setSellerFlag(rec);
          sendResponse({ success: true, data: await Storage.getSellerFlags() });
          break;
        }

        case 'REMOVE_SELLER_FLAG': {
          if (typeof request.sellerId === 'string' && request.sellerId.trim()) {
            await Storage.removeSellerFlag(request.sellerId.trim());
          }
          sendResponse({ success: true, data: await Storage.getSellerFlags() });
          break;
        }

        case 'GET_SELLER_FLAGS': {
          sendResponse({ success: true, data: await Storage.getSellerFlags() });
          break;
        }

        case 'SAVE_HARVESTED_SEARCH': {
          const items = Array.isArray(request.items) ? request.items : [];
          const merged = await Storage.mergeSearchCatalogItems(items);
          sendResponse({ success: true, data: { savedCount: items.length, totalCatalog: merged.length } });
          break;
        }

        case 'GET_COLLATED_SEARCH': {
          const report = await this.getCollatedSearch(request.options ?? {});
          sendResponse({ success: true, data: report });
          break;
        }

        case 'CLEAR_SEARCH_CATALOG': {
          await Storage.clearSearchCatalog();
          sendResponse({ success: true });
          break;
        }

        case 'SYNC_PLATFORM_CART': {
          const platform = String(request.platform || 'unknown');
          const items = Array.isArray(request.items)
            ? (request.items as RealCartExtractedItem[])
            : [];
          const result = await syncPlatformCartItems(platform, items);
          sendResponse({ success: true, data: result });
          break;
        }

        case 'SYNC_ACTIVE_TAB_CART': {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (!tab?.id) {
            throw new Error('No active tab found');
          }
          const resp = await chrome.tabs.sendMessage(tab.id, { type: 'SYNC_REAL_CART' });
          if (!resp?.success) {
            throw new Error(resp?.error || 'Could not read cart from active tab');
          }
          sendResponse({ success: true, data: resp.data });
          break;
        }

        case 'HARVEST_ACTIVE_TAB_SEARCH': {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (!tab?.id) {
            throw new Error('No active tab found');
          }
          const resp = await chrome.tabs.sendMessage(tab.id, { type: 'HARVEST_SEARCH_RESULTS' });
          if (!resp?.success) {
            throw new Error(resp?.error || 'Could not read search results from active tab');
          }
          sendResponse({ success: true, data: resp.data });
          break;
        }

        case 'RECORD_GIMMICK_BLOCKED': {
          const stats = await Storage.incrementGimmickStats(
            String(request.platform || 'unknown'),
            Number(request.count) || 0
          );
          sendResponse({ success: true, data: stats });
          break;
        }

        case 'GET_GIMMICK_STATS': {
          const stats = await Storage.getGimmickStats();
          sendResponse({ success: true, data: stats });
          break;
        }

        case 'LAUNCH_TRI_SEARCH': {
          const q = typeof request.query === 'string' ? request.query.trim() : '';
          if (!q) {
            sendResponse({ success: false, error: 'Please enter a product search term first.' });
            break;
          }
          const targets = buildMultiPlatformSearchUrls(q);
          for (const target of targets) {
            await chrome.tabs.create({ url: target.url, active: false });
          }
          sendResponse({ success: true, data: { launched: targets } });
          break;
        }

        case 'OPEN_WORKSPACE': {
          const workspaceUrl = chrome.runtime.getURL('workspace.html');
          await chrome.tabs.create({ url: workspaceUrl, active: true });
          sendResponse({ success: true, data: { url: workspaceUrl } });
          break;
        }

        default:
          sendResponse({ 
            success: false, 
            error: 'Unknown request type' 
          });
      }
    } catch (error) {
      console.error('Service Manager Error:', error);
      sendResponse({ 
        success: false, 
        error: error instanceof Error ? error.message : 'Unknown error' 
      });
    }
  }

  private async analyzeCurrentPage(): Promise<{
    product: Product;
    security: SecurityMetrics;
    pricing: PriceAnalytics;
  }> {
    // Runtime messages from the popup carry no sender.tab (a popup is not
    // a tab), so resolve the active tab explicitly and let the content
    // script — the only context with DOM access — extract the product.
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      throw new Error('No active tab found');
    }

    const response = await chrome.tabs.sendMessage(tab.id, { type: 'EXTRACT_PRODUCT' });
    if (!response?.success || !response.data) {
      throw new Error(response?.error || 'Failed to extract product from page');
    }

    return this.analyzeProduct(response.data as Product);
  }

  private async analyzeProduct(product: Product): Promise<{
    product: Product;
    security: SecurityMetrics;
    pricing: PriceAnalytics;
  }> {
    // Store product data
    await Storage.cacheProduct(product);
    await Storage.savePriceHistory(product.id, product.price);

    // Seed seller rating history from valid live extracted ratings when first seen
    if (
      product.seller?.id &&
      product.seller.id !== 'unknown' &&
      typeof product.seller.rating === 'number' &&
      Number.isFinite(product.seller.rating) &&
      product.seller.rating > 0 &&
      product.seller.rating <= 5
    ) {
      const existingRating = await Storage.getSellerRating(product.seller.id);
      if (existingRating === null) {
        await Storage.saveSellerRating(product.seller.id, product.seller.rating);
      }
    }

    // Perform analysis
    const [security, pricing] = await Promise.all([
      this.securityAnalyzer.analyzeProduct(product),
      this.priceAnalyzer.analyzePrices(product)
    ]);

    return {
      product,
      security,
      pricing
    };
  }

  /**
   * Collate harvested search results + locally viewed cached products across
   * Temu, AliExpress, and DHgate, automatically filtering obvious scams and
   * gimmick promos while clustering cross-platform matches.
   */
  private async getCollatedSearch(options: CollationOptions): Promise<CollationReport> {
    const [catalogRaw, cache, sellerFlags] = await Promise.all([
      Storage.getSearchCatalog(),
      Storage.getProductCache(),
      Storage.getSellerFlags()
    ]);

    const blockedSellerIds = new Set<string>(
      Object.values(sellerFlags)
        .filter(f => f.status === 'blocked')
        .map(f => f.sellerId)
    );

    // Combine harvested search cards with viewed product cache (search cards take precedence)
    const byKey = new Map<string, SearchCatalogItem>();
    for (const item of catalogRaw as SearchCatalogItem[]) {
      if (item?.id && item?.platform) {
        byKey.set(`${item.platform}:${item.id}`, item);
      }
    }
    for (const p of Object.values(cache)) {
      if (!p?.id || !p?.platform || !p?.title) continue;
      const key = `${p.platform}:${p.id}`;
      if (!byKey.has(key)) {
        byKey.set(key, {
          id: p.id,
          title: p.title,
          platform: p.platform as Platform,
          price: p.price?.current ?? 0,
          originalPrice: p.price?.original,
          shippingCost: p.shippingCost,
          currency: p.price?.currency || 'USD',
          rating: p.rating,
          reviewCount: p.reviewCount,
          orderCount: p.orderCount,
          imageUrl: p.images?.[0],
          url: p.url,
          sellerName: p.seller?.name,
          sellerId: p.seller?.id,
          harvestedAt: (p as { timestamp?: string }).timestamp || new Date().toISOString()
        });
      }
    }

    return collateSearchCatalog(Array.from(byKey.values()), {
      ...options,
      blockedSellerIds
    });
  }

  /**
   * Plain-language explanation of a cached product's scam signals.
   * Uses the user's own Gemini key when one is stored in settings;
   * otherwise (and on any AI failure) returns the built-in template
   * explanation. See protect/scamExplainer.
   */
  private async explainRisk(productId: string): Promise<ScamExplanation> {
    const product = await Storage.getCachedProduct(productId);
    if (!product) {
      throw new Error('Product not found in cache');
    }
    const metrics = await this.securityAnalyzer.analyzeProduct(product);
    return this.explainSignals(signalsFromAnalysis(product, metrics));
  }

  private async explainSignals(signals: ScamSignals): Promise<ScamExplanation> {
    const sanitized: ScamSignals = {
      productTitle: typeof signals.productTitle === 'string' ? signals.productTitle : undefined,
      platform: typeof signals.platform === 'string' ? signals.platform : undefined,
      price: typeof signals.price === 'number' && Number.isFinite(signals.price) ? signals.price : undefined,
      marketPrice:
        typeof signals.marketPrice === 'number' && Number.isFinite(signals.marketPrice)
          ? signals.marketPrice
          : undefined,
      sellerTrust:
        typeof signals.sellerTrust === 'number' && Number.isFinite(signals.sellerTrust)
          ? signals.sellerTrust
          : 0,
      warnings: Array.isArray(signals.warnings)
        ? signals.warnings.filter((w): w is string => typeof w === 'string')
        : []
    };
    const [apiKey, model] = await Promise.all([
      getStoredGeminiApiKey(),
      getStoredGeminiModel()
    ]);
    return explainScamSignals(sanitized, { apiKey, model });
  }

  /**
   * Scout discovery over the device's local product cache and price
   * history. When no search query is given, the product on the active
   * tab (if any) is used as the similarity context; extraction failure
   * simply means value-ranked mode. See services/scout/productDiscovery.
   */
  private async discoverProducts(options: ScoutOptions): Promise<ScoutDiscovery> {
    let contextProduct = options.contextProduct ?? null;
    if (!options.query && !contextProduct) {
      contextProduct = await this.tryExtractActiveProduct();
    }
    return this.productDiscovery.discover({ ...options, contextProduct });
  }

  /** Extract the active tab's product without analyzing or caching it. */
  private async tryExtractActiveProduct(): Promise<Product | null> {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) return null;
      const response = await chrome.tabs.sendMessage(tab.id, { type: 'EXTRACT_PRODUCT' });
      return response?.success && response.data ? (response.data as Product) : null;
    } catch {
      return null;
    }
  }

  /**
   * Full price data for the Insight tab: the standard page analysis
   * plus deterministic insights computed from the recorded price
   * history (see services/insight/priceInsights).
   */
  private async analyzePriceData(): Promise<{
    product: Product;
    pricing: PriceAnalytics;
    insights: PriceInsight[];
    historyCount: number;
  }> {
    const analysis = await this.analyzeCurrentPage();
    const insights = buildPriceInsights(
      analysis.product,
      analysis.pricing,
      analysis.pricing.priceHistory
    );
    return {
      product: analysis.product,
      pricing: analysis.pricing,
      insights,
      historyCount: analysis.pricing.priceHistory.length
    };
  }

  private async getSecurityMetrics(productId: string): Promise<SecurityMetrics> {
    const product = await Storage.getCachedProduct(productId);
    if (!product) {
      throw new Error('Product not found in cache');
    }
    return this.securityAnalyzer.analyzeProduct(product);
  }

  private async getPriceAnalytics(productId: string): Promise<PriceAnalytics> {
    const product = await Storage.getCachedProduct(productId);
    if (!product) {
      throw new Error('Product not found in cache');
    }
    return this.priceAnalyzer.analyzePrices(product);
  }

  // Public utility methods for managing services

  /**
   * Clear transient browsing cache and price histories WITHOUT erasing the
   * user's BYOK Gemini API key, preferences, watchlist, or sourcing cart.
   */
  public async clearAnalysisCache(): Promise<void> {
    await Storage.clearAnalysisCacheOnly();
  }

  public async refreshAnalysis(productId: string): Promise<{
    security: SecurityMetrics;
    pricing: PriceAnalytics;
  }> {
    const product = await Storage.getCachedProduct(productId);
    if (!product) {
      throw new Error('Product not found in cache');
    }

    const [security, pricing] = await Promise.all([
      this.securityAnalyzer.analyzeProduct(product),
      this.priceAnalyzer.analyzePrices(product)
    ]);

    return {
      security,
      pricing
    };
  }
}

// Create and export the singleton instance (via getInstance: the
// constructor is private, and a second instance would double-register
// the runtime message listeners).
export const serviceManager = ServiceManager.getInstance();
