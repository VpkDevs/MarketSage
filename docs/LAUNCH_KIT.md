# MarketSage v1.2.0 — Turnkey Launch Kit

Everything below is ready to copy and paste directly into **Ko-fi**, **Payhip**, the **Chrome Web Store**, or **Microsoft Edge Add-ons**. Every claim matches verified v1.2.0 code — zero fabricated stats, zero fake reviews, zero deceptive claims.

---

## 1. Target Buyer & Revenue Math ($500+/mo Floor)

- **Core Problem Solved:** Online shoppers and resellers buying on **Temu, AliExpress, and DHgate** lose money two ways: (1) falling for suspiciously cheap scam listings, brand-new unrated stores, or inflated strikethrough discounts, and (2) sourcing inventory without counting inbound shipping, tariffs/duties, packaging, and resale marketplace fees.
- **Primary Buyers:**
  1. **Resellers, side-hustlers, dropshippers & small boutique owners** sourcing on AliExpress/Temu/DHgate to flip on Facebook Marketplace, Mercari, eBay, Poshmark, Depop, Whatnot, or Shopify.
  2. **Privacy-minded bargain hunters** who want local price history and scam warnings without handing their browsing history to a tracking server.
- **Operating Cost:** **$0/month** (100% local in the buyer's browser; optional AI explanations use the buyer's own Google Gemini API key).
- **Recommended Price:** **$19 one-time** (lifetime v1.x license — zero subscription friction).

| Checkout Rail | Payout Timing | Approx. Net Per $19 Sale | Sales/Month to Hit $500+ |
| --- | --- | --- | --- |
| **Ko-fi (Gold / 0% platform fee)** | **Instant (0 days)** via PayPal/Stripe | ~$18.15 (after ~2.9% + $0.30 card fee) | **28 sales/mo** |
| **Ko-fi (Free / 5% shop fee)** | **Instant (0 days)** via PayPal/Stripe | ~$17.20 | **30 sales/mo** |
| **Payhip (Free / 5% + auto EU/UK VAT)** | **Instant (0 days)** via PayPal/Stripe | ~$17.20 | **30 sales/mo** |
| **Chrome Web Store + Ko-fi** | Free listing funnel -> $19 bundle / direct | N/A ($5 one-time Google developer fee) | — |

> **Bundle tip:** Once live, offer a **$29 Reseller Power Bundle** pairing MarketSage with FlipKit Pro (only **19 sales/month** to clear $500+).

---

## 2. Release Artifact to Upload

Upload **`release/marketsage-v1.2.0.zip`** (plus optionally share `release/marketsage-v1.2.0.zip.sha256` and `docs/BUYER_QUICK_START.md`).

- Pure Manifest V3 extension bundle (zero source maps, zero `.env`, zero secret keys, zero unused bloat).
- Reproducible build: exact same files produce the exact same SHA-256 fingerprint.

---

## 3. Ko-fi / Payhip Shop Listing (Copy-Paste Ready)

**Product Title:**
`MarketSage v1.2 — Scam Shield, Price Tracker & Reseller Profit Calc (Chrome & Edge Extension)`

**Price:** `$19` (One-time download · includes v1.x updates)

**Short Summary (for preview cards):**
> Spot shady listings on Temu, AliExpress & DHgate, track real local price history, compare items in one cross-store cart, and calculate true reseller profit before you buy. 100% private, zero subscription.

**Full Shop Description:**
```markdown
Stop guessing on Temu, AliExpress, and DHgate.

**MarketSage** is a calm, local-first browser extension for Google Chrome (102+) and Microsoft Edge. It runs completely on your own computer — no login, no monthly subscription, no tracking server, and no affiliate hijacking.

### What You Get Inside (4 Focused Tabs)

**1. Protect — Instant Scam & Seller Shield**
- Scores suspicious price drops, seller rating trust, missing images/descriptions, review patterns, and listing quality.
- Transparent **4-bar Signal Breakdown** so you can see *why* a listing got its score.
- Per-tab toolbar badge (`✓` safe / `!` caution) and optional desktop security alerts.
- **Plain-language explanations:** Works offline out of the box using the built-in writer, OR connect your own free/paid Google Gemini API key (optional) for AI-written explanations.

**2. Insight — Honest Local Price Tracker**
- Records prices on your own device every time you revisit a listing (safely capped so it won't bloat storage).
- Built-in **Price History Sparkline chart** and drop/increase alerts (>= 5% change).
- Honest market averages: always tells you how many similar viewed items back the average (never pretends 1 item is a "market").

**3. Scout — Cross-Store History Search & Watchlist**
- Search, filter, and sort every product you've viewed across Temu, AliExpress, and DHgate.
- Deals view showing real listed discounts AND genuine recorded price drops.
- One-click **Watchlist** that locks in the price when you added it + **CSV Export**.

**4. Source — Reseller Profit Calculator & Unified Cart**
- **Landed-Cost & Profit Calculator** with 9 selling-channel fee presets: Facebook Marketplace (Local Cash & Shipped), Mercari, eBay, Poshmark, Depop, Whatnot, Shopify, and Custom.
- Factor in unit cost, batch quantity, order shipping, import duty/tariff %, tax %, packaging, and outbound shipping.
- Instant break-even, 30% margin, and 50% margin target prices + one-click Copy Summary.
- **Unified Cross-Store Cart:** Group items across Temu, AliExpress & DHgate with live quantities, shipping, target resale price, safety badges, and **one-click CSV export** (spreadsheet formula-injection safe).

### Privacy & Ownership
- Runs 100% inside your browser (`chrome.storage.local`).
- Export & restore full JSON backups anytime (your optional Gemini API key is automatically excluded from backups for safety).
- Extension updates preserve your saved API key, settings, watchlist, and cart.

### What's Honest About It
- MarketSage has no live cloud catalog — Scout searches listings *you* have visited, and price tracking builds from *your* repeat visits.
- Fee presets are standard US baseline estimates (use Custom Fee anytime for special categories).
- Independent tool — not affiliated with Temu, AliExpress, DHgate, or Google.

### Included in Your Download
- `marketsage-v1.2.0.zip` (verified Manifest V3 extension for Chrome, Edge, Brave)
- `BUYER_QUICK_START.md` (60-second step-by-step install guide)
- **14-Day Refund Guarantee:** If it doesn't install and run cleanly on desktop Chrome or Edge, message me within 14 days for a full refund.
```

---

## 4. Chrome Web Store & Edge Add-ons Listing Copy

- **Name:** `MarketSage`
- **Short Description (111 / 132 chars):**
  `Local-first scam shield, price tracker, sourcing cart & profit calculator for Temu, AliExpress, and DHgate.`
- **Category:** Shopping
- **Language:** English
- **Single Purpose Statement (for Chrome review form):**
  > Analyze public product listings on Temu, AliExpress, and DHgate locally to flag scam signals, track personal price history, save items to a unified local sourcing cart, and calculate reseller landed costs and profit margins.

### Permission Justifications (Exact Reviewer Form Answers)

| Permission | Reviewer Justification |
| --- | --- |
| `storage` | Stores cached product snapshots (max 100), per-product local price history (max 90 entries), seller rating averages, Scout watchlist, unified sourcing cart, alert preferences, and an optional user-supplied Gemini API key strictly in `chrome.storage.local`. |
| `activeTab` | Reads the active supported marketplace tab when the user clicks the MarketSage toolbar icon or shortcut to analyze the currently viewed product. |
| `tabs` | Detects page-load completion on supported marketplace domains (`temu.com`, `aliexpress.com`, `dhgate.com`) to update the per-tab risk badge, and resolves the active tab ID when the user opens the popup. |
| `notifications` | Displays an optional local browser notification when a supported listing triggers a security warning (only when the user has both desktop notifications and security alerts enabled in Settings). |
| Host: `*://*.temu.com/*`, `*://*.aliexpress.com/*`, `*://*.dhgate.com/*` | Injects the content script solely on these three supported marketplaces to extract public product title, price, images, description, and seller details from the visible DOM and schema.org JSON-LD. |
| Host: `https://generativelanguage.googleapis.com/*` | Used exclusively when a user voluntarily enters their own Google Gemini API key in Settings and clicks "Explain in plain language". Sends only that listing's extracted signals directly to Google over HTTPS using the `x-goog-api-key` header. Zero calls are made without a user key. |

### Privacy Practices Questionnaire
- **Collects or sells user data?** No.
- **Uses remote code?** No (`script-src 'self'; object-src 'self'`).
- **Privacy Policy URL:** Link to hosted `PRIVACY.md` (or your `site/index.html#honesty` + `PRIVACY.md`).

---

## 5. First-Week Plain-English Outreach Angles (Zero Spam)

Post helpful, genuine walkthroughs (only with your explicit approval when you're ready):
1. **Reseller communities** (r/Flipping, r/Mercari, r/reselling, Facebook reseller groups): *"I got tired of forgetting inbound shipping and tariff % when comparing AliExpress vs Temu vs DHgate listings, so I built a private Chrome extension that checks seller/price warnings and calculates landed profit across 9 selling channels — no monthly fee."*
2. **Privacy / Chrome power users:** Highlight *"100% local, zero tracking, zero login, optional BYOK Gemini key, formula-safe CSV export."*
3. **Interactive hook:** Share your hosted landing page (`site/index.html`) so visitors can play with the **free live landed-cost calculator** right in the browser before deciding to buy the $19 extension.

---

## 6. Hosting the Landing Page (`site/index.html`)

`site/index.html` is a single self-contained HTML file with zero external dependencies and zero build step. Before going live:
1. Replace `href="#install-note"` on the `$19` buy button with your live Ko-fi or Payhip shop URL.
2. Remove the short "Owner note" paragraph directly below that button.
3. Drop `site/` onto Cloudflare Pages, Netlify Drop, Vercel, or GitHub Pages.
