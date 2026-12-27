/**
 * Canonical URL safety, external navigation, and CSV export helpers.
 *
 * Shared across the background service worker, content scripts, and popup UI
 * so hostname checks and spreadsheet exports cannot drift out of sync.
 */

export const SUPPORTED_MARKETPLACE_DOMAINS = [
  'temu.com',
  'aliexpress.com',
  'aliexpress.us',
  'dhgate.com'
] as const;

export type SupportedMarketplaceDomain = (typeof SUPPORTED_MARKETPLACE_DOMAINS)[number];

/**
 * Return true only for valid http: or https: URLs.
 * Rejects javascript:, data:, file:, chrome:, blob:, and malformed strings.
 */
export function isSafeHttpUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Return true only when `url` is an HTTP/HTTPS URL whose hostname matches
 * `baseDomain` exactly or as a strict subdomain (e.g. `www.temu.com`,
 * never `eviltemu.com`, `temu.com.attacker.org`, or `evil.com/?q=temu.com`).
 */
export function matchesMarketplaceDomain(url: unknown, baseDomain: string): boolean {
  if (!baseDomain || !isSafeHttpUrl(url)) return false;
  try {
    const parsed = new URL(url.trim());
    const hostname = parsed.hostname.toLowerCase();
    const target = baseDomain.trim().toLowerCase();
    return hostname === target || hostname.endsWith(`.${target}`);
  } catch {
    return false;
  }
}

/**
 * Return true only for HTTP/HTTPS URLs belonging to a supported marketplace
 * domain (Temu, AliExpress, or DHgate).
 */
export function isSupportedMarketplaceUrl(url: unknown): boolean {
  return SUPPORTED_MARKETPLACE_DOMAINS.some(domain =>
    matchesMarketplaceDomain(url, domain)
  );
}

/**
 * Open an external URL in a new tab with reverse-tabnabbing protection
 * (`noopener,noreferrer`). Refuses any non-HTTP(S) URL.
 */
export function openSafeExternalUrl(url: unknown): boolean {
  if (!isSafeHttpUrl(url)) return false;
  const opened = window.open(url.trim(), '_blank', 'noopener,noreferrer');
  if (opened) {
    try {
      opened.opener = null;
    } catch {
      // Cross-origin opener assignment may throw in strict sandboxes.
    }
  }
  return true;
}

/**
 * Strip query string and hash from a URL for privacy-safe diagnostics logs.
 */
export function redactUrlForDiagnostics(url: unknown): string {
  if (!isSafeHttpUrl(url)) return '[invalid-url]';
  const parsed = new URL(url.trim());
  return `${parsed.origin}${parsed.pathname}`;
}

/**
 * Escape a cell value for RFC 4180 CSV and neutralize spreadsheet formula
 * injection (leading =, +, -, @, tab, or carriage return) so downloaded
 * reports cannot execute formulas in Excel, LibreOffice, or Google Sheets.
 */
export function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const trimmedStart = normalized.replace(/^[ \t]+/, '');
  const isFormulaRisk =
    trimmedStart.length > 0 &&
    /^[=+\-@\t\r]/.test(normalized);
  // Keep plain negative numbers (e.g. -12.50) untouched while neutralizing expressions
  const isPlainNegativeNumber = /^-\d+(\.\d+)?$/.test(normalized.trim());
  const safe = isFormulaRisk && !isPlainNegativeNumber ? `'${normalized}` : normalized;

  if (/[",\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Build a CSV string from header labels and row tuples, with UTF-8 BOM
 * omitted for standard tool compatibility and CRLF line endings.
 */
export function buildCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const lines = [
    headers.map(sanitizeCsvCell).join(','),
    ...rows.map(row => row.map(sanitizeCsvCell).join(','))
  ];
  return `${lines.join('\r\n')}\r\n`;
}

/**
 * Trigger a client-side file download in the popup without any network call.
 */
export function triggerTextDownload(
  filename: string,
  content: string,
  mimeType: string
): void {
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  const blob = new Blob([content], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = safeName;
  anchor.rel = 'noopener noreferrer';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}
