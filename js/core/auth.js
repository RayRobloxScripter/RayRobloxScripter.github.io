// Sign in with Sync — the only way into Playerr.
// Flow: Sync sign-in → callback page → playerrService swaps the code for the person's details
// (name, email, banned) and gives back two ids made from their Sync id:
//   acc  – secret account id (private data lives under users/<acc>)
//   pid  – public player id (profile, rooms, friends)
// This browser's anonymous Firebase uid is then linked to acc, which is what the database rules check.
import { blockOutdatedDevice } from './device.js';
import { CONFIG, IS_LOCAL, OFFLINE } from './config.js';
import { anonUser, r, val, set, update, onValue, onDisconnect, serverTimestamp } from './firebase.js';
import { gate, modal, el, esc, toast, sleep, spinner } from './ui.js';
import * as S from './settings-store.js';

const KEY = 'playerr.session';
export const getSession = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
export const saveSession = s => localStorage.setItem(KEY, JSON.stringify(s));
export const clearSession = () => localStorage.removeItem(KEY);
export const redirectUri = () => location.origin + (IS_LOCAL ? '/callback.html' : '/callback');
export let ME = null;

export function signInUrl(returnTo = location.href) {
  const state = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  sessionStorage.setItem('playerr.state', state);
  sessionStorage.setItem('playerr.return', returnTo);
  const u = new URL('/auth', CONFIG.syncBase);
  u.searchParams.set('site', CONFIG.appName);
  u.searchParams.set('redirect', redirectUri());
  u.searchParams.set('auth', 'name');
  u.searchParams.set('auth2', 'email');
  u.searchParams.set('auth3', 'banned');
  u.searchParams.set('state', state);
  return u.href;
}
export const startSignIn = returnTo => { location.href = signInUrl(returnTo); };

export async function service(path, body) {
  const res = await fetch(CONFIG.serviceUrl + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  let j = {};
  try { j = await res.json(); } catch {}
  if (!res.ok) { const e = new Error(j.error || 'Playerr service error ' + res.status); e.status = res.status; e.data = j; throw e; }
  return j;
}

const LOGO = `<div class="gate-logo"><span class="logo-mark">P</span><span>layerr</span></div>`;
function showSignIn(message) {
  const g = gate(`${LOGO}
    <h1>Build worlds. Play together.</h1>
    <p class="dim">Explore realistic open worlds, build your own in Playerr Studio and play with friends.</p>
    ${message ? `<p class="gate-note">${esc(message)}</p>` : ''}
    <button class="btn sync-btn" id="syncBtn"><span class="sync-mark">S</span>Continue with Sync</button>
    <p class="dim small">Playerr only uses Sync to sign in. We ask Sync for your name, email and whether your account is banned. Your name and email are never shown to other players.</p>`);
  g.node.querySelector('#syncBtn').onclick = () => startSignIn(location.href);
  return new Promise(() => {});
}
function showBanned() {
  const g = gate(`${LOGO}
    <div class="gate-icon">⛔</div>
    <h1>Your Sync account is banned</h1>
    <p class="dim">Sync told us this account is banned, so it can’t be used on Playerr. If you think this is a mistake, contact Sync support.</p>
    <button class="btn ghost" id="outBtn">Sign out</button>`, 'danger');
  g.node.querySelector('#outBtn').onclick = () => signOut();
  return new Promise(() => {});
}
// banned on Playerr by a moderator (bans/<pid>): reason and how long
// Bans take effect instantly: every page listens to the player's own ban, and the moment one appears the game
// (or whatever page) is shut down and the ban screen covers everything.
const banListeners = [];
export const onBanned = fn => banListeners.push(fn);
let banWatching = false;
function watchBan(pid) {
  if (banWatching || !pid) return; banWatching = true;
  onValue(r(`bans/${pid}`), s => {
    const b = s.val(); if (!b || !(b.until > Date.now())) return;
    for (const fn of banListeners) { try { fn(b); } catch (e) { console.warn(e); } }
    showPlayerrBanned(b);
  }, () => {});
}
async function playerrBan(pid) { const b = await val(`bans/${pid}`).catch(() => null); return b && b.until > Date.now() ? b : null; }
function showPlayerrBanned(b) {
  const forever = b.until > 8e15, until = new Date(b.until);
  const g = gate(`${LOGO}
    <div class="gate-icon">⛔</div>
    <h1>You’re banned from Playerr</h1>
    <p class="dim">A moderator banned this account for breaking Playerr’s rules.</p>
    <div class="ban-box"><div><span class="dim">Reason</span><b>${esc(b.reason || 'Breaking the rules')}</b></div>
      <div><span class="dim">Ends</span><b>${forever ? 'Never (permanent)' : esc(until.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }))}</b></div></div>
    <button class="btn ghost" id="outBtn">Sign out</button>`, 'danger');
  g.node.querySelector('#outBtn').onclick = () => signOut();
  return new Promise(() => {});
}
function showError(title, text) {
  const g = gate(`${LOGO}<div class="gate-icon">⚠️</div><h1>${esc(title)}</h1><p class="dim">${esc(text)}</p><button class="btn primary" id="retry">Try again</button>`);
  g.node.querySelector('#retry').onclick = () => location.reload();
  return new Promise(() => {});
}

export async function requireAccount() {
  if (blockOutdatedDevice()) return new Promise(() => {});      // too old: stop here, the message stays up
  S.applyDocument();
  if (OFFLINE) {
    ME = { offline: true, uid: 'offline', acc: 'offline', pid: 'offline', profile: { username: 'Guest', avatar: { m: S.get('avatarModel') } }, syncName: 'Offline preview', email: '' };
    return ME;
  }
  let sess = getSession();
  if (!sess || !sess.token) return showSignIn();
  // Fast path: you've been here before, so open the page straight away and re-check with Sync and the
  // database in the background (banned / signed out / deactivated still take effect within a second or two).
  if (sess.profile?.username && !sess.profile.deactivated && !sess.banned) {
    try {
      const user = await anonUser();
      ME = { uid: user.uid, acc: sess.acc, pid: sess.pid, profile: { ...sess.profile }, syncName: sess.name, email: sess.email, help: sess.help, token: sess.token };
      window.PLAYERR_ME = ME;
      S.onChange(() => pushSettingsSoon());
      verifyInBackground(user, sess);
      watchBan(sess.pid);
      return ME;
    } catch (e) { console.warn('[Playerr] quick sign-in failed, doing the full check', e); }
  }
  const loading = gate(LOGO + spinner('Signing you in…'), 'soft');
  let user;
  try { user = await anonUser(); }
  catch (e) { return showError('Couldn’t connect to Playerr', 'Anonymous sign-in failed: ' + e.message + ' (Is Anonymous auth enabled in Firebase?)'); }
  // Ask Sync again on every visit: still signed in? banned now?
  try {
    const me = await service('/me', { token: sess.token });
    sess = { ...sess, ...me }; saveSession(sess);
  } catch (e) {
    if (e.status === 401) { clearSession(); loading.close(); return showSignIn('Your Sync sign-in has expired. Please sign in again.'); }
    console.warn('[Playerr] Sync check failed, using saved details', e);
  }
  if (sess.banned) { loading.close(); return showBanned(); }
  try {
    if (await val(`uidmap/${user.uid}`).catch(() => null) !== sess.acc) await set(r(`uidmap/${user.uid}`), sess.acc);
    await set(r(`owners/${sess.pid}`), sess.acc);
    await update(r(`users/${sess.acc}`), { pub: sess.pid, syncName: sess.name ?? null, email: sess.email ?? null, lastLogin: Date.now() });
  } catch (e) {
    console.error(e);
    return showError('Couldn’t open your account', 'The database refused the request (' + e.message + '). Check that the Playerr database rules are published.');
  }
  { const pb = await playerrBan(sess.pid); if (pb) { loading.close(); return showPlayerrBanned(pb); } }
  let profile = await val(`profiles/${sess.pid}`);
  loading.close();
  ME = { uid: user.uid, acc: sess.acc, pid: sess.pid, profile: profile || {}, syncName: sess.name, email: sess.email, help: sess.help, token: sess.token };
  window.PLAYERR_ME = ME;
  if (!profile || !profile.username) profile = ME.profile = await askUsername();
  if (profile.deactivated) profile = ME.profile = await askReactivate();
  await pullSettings();
  S.onChange(() => pushSettingsSoon());
  startPresence();
  rememberProfile();
  watchBan(sess.pid);
  return ME;
}
// keep a small copy of the profile so the next page can open instantly
function rememberProfile() {
  const s = getSession(); if (!s || !ME) return;
  const p = ME.profile || {};
  saveSession({ ...s, profile: p.username ? { username: p.username, usernameLower: p.usernameLower, avatar: p.avatar, createdAt: p.createdAt, deactivated: !!p.deactivated } : null });
}
async function verifyInBackground(user, sess) {
  try {
    try {
      const me = await service('/me', { token: sess.token });
      sess = { ...getSession(), ...me }; saveSession(sess);
    } catch (e) {
      if (e.status === 401) { clearSession(); return showSignIn('Your Sync sign-in has expired. Please sign in again.'); }
      console.warn('[Playerr] Sync check failed, using saved details', e);
    }
    if (sess.banned) return showBanned();
    if (await val(`uidmap/${user.uid}`).catch(() => null) !== sess.acc) await set(r(`uidmap/${user.uid}`), sess.acc);
    await set(r(`owners/${sess.pid}`), sess.acc);
    { const pb = await playerrBan(sess.pid); if (pb) return showPlayerrBanned(pb); }
    await update(r(`users/${sess.acc}`), { pub: sess.pid, syncName: sess.name ?? null, email: sess.email ?? null, lastLogin: Date.now() });
    const profile = await val(`profiles/${sess.pid}`);
    if (!profile || !profile.username || profile.deactivated) {    // something changed elsewhere: do the full check
      saveSession({ ...getSession(), profile: null }); return location.reload();
    }
    Object.assign(ME.profile, profile); ME.syncName = sess.name; ME.email = sess.email; ME.help = sess.help;
    rememberProfile();
    await pullSettings();
    startPresence();
  } catch (e) { console.warn('[Playerr] background account check failed', e); }
}

/* ---------- Username ---------- */
export const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
export async function usernameFree(name) {
  const owner = await val(`usernames/${name.toLowerCase()}`);
  return !owner || owner === ME?.pid;
}
export async function setUsername(name) {
  if (!USERNAME_RE.test(name)) throw new Error('Use 3–20 letters, numbers or underscores.');
  const lower = name.toLowerCase(), old = ME.profile?.usernameLower;
  if (!(await usernameFree(name))) throw new Error('That username is taken.');
  const p = `profiles/${ME.pid}`;
  const up = {
    [`usernames/${lower}`]: ME.pid,
    [`${p}/username`]: name, [`${p}/usernameLower`]: lower,
    [`${p}/createdAt`]: ME.profile?.createdAt || Date.now(),
    [`${p}/avatar`]: ME.profile?.avatar || S.myAvatar(),
    [`${p}/prefs`]: S.publicPrefs(),
  };
  if (old && old !== lower) up[`usernames/${old}`] = null;
  await update(r(''), up);
  ME.profile = { ...ME.profile, username: name, usernameLower: lower, createdAt: up[`${p}/createdAt`], avatar: up[`${p}/avatar`] };
  rememberProfile();
  return ME.profile;
}
function askUsername() {
  return new Promise(resolve => {
    const body = el('div', { class: 'username-form' });
    body.innerHTML = `<p>Pick the name other players will see.</p>
      <input class="input" id="un" maxlength="20" placeholder="Username" autocomplete="off" spellcheck="false">
      <div class="field-msg" id="unMsg"></div>
      <p class="dim small">You can always change this later in settings</p>`;
    const input = body.querySelector('#un'), msg = body.querySelector('#unMsg');
    let timer;
    input.oninput = () => {
      clearTimeout(timer); msg.className = 'field-msg';
      const v = input.value.trim();
      if (!v) return (msg.textContent = '');
      if (!USERNAME_RE.test(v)) { msg.textContent = 'Use 3–20 letters, numbers or underscores.'; msg.classList.add('bad'); return; }
      msg.textContent = 'Checking…';
      timer = setTimeout(async () => { const ok = await usernameFree(v); if (input.value.trim() === v) { msg.textContent = ok ? '✓ Available' : 'That username is taken.'; msg.classList.add(ok ? 'good' : 'bad'); } }, 350);
    };
    modal({ title: 'Welcome to Playerr!', body, dismissable: false, actions: [{
      label: 'Continue', primary: true, onClick: async (close, btn) => {
        btn.disabled = true;
        try { const p = await setUsername(input.value.trim()); close(); resolve(p); }
        catch (e) { msg.textContent = e.message; msg.className = 'field-msg bad'; btn.disabled = false; }
        return false;
      } }] });
    input.addEventListener('keydown', e => { if (e.key === 'Enter') input.closest('.modal').querySelector('.btn.primary').click(); });
  });
}

/* ---------- Deactivated accounts ---------- */
function askReactivate() {
  return new Promise(resolve => {
    const g = gate(`${LOGO}<div class="gate-icon">💤</div>
      <h1>This account is deactivated.</h1><p>Would you like to reactivate it?</p>
      <p class="dim small">While it’s deactivated your profile and rooms are hidden from everyone.</p>
      <div class="row center"><button class="btn ghost" id="out">Sign out</button><button class="btn primary" id="re">Reactivate</button></div>`);
    g.node.querySelector('#out').onclick = () => signOut();
    g.node.querySelector('#re').onclick = async () => {
      const card = g.node.querySelector('.gate-card');
      card.innerHTML = `${LOGO}<div class="ring-wrap"><svg viewBox="0 0 120 120" class="ring"><circle cx="60" cy="60" r="52" class="ring-bg"/><circle cx="60" cy="60" r="52" class="ring-fg" id="rf"/></svg><div class="ring-pct" id="rp">0%</div></div>
        <h2 id="rs">Restoring your profile…</h2><p class="dim small">This takes about 20 seconds. Keep this page open.</p>`;
      const steps = ['Restoring your profile…', 'Bringing back your rooms…', 'Reconnecting your friends…', 'Almost there…'];
      const fg = card.querySelector('#rf'), C = 2 * Math.PI * 52; fg.style.strokeDasharray = C;
      const t0 = performance.now(), total = 20000;
      const work = (async () => { await setDeactivated(false); })();
      await new Promise(done => {
        const tick = () => {
          const k = Math.min(1, (performance.now() - t0) / total);
          fg.style.strokeDashoffset = C * (1 - k);
          card.querySelector('#rp').textContent = Math.floor(k * 100) + '%';
          card.querySelector('#rs').textContent = steps[Math.min(steps.length - 1, Math.floor(k * steps.length))];
          k < 1 ? requestAnimationFrame(tick) : done();
        };
        tick();
      });
      await work.catch(e => toast('Couldn’t reactivate: ' + e.message, { kind: 'bad' }));
      g.close(); toast('Welcome back! Your account is active again.', { kind: 'good' });
      ME.profile.deactivated = false; resolve(ME.profile);
    };
  });
}
// Hide (or show again) the profile and every room this person owns.
export async function setDeactivated(on) {
  const { query, orderByChild, equalTo, get } = await import('./firebase.js');
  const rooms = (await get(query(r('rooms'), orderByChild('owner'), equalTo(ME.pid)))).val() || {};
  const up = { [`profiles/${ME.pid}/deactivated`]: on ? true : null };
  for (const id of Object.keys(rooms)) up[`rooms/${id}/hidden`] = on ? true : null;
  await update(r(''), up);
  if (on) await set(r(`status/${ME.pid}`), { online: false, at: Date.now() });
  ME.profile.deactivated = !!on; rememberProfile();
}

/* ---------- Settings follow the account ---------- */
async function pullSettings() {
  try {
    const remote = await val(`users/${ME.acc}/settings`);
    const localT = Number(localStorage.getItem('playerr.settings.t')) || 0;
    if (remote && (remote._t || 0) > localT) { const { _t, ...rest } = remote; S.setMany(rest, { silent: true }); localStorage.setItem('playerr.settings.t', _t); }
  } catch {}
}
let pushTimer;
function pushSettingsSoon() {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(async () => {
    if (!ME || ME.offline) return;
    const t = Date.now(); localStorage.setItem('playerr.settings.t', t);
    try {
      await set(r(`users/${ME.acc}/settings`), { ...S.load(), _t: t });
      await update(r(`profiles/${ME.pid}`), { prefs: S.publicPrefs(), avatar: S.myAvatar() });
    } catch (e) { console.warn('[Playerr] settings sync failed', e); }
  }, 900);
}

/* ---------- Online status ---------- */
let statusRef = null, statusRoom = null;
function startPresence() {
  if (statusRef) { writeStatus(); return; }
  statusRef = r(`status/${ME.pid}`);
  writeStatus();
  onDisconnect(statusRef).set({ online: false, at: serverTimestamp() });
  S.onChange(ch => { if ('showOnline' in ch || 'showRoom' in ch) writeStatus(); });
}
function writeStatus() {
  if (!statusRef) return;
  const online = !!S.get('showOnline');
  set(statusRef, { online, at: serverTimestamp(), room: online && S.get('showRoom') && statusRoom ? statusRoom : null }).catch(() => {});
}
export function setPlaying(room) { statusRoom = room ? { id: room.id, name: String(room.name || '').slice(0, 60), ...(room.server ? { server: String(room.server).slice(0, 12) } : {}) } : null; writeStatus(); }

export async function signOut() {
  try { if (statusRef) await set(statusRef, { online: false, at: Date.now() }); } catch {}
  clearSession();
  location.href = '/index.html';
}
