// Settings: account, avatar, performance, graphics, controls, audio, privacy, accessibility, studio,
// and deactivating or deleting the account.
import { pageDone, pageFail } from '../core/page-loader.js';
import { requireAccount, ME, setUsername, usernameFree, USERNAME_RE, signOut, setDeactivated, clearSession } from '../core/auth.js';
import { OFFLINE } from '../core/config.js';
import { $, el, esc, toast, modal, confirmBox, gate } from '../core/ui.js';
import * as S from '../core/settings-store.js';
import { renderNav } from '../core/nav.js';
import { applyDeviceClass } from '../core/device.js';
import { avatarPreview } from '../core/avatar-preview.js';
import { webgpuSupport } from '../engine/gpu.js';
import { r, update, remove } from '../core/firebase.js';
import { byOwner, deleteRoom } from '../core/rooms.js';
import { listFriends, unfriend } from '../core/friends.js';

const page = $('#page');
let preview = null;

async function main() {
  await requireAccount();
  applyDeviceClass(); renderNav('settings');
  page.innerHTML = `<h1>Settings</h1><div class="settings"><nav class="snav" id="snav"></nav><div class="spanel" id="panel"></div></div>`;
  const nav = $('#snav');
  S.CATEGORIES.forEach(c => {
    const b = el('button', { 'data-c': c.id }, el('span', { text: c.icon }), c.label);
    b.onclick = () => show(c.id); nav.append(b);
  });
  show(location.hash.slice(1) || 'account');
}
function show(cat) {
  if (!S.CATEGORIES.some(c => c.id === cat)) cat = 'account';
  history.replaceState(null, '', '#' + cat);
  $('#snav').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.c === cat));
  const panel = $('#panel'), c = S.CATEGORIES.find(x => x.id === cat);
  panel.innerHTML = `<h2>${c.icon} ${c.label}</h2>`;
  preview = null;
  if (cat === 'account') return accountPanel(panel);
  if (cat === 'danger') return dangerPanel(panel);
  if (cat === 'avatar') { const v = el('div', { class: 'avatar-view', style: { maxWidth: '320px', marginBottom: '1rem' } }); panel.append(v); preview = avatarPreview(v, S.myAvatar()); }
  const group = el('div', { class: 'sgroup' });
  S.SETTINGS.filter(s => s.cat === cat).forEach(s => group.append(settingRow(s)));
  panel.append(group);
  if (cat === 'performance' || cat === 'graphics') panel.append(el('p', { class: 'dim small', text: 'Changes to graphics quality apply the next time you join a room.' }));
  if (cat === 'controls') panel.append(el('div', { class: 'card', html: `<b>Keyboard</b><p class="dim small" style="margin:.4rem 0 0">W A S D / arrows — move · Shift — run · Space — jump · drag — look · scroll — zoom · / — chat · G — emote · Esc — menu</p>` }));
}
function settingRow(s) {
  const v = S.get(s.key), row = el('div', { class: 'srow' });
  row.append(el('div', { class: 'sl', html: `<b>${esc(s.label)}</b>${s.desc ? `<span>${esc(s.desc)}</span>` : ''}` }));
  const c = el('div', { class: 'sc' });
  const save = val => { S.set(s.key, val); if (s.cat === 'avatar' && preview) preview.set(S.myAvatar()); if (s.key === 'device') applyDeviceClass(); };
  if (s.kind === 'toggle') {
    const sw = el('label', { class: 'switch' }); const i = el('input', { type: 'checkbox', 'aria-label': s.label }); i.checked = !!v; sw.append(i, el('i'));
    i.onchange = () => save(i.checked); c.append(sw);
    // WebGPU: can only be switched when the browser supports it (otherwise shown off and locked)
    if (s.needs === 'webgpu') {
      i.disabled = true; sw.classList.add('locked');
      webgpuSupport().then(ok => {
        if (ok) { i.disabled = false; sw.classList.remove('locked'); return; }
        i.checked = false;
        row.querySelector('.sl span').textContent = 'Your browser doesn’t support WebGPU (or it’s turned off in the browser), so Playerr uses WebGL.';
        row.classList.add('srow-locked'); sw.title = 'Not available in this browser';
      });
    }
  } else if (s.kind === 'select') {
    const sel = el('select', { class: 'input', 'aria-label': s.label });
    s.options.forEach(o => sel.append(el('option', { value: o.v, selected: String(o.v) === String(v) }, o.l)));
    sel.onchange = () => save(sel.value); c.append(sel);
  } else if (s.kind === 'range') {
    const i = el('input', { type: 'range', min: s.min, max: s.max, step: s.step, value: v, 'aria-label': s.label }), out = el('span', { class: 'rv', text: s.fmt ? s.fmt(v) : v });
    i.oninput = () => { out.textContent = s.fmt ? s.fmt(Number(i.value)) : i.value; };
    i.onchange = () => save(Number(i.value)); c.append(i, out);
  } else if (s.kind === 'color') {
    const i = el('input', { type: 'color', value: v, 'aria-label': s.label }); i.onchange = () => save(i.value); c.append(i);
  }
  row.append(c);
  return row;
}

function accountPanel(panel) {
  const g = el('div', { class: 'sgroup' });
  g.innerHTML = `
    <div class="srow"><div class="sl"><b>Username</b><span>This is the name everyone on Playerr sees.</span></div><div class="sc"><input class="input" id="un" maxlength="20" value="${esc(ME.profile.username || '')}" style="width:190px"><button class="btn sm primary" id="unSave">Change</button></div></div>
    <div class="srow" style="padding-top:0;border-top:0"><div class="field-msg" id="unMsg" style="margin:0"></div></div>
    <div class="srow"><div class="sl"><b>Name on your Sync account</b><div class="private-val">${esc(ME.syncName || '—')}</div><div class="private-note">This name is not visible to anyone on Playerr</div></div></div>
    <div class="srow"><div class="sl"><b>Email</b><div class="private-val">${esc(ME.email || '—')}</div><div class="private-note">This email is not visible to anyone on Playerr</div></div></div>
    <div class="srow"><div class="sl"><b>Signed in with</b><span>Sync — Playerr doesn’t have its own passwords.</span></div><div class="sc"><button class="btn sm ghost" id="out">Sign out</button></div></div>
    <div class="srow"><div class="sl"><b>Your profile</b><span>See what other players see.</span></div><div class="sc"><a class="btn sm ghost" href="/profile.html?u=${encodeURIComponent(ME.pid)}">View profile</a></div></div>`;
  panel.append(g);
  const input = g.querySelector('#un'), msg = g.querySelector('#unMsg');
  let t;
  input.oninput = () => {
    clearTimeout(t); msg.className = 'field-msg';
    const v = input.value.trim();
    if (!USERNAME_RE.test(v)) { msg.textContent = 'Use 3–20 letters, numbers or underscores.'; msg.classList.add('bad'); return; }
    t = setTimeout(async () => { const ok = await usernameFree(v); msg.textContent = ok ? '✓ Available' : 'That username is taken.'; msg.classList.add(ok ? 'good' : 'bad'); }, 350);
  };
  g.querySelector('#unSave').onclick = async () => {
    if (OFFLINE) return toast('Not available in the offline preview');
    try { await setUsername(input.value.trim()); msg.textContent = '✓ Username changed'; msg.className = 'field-msg good'; renderNav('settings'); }
    catch (e) { msg.textContent = e.message; msg.className = 'field-msg bad'; }
  };
  g.querySelector('#out').onclick = () => signOut();
}

function dangerPanel(panel) {
  const g = el('div', { class: 'sgroup danger-box' });
  g.innerHTML = `
    <div class="srow"><div class="sl"><b>Deactivate account</b><span>Hides your profile and rooms from everyone. Sign in again any time to reactivate it.</span></div><div class="sc"><button class="btn sm ghost" id="deact">Deactivate</button></div></div>
    <div class="srow"><div class="sl"><b>Delete account</b><span>Permanently deletes your Playerr profile, username, rooms, photos and friends. Your Sync account is not affected. This can’t be undone.</span></div><div class="sc"><button class="btn sm danger" id="del">Delete account</button></div></div>`;
  panel.append(g);
  g.querySelector('#deact').onclick = async () => {
    if (OFFLINE) return toast('Not available in the offline preview');
    if (!(await confirmBox('Deactivate your account?', 'Your profile and rooms will be hidden from everyone until you sign in and reactivate it.', 'Deactivate', true))) return;
    try {
      await setDeactivated(true);
      clearSession();
      const gg = gate(`<div class="gate-logo"><span class="logo-mark">P</span><span>layerr</span></div><div class="gate-icon">💤</div><h1>Your account is deactivated</h1><p class="dim">Sign in with Sync again whenever you want to come back.</p><a class="btn primary" href="/index.html">OK</a>`);
    } catch (e) { toast('Couldn’t deactivate: ' + e.message, { kind: 'bad' }); }
  };
  g.querySelector('#del').onclick = async () => {
    if (OFFLINE) return toast('Not available in the offline preview');
    const body = el('div', { html: `<p>This permanently deletes everything you have on Playerr. Type your username <b>${esc(ME.profile.username)}</b> to confirm.</p><input class="input" id="cf" autocomplete="off">` });
    const ok = await modal({ title: 'Delete your account?', body, actions: [{ label: 'Cancel', value: false }, { label: 'Delete forever', danger: true, onClick: () => body.querySelector('#cf').value.trim().toLowerCase() === (ME.profile.usernameLower || '') ? true : (toast('That doesn’t match your username'), false) }] });
    if (!ok) return;
    const wait = gate(`<div class="spin-wrap"><div class="spinner"></div><div class="dim">Deleting your account…</div></div>`);
    try {
      for (const rm of await byOwner(ME.pid)) await deleteRoom(rm.id);
      for (const f of await listFriends().catch(() => [])) await unfriend(f.pid).catch(() => {});
      await update(r(''), { [`friendReqs/${ME.pid}`]: null, [`status/${ME.pid}`]: null, [`usernames/${ME.profile.usernameLower}`]: null, [`profiles/${ME.pid}`]: null });
      await remove(r(`owners/${ME.pid}`));
      await remove(r(`users/${ME.acc}`));
      await remove(r(`uidmap/${ME.uid}`));
      clearSession();
      wait.node.querySelector('.gate-card').innerHTML = `<div class="gate-icon">👋</div><h1>Your account was deleted</h1><p class="dim">Everything you had on Playerr is gone. You can sign in with Sync to start fresh any time.</p><a class="btn primary" href="/index.html">OK</a>`;
    } catch (e) { wait.close(); toast('Couldn’t finish deleting: ' + e.message, { kind: 'bad' }); }
  };
}
main().then(pageDone).catch(e => { pageFail(e);  page.innerHTML = `<div class="empty">${esc(e.message)}</div>`; });
