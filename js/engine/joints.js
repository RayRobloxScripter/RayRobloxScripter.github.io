// Physics constraints for parts (part.joint), set in Studio → Properties → Joint, by scripts
// (part.set({ joint: {...} })) or by AI Studio:
//   motor  { type:'motor', axis:'x'|'y'|'z', speed: degrees per second }           spins forever (fans, windmills, spinners)
//   hinge  { type:'hinge', axis:'y'|'x'|'z', limit: degrees, close: true }          swings on its edge: a door (axis y) opens
//                                                                                    when you walk into it; a gate/trapdoor (x/z) swings with gravity
//   rope   { type:'rope', to:'PartName'|'', length: metres }                         hangs from a point above it (or from another part)
//                                                                                    and swings; players push it (wrecking balls, tire swings)
//   spring { type:'spring', bounce: 0-3, stiffness: 5-80 }                           squashes when you stand on it and launches you (trampolines)
// Joints only move what you see and collide with; the saved part data never changes.
import * as THREE from 'three';

export const JOINT_TYPES = { motor: 'Motor (spins)', hinge: 'Hinge (swings)', rope: 'Rope (hangs)', spring: 'Spring (bounces)' };
const AX = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
const D2R = Math.PI / 180;
const num = (v, d, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };

// a clean joint from whatever Studio / a script / AI gave us (null = no joint)
export function cleanJoint(j) {
  if (!j || !JOINT_TYPES[j.type]) return null;
  const out = { type: j.type };
  if (j.type === 'motor') { out.axis = AX[j.axis] ? j.axis : 'y'; out.speed = num(j.speed, 90, -1440, 1440); }
  if (j.type === 'hinge') { out.axis = AX[j.axis] ? j.axis : 'y'; out.limit = num(j.limit, 100, 5, 180); out.close = j.close !== false; }
  if (j.type === 'rope') { out.to = String(j.to || '').slice(0, 40); out.length = num(j.length, 0, 0, 200); }
  if (j.type === 'spring') { out.bounce = num(j.bounce, 1.2, 0, 3); out.stiffness = num(j.stiffness, 30, 5, 80); }
  return out;
}

const q = new THREE.Quaternion(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
export class Joints {
  constructor(world) { this.world = world; this.states = new Map(); this.ropeMat = new THREE.MeshStandardMaterial({ color: '#3b3026', roughness: 0.9 }); }
  // pick up parts that have (or lost) a joint — cheap enough to run every frame
  sync() {
    const W = this.world;
    for (const e of W.parts.values()) {
      const j = cleanJoint(e.data.joint), s = this.states.get(e.data.id);
      const key = j ? JSON.stringify(j) : '';
      if (s && (s.key !== key || s.mesh !== e.mesh)) this.drop(e.data.id);
      if (j && !this.states.has(e.data.id)) this.states.set(e.data.id, this.make(e, j, key));
    }
    for (const id of [...this.states.keys()]) if (!W.parts.has(id)) this.drop(id);
  }
  drop(id) { const s = this.states.get(id); if (!s) return; if (s.rope) { s.rope.removeFromParent(); s.rope.geometry.dispose(); } this.states.delete(id); }
  make(e, j, key) {
    const m = e.mesh, d = e.data, size = d.size;
    const s = { key, j, e, mesh: m, q0: m.quaternion.clone(), p0: m.position.clone(), angle: 0, vel: 0 };
    if (j.type === 'hinge') {
      // the hinge line runs along one edge: left edge for doors (axis y), top edge for gates / trapdoors (x or z)
      const local = j.axis === 'y' ? new THREE.Vector3(-size[0] / 2, 0, 0) : new THREE.Vector3(0, size[1] / 2, 0);
      s.pivot = local.applyQuaternion(s.q0).add(s.p0);
      s.axis = AX[j.axis].clone().applyQuaternion(j.axis === 'y' ? new THREE.Quaternion() : s.q0).normalize();
      s.arm = s.p0.clone().sub(s.pivot);
    }
    if (j.type === 'rope') {
      const len = j.length || 6;
      s.len = len; s.pos = s.p0.clone(); s.prev = s.p0.clone();
      s.anchor0 = s.p0.clone().add(new THREE.Vector3(0, size[1] / 2 + len, 0));
      s.rope = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1, 6).translate(0, 0.5, 0), this.ropeMat);
      s.rope.castShadow = true; this.world.scene.add(s.rope);
    }
    if (j.type === 'spring') { s.off = 0; s.v = 0; }
    return s;
  }
  // every frame in a game: move the parts; `player` is the local player (doors and ropes get pushed, springs launch)
  update(dt, player) {
    this.sync();
    if (!this.states.size) return;
    const W = this.world, body = player?.body, t = W.t;
    for (const s of this.states.values()) {
      const m = s.mesh, j = s.j;
      if (j.type === 'motor') {
        q.setFromAxisAngle(AX[j.axis], (j.speed * D2R) * t);    // from the clock, so everyone sees it at the same angle
        m.quaternion.copy(q).multiply(s.q0);
      } else if (j.type === 'hinge') this.hinge(s, dt, body);
      else if (j.type === 'rope') this.rope(s, dt, body);
      else if (j.type === 'spring') this.spring(s, dt, body);
      if (s.e.collider && s.e.collider !== true) W.physics.refresh(s.e.collider);
    }
  }
  hinge(s, dt, body) {
    const j = s.j, lim = j.limit * D2R, m = s.mesh;
    if (j.axis === 'y') {
      // a door: walking into it pushes it open (away from you); it drifts closed again
      if (body) {
        const toBody = v1.copy(body.pos).setY(body.pos.y + 0.9).sub(m.position);
        const normal = v2.set(0, 0, 1).applyQuaternion(m.quaternion);
        const w = s.e.data.size[0], dist = Math.abs(toBody.dot(normal)), along = toBody.dot(v3.set(1, 0, 0).applyQuaternion(m.quaternion));
        if (dist < (body.radius || 0.4) + s.e.data.size[2] / 2 + 0.25 && Math.abs(along) < w / 2 + 0.2 && Math.abs(toBody.y) < s.e.data.size[1] / 2 + 0.5) {
          const side = Math.sign(toBody.dot(normal)) || 1, speed = Math.hypot(body.vel.x, body.vel.z);
          s.vel += -side * (2.5 + speed * 1.2) * dt * 8;
        }
      }
      if (j.close) s.vel += -s.angle * 2.2 * dt;               // swings shut
      s.vel *= Math.exp(-dt * 2.8);
    } else {
      // a gate / trapdoor / swing on a horizontal hinge: gravity pulls it down, players push it
      const L = Math.max(0.3, s.arm.length());
      s.vel += -(this.world.physics.gravity / L) * Math.sin(s.angle) * dt * 0.5;
      if (body) {
        const c = v1.copy(m.position), d = c.distanceTo(v2.copy(body.pos).setY(body.pos.y + 0.9));
        if (d < Math.max(...s.e.data.size) / 2 + 0.6) s.vel += v3.copy(body.vel).dot(v2.copy(s.axis).cross(s.arm).normalize()) * dt * 0.6;
      }
      s.vel *= Math.exp(-dt * 0.6);
    }
    s.angle += s.vel * dt;
    if (s.angle > lim) { s.angle = lim; s.vel *= -0.2; } else if (s.angle < -lim) { s.angle = -lim; s.vel *= -0.2; }
    q.setFromAxisAngle(s.axis, s.angle);
    m.position.copy(s.arm).applyQuaternion(q).add(s.pivot);
    m.quaternion.copy(q).multiply(s.q0);
  }
  rope(s, dt, body) {
    const W = this.world, m = s.mesh, to = s.j.to ? W.findByName(s.j.to) : null;
    // hang from the bottom of another part (it can move: a crane, a rotating arm…) or from a point above
    const anchor = to ? v3.copy(to.mesh.position).add(v1.set(0, -to.data.size[1] / 2, 0).applyQuaternion(to.mesh.quaternion)) : v3.copy(s.anchor0);
    if (to && !s.lenSet) { s.len = s.j.length || Math.max(0.5, anchor.distanceTo(s.p0) - s.e.data.size[1] / 2); s.lenSet = true; }
    // verlet point mass at the part's top, with gravity and a little air drag
    const vel = v1.copy(s.pos).sub(s.prev).multiplyScalar(Math.exp(-dt * 0.25));
    s.prev.copy(s.pos);
    s.pos.add(vel).y -= W.physics.gravity * dt * dt;
    // players shove it
    if (body) {
      const bp = v2.copy(body.pos).setY(body.pos.y + 0.9), r = Math.max(...s.e.data.size) / 2 + (body.radius || 0.4);
      const d = s.pos.distanceTo(bp);
      if (d < r && d > 1e-4) s.pos.addScaledVector(v2.sub(s.pos).normalize(), -(r - d) * 0.6).addScaledVector(body.vel, dt * 0.35);
    }
    // the rope can't stretch
    const hang = s.e.data.size[1] / 2, top = v2.copy(s.pos).setY(s.pos.y + hang);
    const dd = top.distanceTo(anchor), max = s.len;
    if (dd > max) { top.sub(anchor).multiplyScalar(max / dd).add(anchor); s.pos.copy(top).setY(top.y - hang); }
    if (to && to.mesh) to.mesh.updateMatrixWorld();
    m.position.copy(s.pos);
    // tilt so the part hangs along the rope
    const dir = v1.copy(anchor).sub(top).normalize();
    q.setFromUnitVectors(AX.y, dir); m.quaternion.copy(q).multiply(s.q0);
    const len = anchor.distanceTo(top);
    s.rope.position.copy(top); s.rope.scale.set(1, Math.max(0.01, len), 1); s.rope.quaternion.copy(q);
  }
  spring(s, dt, body) {
    const j = s.j, m = s.mesh, on = body && body.ground === s.e.collider;
    // landing on it squashes it (harder landings squash more); then it springs back up
    if (on && !s.wasOn) s.v += Math.min(-2, (s.lastVy || 0) * 0.55);
    if (body && !on) s.lastVy = body.vel.y;
    s.wasOn = on;
    let f = -j.stiffness * s.off - 3 * s.v;
    if (on) f -= 6;                                            // a little sag under someone's weight
    s.v += f * dt; s.off += s.v * dt;
    s.off = THREE.MathUtils.clamp(s.off, -Math.min(1.2, s.e.data.size[1] * 0.8 + 0.4), 0.6);
    m.position.copy(s.p0).addScaledVector(AX.y.clone().applyQuaternion(s.q0), s.off);
    // springing back up with someone on it: launch them
    if (on && s.v > 1.2 && j.bounce > 0) { body.vel.y = Math.max(body.vel.y, 8 + j.bounce * 9 * Math.min(1.5, s.v / 3)); body.grounded = false; }
  }
}
