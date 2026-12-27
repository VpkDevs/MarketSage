# MarketSage Privacy Policy

**Effective Date:** 2026-12-07  
**Extension Version:** 1.4.0  
**Applies to:** MarketSage browser extension for Google Chrome and Microsoft Edge (Manifest V3)

## Summary

MarketSage is designed to run **locally in your browser**. There is **no MarketSage backend server**, no user account system, no analytics, no advertising SDK, and no third-party tracking.

## What Data MarketSage Reads and Stores Locally

When you browse product, search, or cart pages on **Temu**, **AliExpress**, or **DHgate**, MarketSage extracts public listing information from the page DOM and embedded `schema.org` JSON-LD (product title, price, shipping text, seller name/rating/feedback %, description, visible review snippets, variant prices, search result cards, and your local store cart items) strictly to run deterministic scam checks, hide manipulative promo overlays, collate your viewed search results, and mirror your carts locally.

The following data is stored **only on your device** in `chrome.storage.local`:

- Recently analyzed product listings (capped at the last 100 viewed products)
- Harvested search result cards from your store searches (capped at 300 cards) and local Calm-Mode blocked-gimmick counts
- Recorded price history for listings you have visited (capped at the latest 90 points per product; orphaned history is automatically removed when older products leave the cache)
- Aggregated seller rating snapshots and your personal Trusted / Blocked seller flags
- Your Scout watchlist items, cross-marketplace pseudo-symlink Unified Cart items, saved profit-calculator defaults, and alert/Calm-Mode preferences
- Your optional **Google Gemini API key** and model preference (only if you choose to enter one in Settings)

You can export a local JSON backup (which **automatically excludes** your Gemini API key), export Watchlist and Cart spreadsheets as CSV, clear transient browsing cache without deleting your saved lists or API key in Settings, or remove all extension data by uninstalling the extension.

## Optional Bring-Your-Own-Key (BYOK) AI Explanations

MarketSage includes an optional **"Explain in plain language"** button in the Protect tab:

- **Default (no API key configured):** No network request is made. MarketSage generates a deterministic plain-language explanation locally on your device.
- **When you configure your own Google Gemini API key:** No request is sent automatically. Only when you explicitly click **"Explain in plain language"**, MarketSage sends the current listing's extracted signals (product title, marketplace, price, seller trust score, and detected warning strings) directly to Google's Gemini API (`https://generativelanguage.googleapis.com/`) using your own API key in the `x-goog-api-key` header.
- Your Gemini API key is never transmitted anywhere other than `https://generativelanguage.googleapis.com/`. Usage of the Gemini API is governed by Google's Gemini API Terms of Service and Privacy Policy.

## Data We Do Not Collect or Share

- We do **not** collect personally identifiable information (name, email, address, payment details).
- We do **not** track your browsing history outside supported marketplace product pages.
- We do **not** sell, rent, or transfer user data to third parties.
- We do **not** operate any remote logging, telemetry, or analytics service.

## Permissions Used

| Permission | Purpose |
|---|---|
| `storage` | Persist local product cache, price history, Scout watchlist, preferences, and optional BYOK Gemini key in `chrome.storage.local`. |
| `activeTab` | Inspect the active marketplace tab when you click the extension popup. |
| `tabs` | Detect navigation completion on supported marketplace URLs (`temu.com`, `aliexpress.com`, `aliexpress.us`, `dhgate.com`) to update the toolbar risk badge and query the active tab from the popup. |
| `notifications` | Show optional local browser alerts when high-risk scam warnings are detected on a supported product page. |
| Host permissions: `temu.com`, `aliexpress.com`, `aliexpress.us`, `dhgate.com` | Inject the content script to read public product listing details on supported marketplaces. |
| Host permission: `https://generativelanguage.googleapis.com/*` | Send user-initiated BYOK explanation requests directly to Google's Gemini API when the user provides their own API key. |

## Contact

For privacy questions or issues, open an issue in the repository:  
https://github.com/VpkDevs/MarketSage/issues
