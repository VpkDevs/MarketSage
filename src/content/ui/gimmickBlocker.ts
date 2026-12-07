/**
 * Calm-Mode Gimmick & Dark-Pattern Blocker for Temu, AliExpress & DHgate.
 *
 * Quietly hides manipulative on-page distractions (slot-machine spin wheels,
 * "claim $100 cash", lucky draws, fake countdown urgency timers, and pop-up
 * reward overlays) while strictly protecting essential shopping controls
 * (product title, price, add-to-cart, buy button, cart items, and checkout).
 *
 * Non-destructive: sets `data-ms-gimmick-hidden="true"` + `display: none` so
 * toggling the feature off in Settings restores everything cleanly.
 */

const BLOCKED_ATTR = 'data-ms-gimmick-hidden';
const ORIGINAL_DISPLAY_ATTR = 'data-ms-orig-display';

const GIMMICK_TEXT_PATTERNS: RegExp[] = [
  /spin\s+(?:the\s+)?wheel/i,
  /lucky\s+(?:spin|wheel|draw)/i,
  /claim\s+(?:your\s+)?(?:\$?\d+\s*)?(?:cash|credit|reward|free\s+gift)/i,
  /win\s+(?:up\s+to\s+)?\$\d+/i,
  /(?:free\s+gifts?|pick\s+\d+\s+free)\s*(?:today|now|waiting)/i,
  /invite\s+\d*\s*friends?\s+to\s+(?:win|get|claim)/i,
  /(?:fishland|farmland|hat\s*trick)\s*(?:reward|credit|free)?/i,
  /scratch\s+(?:and|&)\s+win/i,
  /(?:offer|flash\s+deal|lightning\s+deal)\s+ends\s+in\s+\d{1,2}\s*:\s*\d{2}/i,
  /hurry!\s*only\s+\d+\s+left/i
];

const GIMMICK_SELECTOR_HINTS = [
  '[class*="spin-wheel"]',
  '[class*="lucky-wheel"]',
  '[class*="prize-wheel"]',
  '[class*="cash-reward"]',
  '[class*="free-gift-modal"]',
  '[class*="countdown-timer"]',
  '[class*="flash-deal-timer"]',
  '[data-countdown]',
  '[data-gimmick-banner]'
];

/** Protect core commerce containers so we NEVER hide real checkout/cart/product info. */
function containsProtectedCommerceElement(el: Element): boolean {
  if (el.id === 'marketsage-trust-pill-host') return true;
  if (el.tagName === 'BODY' || el.tagName === 'HTML' || el.tagName === 'MAIN') return true;
  if (
    el.querySelector(
      'h1, .product-title, .product-title-text, .product-name, .product-price, .product-price-value, [data-pl="product-price"], form[action*="checkout"], [data-cart-checkout]'
    )
  ) {
    return true;
  }
  const textLen = (el.textContent || '').trim().length;
  // Never hide massive root layout wrappers
  if (textLen > 1200) return true;
  return false;
}

function matchesGimmickText(el: Element): boolean {
  const text = (el.textContent || '').trim();
  if (!text || text.length > 500) return false;
  return GIMMICK_TEXT_PATTERNS.some(pattern => pattern.test(text));
}

function hideElement(el: HTMLElement): boolean {
  if (el.getAttribute(BLOCKED_ATTR) === 'true') return false;
  el.setAttribute(ORIGINAL_DISPLAY_ATTR, el.style.display || '');
  el.setAttribute(BLOCKED_ATTR, 'true');
  el.style.setProperty('display', 'none', 'important');
  return true;
}

/**
 * Scan the active page DOM and quietly hide manipulative gimmicks.
 * Returns the number of newly hidden elements in this pass plus total hidden.
 */
export function hidePageGimmicks(root: ParentNode = document): {
  newlyHidden: number;
  totalHidden: number;
} {
  if (typeof document === 'undefined' || !root) {
    return { newlyHidden: 0, totalHidden: 0 };
  }

  let newlyHidden = 0;

  // 1. Selector-targeted gimmick widgets (spin wheels, countdown timers)
  for (const selector of GIMMICK_SELECTOR_HINTS) {
    try {
      const nodes = root.querySelectorAll<HTMLElement>(selector);
      for (const el of Array.from(nodes)) {
        if (!containsProtectedCommerceElement(el) && hideElement(el)) {
          newlyHidden += 1;
        }
      }
    } catch {
      // Ignore selector errors
    }
  }

  // 2. Modal overlays, fixed floating promo badges, and banners matching gimmick copy
  const candidates = root.querySelectorAll<HTMLElement>(
    '[role="dialog"], [aria-modal="true"], [class*="modal"], [class*="popup"], [class*="promo"], [class*="banner"], [class*="floating"], [data-promo]'
  );
  for (const el of Array.from(candidates)) {
    if (el.getAttribute(BLOCKED_ATTR) === 'true') continue;
    if (containsProtectedCommerceElement(el)) continue;
    if (matchesGimmickText(el) && hideElement(el)) {
      newlyHidden += 1;
    }
  }

  const totalHidden =
    typeof document !== 'undefined'
      ? document.querySelectorAll(`[${BLOCKED_ATTR}="true"]`).length
      : newlyHidden;

  return { newlyHidden, totalHidden };
}

/** Restore any elements previously hidden by Calm Mode. */
export function restorePageGimmicks(root: ParentNode = document): number {
  const hidden = root.querySelectorAll<HTMLElement>(`[${BLOCKED_ATTR}="true"]`);
  let restored = 0;
  for (const el of Array.from(hidden)) {
    const prev = el.getAttribute(ORIGINAL_DISPLAY_ATTR) || '';
    if (prev) {
      el.style.display = prev;
    } else {
      el.style.removeProperty('display');
    }
    el.removeAttribute(BLOCKED_ATTR);
    el.removeAttribute(ORIGINAL_DISPLAY_ATTR);
    restored += 1;
  }
  return restored;
}
