# Changelog

All notable changes to MarketSage are recorded here. Versions follow
the extension manifest version.

## [1.2.0] — 2026-12-06

The commercial launch-readiness & reseller sourcing release: turns MarketSage
into a complete scam shield, price tracker, cross-store sourcing cart, and
reseller landed-cost profit calculator, while fixing critical scoring, update
data-loss, URL-safety, and extraction bugs.

### Added

- **Source tab — Reseller Landed-Cost & Profit Calculator** (`src/common/services/sourcingCalculator.ts`): pure deterministic calculator with 9 selling-channel fee presets (Facebook Marketplace Local Cash & Shipped, Mercari, eBay Standard, Poshmark, Depop US, Whatnot, Shopify, Custom), inbound/outbound shipping, import duty/tariff %, tax %, packaging, batch totals, break-even & 30%/50% margin target prices, and copyable summary.
- **Source tab — Unified Cross-Store Sourcing Cart** (`src/common/services/sourcingCart.ts`): delivers the missing UI for the local `unified_cart` storage layer, grouping saved items across Temu, AliExpress, and DHgate with live quantities, shipping, target resale prices, safety pills, per-marketplace subtotals, and formula-injection-safe CSV export.
- **Protect 4-bar Signal Breakdown & quick actions:** displays transparent component scores (`Scam pattern check`, `Seller rating trust`, `Price consistency`, `Listing completeness`) plus one-click `Check Profit` and `+ Save to Cart`.
- **Insight inline SVG Price Sparkline:** plots recorded local price history whenever 2+ visits exist, with low/high labels.
- **Watchlist CSV export** (formula-injection protected).
- **Upgraded Settings Drawer:** persistent toggles for auto-scanning, desktop notifications, and security alerts; Gemini model selector (`gemini-2.0-flash`, `gemini-2.5-flash`, `gemini-2.5-flash-lite`); local storage quota meter; JSON backup export (excludes Gemini API key); strict validated JSON restore (5 MB cap, prototype-pollution protection); redacted diagnostics snapshot; and safe browsing-cache clear.
- **React ErrorBoundary** (`src/popup/components/ErrorBoundary.tsx`) and full keyboard arrow-key tablist navigation (`ArrowLeft`/`ArrowRight`/`Home`/`End`), WCAG AA deep forest-sage theme, `:focus-visible` rings, and `prefers-reduced-motion`.
- **Keyboard shortcut:** `Ctrl+Shift+M` (`Command+Shift+M` on macOS) opens the popup.
- **Conversion-ready landing page** (`site/index.html`) with interactive tabbed extension preview and working landed-cost calculator.
- **Turnkey launch documentation:** `docs/LAUNCH_KIT.md` (Ko-fi, Payhip, Chrome Web Store & Edge Add-ons listings + permission justifications) and `docs/BUYER_QUICK_START.md`.

### Fixed

- **Critical data-loss bug on extension update:** `ServiceManager.clearAnalysisCache()` previously called `Storage.clearAll()`, erasing the user's BYOK Gemini API key, settings, watchlist, and cart on update. Now clears only `product_cache` and `price_history_*` via `Storage.clearAnalysisCacheOnly()`.
- **Inverted price-anomaly scoring in `SecurityAnalyzer`:** extreme price anomalies previously *raised* the safety score instead of lowering it; all four weighted components now move monotonically in the same direction, warnings are deduplicated, and live extracted seller ratings are honored and persisted.
- **Real-world marketplace URL IDs & SPA fallback in `ProductExtractor`:** extracts numeric IDs from `.html` URLs on AliExpress (`/item/<id>.html`), Temu (`-g-<id>.html`), and DHgate (`/product/.../<id>.html`), with safe `schema.org/Product` JSON-LD and OpenGraph fallbacks.
- **Hostname spoofing in `PlatformDetector`:** replaced `url.includes(baseUrl)` with strict canonical domain validation via `src/common/utils/safeUrl.ts`.
- **Unsafe `window.open` links in Scout:** external listing opens now validate `http(s):` and enforce `noopener,noreferrer`.
- **Scout `onlyDeals` bug:** items with real recorded price drops (`>= 5%`) and no listed strikethrough discount are no longer dropped early before history checks run.
- **`PriceAnalyzer` division-by-zero & honesty guard:** handles `currentPrice <= 0` safely without `Infinity`/`NaN` and omits "below market average" recommendations when fewer than 2 similar items have been viewed.
- **Per-tab badges & notification settings in `background.ts`:** badges are now scoped to `tabId` so tabs do not overwrite each other's alerts, and desktop notifications honor `settings.securityAlerts`.
- **BYOK explainer hardening (`scamExplainer.ts`):** added 12 s `AbortController` timeout (`BYOK_TIMEOUT`), strict Gemini model allowlist, `<listing_data>` prompt-injection framing, and API key redaction in error strings.
- **Storage quota guards (`storage.ts`):** caps price history at 90 entries per product and garbage-collects orphaned `price_history_*` keys when older cached products are evicted.
- **Icon rendering bug (`scripts/generate-icons.js`):** fixed transparent hole inside the magnifier lens using proper alpha-blending and anti-aliased edges.
- **Stricter release auditor (`scripts/audit-dist.js`):** now also checks built bundles for leaked key patterns, dynamic `eval()`, unsafe CSP directives, and size budgets.

## [1.1.0] — 2026-11-08

The elevation release: every popup tab is now real, the shipped UI is
the honest one, and the project type-checks clean.

### Added

- **Scout is a real feature.** `DISCOVER_PRODUCTS` ranks the products
  MarketSage has recorded in this browser: search by title words,
  "similar to what you are viewing," or best-value ranking from
  recorded price drops, listed discounts, and ratings. Filters
  (marketplace, deals-only, sort), a deals view, and a watchlist that
  keeps the price from when an item was added. Scout is local-history
  only — no catalog, no network calls — and says so in the UI.
- **Insight price insights.** `ANALYZE_PRICE_DATA` returns insights
  computed deterministically from the recorded price history: drops
  and rises since the last visit, strong-deal flags (only when the
  comparison average rests on at least one other viewed product), and
  a trend note once three or more prices exist. No forecasts, no
  competitor data, no invented confidence figures.
- **Plain-language risk explanations in the shipped popup.** The
  Protect tab's "Explain in plain language" uses the existing
  `EXPLAIN_RISK` explainer — AI-written when the user has set their
  own Gemini key (bring-your-own-key, stored locally, sent only to
  Google), built-in deterministic text otherwise, with the source
  labeled either way.
- **`docs/second-generation-layer.md`** documenting the status of the
  unwired second-generation codebase layer.

### Changed

- **The shipped popup is the simple, honest UI.** The previous popup
  was a second UI ("Enhanced") that hid every feature behind a local
  login gate backed by no server, with fake account tiers. That shell
  no longer ships; its genuinely real features were ported into the
  main popup.
- **Popup styling completed.** The stylesheet was missing ~65 classes
  the markup referenced, and `.section { display: none }` hid the main
  sections. All referenced classes are now defined.
- **Insight value score displayed on a /100 scale** (the analyzer's
  0..1 score was previously rendered raw against 80/60/40 bands, so
  every listing scored "poor"), and the market average is labeled
  with the number of viewed products it is averaged from.
- **Second-generation layer formally excluded** from the typecheck
  program (it remains in the repo; delete-or-repair is the owner's
  pending decision). `tsc --noEmit` is clean, down from 122+ errors.
- **Manifest:** removed the unused `scripting` permission. Permissions
  are now storage, activeTab, tabs, notifications.

### Fixed

- **A clean clone now builds.** The extension icons referenced by the
  manifest and the webpack copy step existed nowhere in the repo;
  `npm run build` (and `npm run dev`) now generate them first with
  the repo's own `scripts/generate-icons.js`, and `public/icons/` is
  gitignored as a generated directory.
- The old simple Scout section file was truncated mid-literal; it has
  been rewritten against the real backend.

### Tests

- 134 passing (was 102): new suites cover Scout discovery ranking,
  price-insight rules, the background message handlers end to end, and
  the Scout / Insight / Protect-explainer components.

## [1.0.0] — 2026-10-26

Repair pass: production build restored to green, Jest suite at
102/102, the bring-your-own-key AI scam explainer
(`EXPLAIN_RISK`, deterministic fallback, no bundled key, no silent
fallback), unified-cart storage helpers, and README/docs corrected to
match the code.
