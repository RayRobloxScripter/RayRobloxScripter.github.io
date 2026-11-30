// Discover: featured premade worlds, popular and new rooms, search, and friends online.
import { requireAccount, ME } from '../core/auth.js';
import { OFFLINE } from '../core/config.js';
import { $, el, esc, spinner, fmtCount, timeAgo, avatarColor, initials } from '../core/ui.js';
import { renderNav } from '../core/nav.js';
import { applyDeviceClass } from '../core/device.js';
import { search, popular, newest } from '../core/rooms.js';
import { listFriends } from '../core/friends.js';
import { val } from '../core/firebase.js';
import { PREMADE, thumbFor } from '../worlds/index.js';
import { roomCard } from '../core/cards.js';

const page = $('#page');

async function liveCount(key) {
  try { const p = await val(`presence/${key}`); return Object.values(p || {}).filter(v => Date.now() - (v.t || 0) < 60000).length; } catch { return 0; }
}

async function main() {
  await requireAccount();
  applyDeviceClass(); renderNav('home');
  const q = new URLSearchParams(location.search).get('q');
  if (q) return results(q);
  const hero = PREMADE[0];
  page.innerHTML = `
    <section class="hero" id="hero" style="background-image:url('${thumbFor(hero.id)}'), ${hero.gradient}">
      <div class="tags">${hero.tags.map(t => `<span class="tag">${esc(t)}</span>`).join('')}</div>
      <h1>${esc(hero.name)}</h1><p>${esc(hero.desc)}</p>
      <div class="row"><a class="btn primary lg" href="/play.html?world=${hero.id}">▶ Play</a><a class="btn ghost lg" href="/studio.html">Create your own</a></div>
    </section>
    <div class="layout2" style="margin-top:1.2rem"><div>
      <section class="section"><div class="section-head"><h2>Playerr worlds</h2><span class="dim small">Realistic premade worlds</span></div><div class="grid" id="pre"></div></section>
      <section class="section"><div class="section-head"><h2>Popular rooms</h2></div><div class="grid" id="pop">${spinner()}</div></section>
      <section class="section"><div class="section-head"><h2>New rooms</h2></div><div class="grid" id="new">${spinner()}</div></section>
    </div><aside class="side">
      <div class="card"><div class="section-head" style="margin:0 0 .6rem"><h2 style="font-size:1.05rem">Friends</h2><a class="dim small" href="/friends.html">See all</a></div><div class="flist" id="fr">${spinner()}</div></div>
      <div class="card"><h2 style="font-size:1.05rem">Make something</h2><p class="dim small">Open Playerr Studio to build a world, add scripts with help from Dash Lite, and publish it.</p><a class="btn primary block" href="/studio.html">Open Studio</a></div>
    </aside></div>`;
  for (const w of PREMADE) { const c = roomCard(w, { premade: true }); $('#pre').append(c); if (!OFFLINE) liveCount('w_' + w.id).then(n => { if (n) c.querySelector('.rthumb').insertAdjacentHTML('beforeend', `<span class="players">● ${n} playing</span>`); }); }
  if (OFFLINE) { $('#pop').innerHTML = $('#new').innerHTML = '<div class="empty">Offline preview — sign in to see rooms.</div>'; $('#fr').innerHTML = ''; return; }
  const fill = async (sel, rooms) => { const g = $(sel); g.innerHTML = ''; if (!rooms.length) g.innerHTML = '<div class="empty">No rooms yet — be the first to publish one!</div>'; rooms.forEach(rm => g.append(roomCard(rm))); };
  popular(12).then(r => fill('#pop', r)).catch(() => fill('#pop', []));
  newest(12).then(r => fill('#new', r)).catch(() => fill('#new', []));
  listFriends().then(fr => {
    const box = $('#fr'); box.innerHTML = '';
    if (!fr.length) box.innerHTML = '<div class="dim small">No friends yet. Meet people in a room and send them a request from the menu (☰ → Players).</div>';
    fr.slice(0, 8).forEach(f => {
      const on = f.status?.online, room = f.status?.room;
      const row = el('a', { class: 'frow', href: room && room.id ? (room.id.startsWith('w_') ? '/play.html?world=' + room.id.slice(2) : '/room.html?id=' + room.id) : '/profile.html?u=' + f.pid });
      row.innerHTML = `<span class="pfp" style="background:${avatarColor(f.pid)}">${esc(initials(f.username))}</span><div class="grow"><div class="fname">${esc(f.username)}</div><div class="fsub"><span class="dot ${on ? 'on' : ''}"></span>${on ? (room ? 'Playing ' + esc(room.name) : 'Online') : 'Offline'}</div></div>`;
      box.append(row);
    });
  }).catch(() => { $('#fr').innerHTML = ''; });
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

main().catch(e => { console.error(e); page.innerHTML = `<div class="empty">Something went wrong: ${esc(e.message)}</div>`; });
