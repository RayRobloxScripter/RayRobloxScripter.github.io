// The purchase dialog (avatar shop and game passes): what you get, the price, your balance, and
// Cancel / Buy. The Buy button only switches on after 3 seconds, so nobody buys something by accident.
import { el, esc } from './ui.js';
import { balance, fmtCoins } from './wallet.js';

export const PASS_NOTE = 'This cannot be reversed unless it has been a transaction of more than 500 coins and the game gets deleted or made private (or the perks for this pass get removed) in the next month';

// → Promise<boolean> (true = they pressed Buy)
export function confirmPurchase({ title, subtitle, icon, iconBg, perks = [], price, note }) {
  return new Promise(resolve => {
    const bal = balance(), enough = bal >= price;
    const back = el('div', { class: 'modal-back buy-back' });
    const box = el('div', { class: 'modal buy-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Buy ' + title });
    box.innerHTML = `
      <div class="buy-head"><div class="buy-icon" style="background:${iconBg || 'linear-gradient(135deg,var(--acc),var(--acc2))'}">${esc(icon || '🎟️')}</div>
        <div><h2>${esc(title)}</h2>${subtitle ? `<div class="dim small">${esc(subtitle)}</div>` : ''}</div></div>
      ${perks.length ? `<div class="buy-perks"><div class="buy-label">You get</div><ul>${perks.map(p => `<li>✓ ${esc(p)}</li>`).join('')}</ul></div>` : ''}
      <div class="buy-price"><div><span class="dim">Price</span><b>🪙 ${fmtCoins(price)}</b></div><div><span class="dim">Your balance</span><b class="${enough ? '' : 'bad'}">🪙 ${fmtCoins(bal)}</b></div>
        <div><span class="dim">After buying</span><b>🪙 ${fmtCoins(Math.max(0, bal - price))}</b></div></div>
      ${note ? `<p class="buy-note">${esc(note)}</p>` : ''}
      ${enough ? '' : `<p class="buy-short">You need 🪙 ${fmtCoins(price - bal)} more coins. Earn coins by playing games and claiming your daily bonus.</p>`}
      <div class="buy-btns"><button class="btn ghost" data-a="cancel">Cancel</button><button class="btn primary" data-a="buy" disabled>Buy (3)</button></div>`;
    back.append(box); document.body.append(back);
    requestAnimationFrame(() => back.classList.add('in'));
    const buy = box.querySelector('[data-a=buy]');
    let left = 3;
    const timer = setInterval(() => {
      left--;
      if (left > 0) buy.textContent = `Buy (${left})`;
      else { clearInterval(timer); buy.textContent = 'Buy'; buy.disabled = !enough; }
    }, 1000);
    const done = v => { clearInterval(timer); back.remove(); removeEventListener('keydown', key); resolve(v); };
    const key = e => { if (e.key === 'Escape') done(false); };
    addEventListener('keydown', key);
    box.querySelector('[data-a=cancel]').onclick = () => done(false);
    back.onclick = e => { if (e.target === back) done(false); };
    buy.onclick = () => { if (!buy.disabled) done(true); };
  });
}
