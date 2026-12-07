import { removeTrustBadge, renderTrustBadge } from '../../../src/content/ui/trustBadge';

describe('Shadow-DOM floating Trust Pill', () => {
  afterEach(() => {
    removeTrustBadge();
    document.body.innerHTML = '';
  });

  it('renders an isolated pill, expands warnings safely without HTML injection, and dismisses', () => {
    const xssPayload = '<img src=x onerror="window.__pwned=true"> Fake spec';
    renderTrustBadge({
      safetyScore: 24,
      sellerTrust: 50,
      warnings: [xssPayload],
      trueDeliveredPrice: 21.49,
      actionTip: 'Keep payment inside the marketplace.'
    });

    const host = document.getElementById('marketsage-trust-pill-host');
    expect(host).not.toBeNull();
    const root = host!.shadowRoot ?? host!;
    const pill = root.querySelector('.ms-pill') as HTMLButtonElement;
    expect(pill).not.toBeNull();
    expect(pill.textContent).toContain('MS 24');
    expect(pill.textContent).toContain('$21.49');

    // Expand mini-summary
    pill.click();
    const card = root.querySelector('.ms-card') as HTMLElement;
    expect(card.classList.contains('open')).toBe(true);
    expect(card.querySelector('img')).toBeNull();
    expect(card.textContent).toContain(xssPayload);
    expect((window as any).__pwned).toBeUndefined();

    // Dismiss button removes the host element completely
    const close = root.querySelector('.ms-close') as HTMLButtonElement;
    close.click();
    expect(document.getElementById('marketsage-trust-pill-host')).toBeNull();
  });
});
