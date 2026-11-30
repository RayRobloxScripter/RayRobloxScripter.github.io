// Studio → Passes: make game passes for your room (name, icon, price in coins, perks). Your scripts give
// the perks: if (await game.passes.owns('VIP')) game.player.setSpeed(24)
import { el, esc, toast, confirmBox } from '../core/ui.js';
import { listPasses, savePass, removePerks, deletePass, cleanPrice, fmtCoins } from '../core/passes.js';
import { OFFLINE } from '../core/config.js';

export function passesPanel(host, getRoomId) {
  const render = async () => {
    const rid = getRoomId();
    host.innerHTML = `<div class="panel-head">Game passes</div><div class="panel-body props" id="ppBody"></div>`;
    const body = host.querySelector('#ppBody');
    if (OFFLINE) { body.innerHTML = '<p class="dim small" style="padding:.7rem">Sign in to sell game passes.</p>'; return; }
    if (!rid) { body.innerHTML = '<p class="dim small" style="padding:.7rem">Publish your room first, then you can sell game passes in it.</p>'; return; }
    body.innerHTML = `<p class="dim small" style="padding:.2rem .7rem">Players buy passes with coins. You get 90% of the price; 10% is removed. Give the perks in your script: <code>if (await game.passes.owns('VIP')) …</code></p>
      <div id="ppList"></div><div style="padding:.6rem .7rem"><button class="btn sm primary" id="ppNew">＋ New pass</button></div>`;
    const list = await listPasses(rid);
    const box = body.querySelector('#ppList');
    if (!list.length) box.innerHTML = '<p class="dim small" style="padding:0 .7rem">No passes yet.</p>';
    for (const p of list) {
      const c = el('div', { class: 'pp-item' });
      c.innerHTML = `<div class="row" style="gap:.5rem;align-items:center"><span style="font-size:1.4rem">${esc(p.icon || '🎟️')}</span><div class="grow"><b>${esc(p.name)}</b><div class="dim small">🪙 ${fmtCoins(p.price)}${p.removed ? ' · perks removed' : ` · ${p.perks.length} perk${p.perks.length === 1 ? '' : 's'}`}</div></div></div>
        <div class="row" style="gap:.3rem;margin-top:.4rem;flex-wrap:wrap"><button class="btn sm ghost" data-a="edit">Edit</button>${p.removed ? '' : '<button class="btn sm ghost" data-a="perks">Remove perks</button>'}<button class="btn sm danger" data-a="del">Delete</button></div>`;
      c.querySelector('[data-a=edit]').onclick = () => form(rid, p);
      c.querySelector('[data-a=perks]')?.addEventListener('click', async () => {
        if (!(await confirmBox('Remove this pass’s perks?', 'Buyers keep the pass, but anyone who paid more than 500 coins in the last 30 days can get a full refund (taken back from your coins).', 'Remove perks', true))) return;
        await removePerks(rid, p.id); toast('Perks removed'); render();
      });
      c.querySelector('[data-a=del]').onclick = async () => {
        if (!(await confirmBox('Delete this pass?', 'Nobody can buy it any more. Anyone who paid more than 500 coins in the last 30 days can get a full refund (taken back from your coins).', 'Delete', true))) return;
        await deletePass(rid, p.id); toast('Pass deleted'); render();
      };
      box.append(c);
    }
    body.querySelector('#ppNew').onclick = () => form(rid, null);
  };
  const form = (rid, p) => {
    const body = host.querySelector('#ppBody');
    body.innerHTML = `<div style="padding:.5rem .7rem;display:grid;gap:.55rem">
      <label class="dim small">Icon (an emoji)</label><input class="input" id="fIcon" maxlength="4" value="${esc(p?.icon || '⭐')}">
      <label class="dim small">Name</label><input class="input" id="fName" maxlength="40" value="${esc(p?.name || 'VIP')}">
      <label class="dim small">Price in coins (whole tens, 10 – 100,000)</label><input class="input" id="fPrice" type="number" min="10" max="100000" step="10" value="${p?.price || 100}">
      <label class="dim small">Perks — one per line (shown when people buy it)</label><textarea class="input" id="fPerks" rows="5" maxlength="700">${esc((p?.perks || ['2× walk speed', 'Access to the VIP room']).join('\n'))}</textarea>
      <div class="row" style="gap:.5rem;justify-content:flex-end"><button class="btn sm ghost" id="fCancel">Cancel</button><button class="btn sm primary" id="fSave">Save pass</button></div></div>`;
    body.querySelector('#fCancel').onclick = render;
    body.querySelector('#fSave').onclick = async () => {
      const name = body.querySelector('#fName').value.trim();
      if (!name) return toast('Give the pass a name');
      const price = cleanPrice(body.querySelector('#fPrice').value);
      try {
        await savePass(rid, p?.id, { name, icon: body.querySelector('#fIcon').value.trim() || '🎟️', price, perks: body.querySelector('#fPerks').value.split('\n') });
        toast(`Saved — 🪙 ${fmtCoins(price)}`, { kind: 'good' }); render();
      } catch (e) { toast('Couldn’t save: ' + e.message, { kind: 'bad' }); }
    };
  };
  render();
  return { refresh: render };
}
