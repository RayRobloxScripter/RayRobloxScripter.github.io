// Parties: team up with friends. Start a party, invite friends (they get a Join / Decline prompt), chat
// together, and when the leader joins a game everyone in the party is offered to follow them into the same
// server (it joins automatically after a few seconds).
//   parties/<id>   = { leader, at, members: { pid: { n, at } }, invited: { pid: true }, game: { link, name, at } }
//   partyOf/<pid>  = id            partyChat/<id>/<msg> = { by, n, text, at }
import { r, val, set, update, remove, push, onValue, onChildAdded, query, limitToLast } from './firebase.js';
import { ME } from './auth.js';
import { el, esc, toast, avatarColor, initials, randomId } from './ui.js';
import { invite } from './servers.js';
import { listFriends } from './friends.js';

let partyId = null, party = null, unsubs = [];
const subs = new Set();
export const currentParty = () => (party ? { id: partyId, ...party } : null);
export function watchParty(cb) {
  subs.add(cb); cb(currentParty());
  if (!watchParty.on && ME && !ME.offline) {
    watchParty.on = true;
    onValue(r(`partyOf/${ME.pid}`), s => follow(s.val()), () => {});
  }
  return () => subs.delete(cb);
}
function follow(id) {
  unsubs.forEach(u => u()); unsubs = [];
  partyId = id; party = null;
  if (!id) return subs.forEach(f => f(null));
  unsubs.push(onValue(r(`parties/${id}`), s => {
    party = s.val();
    if (!party || !party.members?.[ME.pid]) { if (partyId === id) remove(r(`partyOf/${ME.pid}`)).catch(() => {}); party = null; }
    subs.forEach(f => f(currentParty()));
  }, () => {}));
}

export async function createParty() {
  if (partyId) return partyId;
  const id = randomId(10);
  await update(r(''), { [`parties/${id}`]: { leader: ME.pid, at: Date.now(), members: { [ME.pid]: { n: ME.profile.username, at: Date.now() } } }, [`partyOf/${ME.pid}`]: id });
  return id;
}
export async function inviteToParty(pid) {
  const id = await createParty();
  await set(r(`parties/${id}/invited/${pid}`), true);
  await invite(pid, { title: `${ME.profile.username}’s party`, link: `/index.html?party=${id}`, server: 'Party' });
}
export async function joinParty(id) {
  const p = await val(`parties/${id}`);
  if (!p) throw new Error('That party has ended.');
  if (partyId && partyId !== id) await leaveParty();
  await update(r(''), { [`parties/${id}/members/${ME.pid}`]: { n: ME.profile.username, at: Date.now() }, [`partyOf/${ME.pid}`]: id });
}
export async function leaveParty() {
  if (!partyId) return;
  const id = partyId, p = party || (await val(`parties/${id}`)) || {};
  const others = Object.keys(p.members || {}).filter(x => x !== ME.pid);
  const up = { [`partyOf/${ME.pid}`]: null };
  if (p.leader === ME.pid) {
    if (!others.length) up[`parties/${id}`] = null;                      // last one out ends the party
    else { up[`parties/${id}/leader`] = others[0]; up[`parties/${id}/members/${ME.pid}`] = null; }
  } else up[`parties/${id}/members/${ME.pid}`] = null;
  await update(r(''), up);
}
export const kickFromParty = pid => update(r(''), { [`parties/${partyId}/members/${pid}`]: null, [`parties/${partyId}/invited/${pid}`]: null });
// the leader tells the party where they are playing
export function partyPlaying(link, name) {
  if (!partyId || party?.leader !== ME.pid) return;
  set(r(`parties/${partyId}/game`), { link: String(link).slice(0, 200), name: String(name).slice(0, 60), at: Date.now() }).catch(() => {});
}
export const sendPartyChat = text => partyId && set(push(r(`partyChat/${partyId}`)), { by: ME.pid, n: ME.profile.username, text: String(text).slice(0, 200), at: Date.now() });

// "Your party leader joined X" → Join (automatic after 8 s) / Stay
let lastGame = Number(sessionStorage.getItem('playerr.partyGame') || 0);
export function followLeader(onPrompt) {
  return watchParty(p => {
    const g = p?.game;
    if (!p || !g || p.leader === ME.pid || g.at <= lastGame || Date.now() - g.at > 60000) return;
    lastGame = g.at; sessionStorage.setItem('playerr.partyGame', String(g.at));
    if (location.pathname + location.search === g.link) return;
    (onPrompt || defaultPrompt)(g, p);
  });
}
function defaultPrompt(g, p) {
  const leader = p.members?.[p.leader]?.n || 'Your party leader';
  let n = 8;
  const t = toast(`${leader} joined ${g.name} — joining in ${n}…`, { ms: 9500, actions: [{ label: 'Stay here', onClick: () => clearInterval(iv) }, { label: 'Join now', primary: true, onClick: () => { clearInterval(iv); location.href = g.link; } }] });
  const span = t.querySelector('span');
  const iv = setInterval(() => { n--; if (span) span.textContent = `${leader} joined ${g.name} — joining in ${n}…`; if (n <= 0) { clearInterval(iv); location.href = g.link; } }, 1000);
}

// ---------- the party button + panel on menu pages ----------
export function mountPartyWidget() {
  if (!ME || ME.offline || document.querySelector('.party-fab')) return;
  const fab = el('button', { class: 'party-fab', title: 'Party', 'aria-label': 'Party' });
  const panel = el('div', { class: 'party-panel hide', role: 'dialog', 'aria-label': 'Party' });
  document.body.append(fab, panel);
  fab.onclick = () => panel.classList.toggle('hide');
  // anything else (like the Party item on Home's side rail) can open it too
  addEventListener('playerr:party-toggle', e => { panel.classList.toggle('hide'); panel.classList.toggle('from-rail', !!e.detail?.rail); });
  document.addEventListener('pointerdown', e => { if (!panel.classList.contains('hide') && !panel.contains(e.target) && !fab.contains(e.target) && !e.target.closest('#railParty')) panel.classList.add('hide'); });
  let chatUnsub = null, chatFor = null;
  const paint = p => {
    const n = p ? Object.keys(p.members || {}).length : 0;
    fab.innerHTML = `<span>🎉</span><b>${p ? `Party · ${n}` : 'Party'}</b>`;
    fab.classList.toggle('in-party', !!p);
    if (!p) {
      panel.innerHTML = `<div class="pp-head"><b>Party</b></div><p class="dim small">Team up with friends: chat together and follow the leader into games.</p><button class="btn primary block" id="ptStart">Start a party</button><div id="ptInv"></div>`;
      panel.querySelector('#ptStart').onclick = async () => { try { await createParty(); } catch (e) { toast(e.message, { kind: 'bad' }); } };
      chatUnsub?.(); chatUnsub = null; chatFor = null;
      return;
    }
    const lead = p.leader === ME.pid;
    panel.innerHTML = `<div class="pp-head"><b>🎉 Party</b><button class="btn sm ghost" id="ptLeave">Leave</button></div>
      <div class="pt-members">${Object.entries(p.members || {}).map(([pid, m]) => `<div class="frow"><span class="pfp" style="background:${avatarColor(pid)}">${esc(initials(m.n))}</span><div class="grow"><div class="fname">${esc(m.n)}${pid === p.leader ? ' 👑' : ''}${pid === ME.pid ? ' (you)' : ''}</div></div>${lead && pid !== ME.pid ? `<button class="btn sm ghost" data-kick="${esc(pid)}">✕</button>` : ''}</div>`).join('')}</div>
      ${p.game ? `<div class="dim small" style="margin:.3rem 0">Leader is playing <b>${esc(p.game.name)}</b> · <a href="${esc(p.game.link)}" style="color:var(--acc)">Join</a></div>` : ''}
      <div class="pt-chat" id="ptChat"></div><form id="ptSay" class="row" style="gap:.4rem"><input class="input" maxlength="200" placeholder="Message the party" style="padding:.45rem .7rem"><button class="btn sm primary">Send</button></form>
      <button class="btn sm ghost block" id="ptInvite" style="margin-top:.5rem">＋ Invite friends</button><div id="ptInv"></div>`;
    panel.querySelector('#ptLeave').onclick = () => leaveParty().catch(e => toast(e.message, { kind: 'bad' }));
    panel.querySelectorAll('[data-kick]').forEach(b => b.onclick = () => kickFromParty(b.dataset.kick));
    panel.querySelector('#ptSay').onsubmit = e => { e.preventDefault(); const i = e.target.querySelector('input'); if (i.value.trim()) sendPartyChat(i.value.trim()); i.value = ''; };
    panel.querySelector('#ptInvite').onclick = () => friendsToInvite(panel.querySelector('#ptInv'), p);
    if (chatFor !== p.id) {                              // party chat (last 30)
      chatUnsub?.(); chatFor = p.id; const lines = [];
      chatUnsub = onChildAdded(query(r(`partyChat/${p.id}`), limitToLast(30)), s => { lines.push(s.val()); lines.splice(0, lines.length - 30); drawChat(lines); }, () => {});
      paint.lines = lines;
    }
    drawChat(paint.lines || []);
  };
  const drawChat = lines => { const c = panel.querySelector('#ptChat'); if (!c) return; c.innerHTML = lines.map(m => `<div><b>${esc(m.n)}:</b> ${esc(m.text)}</div>`).join('') || '<div class="dim small">Say hi to your party 👋</div>'; c.scrollTop = c.scrollHeight; };
  watchParty(paint);
  followLeader();
  // came from a party invite link
  const join = new URLSearchParams(location.search).get('party');
  if (join) joinParty(join).then(() => { toast('You joined the party! 🎉', { kind: 'good' }); panel.classList.remove('hide'); history.replaceState(null, '', location.pathname); }).catch(e => toast(e.message, { kind: 'bad' }));
}
async function friendsToInvite(box, p) {
  box.innerHTML = '<div class="dim small">Loading friends…</div>';
  const list = (await listFriends().catch(() => [])).filter(f => !p.members?.[f.pid]);
  box.innerHTML = list.length ? '' : '<div class="dim small">No friends to invite.</div>';
  for (const f of list) {
    const row = el('div', { class: 'frow', html: `<span class="pfp" style="background:${avatarColor(f.pid)}">${esc(initials(f.username))}</span><div class="grow"><div class="fname">${esc(f.username)}</div><div class="fsub">${f.status?.online ? 'Online' : 'Offline'}</div></div>` });
    const b = el('button', { class: 'btn sm primary' }, 'Invite');
    b.onclick = async () => { b.disabled = true; try { await inviteToParty(f.pid); b.textContent = 'Invited ✓'; } catch (e) { toast(e.message, { kind: 'bad' }); b.disabled = false; } };
    row.append(b); box.append(row);
  }
}
