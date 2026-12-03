// Life on board a plane (and what you carry around the airport): walking in through the door, trays, window blinds,
// bathroom doors, cooking in the galley and serving it, and the captain's announcements, spoken to everyone on the plane.
// Shared in the database next to the plane's position: vehicles/<server>/<plane>/x = { tr, bl, lv, ov, ml } and /an = { t, x, n, by }.
import * as THREE from 'three';
import { PLANE_SEATS, DOORS, LAVS, FLOOR, GEAR, OVENS, MEALS, WINS, WIN_Y } from './plane-model.js';
import { isMobile } from '../core/device.js';
import * as S from '../core/settings-store.js';
import { filter } from './chat.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), COOK = 10000;

/* ---------- speaking ---------- */
let voices = [];
try { const load = () => { voices = speechSynthesis.getVoices(); }; load(); speechSynthesis.addEventListener?.('voiceschanged', load); } catch { /* no speech here */ }
export function speak(text, { rate = 1, pitch = 1, vol = 1, now = false } = {}) {
  try {
    const u = new SpeechSynthesisUtterance(text), en = voices.filter(v => /^en/i.test(v.lang)); u.voice = en.find(v => /Daniel|Google UK English Male|Samantha|Google US English|Aria|Guy/i.test(v.name)) || en[0] || null; u.rate = rate; u.pitch = pitch; u.volume = Math.max(0, Math.min(1, vol * (S.get('volMaster') ?? 1) * (S.get('volSfx') ?? 1)));
    if (now) speechSynthesis.cancel(); speechSynthesis.resume?.(); speechSynthesis.speak(u); return true;
  } catch { return false; }
}

/* ---------- things in your hands ---------- */
// 'bag:<colour>' = a suitcase you roll along, 'meal:<id>:<0|1>' = a tray with food (1 = hot), 'food:<emoji>'
const mats = {}, mat = (c, o = {}) => mats[c + JSON.stringify(o)] ??= new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, ...o });
export function suitcase(color) {
  const g = new THREE.Group(), add = (geo, m, x, y, z) => { const k = new THREE.Mesh(geo, m); k.position.set(x, y, z); k.castShadow = true; g.add(k); return k; }; suitcase.g ??= { body: new THREE.BoxGeometry(0.44, 0.62, 0.25), rib: new THREE.BoxGeometry(0.03, 0.6, 0.262), side: new THREE.BoxGeometry(0.445, 0.03, 0.02), bar: new THREE.CylinderGeometry(0.009, 0.009, 0.42, 8), grip: new THREE.BoxGeometry(0.24, 0.03, 0.035), wheel: new THREE.CylinderGeometry(0.032, 0.032, 0.03, 12).rotateZ(Math.PI / 2), tag: new THREE.BoxGeometry(0.1, 0.06, 0.005) }; const G = suitcase.g, grey = mat('#b7bec6', { metalness: 0.8 }), black = mat('#1b1d20');
  add(G.body, mat(color), 0, 0.37, 0); for (const x of [-0.15, -0.075, 0, 0.075, 0.15]) add(G.rib, mat(color, { roughness: 0.6 }), x, 0.37, 0); add(G.side, black, 0, 0.37, 0.125); for (const x of [-0.1, 0.1]) add(G.bar, grey, x, 0.88, -0.08); add(G.grip, black, 0, 1.09, -0.08); for (const x of [-0.18, 0.18]) for (const z of [-0.08, 0.08]) add(G.wheel, black, x, 0.032, z); add(G.tag, mat('#19a9f5'), 0.08, 0.72, 0.1); return g;
}
export function mealMesh(id, hot) {
  const g = new THREE.Group(), add = (geo, m, x, y, z) => { const k = new THREE.Mesh(geo, m); k.position.set(x, y, z); k.castShadow = true; g.add(k); return k; }, c = MEALS[id]?.[2] || '#d8a050';
  if (id === 'coffee') { add(new THREE.CylinderGeometry(0.042, 0.032, 0.1, 18), mat('#ffffff'), 0, 0.05, 0); add(new THREE.CylinderGeometry(0.037, 0.037, 0.004, 18), mat(c), 0, 0.092, 0); add(new THREE.TorusGeometry(0.026, 0.007, 8, 16), mat('#ffffff'), 0.05, 0.05, 0); }
  else { add(new THREE.BoxGeometry(0.32, 0.015, 0.22), mat('#dfe4ea'), 0, 0.008, 0); add(new THREE.BoxGeometry(0.17, 0.035, 0.13), mat('#f7f8fa'), -0.05, 0.03, 0.02); for (let i = 0; i < 7; i++) add(new THREE.SphereGeometry(0.022, 10, 8), mat(i % 3 ? c : '#5a9a3c'), -0.11 + (i % 4) * 0.04, 0.05, i < 4 ? 0 : 0.045); add(new THREE.CylinderGeometry(0.028, 0.024, 0.07, 14), mat('#8fd0ff', { transparent: true, opacity: 0.7 }), 0.11, 0.05, -0.04); add(new THREE.SphereGeometry(0.03, 12, 8), mat('#d9a35b'), 0.1, 0.035, 0.055); add(new THREE.BoxGeometry(0.012, 0.004, 0.12), mat('#c7cdd4', { metalness: 0.9 }), 0.06, 0.02, 0.01); }
  if (hot) { const t = performance.now(); g.userData.steam = t; } return g;
}
// shows what someone holds. holder = any object that remembers it ({ ch } of a player)
export function carry(h, ch, what, dt, fx) {
  if (h.cyNow !== what) { h.cyNow = what; h.cyMesh?.removeFromParent(); h.cyMesh = null; if (what && ch?.root) { const [k, a, b] = what.split(':'); h.cyMesh = k === 'bag' ? suitcase(a) : mealMesh(a, b === '1'); h.cyMesh.position.set(...(k === 'bag' ? [-0.42, 0, -0.42] : [0, 1.12, 0.42])); if (k === 'bag') h.cyMesh.rotation.x = -0.28; ch.root.add(h.cyMesh); } }
  if (h.cyMesh) { if (h.cyMesh.parent !== ch.root) ch.root.add(h.cyMesh); if (what.endsWith(':1') && fx && Math.random() < dt * 5) fx.puff(h.cyMesh.getWorldPosition(V(0, 0, 0)), V(0, 0.3, 0), { life: 0.8, from: 0.05, to: 0.22, color: 0xffffff, alpha: 0.18 }); }
}

/* ---------- pop-ups ---------- */
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
export function popup(input, title, build) {
  closePopup(); const box = el('div', 'pl-pop'), head = el('div', 'pl-pop-h'), b = el('b'); b.textContent = title; const x = el('button', 'pl-x', '✕'); x.setAttribute('aria-label', 'Close'); head.append(b, x); box.append(head); build(box); (document.getElementById('hud') || document.body).append(box); if (input) { input.enabled = false; input.keys.clear(); if (input.locked) document.exitPointerLock(); }
  const esc = e => { if (e.code === 'Escape') { e.stopPropagation(); closePopup(); } }; addEventListener('keydown', esc, true); popup.open = { box, close: () => { removeEventListener('keydown', esc, true); box.remove(); popup.open = null; if (input) input.enabled = true; document.getElementById('view')?.focus(); } }; x.onclick = closePopup; return box;
}
export const closePopup = () => popup.open?.close();

const PRESETS = [['👋 Welcome', 'Welcome aboard Sync Air! This is your captain speaking. Please put on your seat belt and close your tray table.'], ['🛫 Take-off', 'Cabin crew, please take your seats for take-off.'], ['☁️ Cruising', 'We have reached our cruising height. You can walk around the cabin now. Food is on its way!'], ['🌪️ Bumpy', 'It may get bumpy for a moment. Please go back to your seat.'], ['🛬 Landing', 'We are about to land. Please sit down and fold your tray table away.'], ['👋 Goodbye', 'Thank you for flying Sync Air. We hope to see you again soon!'], ['🚨 Brace', 'Brace! Brace! Brace for impact!']];

export class Cabin {
  constructor(cm) { this.cm = cm; this.t = 0; }
  get P() { return this.cm.player; }
  aboard(c) { return this.P && (this.P.cabin === c || this.cm.mine?.craft === c); }
  get here() { return this.P?.cabin || (this.cm.mine?.craft.kind === 'plane' ? this.cm.mine.craft : null); }
  // one shared switch on a plane: group tr (trays), bl (blinds), lv (bathroom doors), ov (ovens), ml (meals on trays)
  set(c, group, key, val) { if (val) c.x[group][key] = val; else delete c.x[group][key]; c.furnish(); this.cm.net?.setX(c, group, key, val || null); }
  got(c, v) { const x = v.x || {}; c.x = { tr: { ...x.tr }, bl: { ...x.bl }, lv: { ...x.lv }, ov: { ...x.ov }, ml: { ...x.ml } }; const j = JSON.stringify(c.x); if (j !== c.xj) { c.xj = j; c.furnish(); } if (v.an && v.an.t !== c.anT) { const first = c.anT === undefined; c.anT = v.an.t; c.last = v.an; if (!first) this.hear(c, v.an); } else if (!v.an && c.anT === undefined) c.anT = 0; }

  /* ---------- getting in and out on foot ---------- */
  doorway(dt) {
    const P = this.P, cm = this.cm; if (!P || P.dead || cm.mine) return;
    if (!P.cabin) {
      if (P.inCar) return; for (const c of cm.list) { if (c.kind !== 'plane' || c.wreck || P.body.pos.distanceToSquared(c.pos) > 700) continue; const l = c.toLocal(P.body.pos.clone()); if (l.x > 2.3 || l.x < 0.5 || Math.abs(l.y - FLOOR) > 0.75) continue; const i = DOORS.findIndex((d, k) => Math.abs(l.z - d.z) < 0.56 && c.doorK[k] > 0.7); if (i >= 0) { this.enter(c, l); return; } }
    } else { const c = P.cabin, l = P.lp; if (l.x > 2.5 || l.y < FLOOR - 1.5) this.exit(); else if (c.wreck) P.cabin = null; }
  }
  enter(c, l) { const P = this.P, b = P.body; P.cabin = c; P.lp = V(Math.min(l.x, 2.3), Math.max(l.y, FLOOR), l.z); P.radius0 ??= b.radius; b.radius = 0.27; b.vel.sub(c.vel).applyAxisAngle(UP, -c.yaw); b.vel.y = 0; P.lastGround = null; P.lastTouch = new Set(); if (c.welcome !== true) { c.welcome = true; this.cm.say(`Welcome aboard ${c.name}! Pick any seat: look at it and press E.`, 4); } this.cm.onEvent?.('board', {}); }
  exit() { const P = this.P, b = P.body, c = P.cabin; if (!c) return; b.pos.copy(c.local(P.lp)); b.vel.applyAxisAngle(UP, c.yaw).add(c.vel); P.cabin = null; if (P.radius0) b.radius = P.radius0; P.lastGround = null; P.character.root.rotation.set(0, P.yaw, 0); this.cm.cam.maxDist = 30; if (this.camWas) { this.cm.cam.dist = this.camWas; this.camWas = null; } }

  /* ---------- what E does in the cabin ---------- */
  target() {
    const P = this.P, c = P?.cabin; if (!c || P.dead) return null; const l = P.lp, cam = this.cm.world.camera, o = c.toLocal(cam.getWorldPosition(V(0, 0, 0))), dir = cam.getWorldDirection(V(0, 0, 0)).applyQuaternion(c.q.clone().invert()), list = [];
    const aim = (p, reach) => { const d = Math.hypot(p.x - l.x, p.z - l.z); if (d > reach) return null; const v = p.clone().sub(o), t = Math.max(0, v.dot(dir)); return v.addScaledVector(dir, -t).length() + d * 0.35; }, add = (p, reach, x) => { const s = aim(p, reach); if (s != null) list.push({ ...x, s: s + (x.bias || 0) }); };
    const cy = P.carry?.startsWith('meal') ? P.carry.split(':') : null;
    LAVS.forEach(([f, k], i) => { const open = !!c.x.lv['l' + i], inside = this.inLav(c, i, true); if (open || inside || !this.occupied(c, i)) add(V(-0.5, FLOOR + 1.1, (f + k) / 2), 1.5, { icon: '🚪', text: (open ? 'close' : 'open') + ' the bathroom door', go: () => { this.set(c, 'lv', 'l' + i, open ? null : 1); this.cm.audio?.play(open ? 'door' : 'doorOpen'); } }); else add(V(-0.5, FLOOR + 1.1, (f + k) / 2), 1.5, { icon: '🔒', text: 'wait: someone is in there', go: () => this.cm.say('Occupied!', 2) }); if (inside) add(V(-1.2, FLOOR + 1, f - 0.2), 1.4, { icon: '🧼', text: 'wash your hands', go: () => { this.cm.audio?.burst?.(2400, 0.8, 1.6, 0.22); this.cm.say('🧼 Squeaky clean', 2); } }); });
    if (!cy) add(V(-1.2, FLOOR + 1, -10.1), 2.0, { icon: '🍽️', text: 'pick a meal', go: () => this.menu(c) });
    if (!cy) add(V(0.92, FLOOR + 1.15, -11.6), 1.6, { icon: '☕', text: 'make a coffee', go: () => { this.cm.audio?.burst?.(1500, 2, 1.5, 0.25); P.carry = 'meal:coffee:1'; this.cm.say('☕ Fresh coffee! Bring it to someone, or sit down and drink it.', 3); } });
    OVENS.forEach((p, i) => { const o2 = c.x.ov['o' + i], at = V(p.x, FLOOR + 1.2, -11.6), left = o2 ? COOK - (Date.now() - o2.at) : 0; if (o2 && left <= 0 && !cy) add(at, 1.7, { bias: -0.2, icon: '🔥', text: `take out the ${MEALS[o2.m]?.[1]}`, go: () => { P.carry = `meal:${o2.m}:1`; this.set(c, 'ov', 'o' + i, null); this.cm.audio?.play('doorOpen'); this.cm.say('Hot and ready! Bring it to a passenger, or sit down and eat it.', 3.5); } }); else if (o2 && left > 0) add(at, 1.7, { icon: '⏲️', text: `wait ${Math.ceil(left / 1000)} s`, go: () => {} }); else if (!o2 && cy && cy[2] !== '1') add(at, 1.8, { bias: -0.3, icon: '🔥', text: `heat the ${MEALS[cy[1]][1]}`, go: () => { this.set(c, 'ov', 'o' + i, { m: cy[1], at: Date.now() }); P.carry = null; this.cm.audio?.play('door'); } }); });
    if (cy && cy[2] === '1') c.seats.forEach((pid, i) => { const s = PLANE_SEATS[i]; if (pid && s.pax && !c.x.ml['m' + i]) add(s.hip.clone().setY(s.hip.y + 0.3), 2.1, { bias: -0.35, icon: '🍽️', text: `serve the ${MEALS[cy[1]][1]} to ${this.name(pid)}`, go: () => { this.set(c, 'tr', 't' + i, 1); this.set(c, 'ml', 'm' + i, { m: cy[1] }); P.carry = null; this.cm.audio?.play('coin'); this.cm.onEvent?.('serve', {}); } }); });
    if (cy) add(V(-1.2, FLOOR + 1, -9.4), 1.3, { bias: 0.5, icon: '🗑️', text: 'throw the food away', go: () => { P.carry = null; } });
    c.seatDefs.forEach((s, i) => { if (c.seats[i] || Math.abs(s.hip.z - l.z) > 2 || (s.lav != null && !this.inLav(c, s.lav, true))) return; add(s.hip.clone().setY(s.hip.y + 0.35), s.drive || s.crew ? 1.7 : 2.0, { seat: { craft: c, i, seat: s }, icon: s.drive ? '✈️' : s.lav != null ? '🚽' : '💺', text: s.drive ? 'fly the plane' : s.crew && i === 1 ? 'sit in the first officer’s seat' : s.lav != null ? 'sit on the toilet' : `sit in ${s.name}` }); });
    for (const d of DOORS) { const k = DOORS.indexOf(d); if (c.parked) add(V(1.75, FLOOR + 1.1, d.z), 1.5, { bias: 0.25, icon: '🚪', text: (c.door[k] ? 'close' : 'open') + ' the door', go: () => this.askDoor(c, k) }); }
    return list.filter(x => x.s < 1.5).sort((a, b) => a.s - b.s)[0] || null;
  }
  captain(c) { const p = c.seats[0]; return p && !this.cm.gone(p) ? p : null; }
  askDoor(c, k, open = !c.door[k]) {
    const cm = this.cm, g = cm.airport?.gateOf(c, 9); if (!c.parked) return; if (open && k === 0 && !c.sink && (!g || g.remote)) return cm.say('No jet bridge here. Use the back door: it has its own stairs.', 3);
    if (!cm.net || cm.owns(c)) { if (c.push) c.halt(); c.doors(open, k); cm.net?.send(c, true); return; }
    if (!this.captain(c)) return this.forceDoor(c, k, open);
    // the captain's game does it. If it doesn't answer (closed laptop, other tab), do it from here
    cm.net.askDoor(c, k, open); setTimeout(() => { if (c.door[k] !== open && c.parked && !cm.owns(c)) this.forceDoor(c, k, open); }, 1500);
  }
  forceDoor(c, k, open) { const cm = this.cm; c.halt(); c.doors(open, k); if (!this.captain(c)) { c.simByMe = true; cm.tookAt = performance.now(); } cm.net?.send(c, true); c.unpack(c.pack()); }
  // someone else asked for a door and I'm the one running this plane
  doorAsked(c, q) { if (!c.parked || (q.k !== 0 && q.k !== 1) || (c.door[q.k] === !!q.o && (q.k === 1 || !q.o || this.cm.airport?.docked(c)))) return; if (c.push) c.halt(); c.doors(!!q.o, q.k); this.cm.net?.send(c, true); if (this.cm.mine?.craft === c) this.cm.say(q.o ? 'Someone opened a door' : 'Someone closed a door', 2.5); }
  // standing outside a plane that isn't moving: open its door, or climb in if there are no stairs
  outside() {
    const P = this.P; if (!P || P.cabin || P.dead || P.inCar || this.cm.mine) return null; let best = null;
    // at the end of a walkway: the front door of whatever is parked there
    const A = this.cm.airport, br = A?.bridgeAt(P.body.pos); if (br) {
      const c = this.cm.list.find(x => x.kind === 'plane' && !x.wreck && A.gateOf(x, 9) === br.g); if (!c) { const n = this.cm.list.filter(x => x.kind === 'plane' && !x.wreck && A.docked(x)).map(x => A.gateOf(x).n).sort((a, b) => a[0].localeCompare(b[0]) || a.slice(1) - b.slice(1)); return { info: n.length ? `No plane here right now. There are planes at ${n.join(', ')}.` : 'No plane here right now.' }; }
      if (!c.parked) return { info: 'The plane is moving. Wait until it stops.' }; if (this.captain(c) && (c.push || c.thr > 0.05) && !A.gateOf(c, 1.5)) return { info: 'This plane is leaving. Catch the next one!' }; return c.door[0] && A.docked(c) ? null : { s: 0, text: 'open the plane door', btn: '🚪 Open door', go: () => this.askDoor(c, 0, true) };
    }
    for (const c of this.cm.list) {
      if (c.kind !== 'plane' || !c.parked || P.body.pos.distanceToSquared(c.pos) > 700) continue; const l = c.toLocal(P.body.pos.clone()); if (l.x < 1.2 || l.x > 6.5 || l.y > FLOOR + 1.3 || l.y < -GEAR - 1.8) continue;
      DOORS.forEach((d, k) => {
        if (k === 0 && !c.sink) return; const s = Math.hypot(l.x - 2, l.z - d.z); if (Math.abs(l.z - d.z) > 3 || (best && best.s <= s)) return;
        if (!c.door[k]) best = { s, text: 'open the plane door', btn: '🚪 Open door', go: () => this.askDoor(c, k) };
        else if (c.doorK[k] > 0.7 && (c.sink || !c.stairsOn) && l.x < 4.5) best = { s, text: 'climb into the plane', btn: '✈️ Climb in', go: () => { const at = V(1.2, FLOOR, d.z); P.body.pos.copy(c.local(at.clone())); P.body.vel.copy(c.vel); this.enter(c, at); } };
      });
    }
    return best;
  }
  name(pid) { return this.cm.mp?.remotes.get(pid)?.name || 'a passenger'; }
  inBox(l, i) { const [f, k] = LAVS[i]; return l.x < -0.5 && l.z < f && l.z > k; }
  inLav(c, i, meOnly = false) { if (this.P?.cabin === c && this.inBox(this.P.lp, i)) return true; return !meOnly && this.occupied(c, i); }
  occupied(c, i) { if (c.seatDefs.some((s, k) => s.lav === i && c.seats[k])) return true; for (const r of this.cm.mp?.remotes.values() || []) if (r.on === c.id && r.lp && this.inBox({ x: r.lp[0], z: r.lp[2] }, i)) return true; return false; }
  menu(c) { popup(this.cm.input, '🍽️ Pick a meal', box => { const g = el('div', 'pl-grid'); for (const [id, [ic, n]] of Object.entries(MEALS)) if (id !== 'coffee') { const b = el('button', 'pl-b', `<i>${ic}</i>${n}`); b.onclick = () => { closePopup(); this.P.carry = `meal:${id}:0`; this.cm.say('It’s cold. Put it in an oven for 10 seconds.', 3); }; g.append(b); } box.append(g); }); }

  /* ---------- while you sit ---------- */
  seatKey(c, i, k) {
    const s = c.seatDefs[i]; if (!s.pax) return false; const t = 't' + i, m = c.x.ml['m' + i];
    if (k === 'KeyF') { if (c.x.tr[t] && m) this.cm.say('Finish your food first (X).', 2); else { this.set(c, 'tr', t, c.x.tr[t] ? null : 1); this.cm.audio?.burst?.(1700, 2, 0.05, 0.25); } return true; }
    if (k === 'KeyB') { const n = this.window(s); if (n == null) this.cm.say('Only window seats have a blind.', 2); else { this.set(c, 'bl', n, c.x.bl[n] ? null : 1); this.cm.audio?.burst?.(1100, 1, 0.16, 0.2); } return true; }
    if (k === 'KeyX' && m) { this.set(c, 'ml', 'm' + i, null); this.P.health = Math.min(100, this.P.health + 40); this.P.events.health?.(this.P.health); this.cm.audio?.burst?.(700, 1, 0.1, 0.3); this.cm.say(`${MEALS[m.m]?.[0] || '🍽️'} Yum!`, 2.5); this.cm.onEvent?.('eat', {}); return true; }
    return false;
  }
  window(s) { if (!/[AF]/.test(s.l || '')) return null; let b = 0; WINS.forEach((z, i) => { if (Math.abs(z - s.hip.z - 0.22) < Math.abs(WINS[b] - s.hip.z - 0.22)) b = i; }); return 'b' + (b * 2 + (s.l === 'A' ? 0 : 1)); }
  // carried a hot meal to your own seat: it goes on your tray
  satDown(c, i) { const cy = this.P.carry?.split(':'); if (cy?.[0] === 'meal' && cy[2] === '1' && c.seatDefs[i].pax) { this.set(c, 'tr', 't' + i, 1); this.set(c, 'ml', 'm' + i, { m: cy[1] }); this.P.carry = null; } }
  meals(c) { const C = c.by.cabin; for (const m of c.mealM || []) m.removeFromParent(); c.mealM = Object.entries(c.x.ml).map(([k, v]) => { const s = PLANE_SEATS[+k.slice(1)]; if (!s) return null; const m = mealMesh(v.m, true); m.position.set(s.hip.x, FLOOR + 0.68, s.hip.z + (s.biz ? 0.46 : 0.32)); m.rotation.y = Math.PI; C.add(m); return m; }).filter(Boolean); }

  /* ---------- announcements ---------- */
  canAnnounce() { const m = this.cm.mine; return !!m && m.craft.kind === 'plane' && m.seat.crew ? m.craft : null; }
  ask() {
    const c = this.canAnnounce(); if (!c) return; popup(this.cm.input, '📢 Announcement', box => {
      const f = el('form', 'pl-say'), i = el('input'); i.maxLength = 200; i.placeholder = 'Type what to say to the whole plane…'; i.setAttribute('aria-label', 'Announcement'); const b = el('button', 'pl-b go', '📢 Speak'); b.type = 'submit'; f.append(i, b); f.onsubmit = e => { e.preventDefault(); const t = i.value.trim(); if (!t) return; closePopup(); this.announce(c, t); };
      const g = el('div', 'pl-pre'); for (const [n, t] of PRESETS) { const p = el('button', 'pl-b', n); p.onclick = () => { closePopup(); this.announce(c, t); }; g.append(p); } if (c.last) { const p = el('button', 'pl-b', '🔁 Hear the last one again'); p.onclick = () => { closePopup(); this.hear(c, c.last); }; g.append(p); } box.append(f, g); setTimeout(() => i.focus(), 30);
    });
  }
  announce(c, text) { const m = this.cm.mine, an = { t: Date.now(), x: filter(String(text).slice(0, 200)), n: String(this.cm.me?.name || (m?.seat.drive ? 'Captain' : 'Crew')).slice(0, 24), by: m?.seat.drive ? 'Captain' : m?.i === 1 ? 'First officer' : 'Cabin crew' }; if (this.cm.net) this.cm.net.announce(c, an); else { c.last = an; this.hear(c, an); } this.cm.onEvent?.('announce', {}); }
  // ding-dong, then the voice. Everyone on board hears it, the captain too
  hear(c, an) {
    if (!this.aboard(c) || !an?.x) return; an = { ...an, x: filter(String(an.x).slice(0, 200)) }; const A = this.cm.audio; A?.tone?.(880, 0.9, 0.16, 'sine'); A?.tone?.(698, 1.2, 0.16, 'sine', 0, 0.45); A?.burst?.(1800, 0.7, 0.2, 0.06);
    clearTimeout(this.sayT); this.sayT = setTimeout(() => speak(an.x, { rate: 0.98, pitch: an.by === 'Cabin crew' ? 1.15 : 0.85, now: true }), 1150);
    const box = this.cap ??= (() => { const d = el('div', 'pl-cap hide'); d.setAttribute('role', 'status'); (document.getElementById('hud') || document.body).append(d); return d; })(); box.innerHTML = ''; const b = el('b'), p = el('span'); b.textContent = `📢 ${an.by}${an.n && an.n !== an.by ? ' · ' + an.n : ''}`; p.textContent = an.x; const r = el('button', 'pl-x', '🔁'); r.title = 'Hear it again'; r.setAttribute('aria-label', 'Hear it again'); r.onclick = () => this.hear(c, an); box.append(b, p, r); box.classList.remove('hide'); clearTimeout(this.capT); this.capT = setTimeout(() => box.classList.add('hide'), 6500 + an.x.length * 60);
  }
  // the computer voice in the cockpit
  callouts(c, dt) {
    const m = this.cm.mine; if (!m || m.craft !== c || !m.seat.crew || m.i > 1) return; const C = c.called, say = (k, t, gap = 0) => { const n = performance.now(); if (C[k] && (!gap || n - C[k] < gap)) return; C[k] = n; speak(t, { rate: 1.15, pitch: 0.75, vol: 0.9, now: gap > 0 }); }, v = c.speed, a = c.agl;
    if (c.onGround && c.thr > 0.5) { if (v > 58) say('v1', 'V one'); if (v > 64) say('vr', 'Rotate'); } if (v < 20) { for (const k of ['v1', 'vr', 'pos', 'g']) C[k] = 0; } if (c.airborne && a > 15 && c.vsi > 2) say('pos', 'Positive climb');
    if (c.airborne && a > 130) for (const n of [100, 50, 40, 30, 20, 10]) C['a' + n] = 0; if (c.airborne && c.vsi < -0.5) for (const n of [10, 20, 30, 40, 50, 100]) if (a < n) { if (!C['a' + n]) { for (const q of [100, 50, 40, 30, 20, 10]) if (q > n) C['a' + q] = 1; say('a' + n, String(n)); } break; }
    const w = c.warnNow || []; if (w.includes('STALL')) { say('stall', 'Stall. Stall.', 2600); if ((this.shk = (this.shk || 0) - dt) < 0) { this.shk = 0.07; this.cm.audio?.burst?.(160, 2, 0.05, 0.3); } } else if (w.includes('EVACUATE')) say('evac', 'Evacuate. Evacuate.', 9000); else if (w.includes('PULL UP')) say('pull', 'Pull up!', 1900); else if (w.includes('SINK RATE')) say('sink', 'Sink rate', 3000); else if (w.includes('GEAR UP')) say('gear', 'Too low. Gear.', 3200); else if (w.includes('BANK ANGLE')) say('bank', 'Bank angle', 3200); else if (w.includes('OVERSPEED')) say('over', 'Overspeed', 4000);
  }
  update(dt) {
    this.doorway(dt); const P = this.P; if (P) { carry(P, P.character, P.dead ? null : P.carry || null, dt, this.cm.fx); if (P.character.root.visible === false && P.cyMesh) P.cyMesh.visible = false; else if (P.cyMesh) P.cyMesh.visible = true; }
    const c = this.here; if (c) { this.callouts(c, dt); for (const i of [0, 1, 2]) { const o = c.x.ov['o' + i], g = c.by['oven' + i].material, on = o && Date.now() - o.at < COOK; g.emissiveIntensity = on ? 1.4 : o ? 0.4 : 0; const k = c.id + i; this.oven ??= {}; if (this.oven[k] && !on && o) { this.cm.audio?.tone?.(1568, 0.8, 0.14); this.cm.audio?.tone?.(1568, 0.8, 0.14, 'sine', 0, 0.4); } this.oven[k] = !!on; } c.warnNow = c.instruments().warn; }
  }
}
