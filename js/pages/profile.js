// A player's profile: their 3D avatar, friend button, friends and rooms.
import { pageDone, pageFail } from '../core/page-loader.js';
import { reportDialog } from '../core/moderation.js';
import { requireAccount, ME } from '../core/auth.js';
import { $, el, esc, spinner, toast, timeAgo, avatarColor, initials } from '../core/ui.js';
import { renderNav } from '../core/nav.js';
import { applyDeviceClass } from '../core/device.js';
import { val } from '../core/firebase.js';
import { relation, sendRequest, accept, decline, cancelRequest, unfriend, listFriends } from '../core/friends.js';
import { byOwner } from '../core/rooms.js';
import { roomCard } from '../core/cards.js';
import { avatarPreview } from '../core/avatar-preview.js';
import { modal } from '../core/ui.js';
import { watchWallet, giftCoins, giftable, balance, fmtCoins, START } from '../core/wallet.js';
import { OFFLINE } from '../core/config.js';

const page = $('#page');

async function main() {
  await requireAccount();
  applyDeviceClass(); renderNav('');
  const pid = new URLSearchParams(location.search).get('u') || ME.pid;
  page.innerHTML = spinner();
  const p = await val(`profiles/${pid}`).catch(() => null);
  if (!p || !p.username || (p.deactivated && pid !== ME.pid)) { page.innerHTML = '<div class="empty">This player doesn’t exist, or their account is deactivated.</div>'; return; }
  document.title = p.username + ' · Playerr';
  const st = await val(`status/${pid}`).catch(() => null);
  page.innerHTML = `<div class="layout2"><div>
      <div class="profile-head"><span class="pfp" style="background:${avatarColor(pid)}">${esc(initials(p.username))}</span>
        <div><h1 style="margin:0">${esc(p.username)}</h1><div class="dim"><span class="dot ${st?.online ? 'on' : ''}"></span>${st?.online ? (st.room ? 'Playing ' + esc(st.room.name) : 'Online') : st?.at ? 'Last online ' + timeAgo(st.at) : 'Offline'}</div>
        <div class="dim small">Joined ${new Date(p.createdAt || Date.now()).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</div>
        <div class="row" id="acts" style="margin-top:.7rem"></div></div></div>
      <section class="section"><h2>Rooms</h2><div class="grid" id="rooms">${spinner()}</div></section>
      <section class="section"><h2>Friends</h2><div class="flist" id="friends">${spinner()}</div></section>
    </div><aside class="side"><div class="avatar-view" id="av"></div></aside></div>`;
  avatarPreview($('#av'), p.avatar || {});
  const acts = $('#acts');
  if (pid === ME.pid) acts.append(el('a', { class: 'btn ghost', href: '/settings.html#avatar' }, 'Edit avatar'), el('a', { class: 'btn ghost', href: '/settings.html' }, 'Settings'));
  else {
    const paint = async () => {
      const rel = await relation(pid); acts.innerHTML = '';
      const b = (label, cls, fn) => { const x = el('button', { class: 'btn ' + cls }, label); x.onclick = async () => { try { await fn(); paint(); } catch (e) { toast(e.message, { kind: 'bad' }); } }; acts.append(x); };
      if (rel === 'friends') b('Friends ✓ · Unfriend', 'ghost', () => unfriend(pid));
      else if (rel === 'sent') b('Cancel request', 'ghost', () => cancelRequest(pid));
      else if (rel === 'received') { b('Accept friend request', 'primary', () => accept(pid)); b('Decline', 'ghost', () => decline(pid)); }
      else if (p.prefs?.friendReqs === 'nobody') acts.append(el('span', { class: 'dim small', text: 'Not accepting friend requests' }));
      else b('Add friend', 'primary', () => sendRequest(pid).then(() => toast('Friend request sent')));
      acts.append(el('a', { class: 'btn ghost', href: '/play.html?house=' + encodeURIComponent(pid) }, '🏡 Visit house'));
      if (st?.online && st.room?.id) acts.append(el('a', { class: 'btn ghost', href: (st.room.id.startsWith('w_') ? '/play.html?world=' + st.room.id.slice(2) : '/play.html?room=' + st.room.id) + (st.room.server ? '&server=' + st.room.server : '') }, 'Join game'));
      if (!OFFLINE) { const g = el('button', { class: 'btn ghost' }, '🎁 Gift coins'); g.onclick = () => giftDialog(pid, p.username); acts.append(g); }
      const rep = el('button', { class: 'btn ghost', title: 'Report this player' }, '🚩 Report'); rep.onclick = () => reportDialog({ type: 'player', target: pid, targetName: p.username }); acts.append(rep);
    };
    paint();
  }
  byOwner(pid).then(rs => { const g = $('#rooms'); g.innerHTML = ''; rs = rs.filter(r => r.public !== false || pid === ME.pid); if (!rs.length) g.innerHTML = '<div class="empty">No rooms yet.</div>'; rs.forEach(r => g.append(roomCard(r))); }).catch(() => { $('#rooms').innerHTML = ''; });
  listFriends(pid).then(fr => { const box = $('#friends'); box.innerHTML = ''; if (!fr.length) box.innerHTML = '<div class="dim small">No friends yet.</div>'; fr.forEach(f => box.append(el('a', { class: 'frow', href: '/profile.html?u=' + f.pid, html: `<span class="pfp" style="background:${avatarColor(f.pid)}">${esc(initials(f.username))}</span><div class="grow"><div class="fname">${esc(f.username)}</div></div>` }))); }).catch(() => {});
}
// 🎁 send coins (your 100 starter coins always stay with you)
function giftDialog(pid, name) {
  watchWallet(() => {});
  const body = el('div');
  const paint = () => {
    const can = giftable();
    body.innerHTML = `<p class="dim small" style="margin-top:0">You have 🪙 <b>${fmtCoins(balance())}</b>. You can gift up to 🪙 <b>${fmtCoins(can)}</b> — your ${START} starter coins can’t be gifted.</p>
      <input class="input" type="number" id="gAmt" min="1" step="1" max="${Math.max(1, can)}" value="${Math.min(50, Math.max(1, can))}" aria-label="Coins to gift">
      <div class="field-msg bad" id="gMsg" style="min-height:1.2em"></div>`;
  };
  paint();
  modal({ title: `🎁 Gift coins to ${name}`, body, actions: [{ label: 'Cancel' }, { label: 'Send gift', primary: true, onClick: async (close, btn) => {
    const n = Number(body.querySelector('#gAmt').value), msg = body.querySelector('#gMsg');
    btn.disabled = true;
    try { await giftCoins(pid, n); toast(`You gifted 🪙 ${fmtCoins(n)} to ${name}!`, { kind: 'good' }); }
    catch (e) { msg.textContent = /permission/i.test(e.message) ? 'The gift was refused (your starter coins can’t be gifted).' : e.message; btn.disabled = false; return false; }
  } }] });
}
main().then(pageDone).catch(e => { pageFail(e);  page.innerHTML = `<div class="empty">${esc(e.message)}</div>`; });
