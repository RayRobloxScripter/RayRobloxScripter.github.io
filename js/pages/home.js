// Home: a big welcome with your 3D character, your friends, what you played last, Playerr worlds and
// rows of popular and new rooms (scroll sideways; "See all" opens the full list). Also search results
// (?q=) and the full lists (?list=popular|new).
import { pageDone, pageFail } from '../core/page-loader.js';
import { requireAccount, ME } from '../core/auth.js';
import { OFFLINE } from '../core/config.js';
import { $, el, esc, spinner, fmtCount, avatarColor, initials } from '../core/ui.js';
import { renderNav } from '../core/nav.js';
import { applyDeviceClass, isMobile } from '../core/device.js';
import { search, popular, newest, getRoom } from '../core/rooms.js';
import { listFriends, watchRequests } from '../core/friends.js';
import { PREMADE, thumbFor } from '../worlds/index.js';
import { roomCard } from '../core/cards.js';
import { liveCount, playerCount, serverKey } from '../core/servers.js';
import { ACTS } from '../core/party-acts.js';
import { sayWho } from '../core/access.js';
import { val } from '../core/firebase.js';
import * as S from '../core/settings-store.js';
import { isAdmin } from '../core/moderation.js';
import { watchParty } from '../core/party.js';
import { attachSuggest, aiSearch } from '../core/search-suggest.js';
import { liveStreams, watchLink } from '../engine/stream.js';

const page = $('#page'), qs = new URLSearchParams(location.search);
const ROW = 30, ALL = 100;

async function main() {
  await requireAccount();
  applyDeviceClass(); renderNav('home');
  if (qs.get('ai')) { aiResults(qs.get('ai')); return; }       // don't hold the page loader while Dash streams
  if (qs.get('q')) return results(qs.get('q'));
  if (qs.get('list')) return fullList(qs.get('list'));
  document.body.classList.add('home2-body');
  const name = ME?.profile?.username || 'Player';
  const collage = PREMADE.map(w => `url('${thumbFor(w.id)}')`).join(',');
  page.className = 'home2';
  page.innerHTML = `
    <aside class="rail" aria-label="Main menu">
      <a class="rail-logo" href="/index.html" title="Playerr"><span class="logo-mark">P</span></a>
      <a class="on" href="/index.html" title="Home"><span>🏠</span><em>Home</em></a>
      <a href="/studio.html" title="Create"><span>🛠️</span><em>Create</em></a>
      <a href="/friends.html" title="Friends"><span>👥</span><em>Friends</em><b class="badge hide" id="railReq"></b></a>
      <a href="/private.html" title="Private Rooms"><span>🔒</span><em>Private</em></a>
      <a href="/play.html?house=me" title="My house"><span>🏡</span><em>House</em></a>
      <a href="/shop.html" title="Avatar Shop"><span>🪙</span><em id="railCoins">Shop</em></a>
      <a href="#party" id="railParty" title="Party"><span>🎉</span><em>Party</em><b class="badge hide" id="railPartyN"></b></a>
      <a href="/profile.html?u=${encodeURIComponent(ME?.pid || '')}" title="Profile"><span class="pfp" style="background:${avatarColor(ME?.pid)}">${esc(initials(name))}</span><em>Profile</em></a>
      <div class="grow"></div>
      ${isAdmin() ? '<a href="/mod.html" title="Moderation"><span>🛡️</span><em>Mod</em></a>' : ''}
      <a href="/settings.html" title="Settings"><span>⚙️</span><em>Settings</em></a>
    </aside>
    <div class="hmain">
      <section class="hhero">
        <div class="hhero-bg" style="background-image:${collage}"></div>
        <div class="hhero-top">
          <form class="hsearch" id="hSearch" role="search"><input name="q" placeholder="Search rooms" aria-label="Search rooms" autocomplete="off"><button aria-label="Search">⌕</button></form>
          <a class="hbell" href="/friends.html" title="Friend requests">🔔<b class="badge hide" id="bellReq"></b></a>
          <a class="coin-pill hcoins" href="/shop.html" id="coinPill">🪙 <span>…</span></a>
        </div>
        <div class="hhero-text">
          <div class="wordmark" aria-label="Playerr"><span class="logo-mark">P</span>LAYERR</div>
          <h1>Home</h1>
          <p>Welcome back, <b>${esc(name)}</b>!</p>
        </div>
        <div class="hhero-avatar" id="hAvatar" title="Your character — drag to spin"></div>
      </section>
      <section class="hsec"><div class="hsec-head"><h2>Friends <span class="dim" id="frCount"></span></h2><a href="/friends.html">See all ›</a></div><div class="hfriends" id="fr">${spinner()}</div></section>
      <section class="hsec" id="liveSec" style="display:none"><div class="hsec-head"><h2><span class="live-pill sm"><span class="live-dot"></span>LIVE</span> Streams</h2><span class="dim small">Watch people playing right now</span></div><div class="hrow" id="live"></div></section>
      <section class="hsec" id="hpSec" style="display:none"><div class="hsec-head"><h2>House parties 🎉</h2><span class="dim small">Going on right now</span></div><div class="hrow" id="hp"></div></section>
      <section class="hsec" id="contSec" style="display:none"><div class="hsec-head"><h2>Continue playing 🎮</h2></div><div class="hrow" id="cont"></div></section>
      <section class="hsec"><div class="hsec-head"><h2>Playerr worlds</h2><span class="dim small">Premade by Playerr</span></div><div class="hrow" id="pre"></div></section>
      <section class="hsec"><div class="hsec-head"><h2>Popular rooms</h2><a href="/index.html?list=popular">See all ›</a></div><div class="hrow" id="pop">${spinner()}</div></section>
      <section class="hsec"><div class="hsec-head"><h2>New rooms</h2><a href="/index.html?list=new">See all ›</a></div><div class="hrow" id="new">${spinner()}</div></section>
    </div>`;
  $('#railParty').onclick = e => { e.preventDefault(); dispatchEvent(new CustomEvent('playerr:party-toggle', { detail: { rail: true } })); };
  if (!OFFLINE) watchParty(p => {
    const n = p ? Object.keys(p.members || {}).length : 0, b = $('#railPartyN'), item = $('#railParty');
    if (b) { b.textContent = n; b.classList.toggle('hide', !p); }
    item?.classList.toggle('on', !!p);
  });
  attachSuggest($('#hSearch'));
  rowArrows();
  // your character, spinning slowly (not on small phones, to save battery)
  if (!(isMobile() && innerWidth < 520)) import('../core/avatar-preview.js').then(m => m.avatarPreview($('#hAvatar'), S.myAvatar())).catch(() => {});
  // Playerr worlds
  for (const w of PREMADE.slice(0, 6)) { const c = tile({ title: w.name, by: 'Playerr', img: thumbFor(w.id), bg: w.gradient, href: '/play.html?world=' + w.id, tag: w.tags[0] }); $('#pre').append(c); if (!OFFLINE) liveCount('w_' + w.id).then(n => n && c.querySelector('.ht-stats').insertAdjacentHTML('afterbegin', `<span>👤 ${fmtCount(n)}</span>`)); }
  continuePlaying();
  if (!OFFLINE) { liveRow(); setInterval(liveRow, 30000); partyRow(); setInterval(partyRow, 30000); }
  if (OFFLINE) { $('#pop').innerHTML = $('#new').innerHTML = '<div class="empty">Offline preview — sign in to see rooms.</div>'; $('#fr').innerHTML = ''; return; }
  watchRequests(reqs => { for (const id of ['#railReq', '#bellReq']) { const b = $(id); if (b) { b.textContent = reqs.length; b.classList.toggle('hide', !reqs.length); } } });
  const fillRow = (sel, rooms) => { const g = $(sel); g.innerHTML = ''; if (!rooms.length) g.innerHTML = '<div class="empty">No rooms yet — be the first to publish one!</div>'; rooms.forEach(rm => g.append(roomTile(rm))); };
  popular(ROW).then(r => fillRow('#pop', r)).catch(() => fillRow('#pop', []));
  newest(ROW).then(r => fillRow('#new', r)).catch(() => fillRow('#new', []));
  friendsRow();
}

// a game tile like the ones in the screenshot: picture, name and creator over it, stats underneath
function tile({ title, by, img, bg, href, tag, likes, visits }) {
  const a = el('a', { class: 'htile', href });
  a.innerHTML = `<div class="ht-img" style="background:${img ? `url('${esc(img)}') center/cover, ` : ''}${bg || 'linear-gradient(135deg,#1c2230,#2a3346)'}">${tag ? `<span class="ht-tag">${esc(tag)}</span>` : ''}
      <div class="ht-over"><div class="ht-title">${esc(title)}</div><div class="ht-by">By ${esc(by || 'someone')}</div></div></div>
    <div class="ht-stats">${likes != null ? `<span>👍 ${fmtCount(likes)}</span>` : ''}${visits != null ? `<span>▶ ${fmtCount(visits)}</span>` : ''}</div>`;
  return a;
}
// 🔴 Streams: people live right now
// parties at public houses, plus your friends' friends-only ones (the database only lets you see those you could walk into)
async function partyRow() {
  if (document.hidden) return; await (told ||= sayWho());
  const day = Date.now() - 864e5, [all, fr] = await Promise.all([val('houseParties').catch(() => null), listFriends().catch(() => [])]);
  const list = Object.entries(all || {}).map(([pid, p]) => ({ pid, ...p })), seen = new Set(list.map(p => p.pid)), mates = new Set(fr.map(f => f.pid));
  await Promise.all(fr.filter(f => f.status?.online && !seen.has(f.pid)).slice(0, 40).map(async f => { const p = await val(`houses/${f.pid}/party`).catch(() => null); if (p) list.push({ pid: f.pid, ...p }); }));
  const ok = list.filter(p => p.pid !== ME.pid && ACTS[p.act] && p.at > day).sort((a, b) => mates.has(b.pid) - mates.has(a.pid) || b.at - a.at).slice(0, 12);
  $('#hpSec').style.display = ok.length ? '' : 'none';
  $('#hp').replaceChildren(...ok.map(p => {
    const a = ACTS[p.act], t = tile({ title: `Party at ${p.n}’s house`, by: p.n, img: /^[a-z]{1,20}$/.test(p.h) ? `/img/homes/home_${p.h}.jpg` : null, href: `/play.html?house=${encodeURIComponent(p.pid)}${p.s ? '&server=' + encodeURIComponent(p.s) : ''}`, tag: `${a.icon} ${a.name}` });
    playerCount(serverKey('h_' + p.pid, p.s)).then(n => n && t.querySelector('.ht-stats').insertAdjacentHTML('afterbegin', `<span>👤 ${fmtCount(n)} there</span>`)).catch(() => {}); if (mates.has(p.pid)) t.querySelector('.ht-stats').insertAdjacentHTML('beforeend', '<span>👥 Friend</span>'); return t;
  }));
}
let told = null;
async function liveRow() {
  const list = await liveStreams().catch(() => []), box = $('#live'); if (!box) return;
  $('#liveSec').style.display = list.length ? '' : 'none';
  box.innerHTML = '';
  for (const s of list.slice(0, 12)) {
    const w = String(s.rk).startsWith('w_') ? PREMADE.find(x => 'w_' + x.id === s.rk) : null;
    const t = tile({ title: s.title || s.room, by: s.n, img: w ? thumbFor(w.id) : null, bg: w?.gradient, href: watchLink(s.id), tag: '🔴 LIVE' });
    t.classList.add('live');
    if (!w) getRoom(s.rk).then(rm => { if (rm?.thumb) t.querySelector('.ht-img').style.backgroundImage = `url('${rm.thumb}')`; }).catch(() => {});
    box.append(t);
  }
}
const roomTile = rm => tile({ title: rm.name, by: rm.ownerName, img: rm.thumb, href: '/room.html?id=' + rm.id, likes: rm.likes || 0, visits: rm.visits || 0, tag: rm.maxPlayers ? `Up to ${rm.maxPlayers}` : null });

// your friends as round avatars: green = online, blue = in a game (click to join them)
async function friendsRow() {
  const box = $('#fr');
  const list = await listFriends().catch(() => []);
  $('#frCount').textContent = list.length ? `(${list.length})` : '';
  box.innerHTML = '';
  const add = el('a', { class: 'hfriend', href: '/friends.html', html: `<span class="hf-pic hf-add">＋</span><span class="hf-name">Add friends</span>` });
  box.append(add);
  list.sort((a, b) => (b.status?.room ? 2 : b.status?.online ? 1 : 0) - (a.status?.room ? 2 : a.status?.online ? 1 : 0));
  for (const f of list) {
    const on = f.status?.online, room = f.status?.room;
    const href = on && room?.id ? (room.id.startsWith('w_') ? '/play.html?world=' + room.id.slice(2) : '/play.html?room=' + room.id) + (room.server ? '&server=' + room.server : '') : '/profile.html?u=' + f.pid;
    const a = el('a', { class: 'hfriend', href, title: on ? (room ? `Playing ${room.name} — click to join` : 'Online') : 'Offline' });
    a.innerHTML = `<span class="hf-pic" style="background:${avatarColor(f.pid)}">${esc(initials(f.username))}${on ? `<i class="hf-dot ${room ? 'game' : ''}">${room ? '🎮' : ''}</i>` : ''}</span>
      <span class="hf-name">${esc(f.username)}</span><span class="hf-sub">${on ? (room ? esc(room.name) : 'Online') : ''}</span>`;
    box.append(a);
  }
}

// games you played recently (remembered on this device)
async function continuePlaying() {
  let recent = [];
  try { recent = JSON.parse(localStorage.getItem('playerr.recent') || '[]'); } catch {}
  if (!recent.length) return;
  $('#contSec').style.display = '';
  const row = $('#cont');
  for (const g of recent.slice(0, 12)) {
    if (g.key.startsWith('w_')) {
      const w = PREMADE.find(x => 'w_' + x.id === g.key); if (!w) continue;
      row.append(tile({ title: w.name, by: 'Playerr', img: thumbFor(w.id), bg: w.gradient, href: '/play.html?world=' + w.id, tag: w.tags[0] }));
    } else {
      const t = tile({ title: g.name || 'Room', by: '…', href: '/room.html?id=' + g.key }); row.append(t);
      if (!OFFLINE) getRoom(g.key).then(rm => { if (!rm) return t.remove(); t.replaceWith(roomTile(rm)); }).catch(() => {});
    }
  }
}

// ‹ › buttons on each row (desktop)
function rowArrows() {
  document.querySelectorAll('.hrow').forEach(row => {
    const wrap = el('div', { class: 'hrow-wrap' }); row.replaceWith(wrap); wrap.append(row);
    for (const [dir, t] of [[-1, '‹'], [1, '›']]) {
      const b = el('button', { class: 'hrow-btn ' + (dir < 0 ? 'l' : 'r'), 'aria-label': dir < 0 ? 'Scroll left' : 'Scroll right', text: t });
      b.onclick = () => row.scrollBy({ left: dir * row.clientWidth * 0.85, behavior: 'smooth' });
      wrap.append(b);
    }
  });
}

// "See all": the full list (up to 100)
async function fullList(kind) {
  const title = kind === 'new' ? 'New rooms' : 'Popular rooms';
  page.innerHTML = `<div class="section-head"><h2>${title}</h2><a class="dim small" href="/index.html">‹ Back to Home</a></div><div class="grid" id="res">${spinner()}</div>`;
  const rooms = OFFLINE ? [] : await (kind === 'new' ? newest(ALL) : popular(ALL)).catch(() => []);
  const g = $('#res'); g.innerHTML = '';
  if (!rooms.length) g.innerHTML = '<div class="empty">No rooms yet.</div>';
  rooms.forEach(rm => g.append(roomCard(rm)));
}

async function results(q) {
  page.innerHTML = `<div class="section-head"><h2>Results for “${esc(q)}”</h2><a class="dim small" href="/index.html">Clear</a></div><div class="grid" id="res">${spinner('Searching…')}</div>`;
  const pre = PREMADE.filter(w => (w.name + ' ' + w.desc + ' ' + w.tags.join(' ')).toLowerCase().includes(q.toLowerCase()));
  const rooms = OFFLINE ? [] : await search(q).catch(() => []);
  const g = $('#res'); g.innerHTML = '';
  pre.forEach(w => g.append(roomCard(w, { premade: true })));
  rooms.forEach(rm => g.append(roomCard(rm)));
  if (!pre.length && !rooms.length) g.innerHTML = `<div class="empty">No rooms match “${esc(q)}”. Try another word, or <a href="/studio.html" style="color:var(--acc)">make it yourself</a>.</div>`;
}

// "Search with AI": Dash reads the room list and picks the ones that fit what you asked for (streamed in)
async function aiResults(q) {
  const nav = document.querySelector('#navSearch input'); if (nav) nav.value = q;
  page.innerHTML = `<div class="ai-head"><div class="ai-badge">✨ Dash</div><h2>“${esc(q)}”</h2><a class="dim small" href="/index.html?q=${encodeURIComponent(q)}">Normal search instead</a></div>
    <div class="ai-answer"><div class="ai-status" id="aiStatus"><span class="ai-orb"></span><span>Searching for rooms<span class="ai-dots"><i>.</i><i>.</i><i>.</i></span></span></div><div class="ai-text hide" id="aiText"></div></div>
    <div class="ai-grid" id="aiGrid"></div>`;
  const status = $('#aiStatus'), text = $('#aiText'), grid = $('#aiGrid');
  let n = 0, started = false;
  const begin = () => { if (started) return; started = true; status.querySelector('span:last-child').firstChild.textContent = 'Found some rooms'; status.classList.add('found'); text.classList.remove('hide'); };
  try {
    const { picks } = await aiSearch(q, {
      onText: t => { if (!t) return; begin(); text.innerHTML = esc(t).replace(/\n/g, '<br>') + '<span class="ai-caret"></span>'; },
      onPick: ({ room, why }) => {
        begin();
        const c = el('a', { class: 'ai-card', href: room.href, style: { animationDelay: (n++ % 6) * 60 + 'ms' } });
        const img = room.premade ? thumbFor(room.id.slice(2)) : room.thumb;
        c.innerHTML = `<div class="ai-img" style="background:${img ? `url('${esc(img)}') center/cover, ` : ''}${room.gradient || 'linear-gradient(135deg,#1c2230,#2a3346)'}"></div>
          <div class="ai-body"><div class="ai-name">${esc(room.name)}</div><div class="ai-by">${esc(room.by ? 'by ' + room.by : '')} · up to ${room.players || '?'} players</div>${why ? `<div class="ai-why">${esc(why)}</div>` : ''}</div>`;
        grid.append(c);
      },
    });
    text.querySelector('.ai-caret')?.remove();
    status.remove();
    if (!picks) grid.innerHTML = `<div class="empty">Dash couldn’t find a room like that yet. Try different words, or <a href="/studio.html" style="color:var(--acc)">make it yourself</a>!</div>`;
  } catch (e) {
    status.classList.add('bad');
    status.innerHTML = `<span>😕</span><span>${esc(e.status === 429 ? 'You’ve used all your AI searches for today. They reset at midnight (UTC).' : e.message)}</span>`;
    grid.innerHTML = `<a class="btn ghost" href="/index.html?q=${encodeURIComponent(q)}">Search normally instead</a>`;
  }
}

main().then(pageDone).catch(e => { pageFail(e);  console.error(e); page.innerHTML = `<div class="empty">Something went wrong: ${esc(e.message)}</div>`; });
