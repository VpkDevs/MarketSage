import {
  hidePageGimmicks,
  restorePageGimmicks
} from '../../../src/content/ui/gimmickBlocker';

describe('gimmickBlocker — Calm Mode shield', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('hides spin wheels, cash-reward modals, and countdown timers without hiding product content', () => {
    document.body.innerHTML = `
      <main id="app">
        <div id="product-box">
          <h1 class="product-title">40oz Travel Tumbler</h1>
          <div class="product-price">$12.50</div>
          <button>Add to Cart</button>
        </div>
        <div class="spin-wheel-overlay" role="dialog">
          <p>Spin the wheel to win $100 cash credit! Invite 3 friends to claim!</p>
        </div>
        <div class="flash-deal-timer" data-countdown="true">
          Offer ends in 00:03:59
        </div>
        <div class="promo-popup" aria-modal="true">
          Claim your $50 free gift reward now!
        </div>
      </main>
    `;

    const res = hidePageGimmicks();
    expect(res.newlyHidden).toBe(3);
    expect(res.totalHidden).toBe(3);

    expect(document.querySelector<HTMLElement>('#product-box')!.style.display).not.toBe('none');
    expect(document.querySelector<HTMLElement>('.spin-wheel-overlay')!.style.display).toBe('none');
    expect(document.querySelector<HTMLElement>('.flash-deal-timer')!.style.display).toBe('none');
    expect(document.querySelector<HTMLElement>('.promo-popup')!.style.display).toBe('none');

    // Restoring removes hiding cleanly
    const restored = restorePageGimmicks();
    expect(restored).toBe(3);
    expect(document.querySelector<HTMLElement>('.spin-wheel-overlay')!.style.display).toBe('');
  });
});
