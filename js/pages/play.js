// The game: loads a world (premade, a player's room, or a Studio test), then runs the play loop.
import * as THREE from 'three';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { requireAccount, ME, setPlaying } from '../core/auth.js';
import { OFFLINE } from '../core/config.js';
import { $, el, esc, toast, modal, avatarColor, initials } from '../core/ui.js';
import * as S from '../core/settings-store.js';
import { applyDeviceClass, isMobile } from '../core/device.js';
import { getRoom, getRoomData, addVisit } from '../core/rooms.js';
import { relation, sendRequest, accept } from '../core/friends.js';
import { premade, thumbFor } from '../worlds/index.js';
import { World } from '../engine/world.js';
import { FollowCamera } from '../engine/camera.js';
import { Input } from '../engine/input.js';
import { TouchControls } from '../engine/touch.js';
import { Player } from '../engine/player.js';
import { Audio } from '../engine/audio.js';
import { preload, EMOTES } from '../engine/character.js';
import { ScriptHost } from '../scripting/sandbox.js';
import { Vehicles } from '../engine/vehicles.js';
import { VehicleNet } from '../engine/vehicle-net.js';

const qs = new URLSearchParams(location.search);
const loadBar = $('#loadBar'), loadStep = $('#loadStep');
const progress = (k, text) => { loadBar.style.width = Math.round(k * 100) + '%'; if (text) loadStep.textContent = text; };

async function loadDef() {
  if (qs.get('world')) {
    const w = premade(qs.get('world'));
    if (!w) throw new Error('That world doesn’t exist.');
    return { key: 'w_' + w.id, name: w.name, desc: w.desc, thumb: thumbFor(w.id), gradient: w.gradient, def: w.build(), maxPlayers: w.players, back: '/index.html' };
  }
  if (qs.get('room')) {
    const id = qs.get('room'), room = await getRoom(id);
    if (!room || (room.hidden && room.owner !== ME.pid)) throw new Error('This room isn’t available. It may have been deleted, or its owner deactivated their account.');
    const data = await getRoomData(id);
    if (!data) throw new Error('This room has nothing in it yet.');
    return { key: id, room, name: room.name, desc: room.desc, thumb: room.thumb, def: data, maxPlayers: room.maxPlayers || 20, back: '/room.html?id=' + id };
  }
  if (qs.get('test')) {
    const t = JSON.parse(sessionStorage.getItem('playerr.test') || 'null');
    if (!t) throw new Error('Nothing to test — open this from Studio.');
    return { key: 'test_' + (ME.pid || 'x'), name: (t.name || 'Untitled') + ' (test)', desc: 'Testing your room from Studio. Only you are here.', def: t.world, test: true, maxPlayers: 1, back: null };
  }
  return { key: 'w_island', ...await (async () => { const w = premade('island'); return { name: w.name, desc: w.desc, def: w.build(), thumb: thumbFor('island'), maxPlayers: 30 }; })(), back: '/index.html' };
}

async function main() {
  await requireAccount();
  applyDeviceClass();
  let src;
  try { src = await loadDef(); } catch (e) { return fail(e.message); }
  document.title = src.name + ' · Playerr';
  $('#loadName').textContent = src.name; $('#loadDesc').textContent = src.desc || '';
  if (src.thumb) $('#loading').style.backgroundImage = `url("${src.thumb}")`; else if (src.gradient) $('#loading').style.background = src.gradient;
  const avatar = { m: S.get('avatarModel'), c: S.get('avatarTint'), h: S.get('avatarHeight') };
  const charLoad = preload(avatar.m).catch(e => console.warn('[Playerr] character load', e));
  const canvas = $('#view');
  const world = new World(canvas, src.def, { mode: 'play' });
  try { await world.init(progress); } catch (e) { console.error(e); return fail('This device couldn’t start the 3D world: ' + e.message); }
  progress(0.92, 'Waking up your character…');
  await charLoad;
  const audio = new Audio();
  const cam = new FollowCamera(world.camera, world.physics);
  const input = new Input(canvas, cam);
  if (isMobile()) new TouchControls(document.body, input, cam);
  const hud = makeHud();
  const player = new Player(world, avatar, { input, cam, audio, events: {
    touch: part => scripts.touched(part),
    died: reason => hud.died(reason),
    respawn: () => hud.health(100),
    health: h => hud.health(h),
  } });
  await player.character.ready;
  const labels = new CSS2DRenderer({ element: $('#labels') });
  const sizeLabels = () => labels.setSize(innerWidth, innerHeight); sizeLabels(); addEventListener('resize', sizeLabels);

  // scripts
  const scripts = new ScriptHost(world, { player, audio, playerName: ME.profile.username, hud, log: (k, t, line) => { if (k === 'error') { console.warn('[Room script]', t, line ? 'line ' + line : ''); if (src.test) hud.notify('Script error' + (line ? ' (line ' + line + ')' : '') + ': ' + t); } } });
  scripts.start(src.def.script);

  // multiplayer + chat
  let mp = null, chat = null;
  if (!OFFLINE && !src.test) {
    const { Multiplayer } = await import('../engine/multiplayer.js');
    const { Chat } = await import('../engine/chat.js');
    mp = new Multiplayer(world, src.key, ME, {
      onJoin: (pid, n) => { hud.sys(`${n} joined`); scripts.playerJoined(n); },
      onLeave: (pid, n) => hud.sys(`${n} left`),
      onChange: () => hud.board(),
    });
    try { await mp.start(avatar, src.maxPlayers); }
    catch (e) { return fail(e.message); }
    if (S.get('chat')) chat = new Chat(src.key, ME, m => {
      hud.chatLine(m.n, m.text, m.by === ME.pid);
      if (m.by !== ME.pid) { mp.bubble(m.by, m.text); scripts.chatted(m.n, m.text); }
      else if (S.get('bubbles')) hud.myBubble(m.text);
    });
    if (src.room) { addVisit(src.room.id); setPlaying({ id: src.room.id, name: src.room.name }); }
    else setPlaying({ id: src.key, name: src.name });
    addEventListener('pagehide', () => { mp.stop(); chat?.stop(); setPlaying(null); });
  }
  // drivable cars (worlds that have them)
  const cars = new Vehicles(world, { audio, cam, input, player, me: ME, hud, net: !OFFLINE && !src.test && (world.def.cars?.length || [...world.parts.values()].some(e => e.data.car)) ? new VehicleNet(src.key, ME) : null });
  await cars.init().catch(e => console.warn('[Playerr] cars', e));
  world.renderer.onFallback = () => hud.notify('Shader effects didn’t work on this device, so they’ve been turned off. You can turn them back on in Settings → Graphics.', 8);
  hud.bind({ world, player, mp, chat, src, input, audio, scripts, cars });
  if (OFFLINE) window.__plr = { world, player, cam, input, cars };   // local testing only

  // done loading
  $('#loading').classList.add('out'); $('#hud').classList.remove('hide');
  setTimeout(() => $('#loading').remove(), 800);
  canvas.focus();
  if (S.get('vignette')) $('#vignette').classList.remove('hide');
  if (S.get('grain')) $('#grain').classList.remove('hide');
  hud.sys(isMobile() ? 'Drag to look around. Use the stick to move.' : 'WASD to move · Space to jump · Shift to run · drag to look · / to chat · G to emote · Esc for the menu');

  // ambience
  const amb = () => {
    const p = player.body.pos, w = world.water;
    audio.setAmbience({ wind: Math.min(1, Math.max(0, (p.y - (w?.level || 0)) / 120)) * 0.6 + 0.2, water: w ? Math.max(0, 1 - Math.abs(p.y - w.level) / 30) * (world.terrain ? Math.max(0.2, 1 - Math.max(0, world.terrain.heightAt(p.x, p.z) - w.level) / 25) : 1) : 0, rain: world.def.env.weather === 'rain' });
  };
  setInterval(amb, 1500); amb();

  // main loop
  const clock = new THREE.Clock();
  let acc = 0, frames = 0, fpsT = 0;
  const cap = world.q.maxFps;
  const failed = new Set();
  const safe = (name, fn) => { try { fn(); } catch (e) { if (!failed.has(name)) { failed.add(name); console.error('[Playerr] ' + name + ' failed:', e); } } };
  function loop() {
    requestAnimationFrame(loop);
    const raw = clock.getDelta();
    if (cap) { acc += raw; if (acc < 1 / cap - 0.002) return; }
    const dt = Math.min(0.05, cap ? acc : raw); acc = 0;
    for (const k of input.consume()) {
      scripts.key(k);
      if (k === 'KeyG') hud.emoteWheel();
      if (k === 'KeyE') cars.toggleSeat();
      if (k === 'KeyR' && cars.mine?.car.fuel <= 0) cars.tow();
    }
    // each step is guarded: one failing part must never stop the world from being drawn
    safe('player', () => { if (!player.inCar) player.update(dt); });
    safe('cars', () => cars.update(dt));
    safe('camera', () => { if (cars.mine) cam.update(dt, cars.mine.car.pos, 1.35); else cam.update(dt, player.body.pos, player.body.height * 0.9); });
    safe('hud', () => hud.car(cars.status()));
    safe('scripts', () => scripts.update());
    safe('world', () => world.update(dt, player.body.pos));
    safe('multiplayer', () => { mp?.update(dt); mp?.send(player.netState()); });
    safe('seats', () => cars.poseRemotes(mp));
    world.render(dt);
    labels.render(world.scene, world.camera);
    frames++; fpsT += raw;
    if (fpsT > 0.5) { hud.fps(Math.round(frames / fpsT), world); frames = 0; fpsT = 0; }
  }
  loop();
}

function fail(text) {
  const l = $('#loading');
  l.innerHTML = `<div class="load-card"><div class="gate-icon">😕</div><h1>Couldn’t join</h1><p>${esc(text)}</p><a class="btn primary" href="/index.html">Back to Discover</a></div>`;
}

/* ---------------- HUD ---------------- */
function makeHud() {
  const log = $('#chatLog'), notices = $('#notices'), stats = new Map();
  let ctx = null;
  const line = (html, cls = '') => { const d = el('div', { class: 'cm ' + cls, html }); log.append(d); while (log.children.length > 60) log.firstChild.remove(); log.scrollTop = log.scrollHeight; setTimeout(() => d.style.opacity = '0.55', 20000); };
  const hud = {
    sys: t => line(esc(t), 'sys'),
    chat: t => line(esc(t), 'sys'),
    chatLine: (n, t, me) => line(`<b>${esc(n)}:</b> ${esc(t)}`, me ? 'me' : ''),
    myBubble: t => {},
    notify(text, s = 3) { const n = el('div', { class: 'notice', text }); notices.append(n); setTimeout(() => n.remove(), s * 1000); },
    big(text, s = 3) { const b = el('div', { class: 'bigtext', text }); $('#hud').append(b); setTimeout(() => b.remove(), s * 1000); },
    stat(name, value) { stats.set(name, value); hud.board(); },
    health(h) { $('#health i').style.width = h + '%'; },
    died(reason) { const d = el('div', { class: 'died', text: reason || 'You died' }); $('#hud').append(d); hud.health(0); setTimeout(() => d.remove(), 2100); },
    fps(f, world) {
      const e = $('#fps'); e.classList.toggle('hide', !S.get('showFps'));
      e.textContent = `${f} FPS · ${world.q.preset}${world.renderer.scale < 1 ? ' · ' + Math.round(world.renderer.scale * 100) + '%' : ''}`;
    },
    board() {
      const b = $('#board'), cols = [...stats.keys()];
      const rows = [{ name: ME.profile.username, me: true }, ...(ctx?.mp?.players() || [])];
      b.style.setProperty('--cols', cols.length);
      b.innerHTML = `<div class="board-head"><span>Players · ${rows.length}</span>${cols.map(c => `<span>${esc(c)}</span>`).join('')}</div>` +
        rows.slice(0, 12).map(r => `<div class="board-row ${r.me ? 'me' : ''}"><span>${esc(r.name)}</span>${cols.map(c => `<span>${r.me ? esc(stats.get(c)) : '–'}</span>`).join('')}</div>`).join('');
    },
    // car speedometer + fuel gauge, and "press E" hints
    car(st) {
      const panel = $('#carPanel'), hint = $('#carHint'), mob = isMobile();
      if (!panel || !hint) return;
      panel.classList.toggle('hide', !st.inCar || st.seat !== 'driver');
      if (st.inCar && st.seat === 'driver') {
        $('#carSpeed').textContent = Math.round(st.speed);
        const f = Math.round(st.fuel * 100), bar = $('#fuelBar');
        bar.style.width = f + '%'; bar.className = f < 15 ? 'low' : f < 35 ? 'mid' : '';
        $('#fuelPct').textContent = f + '%';
        const h = Math.round((st.health ?? 1) * 100), hb = $('#hpBar');
        if (hb) { hb.style.width = h + '%'; hb.className = h < 25 ? 'low' : h < 55 ? 'mid' : ''; $('#hpPct').textContent = h + '%'; }
      }
      let text = '';
      if (st.inCar) {
        if (st.sinking) text = mob ? 'Your car is sinking! Tap Get out!' : 'Your car is sinking! Press E to get out!';
        else if (st.empty) text = mob ? 'Out of gas! Tap Tow, or get out and walk to a gas station.' : 'Out of gas! Press R for a tow to the nearest gas station, or E to get out.';
        else if (st.refueling) text = st.dented ? 'Filling up and repairing… ⛽🔧' : 'Filling up… ⛽';
        else if (st.nearPump && (st.fuel < 0.999 || st.dented)) text = (mob ? 'Hold ⛽ to ' : 'Hold F to ') + (st.dented ? (st.fuel < 0.999 ? 'fill up & repair' : 'repair') : 'fill up');
      } else if (st.near && st.sunk) text = 'This car sank. It’ll be back soon.';
      else if (st.near) text = st.seatFree ? (mob ? '' : `Press E to ${st.seatFree === 'driver' ? 'drive' : 'ride along'}`) : 'This car is full';
      hint.textContent = text; hint.classList.toggle('hide', !text);
      $('#carBtn').classList.toggle('hide', !(st.inCar || (st.near && st.seatFree)));
      $('#carBtn').textContent = st.inCar ? '🚪 Get out' : st.seatFree === 'passenger' ? '🚗 Ride' : '🚗 Drive';
      $('#fuelBtn').classList.toggle('hide', !(mob && st.inCar && st.seat === 'driver' && st.nearPump && (st.fuel < 0.999 || st.dented)));
      $('#towBtn').classList.toggle('hide', !(st.inCar && st.empty));
    },
    // Emote wheel: G (or the 💃 button) opens it; click an emote or press 1–5. Moving cancels the emote.
    emoteWheel() {
      const old = document.querySelector('.emote-wheel'); if (old) { old.remove(); return; }
      const ch = ctx.player.character, w = el('div', { class: 'emote-wheel', role: 'menu', 'aria-label': 'Emotes' });
      const close = () => { w.remove(); removeEventListener('keydown', onKey, true); };
      const pick = async e => {
        close();
        if (ch.emoting === e.id) { ch.stopEmote(); return; }
        if (!(await ch.emote(e.id))) hud.notify('Couldn’t load that emote — try again.');
      };
      EMOTES.forEach((e, i) => {
        const a = (i / EMOTES.length) * Math.PI * 2 - Math.PI / 2;
        const b = el('button', { class: 'emote-btn' + (ch.emoting === e.id ? ' on' : ''), role: 'menuitem', style: { left: `calc(50% + ${Math.cos(a) * 92}px)`, top: `calc(50% + ${Math.sin(a) * 92}px)` } },
          el('span', { class: 'ei', text: e.icon }), el('span', { class: 'el', text: e.label }), el('kbd', { text: String(i + 1) }));
        b.onclick = () => pick(e);
        w.append(b);
      });
      w.append(el('div', { class: 'emote-mid', text: ch.emoting ? 'Tap to stop' : 'Emotes' }));
      w.querySelector('.emote-mid').onclick = () => { ch.stopEmote(); close(); };
      const onKey = ev => {
        const n = Number(ev.key);
        if (n >= 1 && n <= EMOTES.length) { ev.preventDefault(); ev.stopImmediatePropagation(); pick(EMOTES[n - 1]); }
        else if (ev.key === 'Escape' || ev.code === 'KeyG') { ev.preventDefault(); ev.stopImmediatePropagation(); close(); }
      };
      addEventListener('keydown', onKey, true);
      setTimeout(() => document.addEventListener('pointerdown', ev => { if (!w.contains(ev.target)) close(); }, { once: true }), 0);
      $('#hud').append(w);
    },
    bind(c) {
      ctx = c; hud.board();
      const form = $('#chatForm'), input = $('#chatIn');
      const openChat = () => { if (!c.chat) return hud.notify(OFFLINE || c.src.test ? 'Chat is off while testing.' : 'Chat is turned off in Settings.'); form.classList.remove('hide'); input.focus(); c.input.enabled = false; };
      const closeChat = () => { form.classList.add('hide'); input.blur(); c.input.enabled = true; $('#view').focus(); };
      $('#chatBtn').onclick = () => (form.classList.contains('hide') ? openChat() : closeChat());
      form.onsubmit = e => { e.preventDefault(); const t = input.value.trim(); input.value = ''; if (t) c.chat?.send(t).catch(err => hud.notify('Couldn’t send: ' + err.message)); closeChat(); };
      input.onkeydown = e => { if (e.key === 'Escape') closeChat(); };
      addEventListener('keydown', e => {
        if (document.activeElement === input || document.querySelector('.gmenu-back') || document.querySelector('.modal-back')) return;
        if (e.key === '/' || e.key === 'Enter') { e.preventDefault(); openChat(); }
        if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); openMenu(c); }
      });
      $('#menuBtn').onclick = () => openMenu(c);
      $('#emoteBtn').onclick = () => hud.emoteWheel();
      $('#carBtn').onclick = () => c.cars.toggleSeat();
      $('#towBtn').onclick = () => c.cars.tow();
      const fuelDown = v => { if (v) c.input.keys.add('KeyF'); else c.input.keys.delete('KeyF'); };
      $('#fuelBtn').onpointerdown = () => fuelDown(true); $('#fuelBtn').onpointerup = $('#fuelBtn').onpointerleave = () => fuelDown(false);
      $('#crosshair').classList.toggle('enabled', S.get('crosshair'));
    },
  };
  return hud;
}

/* ---------------- In-game menu ---------------- */
async function openMenu(c) {
  if (document.querySelector('.gmenu-back')) return;
  c.input.enabled = false; if (c.input.locked) document.exitPointerLock();
  const back = el('div', { class: 'gmenu-back' });
  const box = el('div', { class: 'gmenu', role: 'dialog', 'aria-label': 'Game menu' });
  box.innerHTML = `<div class="gtabs"><button data-t="players" class="on">Players</button><button data-t="settings">Settings</button><button data-t="help">Help</button></div><div class="gbody" id="gbody"></div>
    <div class="gfoot"><button class="btn ghost" id="gReset">Reset character</button><div class="row"><button class="btn ghost" id="gResume">Resume</button><button class="btn danger" id="gLeave">Leave</button></div></div>`;
  back.append(box); document.body.append(back);
  const close = () => { back.remove(); c.input.enabled = true; $('#view').focus(); };
  back.onclick = e => { if (e.target === back) close(); };
  const onKey = e => { if (e.key === 'Escape') { close(); removeEventListener('keydown', onKey); } };
  addEventListener('keydown', onKey);
  box.querySelector('#gResume').onclick = close;
  box.querySelector('#gReset').onclick = () => { close(); c.player.kill('Resetting…'); };
  box.querySelector('#gLeave').onclick = async () => { await c.mp?.stop(); c.chat?.stop(); setPlaying(null); location.href = c.src.back || '/studio.html'; };
  const body = box.querySelector('#gbody');
  const tabs = { players: () => playersTab(body, c), settings: () => settingsTab(body, c), help: () => helpTab(body) };
  box.querySelectorAll('.gtabs button').forEach(b => b.onclick = () => { box.querySelectorAll('.gtabs button').forEach(x => x.classList.toggle('on', x === b)); tabs[b.dataset.t](); });
  tabs.players();
}
async function playersTab(body, c) {
  const list = [{ pid: ME.pid, name: ME.profile.username, me: true }, ...(c.mp?.players() || [])];
  body.innerHTML = `<div class="dim small" style="margin-bottom:.6rem">${list.length} in this room</div>`;
  for (const p of list) {
    const row = el('div', { class: 'prow' });
    row.innerHTML = `<span class="pfp" style="background:${avatarColor(p.pid)}">${esc(initials(p.name))}</span><div class="grow"><b>${esc(p.name)}${p.me ? ' (you)' : ''}</b></div>`;
    const act = el('div', { class: 'row' });
    row.append(act); body.append(row);
    if (p.me || OFFLINE) continue;
    act.append(el('a', { class: 'btn sm ghost', href: '/profile.html?u=' + encodeURIComponent(p.pid), target: '_blank' }, 'Profile'));
    const btn = el('button', { class: 'btn sm primary' }, '…'); act.append(btn);
    const paint = rel => {
      btn.disabled = rel === 'sent' || rel === 'friends';
      btn.textContent = { none: 'Add friend', sent: 'Request sent', received: 'Accept request', friends: 'Friends ✓' }[rel] || 'Add friend';
      btn.onclick = async () => {
        try {
          if (rel === 'received') { await accept(p.pid); toast(`You and ${p.name} are now friends`); paint('friends'); }
          else { await sendRequest(p.pid); toast(`Friend request sent to ${p.name}`); paint('sent'); }
        } catch (e) { toast(e.message, { kind: 'bad' }); }
      };
    };
    relation(p.pid).then(paint).catch(() => paint('none'));
  }
}
function settingsTab(body, c) {
  const q = (key, label, html) => `<label for="q_${key}">${label}</label>${html}`;
  const s = S.load();
  body.innerHTML = `<div class="qset">
    ${q('quality', 'Graphics quality', `<select class="input" id="q_quality">${['auto', 'low', 'medium', 'high', 'ultra'].map(v => `<option value="${v}" ${s.quality === v ? 'selected' : ''}>${v[0].toUpperCase() + v.slice(1)}</option>`).join('')}</select>`)}
    ${q('sensitivity', 'Camera sensitivity', `<input type="range" id="q_sensitivity" min="0.2" max="3" step="0.05" value="${s.sensitivity}">`)}
    ${q('fov', 'Field of view', `<input type="range" id="q_fov" min="55" max="100" step="1" value="${s.fov}">`)}
    ${q('exposure', 'Brightness', `<input type="range" id="q_exposure" min="0.5" max="1.8" step="0.05" value="${s.exposure}">`)}
    ${q('volMaster', 'Volume', `<input type="range" id="q_volMaster" min="0" max="1" step="0.05" value="${s.volMaster}">`)}
    ${q('showFps', 'Show FPS', `<input type="checkbox" id="q_showFps" ${s.showFps ? 'checked' : ''}>`)}
    ${q('names', 'Show player names', `<input type="checkbox" id="q_names" ${s.names ? 'checked' : ''}>`)}
  </div><p class="dim small" style="margin-top:1rem">Graphics quality applies when you rejoin. <a href="/settings.html" target="_blank" style="color:var(--acc)">All settings →</a></p>`;
  body.querySelectorAll('input,select').forEach(i => i.oninput = () => {
    const key = i.id.slice(2), v = i.type === 'checkbox' ? i.checked : i.type === 'range' ? Number(i.value) : i.value;
    S.set(key, v);
    if (key === 'exposure') c.world.renderer.applySettings();
    if (key === 'quality') toast('Rejoin the room to use the new graphics quality.', { actions: [{ label: 'Rejoin now', primary: true, onClick: () => location.reload() }] });
  });
}
function helpTab(body) {
  body.innerHTML = isMobile()
    ? `<p><b>Move:</b> the stick at the bottom. Push it all the way to run.</p><p><b>Jump:</b> the ⤒ button. Hold it in water to swim up.</p><p><b>Look around:</b> drag anywhere. Pinch to zoom.</p><p><b>Chat:</b> 💬 · <b>Emotes:</b> 💃</p>`
    : `<p><b>W A S D</b> or arrow keys — move · <b>Shift</b> — run · <b>Space</b> — jump / swim up</p><p><b>Drag</b> with the mouse — look around · <b>Scroll</b> — zoom (all the way in for first person)</p><p><b>/</b> or <b>Enter</b> — chat · <b>G</b> — emote wheel (then 1–5) · <b>E</b> — get in / out of a car (W/S drive, A/D steer, Space handbrake, hold F at a pump to refuel, R for a tow) · <b>Esc</b> — this menu${S.get('shiftLock') ? ' · <b>Ctrl</b> — shift lock' : ''}</p>`;
}

main().catch(e => { console.error(e); fail(e.message); });
