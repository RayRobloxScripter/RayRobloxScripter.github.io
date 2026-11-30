// NPCs: animated characters that room scripts control (a monster, a shopkeeper, a guard…).
// The server's host moves them: they walk towards a target, slide along walls, stay on the ground and
// can tell which players they can see (line of sight). Their position is shared through the server's
// state, so every player sees the same NPC in the same place.
import * as THREE from 'three';
import { Character } from './character.js';

const SEND_EVERY = 0.12, RADIUS = 0.42;
const _v = new THREE.Vector3(), _d = new THREE.Vector3();

export class Npcs {
  // opts: { isHost(), send(id, state), roster(): [{id, pos}] }
  constructor(world, opts) { this.world = world; this.o = opts; this.list = new Map(); this.sendT = 0; }
  spawn(id, o = {}) {
    if (this.list.has(id)) return this.list.get(id);
    const ch = new Character({ m: o.model || 'soldier', c: o.color || '#ffffff', h: Math.max(0.5, Math.min(1.6, o.scale || 1)) });
    const n = { id, ch, pos: new THREE.Vector3(...(o.position || [0, 0, 0])), net: null, yaw: 0, speed: o.speed || 6, target: null, moving: 0, sees: [], seq: 0, stuckT: 0, last: new THREE.Vector3() };
    n.pos.y = this.ground(n.pos.x, n.pos.y + 2, n.pos.z);
    ch.root.position.copy(n.pos); this.world.scene.add(ch.root);
    this.list.set(id, n);
    return n;
  }
  ground(x, y, z) {
    const W = this.world;
    let g = W.terrain ? W.terrain.heightAt(x, z) : -1e9;
    const d = W.physics.raycast(new THREE.Vector3(x, y, z), new THREE.Vector3(0, -1, 0), 40, true);
    if (d < 40) g = Math.max(g, y - d);
    return g < -1e8 ? 0 : g;
  }
  // from the script (only the host's commands move anything)
  handle(m) {
    const n = this.list.get(m.id);
    if (m.op === 'spawn') return this.spawn(m.id, m.opts);
    if (!n) return;
    if (m.op === 'move') { n.target = m.v ? new THREE.Vector3(...m.v) : null; n.seq = m.seq || 0; n.stuckT = 0; }
    else if (m.op === 'stop') n.target = null;
    else if (m.op === 'speed') n.speed = Math.max(0, Math.min(40, Number(m.v) || 0));
    else if (m.op === 'teleport' && m.v) { n.pos.set(...m.v); if (n.pos.y > -20) n.pos.y = this.ground(n.pos.x, n.pos.y + 2, n.pos.z); n.target = null; n.net = null; this.sendNow = true; }   // y below -20 = put away (hidden)
    else if (m.op === 'emote') { n.e = m.v || null; n.shownE = n.e; if (n.e) n.ch.emote(n.e); else n.ch.stopEmote(); this.sendNow = true; }
    else if (m.op === 'remove') { n.ch.dispose(); this.list.delete(m.id); }
  }
  // someone else is the host: follow what they share
  net(id, v) { const n = this.list.get(id); if (n && v && !this.o.isHost()) n.net = v; }
  update(dt) {
    const host = this.o.isHost(), W = this.world;
    for (const n of this.list.values()) {
      let speed = 0;
      if (host) {
        if (n.target) {
          _d.subVectors(n.target, n.pos); _d.y = 0;
          const dist = _d.length();
          if (dist < 0.6) { n.target = null; this.o.arrived?.(n.id, true, n.seq); }
          else {
            const step = Math.min(dist, n.speed * dt);
            n.pos.addScaledVector(_d.normalize(), step); speed = n.speed;
            n.yaw = Math.atan2(_d.x, _d.z);
            // slide along walls and furniture
            for (const h of [0.5, 1.3]) {
              const c = _v.set(n.pos.x, n.pos.y + h, n.pos.z);
              for (const col of W.physics.nearby(c, 2)) {
                if (col.part.collide === false) continue;
                const p = W.physics.pushSphere(col, c.clone(), RADIUS);
                if (p && Math.abs(p.y) / (p.length() || 1) < 0.7) { n.pos.x += p.x; n.pos.z += p.z; c.x += p.x; c.z += p.z; }
              }
            }
            n.pos.y += (this.ground(n.pos.x, n.pos.y + 1.2, n.pos.z) - n.pos.y) * Math.min(1, dt * 12);
            // stuck against something for 1.5 s: tell the script
            n.stuckT = n.pos.distanceTo(n.last) < 0.05 * Math.max(1, n.speed / 6) ? n.stuckT + dt : 0;
            n.last.copy(n.pos);
            if (n.stuckT > 1.5) { n.target = null; n.stuckT = 0; this.o.arrived?.(n.id, false, n.seq); }
          }
        }
        n.moving = speed;
      } else if (n.net) {
        const t = n.net, k = 1 - Math.exp(-dt * 10);
        _v.set(...t.p);
        if (n.pos.distanceTo(_v) > 12) n.pos.copy(_v); else n.pos.lerp(_v, k);
        let dy = (t.y || 0) - n.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); n.yaw += dy * k;
        speed = t.s || 0;
        if ((t.e || null) !== (n.shownE || null)) { n.shownE = t.e || null; if (n.shownE) n.ch.emote(n.shownE); else n.ch.stopEmote(); }
      }
      n.ch.root.position.copy(n.pos); n.ch.root.rotation.y = n.yaw; n.ch.root.visible = n.pos.y > -20;
      n.ch.animate(dt, speed, true);
    }
    // the host shares positions a few times a second
    if (host && ((this.sendT -= dt) <= 0 || this.sendNow)) {
      this.sendT = SEND_EVERY; this.sendNow = false;
      for (const n of this.list.values()) this.o.send?.(n.id, { p: n.pos.toArray().map(v => Math.round(v * 100) / 100), y: Math.round(n.yaw * 100) / 100, s: Math.round(n.moving * 10) / 10, e: n.ch.emoting || 0 });
    }
  }
  // what the script sees: where each NPC is and which players it can see (clear line of sight, 35 m)
  report(roster) {
    const out = {}, W = this.world, eye = new THREE.Vector3(), to = new THREE.Vector3();
    for (const n of this.list.values()) {
      eye.set(n.pos.x, n.pos.y + 1.6, n.pos.z);
      const sees = [];
      for (const p of roster || []) {
        to.set(p.pos[0], p.pos[1] + 1.3, p.pos[2]).sub(eye);
        const dist = to.length(); if (dist > 35 || dist < 0.01) { if (dist <= 0.01) sees.push(p.id); continue; }
        const hit = W.physics.raycast(eye.clone(), to.clone().divideScalar(dist), dist, true);
        if (hit >= dist - 0.4) sees.push(p.id);
      }
      out[n.id] = { p: n.pos.toArray().map(v => Math.round(v * 100) / 100), sees };
    }
    return out;
  }
  clear() { for (const n of this.list.values()) n.ch.dispose(); this.list.clear(); }
}
