// Friends: requests (accept / decline), your friends with what they're playing, and finding players by name.
import { pageDone, pageFail } from '../core/page-loader.js';
import { requireAccount, ME } from '../core/auth.js';
import { $, el, esc, spinner, toast, avatarColor, initials } from '../core/ui.js';
import { renderNav } from '../core/nav.js';
import { applyDeviceClass } from '../core/device.js';
import { val } from '../core/firebase.js';
import { watchRequests, accept, decline, listFriends, sendRequest, relation, unfriend } from '../core/friends.js';

const page = $('#page');
const row = (pid, name, sub = '') => el('div', { class: 'frow', html: `<a href="/profile.html?u=${encodeURIComponent(pid)}" class="row grow" style="flex-wrap:nowrap"><span class="pfp" style="background:${avatarColor(pid)}">${esc(initials(name))}</span><div class="grow"><div class="fname">${esc(name)}</div><div class="fsub">${sub}</div></div></a>` });

async function main() {
  await requireAccount();
  applyDeviceClass(); renderNav('friends');
  page.innerHTML = `<h1>Friends</h1>
    <div class="card" style="margin-top:1rem"><h2 style="font-size:1.05rem">Find a player</h2><form class="row" id="find"><input class="input grow" id="fq" placeholder="Exact username" maxlength="20" style="flex:1"><button class="btn primary">Search</button></form><div id="fres" style="margin-top:.6rem"></div></div>
    <section class="section"><h2>Friend requests</h2><div class="flist card" id="reqs">${spinner()}</div></section>
    <section class="section"><h2>Your friends</h2><div class="flist card" id="list">${spinner()}</div></section>`;
  $('#find').onsubmit = async e => {
    e.preventDefault();
    const q = $('#fq').value.trim().toLowerCase(), out = $('#fres'); out.innerHTML = '';
    if (!q) return;
    const pid = await val(`usernames/${q}`).catch(() => null);
    const p = pid && await val(`profiles/${pid}`);
    if (!p || p.deactivated) { out.innerHTML = '<div class="dim small">No player with that username.</div>'; return; }
    const r = row(pid, p.username); out.append(r);
    if (pid === ME.pid) return;
    const rel = await relation(pid), b = el('button', { class: 'btn sm primary' }, rel === 'friends' ? 'Friends ✓' : rel === 'sent' ? 'Request sent' : rel === 'received' ? 'Accept' : 'Add friend');
    b.disabled = rel === 'friends' || rel === 'sent';
    b.onclick = async () => { try { rel === 'received' ? await accept(pid) : await sendRequest(pid); b.textContent = rel === 'received' ? 'Friends ✓' : 'Request sent'; b.disabled = true; } catch (err) { toast(err.message, { kind: 'bad' }); } };
    r.append(b);
  };
  watchRequests(reqs => {
    const box = $('#reqs'); box.innerHTML = '';
    if (!reqs.length) box.innerHTML = '<div class="dim small" style="padding:.4rem">No friend requests right now.</div>';
    reqs.forEach(q => {
      const r = row(q.pid, q.n || 'Player', 'wants to be friends');
      const a = el('button', { class: 'btn sm primary' }, 'Accept'), d = el('button', { class: 'btn sm ghost' }, 'Decline');
      a.onclick = () => accept(q.pid).then(() => { toast('You’re now friends with ' + (q.n || 'them')); load(); });
      d.onclick = () => decline(q.pid);
      r.append(a, d); box.append(r);
    });
  });
  const load = async () => {
    const fr = await listFriends().catch(() => []), box = $('#list'); box.innerHTML = '';
    if (!fr.length) box.innerHTML = '<div class="dim small" style="padding:.4rem">No friends yet. Find someone above, or add people you meet in games from the menu (☰ → Players).</div>';
    fr.forEach(f => {
      const on = f.status?.online, room = f.status?.room;
      const r = row(f.pid, f.username, `<span class="dot ${on ? 'on' : ''}"></span>${on ? (room ? 'Playing ' + esc(room.name) : 'Online') : 'Offline'}`);
      if (on && room?.id) r.append(el('a', { class: 'btn sm primary', href: (room.id.startsWith('w_') ? '/play.html?world=' + room.id.slice(2) : '/play.html?room=' + room.id) + (room.server ? '&server=' + room.server : '') }, 'Join'));
      const u = el('button', { class: 'btn sm ghost' }, 'Unfriend'); u.onclick = async () => { await unfriend(f.pid); r.remove(); }; r.append(u);
      box.append(r);
    });
  };
  load();
}
main().then(pageDone).catch(e => { pageFail(e);  page.innerHTML = `<div class="empty">${esc(e.message)}</div>`; });
