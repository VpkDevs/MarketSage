import {
  buildCsv,
  isSafeHttpUrl,
  isSupportedMarketplaceUrl,
  matchesMarketplaceDomain,
  openSafeExternalUrl,
  redactUrlForDiagnostics,
  sanitizeCsvCell
} from '../../../src/common/utils/safeUrl';

describe('safeUrl security utilities', () => {
  describe('isSafeHttpUrl', () => {
    it('accepts valid http and https URLs', () => {
      expect(isSafeHttpUrl('https://www.temu.com/item/123')).toBe(true);
      expect(isSafeHttpUrl('http://example.com')).toBe(true);
    });

    it('rejects dangerous schemes and malformed values', () => {
      expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
      expect(isSafeHttpUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
      expect(isSafeHttpUrl('file:///etc/passwd')).toBe(false);
      expect(isSafeHttpUrl('chrome://extensions')).toBe(false);
      expect(isSafeHttpUrl('')).toBe(false);
      expect(isSafeHttpUrl(null)).toBe(false);
      expect(isSafeHttpUrl('https://example.com/' + 'a'.repeat(2100))).toBe(false);
    });
  });

  describe('matchesMarketplaceDomain & isSupportedMarketplaceUrl', () => {
    it('matches exact domains and strict subdomains only', () => {
      expect(matchesMarketplaceDomain('https://temu.com/a', 'temu.com')).toBe(true);
      expect(matchesMarketplaceDomain('https://www.aliexpress.com/item/1.html', 'aliexpress.com')).toBe(true);
      expect(isSupportedMarketplaceUrl('https://www.aliexpress.us/item/100500123.html')).toBe(true);
      expect(isSupportedMarketplaceUrl('https://m.dhgate.com/product/1.html')).toBe(true);
    });

    it('rejects lookalike domains and query-string spoofing', () => {
      expect(isSupportedMarketplaceUrl('https://evil.com/?q=temu.com')).toBe(false);
      expect(isSupportedMarketplaceUrl('https://evil.com/aliexpress.com/item')).toBe(false);
      expect(isSupportedMarketplaceUrl('https://eviltemu.com/goods')).toBe(false);
      expect(isSupportedMarketplaceUrl('https://evilaliexpress.us/item')).toBe(false);
      expect(isSupportedMarketplaceUrl('https://dhgate.com.attacker.net/item')).toBe(false);
    });
  });

  describe('openSafeExternalUrl', () => {
    it('opens valid URLs with noopener,noreferrer and refuses unsafe ones', () => {
      const openSpy = jest.spyOn(window, 'open').mockReturnValue(null);
      expect(openSafeExternalUrl('javascript:alert(1)')).toBe(false);
      expect(openSpy).not.toHaveBeenCalled();

      expect(openSafeExternalUrl('https://www.temu.com/goods.html')).toBe(true);
      expect(openSpy).toHaveBeenCalledWith(
        'https://www.temu.com/goods.html',
        '_blank',
        'noopener,noreferrer'
      );
      openSpy.mockRestore();
    });
  });

  describe('redactUrlForDiagnostics', () => {
    it('strips query parameters and fragments', () => {
      expect(redactUrlForDiagnostics('https://www.temu.com/item?token=secret#frag')).toBe(
        'https://www.temu.com/item'
      );
      expect(redactUrlForDiagnostics('not-a-url')).toBe('[invalid-url]');
    });
  });

  describe('CSV formula injection neutralization', () => {
    it('prefixes formula-triggering cells with a single quote', () => {
      expect(sanitizeCsvCell('=CMD()')).toBe("'=CMD()");
      expect(sanitizeCsvCell('+1+1')).toBe("'+1+1");
      expect(sanitizeCsvCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
      expect(sanitizeCsvCell('-2+3')).toBe("'-2+3");
    });

    it('preserves plain negative numbers and escapes commas/quotes', () => {
      expect(sanitizeCsvCell('-12.50')).toBe('-12.50');
      expect(sanitizeCsvCell('Item, "Pro"')).toBe('"Item, ""Pro"""');
    });

    it('builds CRLF-terminated RFC 4180 CSV', () => {
      const csv = buildCsv(['Name', 'Cost'], [['=HYPERLINK("x")', 9.99]]);
      expect(csv).toBe('Name,Cost\r\n"\'=HYPERLINK(""x"")",9.99\r\n');
    });
  });
});
