// Helicopters, yachts and airliners in a world: getting in and out, walking around on a yacht that's moving, cameras, controls,
// sounds, instruments, refuelling, and sharing it all in multiplayer.
//
// Who runs it: the pilot's / captain's game simulates the machine and shares it (vehicles/<server>/<id>, ten times a
// second); everyone else's game glides it to where it should be. Seats are claimed with a transaction, as with cars.
// On deck: your place on a yacht is kept in the yacht's own space, so you turn and travel with it, and others see you
// standing exactly where you are.
import * as THREE from 'three';
import { Helicopter, buildHeli } from './helicopter.js';
import { Yacht, buildYacht } from './yacht.js';
import { Plane } from './plane.js';
import { GEAR, FLOOR } from './plane-model.js';
import { Cabin, carry } from './cabin.js';
import { Fx, canvasTex } from './craft-kit.js';
import { seatPose } from './seat-pose.js';
import { pfd, heliSystems, yachtHelm, jetSystems } from './instruments.js';
import { isMobile } from '../core/device.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), clamp = THREE.MathUtils.clamp, REFUEL = 6, AWAY = 300;
const KINDS = { heli: Helicopter, yacht: Yacht, plane: Plane }, NAME = { heli: 'helicopter', yacht: 'yacht', plane: 'plane' };
export const CRAFT_SIZE = { heli: [2.4, 3.2, 10], yacht: [8.8, 9, 44], pad: [10, 0.3, 10] };

/* ---------- helipads ---------- */
let padT = null;
const padTexture = () => padT ??= canvasTex(1024, 1024, (g, w) => {
  g.fillStyle = '#474c50'; g.fillRect(0, 0, w, w);
  for (let i = 0; i < 26000; i++) { const v = Math.random(); g.fillStyle = v < 0.5 ? 'rgba(0,0,0,.09)' : 'rgba(255,255,255,.05)'; g.fillRect(Math.random() * w, Math.random() * w, 1 + Math.random() * 3, 1 + Math.random() * 3); }
  g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 3; for (const k of [0.25, 0.5, 0.75]) { g.beginPath(); g.moveTo(w * k, 0); g.lineTo(w * k, w); g.moveTo(0, w * k); g.lineTo(w, w * k); g.stroke(); }
  g.strokeStyle = '#efb90f'; g.lineWidth = 26; g.beginPath(); g.arc(w / 2, w / 2, w * 0.43, 0, 7); g.stroke();
  g.strokeStyle = '#f2f2ee'; g.lineWidth = 62; g.beginPath(); for (const s of [-1, 1]) { g.moveTo(w / 2 + s * 130, w / 2 - 205); g.lineTo(w / 2 + s * 130, w / 2 + 205); } g.moveTo(w / 2 - 130, w / 2); g.lineTo(w / 2 + 130, w / 2); g.stroke();
  g.globalCompositeOperation = 'destination-out'; g.globalAlpha = 0.12; for (let i = 0; i < 500; i++) g.fillRect(Math.random() * w, Math.random() * w, 4 + Math.random() * 30, 1 + Math.random() * 3); g.globalAlpha = 1; g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#474c50'; g.fillRect(0, 0, w, w);
});
// the markings and edge lights on top of a part marked `pad`
export function padDecor(mesh, size, round = false) {
  const g = new THREE.Group(), d = Math.min(size[0], size[2]);
  const top = new THREE.Mesh(round ? new THREE.CircleGeometry(d / 2 - 0.05, 48).rotateX(-Math.PI / 2) : new THREE.PlaneGeometry(size[0] - 0.1, size[2] - 0.1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: padTexture(), roughness: 0.92 }));
  top.position.y = size[1] / 2 + 0.012; top.receiveShadow = true; g.add(top);
  const lamp = new THREE.MeshStandardMaterial({ color: '#222', emissive: '#4dff8a', emissiveIntensity: 3 }), lg = new THREE.CylinderGeometry(0.08, 0.11, 0.1, 10);
  for (let i = 0; i < 16; i++) { const a = i / 16 * Math.PI * 2, c = Math.sin(a), s = Math.cos(a), k = round ? 1 : 1 / Math.max(Math.abs(c), Math.abs(s)), m = new THREE.Mesh(lg, lamp); m.position.set(c * k * (size[0] / 2 - 0.2), size[1] / 2 + 0.05, s * k * (size[2] / 2 - 0.2)); g.add(m); }
  g.traverse(o => { o.raycast = () => {}; }); mesh.add(g); return g;
}
// Studio preview: the real model inside the block, standing on its bottom
export function craftModel(kind, color) { const g = kind === 'heli' ? buildHeli(color).root : buildYacht(color).root; const h = new THREE.Group(); h.add(g); if (kind === 'heli') g.position.z = 2.3; g.traverse(o => { o.raycast = () => {}; }); return h; }

// what it says on both sides of the respawn stand
function buttonLabel(mesh, size) {
  const t = canvasTex(512, 384, (g, w, h) => { g.fillStyle = '#15191e'; g.fillRect(0, 0, w, 384); g.strokeStyle = '#efb90f'; g.lineWidth = 10; g.strokeRect(12, 12, w - 24, 360); g.textAlign = 'center'; g.fillStyle = '#fff'; g.font = '800 58px system-ui, sans-serif'; g.fillText('HELICOPTER', w / 2, 92); g.fillStyle = '#efb90f'; g.font = '700 42px system-ui, sans-serif'; g.fillText('Respawn', w / 2, 150); g.fillStyle = '#b9c2cc'; g.font = '600 27px system-ui, sans-serif'; g.fillText('Repaired · 100% fuel', w / 2, 192); });
  const m = new THREE.MeshStandardMaterial({ map: t, emissive: '#fff', emissiveMap: t, emissiveIntensity: 0.45, roughness: 0.6 });
  for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(size[0] - 0.04, size[1] - 0.04), m); p.position.z = s * (size[2] / 2 + 0.006); if (s < 0) p.rotation.y = Math.PI; p.raycast = () => {}; mesh.add(p); }
}

/* ---------- sound ---------- */
class CraftSound {
  constructor(audio) {
    const C = this.C = audio.ctx, out = this.out = C.createGain(); out.gain.value = 0; out.connect(audio.sfx);
    const n = C.createBufferSource(); n.buffer = audio.noise; n.loop = true; this.lp = C.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 240; this.chop = C.createGain(); this.chop.gain.value = 0.5; n.connect(this.lp).connect(this.chop).connect(out); n.start();
    this.lfo = C.createOscillator(); this.lfo.type = 'sawtooth'; this.lfo.frequency.value = 1; this.lg = C.createGain(); this.lg.gain.value = 0.5; this.lfo.connect(this.lg).connect(this.chop.gain); this.lfo.start();
    this.whine = C.createOscillator(); this.whine.frequency.value = 200; this.wg = C.createGain(); this.wg.gain.value = 0; this.whine.connect(this.wg).connect(out); this.whine.start();
    this.hum = C.createOscillator(); this.hum.type = 'sawtooth'; this.hum.frequency.value = 40; this.hg = C.createGain(); this.hg.gain.value = 0; const hl = C.createBiquadFilter(); hl.type = 'lowpass'; hl.frequency.value = 220; this.hum.connect(hl).connect(this.hg).connect(out); this.hum.start();
  }
  heli(h, d) { const t = this.C.currentTime, r = h.rpm, s = (p, v) => p.setTargetAtTime(v, t, 0.1); s(this.out.gain, Math.min(1, 14 / (d + 8)) ** 1.2 * Math.min(1, r * 1.3 + (h.engine === 'START' ? 0.1 : 0)) * 0.9); s(this.lfo.frequency, Math.max(0.5, r * 21)); s(this.lg.gain, 0.35 + h.coll * 0.35); s(this.lp.frequency, 160 + r * 260 + h.coll * 320); s(this.whine.frequency, 180 + r * 1500); s(this.wg.gain, 0.02 * r); s(this.hg.gain, 0); }
  yacht(y, d) { const t = this.C.currentTime, p = Math.abs(y.throttle), v = Math.abs(y.u) / 12, s = (a, b) => a.setTargetAtTime(b, t, 0.25); s(this.out.gain, Math.min(1, 16 / (d + 10)) * 0.55); s(this.lfo.frequency, 0.3); s(this.lg.gain, 0.12); s(this.lp.frequency, 200 + v * 900); s(this.chop.gain, 0.12 + v * 0.5); s(this.hum.frequency, 34 + p * 46); s(this.hg.gain, y.anchor ? 0.03 : 0.1 + p * 0.12); s(this.wg.gain, 0); }
  // a jet: rumble and roar from the core, a fan whine on top; inside you hear it through the wall
  jet(p, d, inside) { const t = this.C.currentTime, n = p.rpm, s = (a, b) => a.setTargetAtTime(b, t, 0.18), v = Math.min(1, p.speed / 110); s(this.out.gain, inside ? 0.1 + n * 0.28 + v * 0.16 : Math.min(1, 40 / (d + 25)) ** 1.15 * (0.12 + n * 1.0)); s(this.lfo.frequency, 11 + n * 9); s(this.lg.gain, 0.06 + n * 0.1); s(this.lp.frequency, inside ? 130 + n * 260 + v * 420 : 180 + n * n * 1700 + p.rev * 900); s(this.chop.gain, 0.45 + n * 0.5); s(this.whine.frequency, 260 + n * 2400); s(this.wg.gain, (inside ? 0.006 : 0.03) * Math.min(1, n * 2.5)); s(this.hum.frequency, 28 + n * 58); s(this.hg.gain, n * 0.12); }
  quiet() { this.out.gain.setTargetAtTime(0, this.C.currentTime, 0.3); }
}

export class Crafts {
  // o = { audio, cam, input, player, me, hud, net, onEvent(name, data) }
  constructor(world, o = {}) { Object.assign(this, o); this.world = world; this.list = []; this.mine = null; this.deck = null; this.pads = []; this.fx = new Fx(world.scene, (world.def?.crafts || []).some(c => c.kind === 'plane') ? 420 : 90); this.busy = false; this.legend = null; this.cabin = new Cabin(this); this.runways = []; }
  async init() {
    const defs = (this.world.def.crafts || []).map(d => ({ ...d }));
    for (const e of [...this.world.parts.values()]) {
      const d = e.data, kind = d.heli ? 'heli' : d.yacht ? 'yacht' : null;
      if (d.pad) this.pads.push({ pos: e.mesh.position, r: Math.max(d.size[0], d.size[2]) / 2 + 1 });
      if (!kind) continue;
      const p = e.mesh.position, yaw = e.mesh.rotation.y, off = kind === 'heli' ? 2.3 : 0;
      defs.push({ kind, id: 'c' + String(d.id).replace(/[^A-Za-z0-9_-]/g, ''), pos: [p.x + Math.sin(yaw) * off, p.y - d.size[1] / 2, p.z + Math.cos(yaw) * off], yaw: THREE.MathUtils.radToDeg(yaw), color: d.color, name: d.name === 'Yacht' ? undefined : d.name }); e.mesh.visible = false; d.collide = false;
    }
    for (const d of defs) {
      if (!KINDS[d.kind] || (d.kind === 'yacht' && this.world.water == null)) continue;
      const c = new KINDS[d.kind](this, d); if (c.kind === 'plane') { const g = this.world.terrain?.heightAt(c.pos.x, c.pos.z) ?? c.home.pos.y - GEAR; c.home.pos.y = c.pos.y = g + GEAR; c.sync(); } else if (c.kind === 'heli') { this.mute(c, true); const g = this.ground(c.pos.x, c.pos.y + 3, c.pos.z); this.mute(c, false); c.home.pos.y = c.pos.y = Math.max(g, c.pos.y - 3) + 0.02; c.sync(); } else c.sync(true);
      this.list.push(c); await new Promise(r => setTimeout(r));
    }
    this.docks = [...this.world.parts.values()].filter(e => /^(Pier|Dock|FuelDock)$/i.test(e.data.name)).map(e => e);
    const hb = [...this.world.parts.values()].find(e => e.data.name === 'HeliButton'); if (hb && this.list.some(c => c.kind === 'heli')) { this.heliBtn = hb.mesh.position; buttonLabel(hb.mesh, hb.data.size); }
    if (this.list.length && this.net) this.net.start(this);
    this.world.renderer.r.compile?.(this.world.scene, this.world.camera);
    return this;
  }
  get(id) { return this.list.find(c => c.id === id); }
  addCollider(c, pos, size, rot, shape, i) { const m = new THREE.Object3D(); m.position.set(...pos); m.rotation.set(...rot); c.root.add(m); return this.world.physics.add(m, { id: `${c.id}_${i}`, name: { heli: 'Helicopter', yacht: 'Yacht', plane: 'Plane' }[c.kind], shape, size, material: c.kind === 'yacht' ? 'wood' : 'metal', collide: true, craft: c.id }); }
  mute(c, on) { c.muted = on; for (const k of c.cols || []) k.part.collide = !on && (!c.solid || c.stairsOn || (k !== c.stairCol && k !== c.stepCol)); }
  // highest solid thing at or below y under (x, z)
  ground(x, y, z) { const W = this.world; let g = W.terrain ? W.terrain.heightAt(x, z) : -1e9; const d = W.physics.raycast(V(x, y, z), V(0, -1, 0), Math.min(60, y - Math.max(g, W.physics.voidY) + 1), true); if (d < Math.min(60, y - g + 1)) g = Math.max(g, y - d); return g < -1e8 ? W.physics.voidY - 10 : g; }
  craftAt(p, not) { for (const c of this.list) if (c !== not && c.kind === 'yacht' && c.inside(p)) return c; return null; }
  platform(p) { const c = this.craftAt(p); if (!c) return V(0, 0, 0); const r = p.clone().sub(c.pos); return c.vel.clone().add(V(c.r * r.z, 0, -c.r * r.x)); }
  near(c, d) { return this.world.camera.position.distanceTo(c.pos) < d + c.size; }
  // a player who is written down in a seat but has left the game
  gone(pid) { return !!this.mp && pid !== this.me.pid && performance.now() - (this.mpAt ??= performance.now()) > 8000 && !this.mp.remotes.has(pid); }
  // nobody is running this plane any more (its pilot left or lost their connection): take over, or it would hang there for ever
  adopt(c) {
    if (!this.net || !c.net || c.settled || c.wreck || this.owns(c) || (c.seats[0] && !this.gone(c.seats[0])) || performance.now() - c.net.at < 4000 + (this.jitA ??= Math.random() * 3000)) return;
    if (c.seats[0]) { this.net.release(c, 0); c.seats[0] = null; } c.simByMe = true; this.tookAt = performance.now(); c.push = false; if (c.parked) c.halt(); else if (c.agl > 8) c.ap = { mode: 'HOLD', hdg: c.yaw, alt: c.pos.y, spd: Math.max(80, c.speed) }; this.net.send(c, true);
  }
  owns(c) { return this.mine?.craft === c && !!this.mine.seat.drive || (c.simByMe && !c.seats.some((s, i) => s && c.seatDefs[i].drive)); }
  anyAboard(c) { return c.busy || this.deck === c || this.player?.cabin === c || [...(this.mp?.remotes.values() || [])].some(r => r.on === c.id); }
  say(t, s = 3) { if (this.sayT !== t || performance.now() - this.sayAt > 2500) { this.sayT = t; this.sayAt = performance.now(); this.hud?.notify(t, s); } }
  shake(c, k) { if (this.cam && (this.mine?.craft === c || this.deck === c || this.player?.cabin === c)) this.cam.shake = Math.max(this.cam.shake, Math.min(3, k * 2)); }
  landed(h) { h.flewTouch = false; this.onEvent?.('landed', { kind: h.kind, ditched: !!h.sink, v: h.lastTouch || 0, far: h.pos.distanceTo(h.home.pos), roof: !!h.on, health: h.health }); h.lastTouch = 0; }
  crashed(c) {
    if (c.kind === 'plane') { const P = this.player; if (!P) return; if (this.cabin.aboard(c)) { if (this.mine) this.leave(true); this.offPlane(); P.kill('The plane crashed'); } else if (!P.dead && !P.inCar) { const d = P.body.pos.distanceTo(c.pos); if (d < 34) P.damage(d < 20 ? 100 : 60); } this.onEvent?.('crashed', { kind: 'plane' }); return; }
    if (this.mine?.craft === c) { this.leave(true); this.player.kill('Your helicopter crashed'); }
    else if (this.player && !this.player.dead && this.player.body.pos.distanceTo(c.pos) < 7) this.player.damage(90);
    this.onEvent?.('crashed', {});
  }

  /* ---------- seats ---------- */
  offPlane() { const P = this.player, b = P?.body; if (!P?.cabin) return; b.pos.copy(P.cabin.local(P.lp)); P.cabin = null; b.radius = P.radius0 || b.radius; b.vel.set(0, 0, 0); P.character.root.rotation.set(0, P.yaw, 0); this.cam.maxDist = 30; if (this.cabin.camWas) { this.cam.dist = this.cabin.camWas; this.cabin.camWas = null; } }
  target() {
    if (!this.player || this.player.dead || this.player.cabin) return null; const p = this.player.body.pos; let best = null, bd = 2.1;
    for (const c of this.list) {
      if (c.kind === 'plane' || c.wreck || c.sink > 0.5 || p.distanceTo(c.pos) > c.size + 8 || (c.kind === 'heli' && c.vel.length() > 2 && !c.on)) continue;
      c.seatDefs.forEach((s, i) => { if (c.seats[i]) return; const a = c.local(c.kind === 'heli' ? s.door : s.hip), d = Math.hypot(a.x - p.x, (a.y - p.y - (c.kind === 'heli' ? 0 : 0.6)) * 0.8, a.z - p.z) + (s.drive ? -0.15 : 0); if (d < bd) { bd = d; best = { craft: c, i, seat: s, d }; } });
    }
    return best;
  }
  async enter(t) {
    if (this.busy || this.mine) return; this.busy = true;
    try {
      if (this.net && !(await this.net.claim(t.craft, t.i))) { this.say('Someone just sat there.'); return; }
      const { craft: c, i, seat } = t, P = this.player; c.seats[i] = this.me.pid; this.mine = { craft: c, i, seat, yaw: c.yaw }; P.inCar = true; P.body.vel.set(0, 0, 0); P.character.stopEmote?.(); this.deck = null;
      if (c.kind === 'plane') { this.sitPlane(c, i, seat); return; }
      this.camWas = this.cam.dist; this.cam.maxDist = 90;
      if (seat.drive) { c.simByMe = true; this.cam.dist = c.camDist; this.cam.yaw = c.yaw + Math.PI; this.cam.pitch = c.kind === 'yacht' ? 0.3 : 0.2; if (c.kind === 'yacht' && c.anchor) this.say('You have the helm. Press X to raise the anchor, then W to go.', 5); else if (c.kind === 'heli') this.say(isMobile() ? 'Hold ▲ to start the engine and lift off' : 'Hold Space to start the engine and lift off', 5); this.onEvent?.('drive', { kind: c.kind }); }
      else { this.cam.dist = c.kind === 'heli' ? 11 : Math.min(this.camWas, 5); this.say(c.kind === 'heli' ? 'You’re a passenger. Zoom in to look out of the window.' : 'Press E to stand up.', 3); this.onEvent?.('ride', { kind: c.kind }); }
    } finally { this.busy = false; }
  }
  sitPlane(c, i, seat) {
    const P = this.player; if (!P.cabin) P.radius0 ??= P.body.radius; else P.body.radius = P.radius0 || P.body.radius; P.cabin = null; this.camWas = this.cabin.camWas || this.cam.dist; this.cabin.camWas = null; this.cam.maxDist = 130; this.cam.dist = 0.5; this.cam.yaw = c.yaw + Math.PI + (seat.yaw || 0); this.cam.pitch = seat.drive ? 0.12 : 0.1; this.cabin.satDown(c, i);
    if (seat.drive) { c.simByMe = true; c.ap = c.airborne ? c.ap : null; this.cam.dist = c.camDist; this.cam.pitch = 0.14; this.say(c.airborne ? 'You have control, Captain!' : isMobile() ? 'You’re the captain! Hold ▲ to start the engines, or tap Skip to runway.' : 'You’re the captain! Hold Space to start the engines. Press J to skip to the runway, or X to push back.', 6); this.onEvent?.('drive', { kind: 'plane' }); }
    else { this.say(seat.pax ? (isMobile() ? 'Use the buttons for your tray table, window blind and the view.' : 'F tray table · B window blind · V outside view · E stand up') : seat.crew ? (isMobile() ? '📢 makes an announcement' : 'Press N to make an announcement') : 'Ahh.', 5); this.onEvent?.('ride', { kind: 'plane' }); }
  }
  leavePlane(force) {
    const { craft: c, i, seat } = this.mine, P = this.player; if (seat.drive && c.airborne && !force && !c.ap) { c.ap = { mode: 'HOLD', hdg: c.yaw, alt: c.pos.y, spd: Math.max(80, c.speed) }; this.say('You left the controls: the autopilot is flying.', 4); } else if (seat.drive && !force && c.onGround && c.speed < 3) { c.brake = true; c.push = false; }
    P.cabin = c; P.lp = seat.door.clone(); P.lp.y = FLOOR + 0.01; P.body.radius = 0.27; P.body.vel.set(0, 0, 0); P.inCar = false; P.lastGround = null; P.lastTouch = new Set(); P.yaw = c.yaw + (seat.yaw || 0); P.character.root.visible = true; P.character.root.scale.setScalar(1);
    this.cabin.camWas = Math.min(30, this.camWas || 8); this.cam.dist = 2.4; this.cam.yaw = P.yaw + Math.PI; this.cam.pitch = 0.2; c.seats[i] = null; this.net?.release(c, i); this.mine = null;
  }
  leave(force = false) {
    const m = this.mine; if (!m) return; const { craft: c, i, seat } = m, P = this.player; if (c.kind === 'plane') return this.leavePlane(force);
    if (!force && c.kind === 'heli' && !c.settled && c.agl > 1.5 && !(performance.now() - (this.jumpAt || 0) < 2500)) { this.jumpAt = performance.now(); this.say('You’re in the air! Press E again to jump out.', 2.5); return; }
    const at = c.local(seat.door); if (c.kind === 'heli') { if (c.sink) at.y = Math.max(at.y, this.world.water.level - 0.6); else { this.mute(c, true); at.y = Math.max(at.y, this.ground(at.x, at.y + 1.4, at.z) + 0.03); this.mute(c, false); } } else at.y += 0.08;
    P.body.pos.copy(at); P.body.vel.copy(c.vel); if (c.kind === 'heli' && c.settled) P.body.vel.set(0, 0, 0); P.inCar = false; P.yaw = c.yaw + (seat.yaw || 0); P.lastGround = null;
    const ch = P.character; ch.root.visible = true; ch.root.scale.setScalar(1); ch.root.rotation.set(0, P.yaw, 0); this.cam.dist = this.camWas || 8; this.cam.maxDist = 30;
    c.seats[i] = null; this.net?.release(c, i); this.mine = null; if (c.kind === 'yacht') this.deck = c;
  }
  // parked: stop running it. What we last heard from the server is older than what we just did, so remember where it
  // really is, or follow() would pull it back to its old place.
  handOver(c) { if (this.net) { this.net.send(c, true); c.unpack(c.pack()); } c.simByMe = false; }
  // the stand next to the helipad: puts the helicopter back on its pad, repaired and full of fuel
  atButton() { const P = this.player; return this.heliBtn && P && !P.dead && !this.mine && Math.hypot(P.body.pos.x - this.heliBtn.x, P.body.pos.z - this.heliBtn.z) < 2 && Math.abs(P.body.pos.y - this.heliBtn.y) < 3; }
  callHeli() {
    const c = this.list.find(x => x.kind === 'heli'); if (!c || performance.now() - (this.calledAt || -1e9) < 3000) return; if (c.busy) return this.say('Someone is in the helicopter. Try again when they’re out.', 3);
    this.calledAt = performance.now(); c.simByMe = true; c.respawn(); this.audio?.play('win'); this.say('🚁 Your helicopter is on the pad: repaired, with 100% fuel', 4);
  }
  // E: sit down / get in, stand up / get out. Returns true if it did something.
  toggle(carDist = Infinity) { if (this.mine) { this.leave(); return true; } if (this.player?.cabin) { const x = this.cabin.target(); if (x?.seat) this.enter(x.seat); else x?.go(); return true; } const dr = this.cabin.outside(); if (dr) { dr.go?.(); return true; } const t = this.target(); if (!t && this.atButton()) { this.callHeli(); return true; } if (!t || t.d > carDist) return false; this.enter(t); return true; }
  seatCh(ch, c, seat) {
    const tilt = c.q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(UP, seat.yaw || 0)); ch.root.scale.setScalar(c.kind === 'yacht' ? 1 : 0.88); ch.root.quaternion.copy(tilt);
    const off = seatPose(ch, 0, 1, !!seat.drive, tilt); ch.root.position.copy(c.local(seat.hip)).sub(off); ch.root.updateMatrixWorld(true);
  }
  key(k) {
    const m = this.mine, c = m?.craft; if (!c) return; if (c.kind === 'plane') return this.planeKey(c, m, k);
    if (k === 'KeyV' && (m.seat.drive || c.kind === 'heli')) { if (this.cam.dist < 1) this.cam.dist = m.seat.drive ? c.camDist : 11; else { this.cam.dist = 0.5; this.cam.yaw = c.yaw + Math.PI + (m.seat.yaw || 0); this.cam.pitch = 0.2; } }
    if (!m.seat.drive) { if (c.kind === 'yacht' && k === 'KeyM') this.ask(c, 'music'); return; }
    if (c.kind === 'heli') { if (k === 'KeyH') { c.hold = c.hold ? null : c.settled ? null : { y: null, p: null }; this.say(c.hold ? 'Hover hold on: let go of the keys and it stays put' : 'Hover hold off', 2.5); } if (k === 'KeyL') c.lamp = !(c.lamp ?? this.world.env?.night > 0.3); }
    else { if (k === 'KeyX') { if (!c.anchor && Math.abs(c.u) > 3) return this.say('Slow down before dropping the anchor.'); c.anchor = !c.anchor; c.throttle = 0; this.audio?.burst?.(300, 2, 0.9, 0.4); this.say(c.anchor ? '⚓ Anchor down' : '⚓ Anchor up. You’re free to go!', 2.5); } if (k === 'KeyL') c.lightsOn = !c.lightsOn; if (k === 'KeyM') c.music = !c.music; if (k === 'KeyH') { this.horn(c); this.net?.horn(c); } }
  }
  planeKey(c, m, k) {
    if (k === 'KeyV') { if (this.cam.dist < 1) this.cam.dist = c.camDist; else { this.cam.dist = 0.5; this.cam.yaw = c.yaw + Math.PI + (m.seat.yaw || 0); this.cam.pitch = 0.1; } return; }
    if (k === 'KeyN' && m.seat.crew) return this.cabin.ask(); if (!m.seat.drive) { this.cabin.seatKey(c, m.i, k); return; }
    const air = c.airborne;
    if (k === 'KeyF') { c.flaps = (c.flaps + 1) % 4; if (c.flaps && c.speed > 125) { c.flaps = 0; return this.say('Too fast for flaps. Slow down below 450 km/h.', 3); } this.audio?.burst?.(260, 1, 1.4, 0.2); this.say(`Flaps ${['up', '1', '2', 'full'][c.flaps]}${c.flaps === 1 ? ' (take-off)' : c.flaps === 3 ? ' (landing)' : ''}`, 2); }
    if (k === 'KeyG') { if (c.parts.gear <= 0) return this.say('The landing gear is broken.', 3); if (!air && !c.sink) { c.gearUp = !c.gearUp; return this.say(c.gearUp ? 'OK! The wheels will fold away by themselves after take-off.' : 'The wheels will stay down after take-off.', 3); } c.gear = !c.gear; this.audio?.burst?.(150, 0.8, 2.2, 0.4, 'lowpass'); this.say(c.gear ? 'Landing gear down' : 'Landing gear up', 2); }
    if (k === 'KeyB') { if (!air) { c.brake = !c.brake && c.speed < 3; this.say(c.brake ? 'Parking brake on' : 'Brakes off', 1.8); if (!c.brake && c.settled && c.engine === 'RUN') c.settled = false; } }
    if (k === 'KeyO') { if (air) return this.say('You can’t open the doors in the air!', 2.5); if (c.speed > 2) return this.say('Stop first.', 2); const any = c.door.some(Boolean); c.doors(!any); this.say(any ? 'Doors closed' : c.sink ? 'Both doors open: get everyone out, the plane is sinking!' : this.airport?.docked(c) ? 'Doors open: passengers can get on and off' : 'Back door open, stairs down', 2.5); }
    if (k === 'KeyX') { if (air || c.speed > 4) return this.say('Stop first.', 2); c.push = !c.push; c.settled = false; if (c.push) { if (c.door.some(Boolean)) c.doors(false); this.say(isMobile() ? 'Pushback tug hooked on: stick down to go back' : 'Pushback tug hooked on: S backwards, W forwards, A / D to turn, X to let go', 5); } else { c.brake = true; this.say('Tug unhooked. Add power to taxi.', 3); } }
    if (k === 'KeyJ') return this.toRunway(c);
    if (k === 'KeyL') c.lamp = !(c.lamp ?? this.world.env?.night > 0.3);
    if (k === 'KeyT') { if (!air || c.agl < 25) return this.say('Autopilot works above 25 m.', 2.5); const il = c.landing(); if (!c.ap) { c.ap = { mode: 'HOLD', hdg: c.yaw, alt: c.pos.y, spd: clamp(c.speed, 70, 170) }; this.say(il ? 'Autopilot on. Press T again to let it land here.' : 'Autopilot on: holding height, direction and speed', 3.5); } else if (c.ap.mode === 'HOLD' && il) { c.ap = { mode: 'LAND', rw: il.rw, leg: il.leg, hdg: c.yaw, alt: c.pos.y, spd: 80 }; this.say(il.leg ? `Autoland: flying round to line up with ${il.name}. Sit back!` : `Autoland: landing at ${il.name}. Sit back!`, 5); } else { c.ap = null; this.say('Autopilot off: you have control', 2.5); } this.audio?.tone?.(c.ap ? 1200 : 700, 0.14, 0.12); }
  }
  // skip the taxiing: put the plane at the start of the nearest runway, ready to go, with everyone still on board
  canSkip(c) { return c?.kind === 'plane' && !c.airborne && !c.wreck && !c.sink && c.speed < 12 && c.parts.gear > 0 && !!this.runwaySpot(c); }
  runwaySpot(c) {
    const r = [...(this.runways || [])].filter(r => r.len > 1000).sort((a, b) => Math.hypot(a.x - c.pos.x, a.z - c.pos.z) - Math.hypot(b.x - c.pos.x, b.z - c.pos.z))[0]; if (!r) return null;
    const fx = Math.sin(r.yaw), fz = Math.cos(r.yaw), dx = c.pos.x - r.x, dz = c.pos.z - r.z, along = dx * fx + dz * fz, side = dx * fz - dz * fx; if (Math.abs(side) < r.w / 2 && Math.abs(along) < r.len / 2 && along < 0 && Math.cos(c.yaw - r.yaw) > 0.95) return null;
    for (let i = 0; i < 6; i++) { const a = -r.len / 2 + 40 + i * 70, x = r.x + fx * a, z = r.z + fz * a; if (!this.list.some(o => o !== c && o.kind === 'plane' && Math.hypot(o.pos.x - x, o.pos.z - z) < 55 && o.agl < 40)) return { r, x, z, yaw: r.yaw }; }
    return { r, full: true };
  }
  toRunway(c) {
    if (c.airborne) return this.say('You’re already flying!', 2); if (c.speed >= 12) return this.say('Slow down first.', 2); if (c.parts.gear <= 0) return this.say('The landing gear is broken.', 3); const s = this.runwaySpot(c); if (c.wreck || c.sink) return; if (!s) return this.say('You’re already on the runway. Hold Space to go!', 3); if (s.full) return this.say('The runway is full of planes. Try again in a moment.', 3);
    c.doors(false); c.push = false; c.ap = null; c.thr = 0; c.rev = 0; c.steer = 0; c.pos.set(s.x, s.r.y + GEAR, s.z); c.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw); c.vel.set(0, 0, 0); c.w.set(0, 0, 0); c.brake = true; c.settled = true; c.onGround = true; c.gear = true; c.gearK = 1; c.gearUp = true; if (!c.flaps) c.flaps = 1; if (c.engine === 'OFF' && c.fuel > 0) { c.engine = 'START'; c.startT = 0; } c.sync(); this.cam.yaw = s.yaw + Math.PI; this.net?.send(c, true);
    this.say(isMobile() ? 'Ready on the runway! Hold ▲ for power, then pull up at 260.' : 'Ready on the runway! Hold Space for power, then pull up with S at 260.', 6); this.audio?.tone?.(880, 0.15, 0.12);
  }
  ask(c, what) { if (this.owns(c) || !this.net) c[what] = !c[what]; else this.say('Ask the captain (M at the helm).', 2.5); }
  horn(c) { const d = this.world.camera.position.distanceTo(c.pos), v = Math.min(0.3, 12 / (d + 30)); for (const f of [92, 116, 138]) this.audio?.tone?.(f, 2.2, v, 'sawtooth'); }
  controls(c) {
    const I = this.input, t = I.touch, b = this.btn || {}, d = (...k) => (I.enabled && I.down(...k) ? 1 : 0);
    if (c.kind === 'plane') { const w = d('KeyW', 'ArrowUp'), s = d('KeyS', 'ArrowDown'), slow = c.onGround && c.speed < 22 && !c.push; return { up: !!(d('Space') || t.jump || b.up || (slow && (w || t.z > 0.5) && c.engine === 'RUN' && c.thr < 0.28)), down: !!(d('ShiftLeft', 'ShiftRight', 'KeyC') || b.down || (slow && (s || t.z < -0.5))), brake: !!(d('KeyB') || b.brake || (slow && (s || t.z < -0.5))), pitch: clamp(w - s + t.z, -1, 1), roll: clamp(d('KeyD') - d('KeyA') + t.x, -1, 1), yaw: clamp(d('KeyQ', 'ArrowLeft') - d('KeyR', 'ArrowRight') + (b.left ? 1 : 0) - (b.right ? 1 : 0), -1, 1) }; }
    if (c.kind === 'heli') return { up: !!(d('Space') || t.jump || b.up), down: !!(d('ShiftLeft', 'ShiftRight', 'KeyC') || b.down), pitch: clamp(d('KeyW', 'ArrowUp') - d('KeyS', 'ArrowDown') + t.z, -1, 1), roll: clamp(d('KeyD') - d('KeyA') + t.x, -1, 1), yaw: clamp(d('KeyQ', 'ArrowLeft') - d('KeyR', 'ArrowRight') + (b.left ? 1 : 0) - (b.right ? 1 : 0), -1, 1) };
    return { up: !!d('KeyW', 'ArrowUp') || t.z > 0.4, down: !!d('KeyS', 'ArrowDown') || t.z < -0.4, yaw: clamp(d('KeyA', 'ArrowLeft') - d('KeyD', 'ArrowRight') - t.x, -1, 1) };
  }

  // two real beams shared by all planes (the closest ones with landing lights on)
  landingLights(dt) {
    if (!this.list.some(c => c.kind === 'plane')) return; const q = (this.beamQ || []).sort((a, b) => a[0] - b[0]).slice(0, 2); this.beamQ = [];
    this.beams ??= [0, 1].map(() => { const s = new THREE.SpotLight('#fff4dc', 0, 320, 0.3, 0.6, 1.3); this.world.scene.add(s, s.target); return s; });
    const on = q.map(x => x[1]), left = on.filter(c => !this.beams.some(b => b.craft === c)); for (const b of this.beams) { if (b.craft && !on.includes(b.craft)) { b.intensity -= b.intensity * Math.min(1, dt * 8); if (b.intensity < 50) { b.craft = null; b.intensity = 0; } } else if (!b.craft && left.length) b.craft = left.shift(); if (!b.craft) continue; if (on.includes(b.craft)) b.intensity += (9000 - b.intensity) * Math.min(1, dt * 4); b.craft.local(V(0, -1.2, 11.4), b.position); b.craft.local(V(0, -10, 90), b.target.position); b.target.updateMatrixWorld(); }
  }

  /* ---------- every frame ---------- */
  update(dt) {
    if (!this.list.length) { this.fx.update(dt); return; }
    const P = this.player, m = this.mine;
    this.landingLights(dt);
    // standing on a yacht? (a jump keeps you aboard)
    if (P && !m) {
      const gc = P.body.ground?.part.craft, g = gc && this.get(gc);
      if (g?.kind === 'yacht') this.deck = g; else if (this.deck && (P.body.swimming || P.dead || !this.deck.inside(P.body.pos) || (P.body.grounded && P.body.ground !== this.lastG))) this.deck = null; this.lastG = P.body.ground;
    }
    if (P?.dead && P.cabin) this.offPlane(); const inC = P?.cabin, cabYaw = inC?.yaw;
    const before = this.deck && { m: this.deck.root.matrixWorld.clone().invert(), yaw: this.deck.yaw }, seatYaw = m?.craft.yaw;
    // yachts first: helicopters may be parked on them
    for (const c of [...this.list].sort((a, b) => (a.kind === 'yacht' ? 0 : 1) - (b.kind === 'yacht' ? 0 : 1))) {
      if (m?.seat.drive && m.craft === c && this.refuel(c, dt)) { c.visual?.(dt); this.net?.send(c); continue; }
      if (this.owns(c) || !this.net) { const inp = m?.craft === c && m.seat.drive ? this.controls(c) : null; c.step(dt, inp); if (c.kind === 'yacht') c.visual(dt); if (c.kind !== 'yacht' && !c.settled) { const s = c.vel.length() * dt; c.flown += s; if (inp && c.agl > 2) this.onEvent?.('fly', { m: s, alt: c.agl, kind: c.kind }); } else if (inp && c.kind === 'yacht') this.onEvent?.('sail', { m: Math.abs(c.u) * dt }); this.net?.send(c); if (!inp && c.kind !== 'yacht' && c.settled && c.rpm < 0.02 && !c.wreck) this.handOver(c); if (!inp && c.kind === 'yacht' && Math.abs(c.u) < 0.05 && !c.sunk) this.handOver(c); if (!this.net) c.simByMe = true; }
      else { c.follow(dt); if (c.kind === 'plane') this.adopt(c); }
      if (c.kind === 'plane') c.watch(dt);
      // left behind somewhere, or a wreck nobody looks after: it comes back home
      const lost = !this.anyAboard(c) && (c.wreck ? c.wreckT < -5 || c.kind === 'yacht' : c.pos.distanceTo(c.home.pos) > 12 || c.health < 0.98); c.awayT = lost ? (c.awayT || 0) + dt : 0;
      if (c.awayT > (c.wreck ? 3 : AWAY) + (this.net && !c.simByMe ? 4 + (this.jit ??= Math.random() * 8) : 0)) { c.awayT = 0; c.simByMe = true; this.tookAt = performance.now(); c.respawn(); }
    }
    if (this.deck && before && !P.inCar) {                            // carried along by the deck
      const M = this.deck.root.matrixWorld.clone().multiply(before.m), d = this.deck.yaw - before.yaw; P.body.pos.applyMatrix4(M); P.body.vel.applyAxisAngle(UP, d); P.yaw += d; this.cam.yaw += d; P.character.root.position.copy(P.body.pos); P.character.root.rotation.y = P.yaw;
      if (this.cam.inited) this.cam.target.applyMatrix4(M);
    }
    if (inC && P.cabin === inC) {                                      // walking about in a plane: your place is kept in the plane's own space
      const d = Math.atan2(Math.sin(inC.yaw - cabYaw), Math.cos(inC.yaw - cabYaw)); P.yaw += d; this.cam.yaw += d; inC.local(P.lp, P.body.pos); const ch = P.character.root; ch.position.copy(P.body.pos); ch.quaternion.copy(inC.q).multiply(new THREE.Quaternion().setFromAxisAngle(UP, P.yaw - inC.yaw)); if (!this.cabin.camWas) { this.cabin.camWas = this.cam.dist; this.cam.dist = Math.min(this.cam.dist, 2.4); } this.cam.maxDist = 3.4;
    }
    if (P) this.cabin.update(dt);
    if (m && this.mine) {
      const c = m.craft, ch = P.character; ch.animate(dt, 0, true); this.seatCh(ch, c, m.seat); P.body.pos.copy(c.local(m.seat.hip)).y -= 0.5; P.body.vel.set(0, 0, 0); P.yaw = c.yaw + (m.seat.yaw || 0);
      const d = Math.atan2(Math.sin(c.yaw - seatYaw), Math.cos(c.yaw - seatYaw)); if (this.cam.dist < 1 || !m.seat.drive) this.cam.yaw += d; else if (c.vel.length() > 3) { let e = c.yaw + Math.PI - this.cam.yaw; e = Math.atan2(Math.sin(e), Math.cos(e)); this.cam.yaw += e * (1 - Math.exp(-dt * (c.kind === 'yacht' ? 0.7 : c.kind === 'plane' ? 0.9 : 1.6))); }
      ch.root.visible = this.cam.dist >= 1;
      if (c.kind === 'heli' && c.sink > 5) { this.leave(true); this.say('The helicopter sank. Swim!', 3); }
    } else if (P && !P.dead && !P.inCar) for (const h of this.list) {                        // spinning blades are deadly
      if (h.kind !== 'heli' || h.rpm < 0.3 || h.wreck) continue; const l = h.toLocal(P.body.pos.clone()), top = l.y + P.body.height;
      if ((h.parts.tail > 0 && Math.hypot(l.z + 7.1, Math.max(0, Math.max(l.y - 1.98, 1.98 - top))) < 1.0 && Math.abs(l.x) < 0.75) || (h.parts.rotor > 0 && top > 3.0 && l.y < 3.15 && Math.hypot(l.x, l.z) < 5.2)) P.kill(l.z < -5 ? 'You walked into the tail rotor' : 'You hit the rotor blades');
    }
    this.fx.update(dt, (x, y, z) => this.ground(x, y, z)); this.sounds(dt); this.panel(dt);
  }
  refuel(c, dt) {
    if (c.kind === 'plane') { const st = c.settled && c.engine === 'OFF' && this.airport?.standAt(c); this.canFuel = false; this.fuelling = !!st && (c.fuel < 0.995 || c.health < 0.995); if (this.fuelling) { c.fuel = Math.min(1, c.fuel + dt / 25); c.fixT = (c.fixT || 0) + dt; if (c.health < 0.995 && c.fixT > 12) { c.fixT = 0; c.repair(); this.say('Mechanics fixed the plane: good as new 🔧', 3); this.audio?.play('win'); } } else c.fixT = 0; return false; }
    const still = c.kind === 'heli' ? c.settled : Math.abs(c.u) < 0.6, at = still && this.serviceAt(c); this.canFuel = at && (c.fuel < 0.995 || c.health < 0.995); this.fuelling = false;
    if (!this.canFuel || !(this.input.down('KeyF') || this.btn?.fuel) || (c.kind === 'heli' && c.rpm > 0.3)) { if (this.canFuel && this.input.down('KeyF')) this.say('Let the rotor stop first (Shift).', 2); return false; }
    this.fuelling = true; c.fuel = Math.min(1, c.fuel + dt / REFUEL); c.fixT = (c.fixT || 0) + dt; if (c.health < 0.995 && c.fixT > 4) { c.fixT = 0; c.repair(); this.say('Good as new 🔧', 3); this.audio?.play('win'); } if (c.kind === 'heli') { c.rpm *= Math.exp(-dt); this.net?.send(c); } return true;
  }
  serviceAt(c) { return c.kind === 'heli' ? this.pads.some(p => Math.hypot(p.pos.x - c.pos.x, p.pos.z - c.pos.z) < p.r && Math.abs(p.pos.y - c.pos.y) < 2) : c.pos.distanceTo(c.home.pos) < 30 || this.docks.some(e => Math.hypot(e.mesh.position.x - c.pos.x, e.mesh.position.z - c.pos.z) < 36); }
  // → true if it placed the camera
  camera(dt) {
    const m = this.mine, cam = this.cam; if (!m) return this.player?.cabin ? this.cabinCam(dt) : false; const c = m.craft, fp = cam.dist < 1, driverView = m.seat.drive || c.kind !== 'yacht';
    if (fp) {
      const eye = c.local(m.seat.hip.clone().add(V(0, c.kind === 'heli' ? 0.66 : c.kind === 'plane' ? (m.seat.drive || m.i === 1 ? 0.74 : 0.6) : 0.74, 0.1).applyAxisAngle(UP, m.seat.yaw || 0))), q = c.q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-cam.pitch, cam.yaw - c.yaw, 0, 'YXZ')));
      if (c.kind === 'plane' && m.seat.pax && Math.abs(m.seat.hip.x) > 1.4) eye.addScaledVector(V(1, 0, 0).applyQuaternion(c.q), -Math.sign(m.seat.hip.x) * 0.1); if (cam.shake > 0) { cam.shake = Math.max(0, cam.shake - dt * 2); eye.x += (Math.random() - 0.5) * cam.shake * 0.05; eye.y += (Math.random() - 0.5) * cam.shake * 0.05; }
      cam.camera.position.copy(eye); cam.camera.quaternion.copy(q); cam.cur = 0; cam.target.copy(eye); return true;
    }
    this.world.physics.ignoreCraft = driverView ? c.id : null; cam.update(dt, driverView ? c.pos : c.local(m.seat.hip.clone()), driverView ? c.camHead : 0.7); this.world.physics.ignoreCraft = null; return true;
  }
  cabinCam(dt) {
    const P = this.player, c = P.cabin, cam = this.cam, fp = cam.dist < 1, y = cam.yaw - c.yaw, dir = V(Math.sin(y) * Math.cos(cam.pitch), Math.sin(cam.pitch), Math.cos(y) * Math.cos(cam.pitch)), eye = P.lp.clone(); eye.y += P.body.height * 0.9; this.eyeL ??= eye.clone(); if (this.eyeL.distanceTo(eye) > 2) this.eyeL.copy(eye); else this.eyeL.lerp(eye, 1 - Math.exp(-dt * 24));
    const free = fp ? 0 : Math.max(0.5, Math.min(cam.dist, c.phys.raycast(this.eyeL, dir, cam.dist + 0.3) - 0.2)); cam.cur = fp ? 0 : cam.cur > 4 ? free : cam.cur + (free - cam.cur) * (1 - Math.exp(-dt * (free < cam.cur ? 30 : 6)));
    const at = this.eyeL.clone().addScaledVector(dir, cam.cur); { const lx = Math.max(1.5, Math.abs(this.eyeL.x)); at.x = THREE.MathUtils.clamp(at.x, -lx, lx); at.y = Math.min(at.y, this.eyeL.y + 0.3); } const tight = !fp && at.distanceTo(this.eyeL) < 0.8; if (tight) at.copy(this.eyeL); P.character.root.visible = !fp && !tight; if (cam.shake > 0) { cam.shake = Math.max(0, cam.shake - dt * 2); at.x += (Math.random() - 0.5) * cam.shake * 0.05; at.y += (Math.random() - 0.5) * cam.shake * 0.05; }
    cam.camera.position.copy(c.local(at)); cam.camera.quaternion.copy(c.q).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-cam.pitch, y, 0, 'YXZ'))); cam.target.copy(cam.camera.position); return true;
  }
  sounds() {
    const A = this.audio; if (!A?.ctx) return; this.snd ??= [new CraftSound(A), new CraftSound(A), new CraftSound(A)]; const at = this.world.camera.position, best = k => this.list.filter(c => c.kind === k && (k === 'yacht' ? !c.sunk : c.rpm > 0.02)).map(c => [c, c.pos.distanceTo(at)]).sort((a, b) => a[1] - b[1])[0];
    const h = best('heli'), y = best('yacht'); h && h[1] < 260 ? this.snd[0].heli(h[0], h[1]) : this.snd[0].quiet(); y && y[1] < 140 ? this.snd[1].yacht(y[0], Math.max(0, y[1] - 12)) : this.snd[1].quiet();
    const j = best('plane'), ins = this.cabin.here; ins && (this.cam.dist < 4) ? this.snd[2].jet(ins, 0, true) : j && j[1] < 1500 ? this.snd[2].jet(j[0], Math.max(0, j[1] - 10), false) : this.snd[2].quiet();
    if (y?.[0].music && y[1] < 45) { const t = performance.now() / 1000, beat = Math.floor(t / 0.24); if (beat !== this.beat) { this.beat = beat; const v = Math.min(1, 14 / (y[1] + 6)), bar = Math.floor(beat / 16) % 4, ch = [[220, 261.6, 329.6], [174.6, 220, 261.6], [130.8, 164.8, 196], [196, 246.9, 293.7]][bar]; if (beat % 4 === 0) A.tone(62, 0.2, 0.32 * v, 'sine', 0.5); if (beat % 4 === 2) A.burst(7000, 1, 0.06, 0.12 * v, 'highpass'); if (beat % 16 === 0) ch.forEach(f => A.tone(f, 3.2, 0.035 * v, 'triangle')); A.tone(ch[(beat * 5) % 3] * (beat % 8 > 4 ? 4 : 2), 0.16, 0.028 * v, 'square'); if (beat % 2) A.tone(ch[0] / 2, 0.18, 0.09 * v, 'sawtooth'); } }
  }
  // the instrument panel on your screen
  panel(dt) {
    const go = this.mine?.seat.drive && this.canSkip(this.mine.craft); if (go && !this.skipB) { const b = this.skipB = document.createElement('button'); b.className = 'hbtn wide hide'; b.textContent = isMobile() ? '🛫 Skip to runway' : '🛫 Skip to runway (J)'; b.onclick = () => { b.blur(); this.key('KeyJ'); }; document.querySelector('.car-btns')?.prepend(b); } this.skipB?.classList.toggle('hide', !go);
    const box = this.box ??= document.getElementById('craftHud'); if (!box || !this.player) return; const m = this.mine, jet = m?.craft.kind === 'plane', pax = jet && !m.seat.drive && m.i !== 1, on = !!m && (m.seat.drive || m.craft.kind !== 'yacht') && (pax ? isMobile() : this.cam.dist >= 1 || isMobile()); box.classList.toggle('nocanvas', !!pax); box.classList.toggle('hide', !on); document.documentElement.classList.toggle('in-craft', !!m); if (!on) return;
    const c = m.craft, cv = box.querySelector('canvas'), key = c.kind + (jet ? (m.seat.drive ? 'p' : m.seat.crew ? 'c' : m.seat.pax ? 'x' : 'l') : !!m.seat.drive); if (this.legend !== key) { this.legend = key; cv.width = c.kind === 'yacht' ? 1100 : 1180; cv.height = c.kind === 'yacht' ? 480 : 420; const k = (a, b) => `<span><kbd>${a}</kbd>${b}</span>`; box.querySelector('.ck').innerHTML = isMobile() || !m.seat.drive ? '' : jet ? k('Space', 'power') + k('Shift', 'less / reverse') + k('W S', 'nose') + k('A D', 'bank / steer') + k('F', 'flaps') + k('G', 'gear') + k('B', 'brakes') + k('J', 'skip to runway') + k('X', 'pushback') + k('O', 'doors') + k('T', 'autopilot') + k('N', 'announce') + k('L', 'lights') + k('V', 'cockpit') + k('E', 'stand up') : c.kind === 'heli' ? k('Space', 'up') + k('Shift', 'down') + k('W S', 'nose') + k('A D', 'bank') + k('Q R', 'turn') + k('H', 'hover hold') + k('L', 'light') + k('V', 'cockpit') + k('E', 'get out') : k('W S', 'throttle') + k('A D', 'steer') + k('X', 'anchor') + k('L', 'lights') + k('M', 'music') + k('H', 'horn') + k('V', 'bridge view') + k('E', 'leave helm'); this.touchButtons(c, m); }
    if (pax) return; if ((this.hudT = (this.hudT || 0) - dt) > 0) return; this.hudT = 0.05; const g = cv.getContext('2d'), s = c.instruments(); g.clearRect(0, 0, cv.width, cv.height);
    if (jet) { pfd(g, 0, 0, 560, 420, s); jetSystems(g, 572, 0, 608, 420, s); } else if (c.kind === 'heli') { pfd(g, 0, 0, 640, 420, s); heliSystems(g, 652, 0, 528, 420, s); } else yachtHelm(g, 0, 0, 1100, 480, s);
  }
  touchButtons(c, m) {
    const box = this.box.querySelector('.cb'); box.innerHTML = ''; this.btn = {}; if (!isMobile() || (!m.seat.drive && c.kind !== 'plane')) return;
    const hold = (t, k) => { const b = document.createElement('button'); b.className = 'hbtn'; b.textContent = t; b.onpointerdown = e => { e.preventDefault(); this.btn[k] = true; }; b.onpointerup = b.onpointerleave = b.onpointercancel = () => { this.btn[k] = false; }; box.append(b); }, tap = (t, k) => { const b = document.createElement('button'); b.className = 'hbtn'; b.textContent = t; b.onclick = () => this.key(k); box.append(b); };
    if (c.kind === 'plane') { if (m.seat.drive) { hold('▲', 'up'); hold('▼', 'down'); hold('🛑', 'brake'); tap('🪽', 'KeyF'); tap('🛞', 'KeyG'); tap('🚜', 'KeyX'); tap('🚪', 'KeyO'); tap('🤖', 'KeyT'); tap('📢', 'KeyN'); tap('👁', 'KeyV'); } else { if (m.seat.pax) { tap('🍽️', 'KeyF'); tap('🪟', 'KeyB'); tap('😋', 'KeyX'); } if (m.seat.crew) tap('📢', 'KeyN'); tap('👁', 'KeyV'); } return; }
    if (c.kind === 'heli') { hold('▲', 'up'); hold('▼', 'down'); hold('⟲', 'left'); hold('⟳', 'right'); tap('✋', 'KeyH'); tap('👁', 'KeyV'); hold('⛽', 'fuel'); } else { tap('⚓', 'KeyX'); tap('💡', 'KeyL'); tap('🎵', 'KeyM'); tap('📯', 'KeyH'); tap('👁', 'KeyV'); hold('⛽', 'fuel'); }
  }
  // hint under the crosshair and the phone button. null = nothing to say (cars may have something)
  status() {
    const m = this.mine; if (m?.craft.kind === 'plane') { const c = m.craft, food = c.x.ml['m' + m.i]; return { in: true, btn: '🧍 Stand up', hint: this.fuelling && m.seat.drive ? `Refuelling… ${Math.round(c.fuel * 100)}%` : isMobile() ? '' : food ? `Press X to eat your ${food.m === 'coffee' ? 'drink' : 'food'} 😋` : m.seat.pax && this.cam.dist < 1 ? 'F tray · B blind · V outside · E stand up' : '' }; }
    if (this.player?.cabin) { const x = this.cabin.target(); return x ? { near: true, d: 0.1, btn: `${x.icon} ${x.seat ? 'Sit' : 'Use'}`, hint: isMobile() ? x.text[0].toUpperCase() + x.text.slice(1) : `Press E to ${x.text}` } : null; }
    if (m) { const c = m.craft, f = c.kind === 'heli' ? 'the helicopter' : 'the yacht'; return { in: true, btn: c.kind === 'heli' ? '🚪 Get out' : '🧍 Stand up', hint: this.fuelling ? 'Refuelling and repairing… ⛽🔧' : this.canFuel && m.seat.drive ? `${isMobile() ? 'Hold ⛽' : 'Hold F'} to refuel and repair ${f}` : '' }; }
    const dr = this.cabin.outside(); if (dr) return dr.info ? { hint: dr.info } : { near: true, d: 0.1, btn: dr.btn, hint: isMobile() ? '' : `Press E to ${dr.text}` };
    const t = this.target(); if (!t) return this.atButton() ? { near: true, d: 0.5, btn: '🚁 Respawn', hint: isMobile() ? '' : 'Press E to respawn the helicopter' } : null; const h = t.craft.kind === 'heli', label = t.seat.drive ? (h ? 'fly the helicopter' : 'take the helm') : h ? `sit in the ${t.seat.name}` : `sit (${t.seat.name})`;
    return { near: true, d: t.d, btn: h ? (t.seat.drive ? '🚁 Fly' : '🚁 Ride') : t.seat.drive ? '🛥️ Steer' : '🪑 Sit', hint: isMobile() ? '' : `Press E to ${label}` };
  }

  /* ---------- multiplayer ---------- */
  netState() { const cy = this.player?.carry || null; return { cy, ...this.netPlace() }; }
  netPlace() { const P = this.player; if (P?.cabin && !this.mine) return { on: P.cabin.id, lp: [+P.lp.x.toFixed(2), +P.lp.y.toFixed(2), +P.lp.z.toFixed(2)], ly: +(P.yaw - P.cabin.yaw).toFixed(2) }; const c = this.deck; if (!c || this.mine || !this.player) return { on: null, lp: null, ly: null }; const l = c.toLocal(this.player.body.pos.clone()); return { on: c.id, lp: [+l.x.toFixed(2), +l.y.toFixed(2), +l.z.toFixed(2)], ly: +(this.player.yaw - c.yaw).toFixed(2) }; }
  poseRemotes(mp, dt = 0.016) {
    this.mp = mp; if (!mp) return; const seated = new Set();
    for (const c of this.list) c.seats.forEach((pid, i) => { if (!pid || pid === this.me?.pid) return; const rp = mp.remotes.get(pid); if (!rp?.ch?.model) return; seated.add(pid); rp.s = 0; rp.g = 1; rp.craftPose = true; this.seatCh(rp.ch, c, c.seatDefs[i]); rp.pos.copy(rp.ch.root.position); });
    for (const rp of mp.remotes.values()) {
      carry(rp, rp.ch, rp.cy, dt, this.fx);
      if (seated.has(rp.pid)) continue; if (rp.craftPose) { rp.craftPose = false; rp.ch.root.scale.setScalar(1); rp.ch.root.rotation.set(0, rp.yaw, 0); }
      const c = rp.on && this.get(rp.on); if (!c || !rp.lp) { rp.lcur = null; if (rp.planePose) { rp.planePose = false; rp.ch.root.rotation.set(0, rp.yaw, 0); } continue; }
      const want = V(...rp.lp); if (!rp.lcur || rp.lcur.distanceTo(want) > 8) rp.lcur = want; else rp.lcur.lerp(want, 1 - Math.exp(-dt * 12)); c.local(rp.lcur, rp.pos); rp.lyc = rp.lyc == null ? rp.ly || 0 : rp.lyc + Math.atan2(Math.sin((rp.ly || 0) - rp.lyc), Math.cos((rp.ly || 0) - rp.lyc)) * (1 - Math.exp(-dt * 12)); rp.yaw = c.yaw + rp.lyc; rp.ch.root.position.copy(rp.pos); if (c.kind === 'plane') { rp.planePose = true; rp.ch.root.quaternion.copy(c.q).multiply(new THREE.Quaternion().setFromAxisAngle(UP, rp.lyc)); } else rp.ch.root.rotation.set(0, rp.yaw, 0);
    }
  }
  snapshot() { return this.list.map(c => [c.id, c.pack(), c.seats.map(s => s || 0)]); }            // for streams
  applySnapshot(list) { for (const [id, v, seats] of list || []) { const c = this.get(id); if (!c) continue; c.simByMe = false; c.unpack(v); c.seats = seats.map(s => s || null); } }
}

// database: vehicles/<server>/<id> = { t, d: {...pack}, s0, s1, … (who sits where), h (horn) }
export class CraftNet {
  constructor(room, me, fb) { Object.assign(this, { room, me, fb }); this.last = new Map(); this.unsubs = []; }
  path(c, k = '') { return this.fb.r(`vehicles/${this.room}/${c.id}${k}`); }
  start(cm) {
    this.cm = cm; for (const c of cm.list) this.unsubs.push(this.fb.onValue(this.path(c), s => {
      const v = s.val(); if (!v) return; c.seatDefs.forEach((_, i) => { const now = v['s' + i] || null; if (c.seats[i] === this.me.pid && now !== this.me.pid && cm.mine?.craft === c && cm.mine.i === i) return; c.seats[i] = now; });
      if (c.kind === 'plane') { cm.cabin.got(c, v); const q = v.dq; if (q && q.t !== c.dqT) { const first = c.dqT === undefined; c.dqT = q.t; if (!first && cm.owns(c)) cm.cabin.doorAsked(c, q); } else if (!q && c.dqT === undefined) c.dqT = 0; }
      if (v.h && v.h !== c.hornAt) { if (c.hornAt !== undefined && v.hb !== this.me.pid) cm.horn(c); } c.hornAt = v.h || 0;
      const pilot = c.seats.find((p, i) => p && c.seatDefs[i].drive); if (pilot && pilot !== this.me.pid && !(c.kind === 'plane' && cm.gone(pilot))) c.simByMe = false; if (!pilot && c.kind === 'plane' && c.simByMe && v.by && v.by !== this.me.pid && v.by < this.me.pid && performance.now() - (cm.tookAt ?? -1e9) > 1500) c.simByMe = false; if (!v.d) return;
      // just respawned here, but someone's game was still sending the old wreck: ours is newer, send it again
      if (v.by !== this.me.pid && c.kind === 'heli' && (v.rv || 0) < (c.rv || 0) && performance.now() - (cm.calledAt ?? -1e9) < 5000) { setTimeout(() => this.send(c, true)); return; }
      if (v.rv != null && v.rv !== c.rv && v.by !== this.me.pid && c.rv !== undefined) { c.simByMe = false; if (c.kind !== 'yacht') c.repair(); } c.rv = v.rv ?? c.rv; if (!cm.owns(c)) { c.unpack(v.d); if (!c.net0) { c.net0 = true; c.net && (c.kind !== 'yacht' ? (c.pos.copy(c.net.p), c.q.copy(c.net.q)) : (c.pos.x = c.net.x, c.pos.z = c.net.z, c.yawA = c.net.y)); } }
    }, () => {}));
  }
  async claim(c, i) {
    const { update, runTransaction, onDisconnect } = this.fb, me = this.me.pid; await update(this.path(c), { t: Date.now() }).catch(() => {});
    const res = await runTransaction(this.path(c, '/s' + i), v => (v && v !== me && !this.cm?.gone(v) ? undefined : me)).catch(() => null); if (!res?.committed) return false; onDisconnect(this.path(c, '/s' + i)).remove(); return true;
  }
  release(c, i) { this.fb.update(this.path(c), { ['s' + i]: null, t: Date.now() }).catch(() => {}); }
  send(c, force = false) { const now = performance.now(), idle = c.kind !== 'yacht' ? c.settled && c.rpm < 0.02 : c.anchor && Math.abs(c.u) < 0.05; if (!force && now - (this.last.get(c.id) || 0) < (idle ? 2000 : 100)) return; this.last.set(c.id, now); this.fb.update(this.path(c), { d: c.pack(), rv: c.rv || 0, by: this.me.pid, t: Date.now() }).catch(() => {}); }
  horn(c) { this.fb.update(this.path(c), { h: Date.now(), hb: this.me.pid, t: Date.now() }).catch(() => {}); }
  setX(c, group, key, val) { this.fb.update(this.path(c), { [`x/${group}/${key}`]: val, t: Date.now() }).catch(() => {}); }
  clearX(c) { this.fb.update(this.path(c), { x: null, t: Date.now() }).catch(() => {}); }
  askDoor(c, k, open) { this.fb.update(this.path(c), { dq: { t: Date.now(), k, o: open ? 1 : 0 }, t: Date.now() }).catch(() => {}); }
  announce(c, an) { this.fb.update(this.path(c), { an, t: Date.now() }).catch(() => {}); }
  stop() { this.unsubs.forEach(u => u()); }
}
