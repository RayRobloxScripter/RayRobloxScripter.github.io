// Avatar Shop: your coins and daily bonus, the paid avatars (3D preview, Buy / Equip), and your game pass
// purchases (with refunds when one qualifies).
import { requireAccount, ME } from '../core/auth.js';
import { OFFLINE } from '../core/config.js';
import { $, el, esc, spinner, toast, timeAgo } from '../core/ui.js';
import { renderNav } from '../core/nav.js';
import { applyDeviceClass } from '../core/device.js';
import * as S from '../core/settings-store.js';
import { SKINS } from '../engine/skins.js';
import { EMOTES, emoteItem } from '../engine/character.js';
import { PETS, petItem, petPreview } from '../engine/pets.js';
import { watchWallet, balance, fmtCoins, dailyReady, dailyIn, claimDaily, buyAvatar, ownedAvatars, ownedPasses, refundReason, refund, REFUND_MIN } from '../core/wallet.js';
import { confirmPurchase } from '../core/purchase.js';
import { dailyList } from '../core/daily.js';
import { pageDone, pageFail } from '../core/page-loader.js';

const page = $('#page');
let owned = {}, selected = Object.keys(SKINS)[0], preview = null;

async function main() {
  await requireAccount();
  applyDeviceClass(); renderNav('shop');
  if (S.get('avatarSkin')) selected = S.get('avatarSkin');
  page.innerHTML = `
    <div class="shop-top">
      <div><h1>Avatar Shop</h1><p class="dim">Spend coins on special avatars. Earn coins by playing: Playerr gives you 🪙 5 for every 2 minutes in a game, plus a daily bonus and daily tasks.</p></div>
      <div class="shop-wallet"><div class="coins-big">🪙 <b id="bal">…</b></div><button class="btn primary" id="daily">Daily bonus</button></div>
    </div>
    <section class="section" id="dailyTasks"><div class="section-head"><h2>Daily tasks</h2><span class="dim small">Up to 🪙 500 a day. They count while you play and pay out by themselves.</span></div><div id="dailyBox"></div></section>
    <div class="shop-main">
      <div class="shop-stage"><div class="shop-preview" id="pv"></div><div class="shop-pinfo" id="pinfo"></div></div>
      <div class="shop-grid" id="grid"></div>
    </div>
    <section class="section" id="pets"><div class="section-head"><h2>Pets</h2><span class="dim small">Your pet follows you in every game and everyone sees it · press P in a game for a trick</span></div>
      <div class="pet-wrap"><div class="pet-stage"><div id="petStage" class="pet-canvas"></div><div class="pet-info" id="petInfo"></div></div><div class="pet-grid" id="petGrid"></div></div></section>
    <section class="section" id="emotes"><div class="section-head"><h2>Emotes</h2><span class="dim small">Press G in a game to use them · click one to try it on the preview</span></div><div class="emote-grid" id="emoteGrid"></div></section>
    <section class="section"><div class="section-head"><h2>Your game passes</h2><span class="dim small">Passes over 🪙 ${REFUND_MIN} can be refunded within 30 days if the game is deleted, made private or the perks are removed</span></div><div id="passes">${spinner()}</div></section>`;
  const paintWallet = () => {
    $('#bal').textContent = fmtCoins(balance());
    const d = $('#daily'), ready = dailyReady();
    d.disabled = !ready || OFFLINE;
    d.textContent = ready ? '🎁 Claim 🪙 50 daily bonus' : `🎁 Next bonus in ${Math.ceil(dailyIn() / 3600e3)}h`;
    paintInfo();
  };
  $('#dailyBox').append(dailyList());
  watchWallet(paintWallet);
  $('#daily').onclick = async () => { try { await claimDaily(); toast('You got 🪙 50!', { kind: 'good' }); } catch (e) { toast(e.message, { kind: 'bad' }); } };
  owned = OFFLINE ? {} : await ownedAvatars();
  import('../core/avatar-preview.js').then(m => { preview = m.avatarPreview($('#pv'), { ...S.myAvatar(), s: selected }); });
  grid(); paintInfo(); paintWallet(); emotes(); pets();
  if (location.hash === '#pets') setTimeout(() => $('#pets').scrollIntoView({ behavior: 'smooth' }), 300);
  if (location.hash === '#emotes') setTimeout(() => $('#emotes').scrollIntoView({ behavior: 'smooth' }), 300);
  passes();
}

function grid() {
  const g = $('#grid'); g.innerHTML = '';
  for (const [id, s] of Object.entries(SKINS)) {
    const eq = S.get('avatarSkin') === id;
    const c = el('button', { class: 'skin-card' + (id === selected ? ' sel' : ''), 'aria-label': s.name });
    c.innerHTML = `<div class="skin-art" style="background:${s.bg}"><span>${s.icon}</span>${eq ? '<i class="skin-badge">Wearing</i>' : owned[id] ? '<i class="skin-badge own">Owned</i>' : ''}</div>
      <div class="skin-name">${esc(s.name)}</div><div class="skin-price">${owned[id] ? 'Owned' : '🪙 ' + fmtCoins(s.price)}</div>`;
    c.onclick = () => { selected = id; preview?.set({ ...S.myAvatar(), s: id }); grid(); paintInfo(); };
    g.append(c);
  }
}
function paintInfo() {
  const s = SKINS[selected], box = $('#pinfo'); if (!box) return;
  const has = owned[selected], wearing = S.get('avatarSkin') === selected;
  box.innerHTML = `<h2>${s.icon} ${esc(s.name)}</h2><div class="dim small">Based on the ${esc({ soldier: 'Vanguard', michelle: 'Michelle', avatar: 'Riley', vegas: 'Big Vegas', clown: 'Clown', goblin: 'Goblin', xbot: 'X Bot' }[s.m])} character</div>
    <div class="row" style="margin-top:.8rem;gap:.5rem;flex-wrap:wrap"></div>`;
  const row = box.querySelector('.row');
  if (wearing) row.append(btn('Take off', 'ghost', () => { S.set('avatarSkin', ''); toast('Back to your normal avatar'); grid(); paintInfo(); }));
  else if (has) row.append(btn('Wear it', 'primary', () => { S.set('avatarSkin', selected); toast(`You’re now wearing ${s.name}!`, { kind: 'good' }); grid(); paintInfo(); }));
  else row.append(btn(`Buy for 🪙 ${fmtCoins(s.price)}`, 'primary', () => buy(selected)));
}
const btn = (label, cls, fn) => { const b = el('button', { class: 'btn ' + cls }, label); b.onclick = fn; return b; };

async function buy(id) {
  const s = SKINS[id];
  if (OFFLINE) return toast('Sign in to buy avatars.');
  const ok = await confirmPurchase({ title: s.name, subtitle: 'Avatar from the Playerr Shop', icon: s.icon, iconBg: s.bg, price: s.price,
    perks: [`Wear ${s.name} in every game`, 'Other players see it too', 'Yours to keep forever'], note: 'Shop purchases are final and can’t be undone.' });
  if (!ok) return;
  try { await buyAvatar(id, s.price); owned[id] = true; S.set('avatarSkin', id); toast(`You bought ${s.name} — you’re wearing it now!`, { kind: 'good' }); grid(); paintInfo(); }
  catch (e) { toast('Couldn’t buy it: ' + (/permission/i.test(e.message) ? 'the purchase was refused.' : e.message), { kind: 'bad' }); }
}

// emotes: free ones everyone has, paid ones bought with coins (kept with the avatars: ownedAvatars/<pid>/emote_<id>)
function emotes() {
  const g = $('#emoteGrid'); g.innerHTML = '';
  for (const e of EMOTES) {
    const has = !e.price || owned[emoteItem(e.id)];
    const c = el('div', { class: 'emote-card' + (has ? ' own' : '') });
    c.innerHTML = `<button class="ec-try" title="Try it on the preview"><span class="ec-icon">${e.icon}</span><b>${esc(e.label)}</b></button><div class="ec-foot">${!e.price ? '<span class="dim small">Free</span>' : has ? '<span class="ec-owned">Owned ✓</span>' : ''}</div>`;
    c.querySelector('.ec-try').onclick = () => { preview?.emote?.(e.id); $('#pv').scrollIntoView({ behavior: 'smooth', block: 'center' }); };
    if (!has) c.querySelector('.ec-foot').append(btn(`🪙 ${fmtCoins(e.price)}`, 'sm primary', () => buyEmote(e)));
    g.append(c);
  }
}
async function buyEmote(e) {
  if (OFFLINE) return toast('Sign in to buy emotes.');
  const ok = await confirmPurchase({ title: e.label + ' emote', subtitle: 'Emote from the Playerr Shop', icon: e.icon, price: e.price,
    perks: ['Use it in every game (G opens the emote wheel)', 'Other players see it too', 'Yours to keep forever'], note: 'Shop purchases are final and can’t be undone.' });
  if (!ok) return;
  try { await buyAvatar(emoteItem(e.id), e.price); owned[emoteItem(e.id)] = true; toast(`You got the ${e.label} emote! Press G in a game to use it.`, { kind: 'good' }); emotes(); preview?.emote?.(e.id); }
  catch (err) { toast('Couldn’t buy it: ' + (/permission/i.test(err.message) ? 'the purchase was refused.' : err.message), { kind: 'bad' }); }
}

// pets: two free ones, the rest bought with coins (kept with the avatars: ownedAvatars/<pid>/pet_<id>)
let petSel = null, petStage = null;
function pets() {
  const g = $('#petGrid'); g.innerHTML = '';
  petStage ??= petPreview($('#petStage'));
  petSel ??= S.get('pet') && PETS[S.get('pet')] ? S.get('pet') : 'dog';
  for (const p of Object.values(PETS)) {
    const has = !p.price || owned[petItem(p.id)], wearing = S.get('pet') === p.id;
    const c = el('button', { class: 'pet-card' + (p.id === petSel ? ' sel' : '') + (has ? ' own' : ''), 'aria-label': p.name });
    c.innerHTML = `<span class="pc-icon">${p.icon}</span><b>${esc(p.name)}</b><span class="pc-price">${wearing ? 'With you ✓' : has ? (p.price ? 'Owned' : 'Free') : '🪙 ' + fmtCoins(p.price)}</span>`;
    c.onclick = () => { petSel = p.id; pets(); };
    g.append(c);
  }
  petStage.show(petSel, 'idle');
  const p = PETS[petSel], has = !p.price || owned[petItem(p.id)], wearing = S.get('pet') === p.id, info = $('#petInfo');
  info.innerHTML = `<h3>${p.icon} ${esc(p.name)}</h3><div class="dim small">${p.fly ? 'Flies beside you' : 'Walks along with you'} · dances when you dance</div><div class="row" style="gap:.5rem;margin-top:.6rem;flex-wrap:wrap"></div>`;
  const row = info.querySelector('.row');
  if (wearing) row.append(btn('Leave at home', 'ghost', () => { S.set('pet', ''); toast(`${p.name} is staying home`); pets(); }));
  else if (has) row.append(btn('Take with me', 'primary', () => { S.set('pet', p.id); toast(`${p.name} will follow you in every game! 🐾`, { kind: 'good' }); petStage.show(p.id, 'dance'); pets(); }));
  else row.append(btn(`Adopt for 🪙 ${fmtCoins(p.price)}`, 'primary', () => buyPet(p)));
  row.append(btn('▶ Trick', 'ghost', () => petStage.show(p.id, Math.random() < 0.5 ? 'dance' : 'gesture-positive')));
}
async function buyPet(p) {
  if (OFFLINE) return toast('Sign in to adopt pets.');
  const ok = await confirmPurchase({ title: p.name, subtitle: 'Pet from the Playerr Shop', icon: p.icon, price: p.price,
    perks: ['Follows you in every game', 'Other players see it too', 'Press P for tricks', 'Yours to keep forever'], note: 'Shop purchases are final and can’t be undone.' });
  if (!ok) return;
  try { await buyAvatar(petItem(p.id), p.price); owned[petItem(p.id)] = true; S.set('pet', p.id); toast(`You adopted ${p.name}! It’ll follow you in every game. 🐾`, { kind: 'good' }); petStage.show(p.id, 'dance'); pets(); }
  catch (e) { toast('Couldn’t adopt it: ' + (/permission/i.test(e.message) ? 'the purchase was refused.' : e.message), { kind: 'bad' }); }
}

async function passes() {
  const box = $('#passes');
  if (OFFLINE) { box.innerHTML = '<div class="empty">Sign in to see your passes.</div>'; return; }
  const list = Object.values(await ownedPasses()).sort((a, b) => (b.at || 0) - (a.at || 0));
  box.innerHTML = list.length ? '' : '<div class="empty">No game passes yet. Rooms with passes show them on their page.</div>';
  for (const o of list) {
    const row = el('div', { class: 'frow card', style: { marginBottom: '.5rem' } });
    row.innerHTML = `<span class="pfp" style="background:linear-gradient(135deg,var(--acc),var(--acc2))">🎟️</span><div class="grow"><div class="fname">${esc(o.name || o.pass)}</div>
      <div class="fsub">🪙 ${fmtCoins(o.price)} · ${timeAgo(o.at)}${o.refunded ? ' · refunded' : ''}</div></div>`;
    const go = el('a', { class: 'btn sm ghost', href: '/room.html?id=' + encodeURIComponent(o.rid) }, 'Room'); row.append(go);
    if (!o.refunded) refundReason(o).then(why => {
      if (!why) return;
      const b = el('button', { class: 'btn sm primary', title: why }, 'Get refund');
      b.onclick = async () => { b.disabled = true; try { await refund(o); toast(`Refunded 🪙 ${fmtCoins(o.price)} (${why.toLowerCase()})`, { kind: 'good' }); passes(); } catch (e) { toast('Refund refused: ' + e.message, { kind: 'bad' }); b.disabled = false; } };
      row.append(b);
    });
    box.append(row);
  }
}

main().then(pageDone).catch(e => { pageFail(e); console.error(e); page.innerHTML = `<div class="empty">${esc(e.message)}</div>`; });
