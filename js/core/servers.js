// Servers: every world or room runs in one or more servers (like Roblox servers). Each has its own players,
// chat, cars and script state, and its own player limit.
//
//   servers/<sk>     sk = "<roomKey>~<sid>"   the server's settings:
//       room, owner (private servers), private, name, access ('public' | 'friends' | 'invite'), friendsOf,
//       invited/<pid>, locked (no one new can join, e.g. a round has started), reconnect (players who were
//       already in may come back while locked), members/<pid>, kicked/<pid>, state/<key> (script shared
//       state), ev/<id> (script events), at, t (heartbeat)
//   presence/<sk>/<pid>   who's in it (see multiplayer.js)
//   invites/<pid>/<id>    "X invited you to Y" prompts
//
// The database rules enforce locks, access, invites and kicks, so they can't be skipped from the browser.
import { r, val, get, set, update, remove, push, query, orderByChild, equalTo, onValue, onChildAdded } from './firebase.js';
import { ME } from './auth.js';
import { randomId } from './ui.js';

export const serverKey = (rk, sid) => `${rk}~${sid}`;
const FRESH = 60000;
const fresh = p => Object.values(p || {}).filter(v => Date.now() - (v.t || 0) < FRESH);

// how many people are playing a world/room right now, across all its servers
export async function liveCount(rk) {
  try {
    const list = await serversOf(rk);
    const counts = await Promise.all(list.map(s => playerCount(s.sk)));
    const legacy = fresh(await val(`presence/${rk}`).catch(() => null)).filter(v => v && v.n).length;
    return counts.reduce((a, b) => a + b, 0) + legacy;
  } catch { return 0; }
}
export async function playerCount(sk) { return fresh(await val(`presence/${sk}`).catch(() => null)).length; }
export async function serversOf(rk) {
  const v = (await get(query(r('servers'), orderByChild('room'), equalTo(rk)))).val() || {};
  return Object.entries(v).map(([sk, s]) => ({ sk, sid: sk.slice(rk.length + 1), ...s }));
}
export const getServer = async sk => { const v = await val(`servers/${sk}`); return v ? { sk, ...v } : null; };

// patch a server's settings (written field by field, which is what the rules check)
export function setMeta(sk, patch) {
  return update(r(''), Object.fromEntries(Object.entries(patch).map(([k, v]) => [`servers/${sk}/${k}`, v])));
}

// Pick a public server to join: the fullest one that still has room and hasn't locked (a game in progress),
// or a brand-new one. onSkip() is called when we had to pass over full / locked servers.
export async function pickServer(rk, maxPlayers, { onSkip, avoid = [] } = {}) {
  let list = [];
  try { list = await serversOf(rk); } catch (e) { console.warn('[Playerr] servers', e); }
  let skipped = false, best = null, bestN = -1;
  for (const s of list) {
    if (s.private || avoid.includes(s.sid)) continue;
    const n = await playerCount(s.sk);
    if (n === 0) {                                              // empty: tidy it up once it's been idle a while
      if (!s.owner && Date.now() - (s.t || s.at || 0) > 15 * 60000) remove(r(`servers/${s.sk}`)).catch(() => {});
      if (s.locked) continue;
    }
    if (s.locked || (s.access && s.access !== 'public') || n >= maxPlayers) { if (n > 0) skipped = true; continue; }
    if (n > bestN) { best = s; bestN = n; }
  }
  if (skipped) onSkip?.();
  if (best) return best.sid;
  // the first server always has the same id, so two people arriving at once end up together
  const sid = list.some(s => s.sid === '1') ? randomId(6) : '1';
  await setMeta(serverKey(rk, sid), { room: rk, access: 'public', at: Date.now(), t: Date.now() }).catch(e => console.warn('[Playerr] new server', e));
  return sid;
}

// Can I join this particular server? → null if yes, or the reason why not
export async function joinProblem(sk, maxPlayers) {
  const s = await getServer(sk).catch(() => null);
  if (!s) return null;
  if (s.kicked?.[ME.pid]) return 'You were removed from this server.';
  const mine = s.owner === ME.pid, member = !!s.members?.[ME.pid];
  if (s.locked && !(member && s.reconnect !== false)) return 'This game has already started, so no one else can join right now.';
  if (!mine && s.access === 'invite' && !s.invited?.[ME.pid]) return 'This server is invite only.';
  if (!mine && s.access === 'friends' && s.friendsOf !== ME.pid && !(await val(`friends/${s.friendsOf}/${ME.pid}`).catch(() => null))) return 'This server is for friends only.';
  if ((await playerCount(sk)) >= maxPlayers && !member) return 'full';
  return null;
}

// Private rooms (private servers you own)
export async function createPrivate({ rk, name, access, invited = [], title, link }) {
  const sid = 'p' + randomId(7), sk = serverKey(rk, sid);
  await setMeta(sk, {
    room: rk, owner: ME.pid, private: true, name: String(name || 'Private room').slice(0, 40), access, friendsOf: ME.pid,
    invited: Object.fromEntries(invited.map(p => [p, true])), at: Date.now(), t: Date.now(), reconnect: true,
  });
  const url = link + (link.includes('?') ? '&' : '?') + 'server=' + sid;
  await Promise.all(invited.map(pid => invite(pid, { title, link: url, server: name })));
  return { sid, sk, link: url };
}
export async function myPrivate() {
  const v = (await get(query(r('servers'), orderByChild('owner'), equalTo(ME.pid)))).val() || {};
  return Object.entries(v).map(([sk, s]) => ({ sk, ...s })).sort((a, b) => (b.at || 0) - (a.at || 0));
}
export const deleteServer = sk => remove(r(`servers/${sk}`));
export const kick = (sk, pid) => update(r(''), { [`servers/${sk}/kicked/${pid}`]: true, [`presence/${sk}/${pid}`]: null });

// Invites: the person gets a prompt to join or decline
export function invite(pid, { title, link, server }) {
  return set(push(r(`invites/${pid}`)), { by: ME.pid, n: ME.profile.username, title: String(title || 'a game').slice(0, 60), server: String(server || '').slice(0, 40), link, at: Date.now() });
}
export const dismissInvite = id => remove(r(`invites/${ME.pid}/${id}`));
export function watchInvites(cb) {
  return onChildAdded(r(`invites/${ME.pid}`), s => { const v = s.val(); if (v && Date.now() - (v.at || 0) < 24 * 3600e3) cb({ id: s.key, ...v }); else remove(s.ref).catch(() => {}); }, () => {});
}
export const watchServer = (sk, cb) => onValue(r(`servers/${sk}`), s => cb(s.val() || {}), () => {});
export const linkFor = (rk, sid) => (rk.startsWith('h_') ? `/play.html?house=${rk.slice(2)}` : rk.startsWith('w_') ? `/play.html?world=${rk.slice(2)}` : `/play.html?room=${rk}`) + (sid ? `&server=${sid}` : '') + keyFor(rk);
// a link-only room or house we're in right now: the link needs its key (core/access.js)
function keyFor(rk) { const q = new URLSearchParams(location.search), k = q.get('k'); return k && (q.get('room') === rk || 'h_' + q.get('house') === rk || (q.get('house') === 'me' && rk === 'h_' + ME.pid)) ? '&k=' + encodeURIComponent(k) : ''; }

// Shared script state and events for one server (used by the script host)
export class ServerChannel {
  constructor(sk, onState, onEvent) {
    this.sk = sk; this.since = Date.now() - 2000;
    this.unsubs = [
      onValue(r(`servers/${sk}/state`), s => { const v = s.val() || {}; for (const [k, j] of Object.entries(v)) { try { onState(k, JSON.parse(j)); } catch {} } }, () => {}),
      onChildAdded(r(`servers/${sk}/ev`), s => { const e = s.val(); if (!e || e.at < this.since) return; let d = null; try { d = JSON.parse(e.d || 'null'); } catch {} onEvent(e.name, d, { id: e.by, name: e.n }); }, () => {}),
    ];
    this.prune = setInterval(() => this.cleanup(), 60000);
  }
  setState(k, v) { return set(r(`servers/${this.sk}/state/${String(k).replace(/[.#$/[\]]/g, '_').slice(0, 40)}`), JSON.stringify(v ?? null).slice(0, 3999)).catch(e => console.warn('[Playerr] shared', e)); }
  emit(name, data) { return set(push(r(`servers/${this.sk}/ev`)), { name: String(name).slice(0, 40), d: JSON.stringify(data ?? null).slice(0, 2000), by: ME.pid, n: ME.profile.username, at: Date.now() }).catch(() => {}); }
  async cleanup() {          // drop events older than a minute
    const v = (await val(`servers/${this.sk}/ev`).catch(() => null)) || {};
    const old = Object.entries(v).filter(([, e]) => Date.now() - (e.at || 0) > 60000).map(([k]) => [`servers/${this.sk}/ev/${k}`, null]);
    if (old.length) update(r(''), Object.fromEntries(old)).catch(() => {});
  }
  stop() { this.unsubs.forEach(u => u()); clearInterval(this.prune); }
}
