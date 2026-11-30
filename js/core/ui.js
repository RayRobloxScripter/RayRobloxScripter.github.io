// Small UI toolkit shared by every page: elements, toasts, modals, full-screen gates.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'html') e.innerHTML = v;
    else if (k === 'text') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
}

let toastBox;
export function toast(text, opts = {}) {
  if (!toastBox) { toastBox = el('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(toastBox); }
  const t = el('div', { class: 'toast ' + (opts.kind || '') }, el('span', { text }));
  if (opts.actions) {
    const row = el('div', { class: 'toast-actions' });
    opts.actions.forEach(a => row.append(el('button', { class: 'btn sm ' + (a.primary ? 'primary' : 'ghost'), onclick: () => { a.onClick?.(); t.remove(); } }, a.label)));
    t.append(row);
  }
  toastBox.append(t);
  requestAnimationFrame(() => t.classList.add('in'));
  const life = opts.ms ?? (opts.actions ? 12000 : 3800);
  setTimeout(() => { t.classList.remove('in'); setTimeout(() => t.remove(), 300); }, life);
  return t;
}

// modal({ title, body: string|Node, actions: [{label, primary, danger, onClick(close) → false keeps it open}], dismissable })
export function modal({ title, body, actions = [], dismissable = true, wide = false, cls = '' }) {
  return new Promise(resolve => {
    const back = el('div', { class: 'modal-back' });
    const card = el('div', { class: `modal ${wide ? 'wide' : ''} ${cls}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Dialog' });
    if (title) card.append(el('h2', { class: 'modal-title', text: title }));
    const content = el('div', { class: 'modal-body' });
    if (typeof body === 'string') content.innerHTML = body; else if (body) content.append(body);
    card.append(content);
    const close = v => { back.classList.remove('in'); setTimeout(() => back.remove(), 200); document.removeEventListener('keydown', onKey); resolve(v); };
    if (actions.length) {
      const row = el('div', { class: 'modal-actions' });
      actions.forEach(a => {
        const b = el('button', { class: `btn ${a.primary ? 'primary' : a.danger ? 'danger' : 'ghost'}` }, a.label);
        b.onclick = async () => { const res = a.onClick ? await a.onClick(close, b) : a.value; if (res !== false && back.isConnected) close(res ?? a.value); };
        row.append(b);
      });
      card.append(row);
    }
    const onKey = e => { if (e.key === 'Escape' && dismissable) close(null); };
    document.addEventListener('keydown', onKey);
    back.onclick = e => { if (e.target === back && dismissable) close(null); };
    back.append(card); document.body.append(back);
    requestAnimationFrame(() => { back.classList.add('in'); card.querySelector('input,textarea,button.primary')?.focus(); });
  });
}
export const confirmBox = (title, text, label = 'OK', danger = false) =>
  modal({ title, body: el('p', { text }), actions: [{ label: 'Cancel', value: false }, { label, value: true, primary: !danger, danger }] });

// A full-screen screen that blocks the page (sign in, banned, deactivated…). Returns {node, close}.
export function gate(html, cls = '') {
  document.querySelector('.gate')?.remove();
  const g = el('div', { class: 'gate ' + cls, html: `<div class="gate-card">${html}</div>` });
  document.body.append(g);
  document.body.classList.add('gated');
  dispatchEvent(new Event('playerr:gate'));
  return { node: g, close: () => { g.remove(); document.body.classList.remove('gated'); } };
}

export function spinner(text = 'Loading…') { return `<div class="spin-wrap"><div class="spinner"></div><div class="dim">${esc(text)}</div></div>`; }
export function timeAgo(t) {
  if (!t) return '';
  const s = Math.max(1, (Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  const u = [[31536000, 'year'], [2592000, 'month'], [86400, 'day'], [3600, 'hour'], [60, 'minute']];
  for (const [n, w] of u) if (s >= n) { const v = Math.floor(s / n); return `${v} ${w}${v > 1 ? 's' : ''} ago`; }
  return '';
}
export const fmtCount = n => (n = Number(n) || 0) >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K' : String(n);
export const randomId = (n = 20) => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('');
export function initials(name) { return (name || '?').slice(0, 2).toUpperCase(); }
export function avatarColor(seed) { let h = 0; for (const c of String(seed || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0; return `hsl(${h % 360} 60% 45%)`; }
