/**
 * Shadow-DOM-isolated floating Trust Pill rendered on supported product pages
 * (Temu, AliExpress, DHgate) when `settings.showPageBadge` is enabled.
 *
 * Security & polish invariants:
 * - Zero `innerHTML` with untrusted marketplace text (strict `textContent` only).
 * - Isolated inside a ShadowRoot so store stylesheets never distort the pill
 *   and MarketSage styles never leak onto the host page.
 * - Unobtrusive, collapsible, and dismissible with a single click.
 */

const HOST_ID = 'marketsage-trust-pill-host';

export interface TrustBadgePayload {
  safetyScore: number;
  sellerTrust: number;
  warnings: string[];
  trueDeliveredPrice?: number;
  itemPrice?: number;
  actionTip?: string;
  gimmicksHiddenCount?: number;
}

function bandFor(score: number): { label: string; bg: string; dot: string } {
  if (score >= 80) return { label: 'Looks Good', bg: '#143628', dot: '#52b788' };
  if (score >= 60) return { label: 'Check Details', bg: '#1f4e3d', dot: '#95d5b2' };
  if (score >= 40) return { label: 'Caution', bg: '#7c4700', dot: '#fbbf24' };
  return { label: 'High Risk', bg: '#8a1c14', dot: '#fca5a5' };
}

export function removeTrustBadge(): void {
  const existing = document.getElementById(HOST_ID);
  if (existing && existing.parentNode) {
    existing.parentNode.removeChild(existing);
  }
}

export function renderTrustBadge(payload: TrustBadgePayload): void {
  if (typeof document === 'undefined' || !document.body) return;
  removeTrustBadge();

  const score = Math.max(0, Math.min(100, Math.round(payload.safetyScore)));
  const band = bandFor(score);

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.style.position = 'fixed';
  host.style.right = '16px';
  host.style.bottom = '16px';
  host.style.zIndex = '2147483640';
  host.style.fontFamily =
    '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

  const shadow = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;

  const styleEl = document.createElement('style');
  styleEl.textContent = `
    .ms-wrap { display:flex; flex-direction:column; align-items:flex-end; gap:8px; }
    .ms-pill {
      display:inline-flex; align-items:center; gap:8px;
      padding:8px 13px; border-radius:999px; border:1px solid rgba(255,255,255,0.22);
      background:${band.bg}; color:#f7f5f0; font-size:12.5px; font-weight:700;
      box-shadow:0 8px 24px rgba(0,0,0,0.28); cursor:pointer;
      font-variant-numeric:tabular-nums;
    }
    .ms-pill:hover { filter:brightness(1.08); }
    .ms-dot { width:9px; height:9px; border-radius:50%; background:${band.dot}; flex-shrink:0; }
    .ms-sub { font-weight:500; opacity:0.88; font-size:11.5px; }
    .ms-close {
      margin-left:2px; background:rgba(255,255,255,0.16); color:#fff;
      border:none; border-radius:50%; width:18px; height:18px; line-height:16px;
      font-size:12px; cursor:pointer; padding:0;
    }
    .ms-card {
      width:280px; background:#f7f5f0; color:#19221e;
      border:1px solid #c9c4b8; border-radius:12px; padding:12px;
      box-shadow:0 14px 36px rgba(0,0,0,0.28); font-size:12px; line-height:1.45;
      display:none;
    }
    .ms-card.open { display:block; }
    .ms-card-head { display:flex; justify-content:space-between; align-items:center; margin-bottom:6px; font-weight:800; color:#143628; }
    .ms-tip { background:#e6f2ec; border:1px solid #b7d7c7; border-radius:7px; padding:6px 8px; margin-top:8px; font-size:11.5px; color:#143628; }
    .ms-list { margin:6px 0 0; padding-left:16px; color:#5c3c00; }
    .ms-list li { margin-bottom:4px; }
    .ms-foot { margin-top:8px; font-size:10.5px; color:#4b5a53; }
  `;
  shadow.appendChild(styleEl);

  const wrap = document.createElement('div');
  wrap.className = 'ms-wrap';

  const card = document.createElement('div');
  card.className = 'ms-card';
  card.setAttribute('role', 'region');
  card.setAttribute('aria-label', 'MarketSage quick summary');

  const cardHead = document.createElement('div');
  cardHead.className = 'ms-card-head';
  const titleSpan = document.createElement('span');
  titleSpan.textContent = `MarketSage · Safety ${score}/100`;
  const trustSpan = document.createElement('span');
  trustSpan.textContent = `Seller ${Math.round(payload.sellerTrust)}/100`;
  cardHead.appendChild(titleSpan);
  cardHead.appendChild(trustSpan);
  card.appendChild(cardHead);

  if (typeof payload.trueDeliveredPrice === 'number' && payload.trueDeliveredPrice > 0) {
    const deliv = document.createElement('div');
    deliv.textContent = `Est. delivered price (w/ shipping): $${payload.trueDeliveredPrice.toFixed(2)}`;
    deliv.style.fontWeight = '700';
    deliv.style.marginBottom = '4px';
    card.appendChild(deliv);
  }

  if (typeof payload.gimmicksHiddenCount === 'number' && payload.gimmicksHiddenCount > 0) {
    const calmNote = document.createElement('div');
    calmNote.textContent = `Calm Mode: quietly hid ${payload.gimmicksHiddenCount} spin-wheel / countdown gimmick${payload.gimmicksHiddenCount === 1 ? '' : 's'}.`;
    calmNote.style.fontSize = '11px';
    calmNote.style.color = '#2d6a4f';
    calmNote.style.fontWeight = '600';
    calmNote.style.marginBottom = '4px';
    card.appendChild(calmNote);
  }

  if (payload.warnings.length > 0) {
    const ul = document.createElement('ul');
    ul.className = 'ms-list';
    for (const w of payload.warnings.slice(0, 4)) {
      const li = document.createElement('li');
      li.textContent = w;
      ul.appendChild(li);
    }
    card.appendChild(ul);
  } else {
    const ok = document.createElement('div');
    ok.textContent = 'No scam flags detected from visible listing signals.';
    ok.style.color = '#1b6b3a';
    ok.style.fontWeight = '600';
    card.appendChild(ok);
  }

  if (payload.actionTip) {
    const tip = document.createElement('div');
    tip.className = 'ms-tip';
    tip.textContent = payload.actionTip;
    card.appendChild(tip);
  }

  const foot = document.createElement('div');
  foot.className = 'ms-foot';
  foot.textContent = 'Press Ctrl+Shift+M (or Cmd+Shift+M) for profit calc & full report.';
  card.appendChild(foot);

  const pill = document.createElement('button');
  pill.type = 'button';
  pill.className = 'ms-pill';
  pill.setAttribute('aria-expanded', 'false');
  pill.setAttribute('aria-label', `MarketSage safety score ${score} out of 100 — ${band.label}`);

  const dot = document.createElement('span');
  dot.className = 'ms-dot';
  const mainText = document.createElement('span');
  mainText.textContent = `MS ${score}`;
  const subText = document.createElement('span');
  subText.className = 'ms-sub';
  subText.textContent =
    payload.warnings.length > 0
      ? `· ${payload.warnings.length} alert${payload.warnings.length === 1 ? '' : 's'}`
      : `· ${band.label}`;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'ms-close';
  closeBtn.textContent = '×';
  closeBtn.setAttribute('aria-label', 'Dismiss MarketSage pill');
  closeBtn.addEventListener('click', e => {
    e.stopPropagation();
    removeTrustBadge();
  });

  pill.appendChild(dot);
  pill.appendChild(mainText);
  pill.appendChild(subText);
  if (typeof payload.gimmicksHiddenCount === 'number' && payload.gimmicksHiddenCount > 0) {
    const calmTag = document.createElement('span');
    calmTag.className = 'ms-sub';
    calmTag.textContent = `· ${payload.gimmicksHiddenCount} cleaned`;
    pill.appendChild(calmTag);
  }
  if (typeof payload.trueDeliveredPrice === 'number' && payload.trueDeliveredPrice > 0) {
    const priceTag = document.createElement('span');
    priceTag.className = 'ms-sub';
    priceTag.textContent = `· $${payload.trueDeliveredPrice.toFixed(2)} ship incl.`;
    pill.appendChild(priceTag);
  }
  pill.appendChild(closeBtn);

  pill.addEventListener('click', () => {
    const isOpen = card.classList.toggle('open');
    pill.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  });

  wrap.appendChild(card);
  wrap.appendChild(pill);
  shadow.appendChild(wrap);
  document.body.appendChild(host);
}
