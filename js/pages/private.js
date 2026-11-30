// Private Rooms: your own private servers for any Playerr world or room. Choose who can join —
// everyone, only your friends, or only people you invite (they get a Join / Decline prompt).
import { pageDone, pageFail } from '../core/page-loader.js';
import { requireAccount, ME } from '../core/auth.js';
import { OFFLINE } from '../core/config.js';
import { $, el, esc, spinner, toast, confirmBox, timeAgo, avatarColor, initials } from '../core/ui.js';
import { renderNav } from '../core/nav.js';
import { applyDeviceClass } from '../core/device.js';
import { PREMADE } from '../worlds/index.js';
import { byOwner, getRoom } from '../core/rooms.js';
import { listFriends } from '../core/friends.js';
import { createPrivate, myPrivate, setMeta, deleteServer, invite, playerCount, linkFor, watchInvites, dismissInvite } from '../core/servers.js';

const page = $('#page'), qs = new URLSearchParams(location.search);
const ACCESS = { public: '🌍 Public — anyone with the link', friends: '👥 Friends only', invite: '✉️ Invited only' };
let friends = [];

async function gameName(rk) {
  if (rk.startsWith('w_')) return PREMADE.find(w => 'w_' + w.id === rk)?.name || 'Playerr world';
  return (await getRoom(rk).catch(() => null))?.name || 'Room';
}

async function main() {
  await requireAccount();
  applyDeviceClass(); renderNav('private');
  if (OFFLINE) { page.innerHTML = '<div class="empty">Sign in to make private rooms.</div>'; return; }
  page.innerHTML = `<h1>Private Rooms</h1><p class="dim">Your own private server for any world or room. Choose who can get in, invite friends, and kick anyone from inside the game (☰ → Players).</p>
    <section class="section" id="invSec" style="display:none"><div class="section-head"><h2>Invites for you</h2></div><div id="invites" class="flist"></div></section>
    <section class="section"><div class="section-head"><h2>New private room</h2></div><div class="card" id="create">${spinner()}</div></section>
    <section class="section"><div class="section-head"><h2>My private rooms</h2></div><div class="grid" id="mine">${spinner()}</div></section>`;
  watchInvites(inv => {
    $('#invSec').style.display = '';
    const row = el('div', { class: 'frow' });
    row.innerHTML = `<span class="pfp" style="background:${avatarColor(inv.by)}">${esc(initials(inv.n))}</span><div class="grow"><div class="fname">${esc(inv.n)} invited you to ${esc(inv.title)}</div><div class="fsub">${esc(inv.server || '')} · ${timeAgo(inv.at)}</div></div>`;
    const no = el('button', { class: 'btn sm ghost' }, 'Decline'), yes = el('a', { class: 'btn sm primary', href: inv.link }, 'Join');
    no.onclick = async () => { await dismissInvite(inv.id); row.remove(); };
    yes.onclick = () => dismissInvite(inv.id);
    row.append(no, yes); $('#invites').append(row);
  });
  friends = await listFriends().catch(() => []);
  createForm();
  renderMine();
}

async function createForm() {
  const box = $('#create');
  const mine = await byOwner(ME.pid).catch(() => []);
  const games = [...PREMADE.map(w => ({ rk: 'w_' + w.id, name: w.name + ' (Playerr world)' })), ...mine.map(r => ({ rk: r.id, name: r.name + ' (your room)' }))];
  const pre = qs.get('rk');
  if (pre && !games.some(g => g.rk === pre)) games.unshift({ rk: pre, name: await gameName(pre) });
  box.innerHTML = `<div class="qset" style="grid-template-columns:140px 1fr">
      <label for="pGame">Game</label><select class="input" id="pGame">${games.map(g => `<option value="${esc(g.rk)}" ${g.rk === pre ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select>
      <label for="pName">Name</label><input class="input" id="pName" maxlength="40" value="${esc(ME.profile.username)}’s room">
      <label>Who can join</label><div id="pAccess">${Object.entries(ACCESS).map(([k, l], i) => `<label class="row" style="gap:.5rem;margin:.2rem 0"><input type="radio" name="acc" value="${k}" ${i === 2 ? 'checked' : ''}> ${l}</label>`).join('')}</div>
      <label>Invite friends</label><div id="pFriends" class="flist">${friends.length ? '' : '<span class="dim small">No friends yet — add people from the Players list in a game.</span>'}</div>
    </div><div class="row" style="margin-top:1rem;justify-content:flex-end"><button class="btn primary" id="pCreate">Create private room</button></div>`;
  for (const f of friends) {
    box.querySelector('#pFriends').append(el('label', { class: 'frow', style: { cursor: 'pointer' }, html: `<input type="checkbox" value="${esc(f.pid)}"><span class="pfp" style="background:${avatarColor(f.pid)}">${esc(initials(f.username))}</span><div class="grow"><div class="fname">${esc(f.username)}</div><div class="fsub"><span class="dot ${f.status?.online ? 'on' : ''}"></span>${f.status?.online ? 'Online' : 'Offline'}</div></div>` }));
  }
  box.querySelector('#pCreate').onclick = async e => {
    const btn = e.target; btn.disabled = true;
    const rk = box.querySelector('#pGame').value, access = box.querySelector('input[name=acc]:checked').value;
    const invited = [...box.querySelectorAll('#pFriends input:checked')].map(i => i.value);
    if (access === 'invite' && !invited.length && !(await confirmBox('Nobody invited yet', 'It’s invite only and you haven’t picked anyone. Create it anyway? You can invite people later.', 'Create'))) { btn.disabled = false; return; }
    try {
      const title = await gameName(rk);
      const res = await createPrivate({ rk, name: box.querySelector('#pName').value.trim() || 'Private room', access, invited, title, link: linkFor(rk) });
      toast(invited.length ? `Created! ${invited.length} invite${invited.length > 1 ? 's' : ''} sent.` : 'Private room created!', { kind: 'good', actions: [{ label: 'Join now', primary: true, onClick: () => { location.href = res.link; } }] });
      renderMine();
    } catch (err) { toast('Couldn’t create it: ' + err.message, { kind: 'bad' }); }
    btn.disabled = false;
  };
}

async function renderMine() {
  const g = $('#mine');
  const list = await myPrivate().catch(e => { g.innerHTML = `<div class="empty">Couldn’t load your private rooms (${esc(e.message)}). If you just updated Playerr, publish the new database rules.</div>`; return null; });
  if (!list) return;
  g.innerHTML = list.length ? '' : '<div class="empty">No private rooms yet. Make one above.</div>';
  for (const s of list) {
    const rk = s.room, sid = s.sk.slice(rk.length + 1), link = linkFor(rk, sid);
    const c = el('div', { class: 'rcard' });
    c.innerHTML = `<div class="rbody"><div class="rname">🔒 ${esc(s.name || 'Private room')}</div>
      <div class="rmeta"><span class="gname">…</span><span class="pc">… playing</span><span>${Object.keys(s.invited || {}).length} invited</span></div>
      <select class="input acc" style="margin-top:.5rem">${Object.entries(ACCESS).map(([k, l]) => `<option value="${k}" ${k === (s.access || 'public') ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <div class="row" style="margin-top:.5rem;flex-wrap:wrap"><a class="btn sm primary" href="${esc(link)}">Join</a><button class="btn sm ghost inv">Invite</button><button class="btn sm ghost cp">Copy link</button><button class="btn sm ghost del">Delete</button></div></div>`;
    gameName(rk).then(n => { c.querySelector('.gname').textContent = n; });
    playerCount(s.sk).then(n => { c.querySelector('.pc').textContent = n + ' playing'; });
    c.querySelector('.acc').onchange = async e => { try { await setMeta(s.sk, { access: e.target.value, friendsOf: ME.pid }); toast('Updated'); } catch (err) { toast(err.message, { kind: 'bad' }); } };
    c.querySelector('.cp').onclick = async () => { await navigator.clipboard.writeText(location.origin + link).catch(() => {}); toast('Link copied'); };
    c.querySelector('.del').onclick = async () => { if (!(await confirmBox('Delete this private room?', 'Anyone in it will stay until they leave, but no one can join it again.', 'Delete', true))) return; await deleteServer(s.sk); c.remove(); };
    c.querySelector('.inv').onclick = () => inviteBox(s, rk, link);
    g.append(c);
  }
}

function inviteBox(s, rk, link) {
  const old = document.querySelector('.inv-pop'); old?.remove();
  const pop = el('div', { class: 'card inv-pop', style: { position: 'fixed', inset: 'auto 50% 50% auto', transform: 'translate(50%,50%)', zIndex: 60, width: 'min(420px,92vw)', maxHeight: '70vh', overflow: 'auto' } });
  pop.innerHTML = `<div class="section-head" style="margin:0 0 .6rem"><h2 style="font-size:1.05rem">Invite to ${esc(s.name)}</h2><button class="btn sm ghost" id="x">Close</button></div>`;
  if (!friends.length) pop.append(el('div', { class: 'dim small', text: 'No friends yet.' }));
  for (const f of friends) {
    const row = el('div', { class: 'frow' }), b = el('button', { class: 'btn sm primary' }, s.invited?.[f.pid] ? 'Invite again' : 'Invite');
    row.innerHTML = `<span class="pfp" style="background:${avatarColor(f.pid)}">${esc(initials(f.username))}</span><div class="grow"><div class="fname">${esc(f.username)}</div></div>`;
    b.onclick = async () => {
      b.disabled = true;
      try { await setMeta(s.sk, { [`invited/${f.pid}`]: true }); await invite(f.pid, { title: await gameName(rk), link, server: s.name }); b.textContent = 'Invited ✓'; }
      catch (e) { toast(e.message, { kind: 'bad' }); b.disabled = false; }
    };
    row.append(b); pop.append(row);
  }
  pop.querySelector('#x').onclick = () => pop.remove();
  document.body.append(pop);
}

main().then(pageDone).catch(e => { pageFail(e);  console.error(e); page.innerHTML = `<div class="empty">Something went wrong: ${esc(e.message)}</div>`; });
