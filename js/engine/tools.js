// Tools: things a player holds and uses — a sword, a flashlight, a blaster, or a custom tool a room's
// script makes. They sit in the hotbar at the bottom of the screen (1–9 to equip, click / tap Use to use).
// Rooms give tools with Studio → UI → Starter tools, or from a script: game.tools.give('sword').
// Everyone in the server sees what you're holding; hits on other players are sent to them as events.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { el, esc } from '../core/ui.js';
import { asset } from '../core/config.js';

// Real 3D models (CC0 by Kenney, www.kenney.nl — see assets/models/tools/*/License.txt). Each is turned so
// its grip sits at the hand and it points forward (+Z, or up for the sword's blade). Until a model has
// downloaded (or if it can't), a simple built-in shape is shown instead.
const MODEL_FILES = {
  sword: { file: 'models/tools/sword/sword.glb', scale: 1.7, rot: [Math.PI, 0, 0], grip: [0, 0.05, 0] },
  blaster: { file: 'models/tools/blaster/blaster-a.glb', scale: 1.0, rot: [0, 0, 0], grip: [0, -0.16, -0.06] },
};
const gltfLoader = new GLTFLoader(), modelJobs = {};
function toolModel(kind) {
  const m = MODEL_FILES[kind]; if (!m) return null;
  modelJobs[kind] ??= new Promise((res, rej) => gltfLoader.load(asset(m.file), res, undefined, rej)).then(g => {
    g.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
    return g.scene;
  }).catch(e => { console.warn('[Playerr] tool model', kind, e?.message || e); return null; });
  return modelJobs[kind];
}
// a ready-to-hold copy: grip at the origin, scaled to real size
function placeModel(kind, scene) {
  const m = MODEL_FILES[kind], outer = new THREE.Group(), inner = scene.clone(true);
  inner.position.set(-m.grip[0], -m.grip[1], -m.grip[2]);
  const turn = new THREE.Group(); turn.rotation.set(...m.rot); turn.scale.setScalar(m.scale); turn.add(inner); outer.add(turn);
  return outer;
}

export const TOOL_KINDS = {
  sword: { name: 'Sword', icon: '🗡️', color: '#c9d3df', damage: 25, range: 3.2, cooldown: 0.55 },
  flashlight: { name: 'Flashlight', icon: '🔦', color: '#2b2f38', damage: 0, range: 0, cooldown: 0.2 },
  blaster: { name: 'Blaster', icon: '🔫', color: '#3a7bff', damage: 20, range: 90, cooldown: 0.3 },
  custom: { name: 'Tool', icon: '🧰', color: '#ffb02e', damage: 0, range: 3, cooldown: 0.3 },
};
export const MAX_TOOLS = 9;
// a tool as rooms describe it → a clean tool
export function cleanTool(t) {
  if (typeof t === 'string') t = { kind: TOOL_KINDS[t] ? t : 'custom', name: TOOL_KINDS[t] ? undefined : t };
  const kind = TOOL_KINDS[t?.kind] ? t.kind : 'custom', k = TOOL_KINDS[kind];
  const num = (v, d, lo, hi) => Math.max(lo, Math.min(hi, Number.isFinite(Number(v)) ? Number(v) : d));
  return {
    kind, name: String(t?.name || k.name).slice(0, 24), icon: String(t?.icon || k.icon).slice(0, 8),
    color: /^#[0-9a-f]{3,8}$/i.test(t?.color || '') ? t.color : k.color,
    damage: num(t?.damage, k.damage, 0, 100), range: num(t?.range, k.range, 0, 200), cooldown: num(t?.cooldown, k.cooldown, 0.05, 10),
  };
}

// ---------- the 3D model in someone's hand (used for me and for other players) ----------
const mat = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: 0.4 });
function buildModel(kind, color) {
  const g = new THREE.Group(), add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; g.add(o); return o; };
  if (kind === 'sword') {
    add(new THREE.BoxGeometry(0.06, 0.95, 0.02), mat(color), 0, 0.62, 0);                         // blade
    add(new THREE.BoxGeometry(0.26, 0.04, 0.06), mat('#7a5a2a'), 0, 0.13, 0);                      // guard
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 8), mat('#3b2412'), 0, 0.02, 0);               // grip
  } else if (kind === 'flashlight') {
    const body = add(new THREE.CylinderGeometry(0.045, 0.04, 0.3, 12), mat(color), 0, 0, 0.12); body.rotation.x = Math.PI / 2;
    const head = add(new THREE.CylinderGeometry(0.07, 0.05, 0.08, 12), mat('#888'), 0, 0, 0.3); head.rotation.x = Math.PI / 2;
    const lens = add(new THREE.CircleGeometry(0.06, 12), new THREE.MeshBasicMaterial({ color: '#fff6c8' }), 0, 0, 0.345); lens.name = 'lens';
  } else if (kind === 'blaster') {
    add(new THREE.BoxGeometry(0.08, 0.12, 0.34), mat(color), 0, 0.03, 0.12);
    const barrel = add(new THREE.CylinderGeometry(0.025, 0.025, 0.2, 8), mat('#222'), 0, 0.05, 0.36); barrel.rotation.x = Math.PI / 2;
    add(new THREE.BoxGeometry(0.06, 0.16, 0.07), mat('#222'), 0, -0.08, 0.02);
  } else {
    add(new THREE.BoxGeometry(0.1, 0.5, 0.1), mat('#5a3a1a'), 0, 0.2, 0);
    add(new THREE.BoxGeometry(0.3, 0.16, 0.16), mat(color), 0, 0.5, 0);
  }
  return g;
}
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
export class HeldItem {
  constructor(scene) { this.scene = scene; this.kind = null; this.obj = null; this.light = null; this.swing = 0; }
  set(kind, color) {
    if (kind === this.kind && color === this.color) return;
    this.dispose(); this.kind = kind; this.color = color;
    if (!kind || !TOOL_KINDS[kind]) return;
    this.obj = buildModel(kind, color); this.scene.add(this.obj);
    // swap the simple shape for the real model once it's loaded
    const job = toolModel(kind);
    if (job) { const obj = this.obj; job.then(sc => { if (!sc || this.obj !== obj) return; obj.clear(); obj.add(placeModel(kind, sc)); }); }
    if (kind === 'flashlight') {
      this.light = new THREE.SpotLight('#fff3d0', 0, 32, 0.42, 0.45, 1.2);
      this.light.target = new THREE.Object3D(); this.scene.add(this.light, this.light.target);
    }
  }
  // put it in the character's right hand; yaw = which way the character faces, pitch = where it aims
  update(dt, character, yaw, pitch = 0, lightOn = false) {
    if (!this.obj) return;
    const hand = character.hand ??= findHand(character);
    if (hand) hand.getWorldPosition(_p); else _p.copy(character.root.position).add(new THREE.Vector3(Math.sin(yaw) * 0.3 + Math.cos(yaw) * -0.25, 1.0, Math.cos(yaw) * 0.3 + Math.sin(yaw) * 0.25));
    this.swing = Math.max(0, this.swing - dt * 3.2);
    const s = this.swing > 0 ? Math.sin((1 - this.swing) * Math.PI) : 0;
    if (this.kind === 'sword') _e.set(0.45 + s * 1.5, yaw, 0.3, 'YXZ');            // tilted forward; a swing chops down
    else _e.set(-pitch - s * 0.35, yaw, 0, 'YXZ');                                 // pointed where you aim (recoil on use)
    this.obj.position.copy(_p); this.obj.quaternion.setFromEuler(_e);
    this.obj.visible = character.root.visible;
    if (this.light) {
      this.light.intensity = lightOn && character.root.visible !== false ? 60 : 0;
      const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(this.obj.quaternion);
      this.light.position.copy(_p).addScaledVector(dir, 0.35); this.light.target.position.copy(this.light.position).addScaledVector(dir, 10);
      const lens = this.obj.getObjectByName('lens'); if (lens) lens.material.color.set(lightOn ? '#fff6c8' : '#444');
    }
  }
  dispose() { this.obj?.removeFromParent(); this.light?.removeFromParent(); this.light?.target.removeFromParent(); this.obj = this.light = null; this.kind = null; }
}
function findHand(ch) { let h = null; ch.model?.traverse(o => { if (!h && o.isBone && /RightHand$/i.test(o.name.replace(/^mixamorig:?/i, ''))) h = o; }); return h || false; }

// ---------- my tools: hotbar, equipping and using ----------
export class Tools {
  // o: { world, player, cam, hud, audio, roster(): [{id, name, pos, rp}], npcs, onUse(tool, hit), hitPlayer(id, dmg, tool), changed() }
  constructor(o) {
    this.o = o; this.list = []; this.equipped = -1; this.cool = 0; this.light = false; this.swingN = 0; this.pvp = true;
    this.held = new HeldItem(o.world.scene);
    this.bar = el('div', { class: 'hotbar hide', role: 'toolbar', 'aria-label': 'Tools' });
    this.useBtn = el('button', { class: 'hbtn use-btn hide', 'aria-label': 'Use tool' }, 'Use');
    this.useBtn.onclick = () => this.use();
    document.getElementById('hud')?.append(this.bar, this.useBtn);
    // a flash for blaster shots (drawn after the AO pass, like other effects)
    this.tracers = [];
  }
  get current() { return this.list[this.equipped] || null; }
  give(t) {
    const tool = cleanTool(t);
    if (this.list.some(x => x.name === tool.name)) return false;
    if (this.list.length >= MAX_TOOLS) return false;
    this.list.push(tool); this.paint(); this.o.changed?.(); return true;
  }
  take(name) {
    const i = this.list.findIndex(x => x.name === name); if (i < 0) return false;
    if (i === this.equipped) this.equip(-1); else if (i < this.equipped) this.equipped--;
    this.list.splice(i, 1); this.paint(); this.o.changed?.(); return true;
  }
  clear() { this.equip(-1); this.list = []; this.paint(); this.o.changed?.(); }
  equip(i) {
    if (i === this.equipped || i >= this.list.length) i = -1;
    this.equipped = i; this.light = false;
    const t = this.current; this.held.set(t?.kind || null, t?.color);
    if (t) this.o.audio?.play('click');
    this.paint(); this.o.changed?.();
  }
  equipNamed(name) { const i = this.list.findIndex(x => x.name === name); if (i >= 0 && i !== this.equipped) this.equip(i); else if (name == null) this.equip(-1); }
  paint() {
    this.bar.classList.toggle('hide', !this.list.length);
    this.bar.innerHTML = this.list.map((t, i) => `<button class="slot ${i === this.equipped ? 'on' : ''}" data-i="${i}" title="${esc(t.name)}"><span class="si">${esc(t.icon)}</span><span class="sn">${esc(t.name)}</span><kbd>${i + 1}</kbd></button>`).join('');
    this.bar.querySelectorAll('.slot').forEach(b => b.onclick = () => this.equip(Number(b.dataset.i)));
    this.useBtn.classList.toggle('hide', !this.current);
    this.useBtn.textContent = this.current ? this.current.icon + ' Use' : 'Use';
  }
  // number keys equip; returns true if the key was used
  key(code) { const m = /^Digit([1-9])$/.exec(code); if (!m || !this.list.length) return false; this.equip(Number(m[1]) - 1); return true; }
  use() {
    const t = this.current, P = this.o.player;
    if (!t || this.cool > 0 || P.dead) return;
    this.cool = t.cooldown; this.swingN++; this.held.swing = 1;
    P.character.stopEmote?.();
    let hit = null;
    if (t.kind === 'flashlight') { this.light = !this.light; this.o.audio?.play('click'); }
    else if (t.kind === 'blaster') { hit = this.shoot(t); this.o.audio?.play('hit'); }
    else { hit = this.melee(t); this.o.audio?.play(hit?.player || hit?.npc ? 'hit' : 'jump'); }
    if (hit?.player && t.damage > 0) this.o.hitPlayer?.(hit.player.id, t.damage, t);
    this.o.onUse?.(t, hit);
    this.o.changed?.();
  }
  // sword / custom: whatever's in front of me
  melee(t) {
    const P = this.o.player, me = P.body.pos, fwd = new THREE.Vector3(Math.sin(P.yaw), 0, Math.cos(P.yaw)), range = t.range || 3;
    let best = null;
    const consider = (pos, what) => {
      const d = new THREE.Vector3(pos[0] - me.x, pos[1] - me.y, pos[2] - me.z), dist = Math.hypot(d.x, d.z);
      if (dist > range || Math.abs(d.y) > 2.5) return;
      if (dist > 0.3 && d.setY(0).normalize().dot(fwd) < 0.35) return;
      if (!best || dist < best.dist) best = { dist, ...what, position: { x: pos[0], y: pos[1], z: pos[2] } };
    };
    for (const p of this.o.roster?.() || []) if (!p.me) consider(p.pos, { player: { id: p.id, name: p.name } });
    for (const [id, v] of Object.entries(this.o.npcs?.report([]) || {})) consider(v.p, { npc: id });
    if (best) return best;
    const W = this.o.world, eye = me.clone().add(new THREE.Vector3(0, 1.2, 0)), d = W.physics.raycast(eye, fwd, range, true);
    if (d < range && W.physics.lastHit) return { part: W.physics.lastHit.id, position: eye.addScaledVector(fwd, d) };
    return null;
  }
  // blaster: a shot from the middle of the screen
  shoot(t) {
    const W = this.o.world, cam = W.camera, origin = cam.position.clone(), dir = new THREE.Vector3(); cam.getWorldDirection(dir);
    const wall = W.physics.raycast(origin, dir, t.range || 90), wallPart = W.physics.lastHit;
    let best = null;
    const test = (pos, what) => {
      // closest approach of the shot to the player's body (a 1.7 m tall, 0.45 m wide capsule)
      for (const h of [0.5, 1.0, 1.5]) {
        const c = new THREE.Vector3(pos[0], pos[1] + h, pos[2]), along = c.clone().sub(origin).dot(dir);
        if (along < 0.5 || along > wall) continue;
        if (origin.clone().addScaledVector(dir, along).distanceTo(c) < 0.45 && (!best || along < best.dist)) best = { dist: along, ...what, position: { x: c.x, y: c.y, z: c.z } };
      }
    };
    for (const p of this.o.roster?.() || []) if (!p.me) test(p.pos, { player: { id: p.id, name: p.name } });
    for (const [id, v] of Object.entries(this.o.npcs?.report([]) || {})) test(v.p, { npc: id });
    const end = origin.clone().addScaledVector(dir, best ? best.dist : wall);
    this.tracer(this.held.obj ? this.held.obj.position.clone() : origin, end, t.color);
    if (best) return best;
    if (wall < (t.range || 90) && wallPart) return { part: wallPart.id, position: { x: end.x, y: end.y, z: end.z } };
    return null;
  }
  tracer(a, b, color) {
    const g = new THREE.BufferGeometry().setFromPoints([a, b]);
    const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color, transparent: true, depthWrite: false }));
    line.layers.set(2); this.o.world.scene.add(line); this.tracers.push({ line, t: 0.12 });
  }
  update(dt) {
    this.cool = Math.max(0, this.cool - dt);
    const P = this.o.player;
    this.held.update(dt, P.character, P.yaw, this.o.cam.pitch, this.light);
    this.tracers = this.tracers.filter(x => { x.t -= dt; x.line.material.opacity = Math.max(0, x.t / 0.12); if (x.t > 0) return true; x.line.removeFromParent(); x.line.geometry.dispose(); return false; });
  }
  // what other players need to draw my tool
  netState() { const t = this.current; return t ? { tk: t.kind, tc: t.color, ts: this.swingN % 100, tl: this.light ? 1 : 0 } : { tk: 0 }; }
}
