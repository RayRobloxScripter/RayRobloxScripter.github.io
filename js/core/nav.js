// The top bar (and the bottom tab bar on phones) shared by the menu pages.
import { el, esc, $, avatarColor, initials, toast } from './ui.js';
import { ME, signOut } from './auth.js';
import { watchRequests, accept, decline } from './friends.js';
import { watchInvites, dismissInvite } from './servers.js';
import { ADMINS } from './moderation.js';
import { watchWallet, fmtCoins } from './wallet.js';
import { mountPartyWidget } from './party.js';
import * as S from './settings-store.js';
import { attachSuggest } from './search-suggest.js';

export function renderNav(active = '') {
  const host = document.getElementById('nav');
  if (!host) return;
  const name = ME?.profile?.username || 'Player';
  host.className = 'topbar';
  host.innerHTML = `
    <a class="brand" href="/index.html" aria-label="Playerr"><span class="logo-mark">P</span><span class="brand-name">layerr</span></a>
    <nav class="tabs">
      <a href="/index.html" class="${active === 'home' ? 'on' : ''}">Home</a>
      <a href="/studio.html" class="${active === 'create' ? 'on' : ''}">Create</a>
      <a href="/friends.html" class="${active === 'friends' ? 'on' : ''}">Friends <b class="badge hide" id="reqBadge"></b></a>
      <a href="/private.html" class="${active === 'private' ? 'on' : ''}">Private Rooms</a>
      <a href="/play.html?house=me">My House</a>
      <a href="/shop.html" class="${active === 'shop' ? 'on' : ''}">Shop</a>
    </nav>
    <form class="search" id="navSearch" role="search"><input name="q" placeholder="Search rooms" aria-label="Search rooms" autocomplete="off"></form>
    <a class="coin-pill" href="/shop.html" id="coinPill" title="Your coins — open the Avatar Shop">🪙 <span>…</span></a>
    <div class="me" id="meBtn" tabindex="0" role="button" aria-label="Account menu">
      <span class="pfp" style="background:${avatarColor(ME?.pid)}">${esc(initials(name))}</span><span class="me-name">${esc(name)}</span>
    </div>`;
  const q = new URLSearchParams(location.search).get('q');
  if (q) host.querySelector('input[name=q]').value = q;
  attachSuggest(host.querySelector('#navSearch'));         // rooms slide down as you type, plus "Search with AI"
  const menu = el('div', { class: 'menu hide' });
  menu.innerHTML = `<a href="/profile.html?u=${encodeURIComponent(ME?.pid || '')}">Profile</a><a href="/settings.html">Settings</a><a href="/studio.html">My rooms</a>${ADMINS.includes(ME?.pid) ? '<a href="/mod.html">🛡️ Moderation</a>' : ''}<button id="soBtn">Sign out</button>`;
  host.append(menu);
  const toggle = () => menu.classList.toggle('hide');
  host.querySelector('#meBtn').onclick = toggle;
  host.querySelector('#meBtn').onkeydown = e => { if (e.key === 'Enter') toggle(); };
  document.addEventListener('click', e => { if (!host.contains(e.target)) menu.classList.add('hide'); });
  menu.querySelector('#soBtn').onclick = () => signOut();

  // Bottom tab bar for phones
  if (!document.querySelector('.bottombar')) {
    document.body.append(el('nav', { class: 'bottombar', html: `
      <a href="/index.html" class="${active === 'home' ? 'on' : ''}"><span>🏠</span>Home</a>
      <a href="/studio.html" class="${active === 'create' ? 'on' : ''}"><span>🛠️</span>Create</a>
      <a href="/friends.html" class="${active === 'friends' ? 'on' : ''}"><span>👥</span>Friends</a>
      <a href="/private.html" class="${active === 'private' ? 'on' : ''}"><span>🔒</span>Private</a>
      <a href="/shop.html" class="${active === 'shop' ? 'on' : ''}"><span>🪙</span>Shop</a>` }));
  }
  if (ME && !ME.offline) { mountPartyWidget(); watchIncoming(); watchGameInvites(); watchWallet(w => document.querySelectorAll('#coinPill span, #railCoins').forEach(e => { e.textContent = fmtCoins(w.bal); })); }
  // fetch the other menu pages ahead of time, so switching is instant (not the game or Studio — those are heavy)
  if (!document.querySelector('script[type=speculationrules]') && HTMLScriptElement.supports?.('speculationrules')) {
    const sr = document.createElement('script'); sr.type = 'speculationrules';
    sr.textContent = JSON.stringify({ prefetch: [{ where: { and: [{ href_matches: '/*' }, { not: { href_matches: '/play*' } }, { not: { href_matches: '/studio*' } }] }, eagerness: 'moderate' }] });
    document.head.append(sr);
  }
}

let seen = new Set(JSON.parse(sessionStorage.getItem('playerr.seenReqs') || '[]'));
function watchIncoming() {
  watchRequests(reqs => {
    const b = $('#reqBadge');
    if (b) { b.textContent = reqs.length; b.classList.toggle('hide', !reqs.length); }
    reqs.filter(q => !seen.has(q.pid)).forEach(q => {
      seen.add(q.pid);
      if (S.get('notifySound')) ping();
      toast(`${q.n || 'Someone'} sent you a friend request`, { actions: [
        { label: 'Decline', onClick: () => decline(q.pid) },
        { label: 'Accept', primary: true, onClick: () => accept(q.pid).then(() => toast('You’re now friends with ' + (q.n || 'them'))) },
      ] });
    });
    sessionStorage.setItem('playerr.seenReqs', JSON.stringify([...seen]));
  });
}
// "X invited you to Y" — Join or Decline, on any page
let invitesOn = false;
function watchGameInvites() {
  if (invitesOn || location.pathname.startsWith('/private')) return; invitesOn = true;
  watchInvites(inv => {
    if (S.get('notifySound')) ping();
    toast(`${inv.n || 'Someone'} invited you to ${inv.title}${inv.server ? ' (' + inv.server + ')' : ''}`, { ms: 30000, actions: [
      { label: 'Decline', onClick: () => dismissInvite(inv.id) },
      { label: 'Join', primary: true, onClick: async () => { await dismissInvite(inv.id); location.href = inv.link; } },
    ] });
  });
}
export function ping() {
  try {
    const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain();
    o.frequency.value = 880; o.type = 'sine'; g.gain.setValueAtTime(0.0001, a.currentTime);
    g.gain.exponentialRampToValueAtTime(0.15, a.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + 0.35);
    o.frequency.exponentialRampToValueAtTime(1320, a.currentTime + 0.12);
    o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + 0.4);
  } catch {}
}
