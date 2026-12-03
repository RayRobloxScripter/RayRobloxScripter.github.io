// Flying the Sync Air jet. Wings lift by their angle to the air (and stall if you ask for too much), engines take
// seconds to spool up, the wheels are springs with tyres that grip sideways, flaps and gear add drag, and a cushion of
// air near the runway helps you flare. Break it and it behaves broken: burst gear, engine fires, wings that come off,
// belly landings, ditching in the sea, or a fireball. People inside live in the plane's own space (see `phys`), so you
// can walk down the aisle while it banks.
import * as THREE from 'three';
import { Physics } from './physics.js';
import { buildPlane, PLANE_SEATS, DOORS, LAVS, FLOOR, GEAR, shape, wingY, WINS, trayMatrix, blindMatrix } from './plane-model.js';
import { pfd, jetSystems } from './instruments.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp, UP = V(0, 1, 0), G = 9.81;
const MASS = 56000, WING = 122, THRUST = 112000, I = V(62, 95, 38), SAG = 0.17;
const FLAP = [{ cl: 0.22, st: 0.25, cd: 0 }, { cl: 0.5, st: 0.245, cd: 0.014 }, { cl: 0.78, st: 0.235, cd: 0.034 }, { cl: 1.12, st: 0.225, cd: 0.075 }];
const WHEELS = [{ p: V(0, -GEAR - SAG, 11.0), k: 11, d: 4.5, steer: true }, { p: V(3.8, -GEAR - SAG, -1.7), k: 25, d: 7 }, { p: V(-3.8, -GEAR - SAG, -1.7), k: 25, d: 7 }];
const SKIN = [[V(0, -2.1, 7.5), 'hull'], [V(0, -2.45, 1), 'hull'], [V(0, -2.1, -7), 'hull'], [V(0, -1.82, -11.6), 'tailstrike'], [V(0, -0.5, 16.9), 'hull'], [V(0, 0.6, -19.4), 'tail'], [V(0, 7.6, -18), 'tail'], [V(5.75, -3.16, 4), 'engL'], [V(-5.75, -3.16, 4), 'engR'], [V(16.9, 0.1, -3.6), 'wingL'], [V(-16.9, 0.1, -3.6), 'wingR'], [V(0, 2.1, 3), 'hull'], [V(6, 1.4, -18), 'tail'], [V(-6, 1.4, -18), 'tail']];
const BALLS = [[V(0, -0.4, 15.4), 1.2, 'hull'], [V(0, 0, 11.5), 2, 'hull'], [V(0, 0, 6), 2, 'hull'], [V(0, 0, 0), 2, 'hull'], [V(0, 0, -6), 2, 'hull'], [V(0, 0.3, -11.5), 1.8, 'hull'], [V(0, 1, -17), 0.9, 'tail'], [V(0, 5, -16), 0.5, 'tail'], ...[1, -1].flatMap(s => [[V(5.75 * s, -1.98, 4), 1.1, s > 0 ? 'engL' : 'engR'], ...[4.5, 8.5, 12.5, 16.8].map(x => [V(x * s, wingY(x), 4.6 - (x - 1.6) * 0.51 - 0.8), 0.45, s > 0 ? 'wingL' : 'wingR'])])];
const _q = new THREE.Quaternion(), _u = V(0, 0, 0), _f = V(0, 0, 0), _v = V(0, 0, 0), _r = V(0, 0, 0), _w = V(0, 0, 0), _t = V(0, 0, 0), _a = V(0, 0, 0);

/* ---------- the inside, for people: one set of walls shared by every plane (doors differ, so each plane has its own list) ---------- */
function cabinWorld() {
  const P = new Physics({ voidY: -999, gravity: 24 }), box = (p, s, material = 'plastic') => { const m = new THREE.Object3D(); m.position.set(...p); m.updateMatrixWorld(); return P.add(m, { shape: 'box', size: s, material, collide: true }); }, F = FLOOR, H = 2.4, cy = F + H / 2;
  for (let z = -10; z < 15; z += 4) box([0, F - 0.2, z], [5.6, 0.4, 4], 'grass0'); for (let z = -10; z < 15; z += 4) box([0, F + 2.45, z], [5.6, 0.4, 4]);
  // outer walls, with gaps for the doors on the left
  const wall = (x, za, zb) => { for (let z = za; z < zb - 0.01; z += 6) { const l = Math.min(6, zb - z); box([x, cy, z + l / 2], [0.3, H, l]); } }; wall(-2.0, -12.2, 13.6); const [a, b] = DOORS; wall(2.0, a.z + 0.56, 13.6); wall(2.0, b.z + 0.56, a.z - 0.56); wall(2.0, -12.2, b.z - 0.56);
  for (const d of DOORS) for (const s of [1, -1]) box([2.4, cy, d.z + s * 0.75], [0.6, H, 0.3]);
  const doors = DOORS.map(d => box([2.0, cy, d.z], [0.3, H, 1.12]));
  // seats (you can't climb over them), low walls, cupboards, galley, cockpit
  for (const s of [1, -1]) { box([s * 1.17, F + 0.6, 7.75], [1.36, 1.2, 3.0]); box([s * 1.17, F + 0.6, -0.65], [1.4, 1.2, 13.6]); box([s * 1.2, cy, 12.6], [1.5, H, 0.12]); }
  box([1.2, cy, 10.27], [1.5, H, 1.55]); box([1.2, cy, -8.3], [1.5, H, 1.1]); box([0.95, F + 0.5, -9.0], [0.5, 1, 0.35]);
  box([0, cy, -11.75], [3.8, H, 0.75]); box([-1.45, cy, -10.1], [0.95, H, 1.95]); box([0, cy, 13.75], [3.8, H, 0.8]); box([-0.52, cy, 13.0], [0.1, H, 0.8]);
  for (const [f, k] of LAVS) { box([-1.2, cy, k], [1.5, H, 0.05]); box([-1.2, cy, f], [1.5, H, 0.05]); box([-0.45, cy, f - 0.11], [0.05, H, 0.22]); box([-0.45, cy, k + 0.11], [0.05, H, 0.22]); box([-1.65, cy, k + 0.35], [0.5, H, 0.6]); box([-1.7, cy, f - 0.2], [0.7, H, 0.35]); }
  const lavs = LAVS.map(([f, k]) => box([-0.45, cy, (f + k) / 2], [0.05, H, f - k - 0.44]));
  return { P, doors, lavs };
}

export class Plane {
  constructor(cm, def) {
    this.kind = 'plane'; this.cm = cm; this.id = def.id; this.name = def.name || 'Sync Air'; this.seatDefs = PLANE_SEATS; this.seats = PLANE_SEATS.map(() => null);
    this.home = { pos: V(...def.pos), yaw: (def.yaw || 0) * Math.PI / 180 }; this.home.pos.y += GEAR; this.pos = this.home.pos.clone(); this.q = new THREE.Quaternion().setFromAxisAngle(UP, this.home.yaw); this.vel = V(0, 0, 0); this.w = V(0, 0, 0);
    this.camDist = 46; this.camHead = 3; this.size = 20; this.model = buildPlane(); this.root = this.model.root; this.by = this.model.by; cm.world.scene.add(this.root); this.cabinW = cabinWorld(); this.phys = this.cabinW.P; this.lp = V(0, FLOOR, 0);
    this.x = { tr: {}, bl: {}, lv: {}, ov: {}, ml: {} }; this.reset();
    const box = (p, s, r = [0, 0, 0], sh = 'box') => cm.addCollider(this, p, s, r, sh, i++); let i = 0;
    this.cols = [box([0, 0, 9.5], [3.7, 3.9, 9]), box([0, 0, 1.5], [3.8, 3.9, 7]), box([0, 0, -5.5], [3.8, 3.9, 7]), box([0, 0.2, -11.5], [3.2, 3.4, 5]), box([0, 1, -16.5], [1.4, 1.6, 5])];
    for (const s of [1, -1]) this.cols.push(box([s * 5.75, -1.95, 3.6], [2.1, 2.1, 3.4]), box([s * 6, -0.8, 0.4], [9, 0.45, 4.2], [0, s * 0.42, s * 0.087]), box([s * 13.2, -0.15, -3], [7.4, 0.3, 2.2], [0, s * 0.42, s * 0.087]), box([s * 3.8, -3.2, -1.7], [1.1, 1.5, 1.2]));
    this.solid = this.cols.length; this.stairCol = box([2.65 + 2.2, FLOOR - (GEAR + FLOOR) / 2, DOORS[1].z], [1.0, GEAR + FLOOR, 4.4], [0, -Math.PI / 2, 0], 'wedge'); this.stepCol = box([2.35, FLOOR - 0.2, DOORS[1].z], [0.66, 0.4, 1.1]); this.cols.push(this.stairCol, this.stepCol);
    this.lights = [[0, 1.3, 10.5], [0, 1.3, 5], [0, 1.3, 0], [0, 1.3, -5], [0, 1.3, -10.3], [0, 1.2, 13.4]].map((p, k) => { const s = cm.world.lights.add(V(...p), '#eaf2ff', k > 4 ? 1.2 : 5, 8); s.local = V(...p); s.max = s.intensity; return s; });
    this.sync(); this.furnish(true);
  }
  reset() {
    this.thr = 0; this.n1 = [0, 0]; this.engine = 'OFF'; this.fuel = 1; this.parts = { hull: 1, engL: 1, engR: 1, wingL: 1, wingR: 1, tail: 1, gear: 1 }; this.flaps = 0; this.flapK = 0; this.gear = true; this.gearK = 1; this.spoil = 0; this.rev = 0; this.brake = true; this.braking = 0; this.door = [true, true]; this.doorK = [1, 1]; this.ap = null; this.push = false; this.lamp = undefined;
    this.settled = true; this.wreck = false; this.sink = 0; this.hitCool = 0; this.stick = { x: 0, y: 0, z: 0 }; this.agl = 0; this.vsi = 0; this.alpha = 0; this.stalled = false; this.flown = 0; this.load = 1; this.comp = [SAG, SAG, SAG]; this.onGround = true; this.awayT = 0; this.called = {}; this.steer = 0; this.gearUp = false; this.stopT = 1; this.spin = 0; this.air = false;
  }
  local(v, out = V(0, 0, 0)) { return out.copy(v).applyQuaternion(this.q).add(this.pos); }
  toLocal(v, out = V(0, 0, 0)) { return out.copy(v).sub(this.pos).applyQuaternion(_q.copy(this.q).invert()); }
  get yaw() { const f = _f.set(0, 0, 1).applyQuaternion(this.q); return Math.atan2(f.x, f.z); }
  get pitch() { return Math.asin(clamp(_f.set(0, 0, 1).applyQuaternion(this.q).y, -1, 1)); }                                  // up is +
  get bank() { const l = _f.set(1, 0, 0).applyQuaternion(this.q).y, u = _u.set(0, 1, 0).applyQuaternion(this.q).y; return Math.atan2(l, u); }          // right wing down is +
  get health() { return Math.min(...Object.values(this.parts)); }
  // really standing still on the ground (or floating), whatever the last message from its pilot said. Doors go by this
  get parked() { if (this.wreck || this.stopT < 0.4) return false; const T = this.cm.world.terrain; return this.sink > 0 || this.settled || !T || this.pos.y - GEAR - T.heightAt(this.pos.x, this.pos.z) < 2.5; }
  watch(dt) { const v = this.was ? this.was.distanceTo(this.pos) / Math.max(dt, 1e-3) : 0; (this.was ??= V(0, 0, 0)).copy(this.pos); this.stopT = v < 1.5 ? this.stopT + dt : 0; }
  halt() { this.push = false; this.vel.set(0, 0, 0); this.w.set(0, 0, 0); this.thr = 0; this.rev = 0; this.ap = null; this.brake = true; if (!this.sink) { this.settled = true; this.onGround = true; } }
  get airborne() { return !this.onGround && !this.settled && !this.sink; }
  get busy() { return this.seats.some(Boolean); }
  get speed() { return this.vel.length(); }
  get rpm() { return Math.max(...this.n1); }
  inside(l) { return l.x > -2.1 && l.x < 2.35 && l.z > -12.2 && l.z < 13.9 && l.y > FLOOR - 1 && l.y < FLOOR + 2.4; }

  /* ---------- flight ---------- */
  step(dt, inp) {
    const cm = this.cm, P = this.parts; this.hitCool = Math.max(0, this.hitCool - dt); if (this.wreck) return this.fall(dt);
    const k = 1 - Math.exp(-dt * 4), want = inp ? { x: inp.pitch, z: inp.roll, y: inp.yaw } : { x: 0, z: 0, y: 0 }; for (const a of ['x', 'y', 'z']) this.stick[a] += (want[a] - this.stick[a]) * k;
    if (inp) {
      if (inp.up && this.engine === 'OFF' && this.fuel > 0 && !this.push) { this.engine = 'START'; this.startT = 0; cm.say('Starting engines…', 3); }
      if (inp.up) { this.thr = Math.min(1, Math.max(0, this.thr) + dt * 0.42); this.rev = 0; } else if (inp.down) { if (this.thr > 0) this.thr = Math.max(0, this.thr - dt * 0.55); else if (this.onGround && this.speed > 8) this.rev = Math.min(1, this.rev + dt * 1.2); } if (!inp.down || this.speed < 6) this.rev = Math.max(0, this.rev - dt * 2);
      this.braking += ((inp.brake ? 1 : 0) - this.braking) * Math.min(1, dt * 4); if (this.thr > 0.12 && this.brake && this.engine === 'RUN') { this.brake = false; if (this.door.some(Boolean)) this.doors(false); }
    } else { this.push = false; this.braking = this.onGround ? 0.6 : 0; this.rev = 0; if (!this.ap) this.thr = Math.max(0, this.thr - dt * 0.12); if (this.onGround && this.speed < 0.5) { this.brake = true; this.engine = 'OFF'; } }
    this.engines(dt); const inAir = !this.onGround; if (this.speed > 4 && this.door.some(Boolean)) this.doors(false);
    this.flapK += clamp(this.flaps - this.flapK, -dt * 0.4, dt * 0.4); this.gearK = clamp(this.gearK + (this.gear ? dt : -dt) / 5, 0, 1); this.spoil += ((this.onGround && this.speed > 22 && this.thr < 0.05 && this.air ? 1 : inp?.down && this.thr <= 0 && inAir ? 0.6 : 0) - this.spoil) * Math.min(1, dt * 3); if (!this.onGround && this.agl > 12) this.air = true; if (this.onGround && this.speed < 8) this.air = false;
    if (this.settled && (this.brake || this.engine === 'OFF') && !this.push && this.thr * this.rpm < 0.3) { this.vsi = 0; this.load = 1; this.agl = 0; this.visual(dt); return; } this.settled = false;
    cm.mute(this, true);
    const W = cm.world, T = W.terrain, lvl = W.water?.level, h0 = T ? T.heightAt(this.pos.x, this.pos.z) : -1e9, low = this.pos.y - h0 < 45, gnd = p => { const w = this.local(p); return low ? cm.ground(w.x, w.y + 1.2, w.z) : T ? T.heightAt(w.x, w.z) : -1e9; };
    const g0 = low ? gnd(V(0, 1, 0)) : h0; this.agl = this.pos.y - GEAR - Math.max(g0, lvl ?? -1e9);
    const legs = P.gear > 0 && this.gearK > 0.95, pts = [...WHEELS.map((w, i) => ({ ...w, i, part: 'gear', on: legs })), ...SKIN.filter(([, p]) => !/wing|eng|tail/.test(p) || p === 'tailstrike' || P[p] > 0).map(([p, part]) => ({ p, part, on: true }))].filter(c => c.on).map(c => { const w = this.local(c.p); return { ...c, g: gnd(c.p), n: T ? T.normalAt(w.x, w.z) : UP, hit: 0 }; });
    if (this.ap) this.autopilot(dt, inp);
    const steps = clamp(Math.ceil(dt * 120), 1, 8), h = dt / steps, fl = Math.floor(this.flapK), ff = this.flapK - fl, A = FLAP[fl], B = FLAP[Math.min(3, fl + 1)], cl0 = lerp(A.cl, B.cl, ff), st = lerp(A.st, B.st, ff), cdF = lerp(A.cd, B.cd, ff), rho = 1.225 * Math.exp(-Math.max(0, this.pos.y) / 9000);
    let ground = 0, lift = 0; this.comp = this.comp.map(() => 0);
    for (let s = 0; s < steps; s++) {
      const qi = _q.copy(this.q).invert(), vb = _v.copy(this.vel).applyQuaternion(qi), spd = vb.length(), q = 0.5 * rho * spd * spd, a = spd > 3 ? Math.atan2(-vb.y, Math.max(1, vb.z)) : 0, b = spd > 3 ? Math.asin(clamp(vb.x / spd, -1, 1)) : 0; this.alpha = a;
      // lift: straight line up to the stall, then it collapses
      let cl = cl0 + 5.1 * a; const top = cl0 + 5.1 * st, over = a - st; this.stalled = over > 0 && spd > 20; if (over > 0) cl = Math.max(0.75, top - over * 7); else if (a < -0.2) cl = Math.max(cl, -0.6); cl *= 1 - this.spoil * 0.62;
      const wl = P.wingL > 0 ? 1 : 0.08, wr = P.wingR > 0 ? 1 : 0.08, ge = clamp(1 - this.agl / 17, 0, 1), L = q * WING * cl / MASS * (wl + wr) / 2 * (1 + 0.09 * ge), cd = 0.021 + cdF + this.gearK * 0.02 + this.spoil * 0.07 + 0.04 * cl * cl * (1 - 0.5 * ge) + (over > 0 ? over * 1.2 : 0) + b * b * 0.5 + (1 - P.hull) * 0.02, D = q * WING * cd / MASS; lift = L;
      const dir = spd > 0.5 ? _f.copy(vb).divideScalar(spd) : _f.set(0, 0, 1), th = THRUST * rho / 1.225 * (1 - Math.min(0.35, spd / 700)) / MASS, TL = th * this.n1[0] ** 2.1 * (P.engL > 0.1 ? 1 : 0), TR = th * this.n1[1] ** 2.1 * (P.engR > 0.1 ? 1 : 0), rv = 1 - this.rev * 1.45;
      const F = _a.set(0, 0, (TL + TR) * rv).addScaledVector(dir, -D); F.y += L * Math.cos(a); F.z += L * Math.sin(a); F.x -= q * WING * 0.75 * b / MASS; F.applyQuaternion(this.q); this.vel.addScaledVector(F, h); this.vel.y -= G * h;
      // turning: the stick asks for a rate, the air decides how much of it you get
      const auth = clamp(q / 2100, 0, 1.25) * (P.tail > 0 ? 1 : 0.08), bank = this.bank, pit = this.pitch, steep = Math.abs(pit) > 1.25;
      let roll = this.stick.z * 0.34 - (Math.abs(this.stick.z) < 0.05 && !this.ap ? clamp(bank, -0.6, 0.6) * 0.3 : 0), nose = this.stick.x * 0.12, yawR = spd > 25 && inAir && !steep ? clamp(-G * Math.tan(clamp(bank, -1.15, 1.15)) / spd, -0.35, 0.35) : 0; if (Math.abs(bank) > 1.15) roll -= (bank - Math.sign(bank) * 1.15) * 1.5;
      if (this.stalled) { nose += 0.1 + over * 0.8; roll += Math.sin(performance.now() / 700) * 0.22; } else if (inAir && spd < 48) nose += (48 - spd) * 0.006;
      yawR += this.stick.y * 0.07; const left = _t.crossVectors(UP, _r.set(0, 0, 1).applyQuaternion(this.q)); if (left.lengthSq() > 0.01) left.normalize(); else left.set(1, 0, 0).applyQuaternion(this.q);
      _w.set(0, 0, 0).addScaledVector(UP, yawR).addScaledVector(left, nose).addScaledVector(_r, roll).applyQuaternion(qi);
      const pg = inAir ? 2.6 : 4.6; this.w.x += (_w.x - this.w.x) * Math.min(1, auth * pg * h); this.w.z += (_w.z - this.w.z) * Math.min(1, auth * 2.8 * h * (inAir ? 1 : 0.5)); this.w.y += (_w.y - this.w.y) * Math.min(1, auth * (inAir ? 1.6 : 0.4) * h) + b * Math.min(spd, 90) * 0.012 * h * (P.tail > 0 ? 1 : 0.1) + (TR - TL) * 0.055 * h * rv;
      this.w.z += (wl - wr) * q * 0.00095 * h; if (P.tail <= 0) { this.w.x += (0.4 + q * 0.0001) * h; this.w.y += 0.3 * h; } this.w.multiplyScalar(Math.exp(-h * 0.12));
      // whatever touches the ground
      let on = 0;
      for (const c of pts) {
        _r.copy(c.p).applyQuaternion(this.q); const d = c.g - (this.pos.y + _r.y); if (d <= 0) continue; _w.copy(this.w).applyQuaternion(this.q); _t.crossVectors(_w, _r).add(this.vel);
        if (d < 3) c.hit = Math.max(c.hit, -_t.dot(c.n)); else c.hit = Math.max(c.hit, 30);
        if (c.part === 'gear') {
          on++; this.comp[c.i] = Math.min(d, 0.45); const N = Math.max(0, c.k * Math.min(d, 0.6) + (d > 0.32 ? (d - 0.32) * 120 : 0) - c.d * _t.y), st2 = c.steer ? this.steer : 0, fw = _f.set(Math.sin(st2), 0, Math.cos(st2)).applyQuaternion(this.q); fw.y = 0; fw.normalize();
          const vf = _t.x * fw.x + _t.z * fw.z, lx = fw.z, lz = -fw.x, vl = _t.x * lx + _t.z * lz, br = this.brake ? 0.6 : c.steer ? 0 : this.braking * 0.42, roll0 = 0.011 + br + (P.gear < 0.5 ? 0.12 : 0), ff2 = -Math.sign(vf) * Math.min(Math.abs(vf) * 14, roll0 * N), fl2 = -Math.sign(vl) * Math.min(Math.abs(vl) * 10, 0.72 * N);
          _a.set(fw.x * ff2 + lx * fl2, N, fw.z * ff2 + lz * fl2);
        } else { const N = Math.max(0, 70 * Math.min(d, 0.5) - 9 * _t.y), hs = Math.hypot(_t.x, _t.z), fr = hs > 0.05 ? Math.min(6, 0.42 * N / hs) : 0; _a.set(-_t.x * fr, N, -_t.z * fr); if (d > 0.5) this.pos.y += (d - 0.5) * 0.4; on++; c.scr = hs; }
        this.vel.addScaledVector(_a, h); _t.crossVectors(_r, _a).applyQuaternion(_q.copy(this.q).invert()); this.w.x += _t.x / I.x * h; this.w.y += _t.y / I.y * h; this.w.z += _t.z / I.z * h;
      }
      if (on) ground++; if (this.push) this.tow(h, inp);
      this.pos.addScaledVector(this.vel, h); _q.set(this.w.x * h / 2, this.w.y * h / 2, this.w.z * h / 2, 1).normalize(); this.q.multiply(_q).normalize();
    }
    this.load += (lift / G - this.load) * Math.min(1, dt * 5); this.onGround = ground > 0; this.legs = legs;
    if (this.gearUp && !this.onGround && this.agl > 18 && this.vsi > 1) { this.gearUp = false; if (this.gear) { this.gear = false; cm.audio?.burst?.(150, 0.8, 2.2, 0.4, 'lowpass'); cm.say('Landing gear up', 2); } }
    const sl = 1 / (1 + (this.speed / 9) ** 2), ask = inp ? clamp(inp.yaw - inp.roll, -1, 1) : 0; if (!this.push) this.steer += (ask * Math.max(0.04, 1.05 * sl) - this.steer) * Math.min(1, dt * 3);
    for (const c of pts) if (c.hit > 0 && !this.wreck) this.touch(c, dt);
    if (!this.wreck) this.walls(); cm.mute(this, false); this.vsi += (this.vel.y - this.vsi) * Math.min(1, dt * 4);
    if (!this.wreck) this.strain(dt); if (!this.wreck) this.water(dt, lvl);
    if (this.onGround && this.speed < 0.12 && this.w.length() < 0.02 && (this.brake || this.braking > 0.4 || this.engine === 'OFF' || this.thr < 0.02) && !this.push && !this.wreck) { if (this.braking > 0.4 || this.brake || this.engine === 'OFF' || !this.legs) { this.settled = true; this.brake = true; this.vel.set(0, 0, 0); this.w.set(0, 0, 0); if (this.flew) { this.flew = false; cm.landed?.(this); } } }
    if (this.agl > 25) this.flew = true; if (this.pos.y < W.physics.voidY) this.explode(false); this.visual(dt);
  }
  engines(dt) {
    const P = this.parts; if (this.engine === 'START') { this.startT = (this.startT || 0) + dt; if (this.n1[0] > 0.195 && this.n1[1] > 0.195 || this.startT > 9) { this.engine = 'RUN'; this.cm.say('Engines running. Press B to release the brakes or just add power.', 4); } } if (this.fuel <= 0 && this.engine === 'RUN') { this.engine = 'OFF'; this.cm.say('Out of fuel! You’re a glider now: keep your speed up and find somewhere flat.', 6); }
    const run = this.engine !== 'OFF', t = this.rev > 0.05 ? 0.2 + this.rev * 0.55 : 0.2 + this.thr * 0.8; ['engL', 'engR'].forEach((e, i) => { const want = P[e] <= 0.1 ? 0.06 * Math.min(1, this.speed / 60) : run ? t : Math.min(0.08, this.speed / 900), n = this.n1[i], up = this.engine === 'START' ? 0.035 + i * -0.006 : 0.07 + n * 0.32; this.n1[i] += clamp(want - n, -dt * 0.22, dt * up); });
    if (run) this.fuel = Math.max(0, this.fuel - dt * (0.25 + this.thr) / 1500);
  }
  // the pushback tug: S / W back and forward, A / D to turn
  tow(h, inp) { const f = _f.set(0, 0, 1).applyQuaternion(this.q), v = this.vel.dot(f), want = inp ? inp.pitch * 2.6 : 0; this.brake = false; this.vel.addScaledVector(f, clamp((want - v) * 2, -2.5, 2.5) * h); const turn = inp ? clamp(-inp.roll, -1, 1) * Math.min(1, Math.abs(v) / 1.5) * 0.13 : 0; this.steer = Math.abs(v) > 0.2 ? clamp(Math.atan(turn * 12.7 / v), -1.1, 1.1) : 0; this.w.y += (turn - this.w.y) * Math.min(1, 5 * h); }
  // T: holds height, heading and speed. Near a runway it can fly the whole landing.
  autopilot(dt, inp) {
    const A = this.ap, yaw = this.yaw, wrap = a => Math.atan2(Math.sin(a), Math.cos(a)); if (!this.airborne && A.mode !== 'LAND') { this.ap = null; return; }
    if (inp && A.mode === 'HOLD') { A.hdg = wrap(A.hdg - inp.roll * dt * 0.25); A.alt = Math.max(20, A.alt - inp.pitch * dt * 25); if (inp.up || inp.down) A.spd = clamp(A.spd + (inp.up ? 8 : -8) * dt, 62, 180); }
    let hdg = A.hdg, vs = clamp((A.alt - this.pos.y) * 0.12, -9, 11), spd = A.spd;
    if (A.mode === 'LAND') {
      const r = this.ils(A.rw); if (!r) { this.ap = null; return; }
      // too high or coming from the wrong side: fly out over the sea, turn round and line up first
      if (!A.leg && !this.onGround && r.along < 1500 && r.along > 250 && this.agl - r.want > 45 + r.along * 0.04) { A.leg = 'out'; this.flaps = 1; this.cm.say('Too high to land. Going round for another try…', 4); }
      if (A.leg === 'out') { const f = [Math.sin(r.yaw), Math.cos(r.yaw)], tx = r.rw.x - f[0] * (r.rw.len / 2 - 320), tz = r.rw.z - f[1] * (r.rw.len / 2 - 320), px = tx - f[0] * 5600, pz = tz - f[1] * 5600 + 1100, dx = px - this.pos.x, dz = pz - this.pos.z; hdg = Math.atan2(dx, dz); vs = clamp((330 - this.pos.y) * 0.15, -10, 12); spd = 95; if (Math.hypot(dx, dz) < 900 || r.along > 6200 && Math.abs(r.off) < 2500) A.leg = null; }
      else { const high = this.agl > 14; spd = r.along > 5500 ? 95 : this.flapK > 2.5 ? 69 : 76; hdg = wrap(r.yaw + clamp(r.off * 0.0024, -0.75, 0.75)); vs = clamp((r.want - (this.pos.y - GEAR)) * 0.22 - (r.along > 0 && r.want < 700 ? this.speed * 0.0524 : 0), -8, 6); if (!high) vs = -0.7 - this.agl * 0.11;
      if (this.onGround) { this.thr = 0; this.rev = this.speed > 30 ? 1 : 0; this.braking = 0.8; this.stick.x = 0.3; this.stick.z = clamp(-this.bank * 3, -1, 1); this.steer = clamp(wrap(hdg - yaw) * 2, -0.2, 0.2); this.w.y += clamp(wrap(hdg - yaw) * 0.8 - this.w.y, -1, 1) * dt; if (this.speed < 12) { this.ap = null; this.cm.say('Landed. You have control: taxi to a gate with W/A/D.', 5); } return; }
      if (r.along < 4500 && this.flaps < 2) this.flaps = 2; if (r.along < 3000) { this.flaps = 3; this.gear = true; } }
    }
    const d = wrap(hdg - yaw), bank = clamp(-d * 2.2, -0.5, 0.5); this.stick.z = clamp((bank - this.bank) * 2.6 - this.w.z * 1.5, -1, 1);
    const gam = clamp(Math.asin(clamp(vs / Math.max(40, this.speed), -0.3, 0.3)), -0.2, 0.24), now = Math.asin(clamp(this.vel.y / Math.max(40, this.speed), -1, 1)); this.stick.x = clamp(-(gam - now) * 5 + (this.alpha > 0.17 ? 0.5 : 0), -1, 1);
    this.thr = this.agl < 9 && A.mode === 'LAND' ? Math.max(0, this.thr - dt * 0.5) : clamp(this.thr + ((spd - this.speed) * 0.06 - (this.acc || 0) * 0.25) * dt, 0, 1); this.acc = lerp(this.acc || 0, (this.speed - (this.lastV ?? this.speed)) / Math.max(dt, 1e-3), 0.1); this.lastV = this.speed;
  }
  // where am I compared with the landing path of a runway? along = metres before the touchdown point, off = metres to the left of the centreline
  ils(rw) { const yaw = this.yaw; let best = null; for (const r of rw ? [rw] : this.cm.runways || []) for (const s of rw ? [0] : [0, Math.PI]) { const y = r.yaw + s, f = [Math.sin(y), Math.cos(y)], tx = r.x - f[0] * (r.len / 2 - 320), tz = r.z - f[1] * (r.len / 2 - 320), dx = tx - this.pos.x, dz = tz - this.pos.z, along = dx * f[0] + dz * f[1], off = dx * f[1] - dz * f[0], e = Math.abs(Math.atan2(Math.sin(y - yaw), Math.cos(y - yaw))); if (rw || (along > -200 && along < 9000 && Math.abs(off) < 250 + along * 0.6 && e < 1.2)) { const o = { along, off, yaw: y, want: r.y + Math.max(0, along) * 0.0524, rw: { ...r, yaw: y }, name: r.name }; if (!best || along < best.along) best = o; } } return best; }
  // the runway to autoland on from here: straight ahead if that works, otherwise the nearest one, in the direction that needs the least turning
  landing() { const il = this.ils(); if (il && il.along > 900 && this.agl - il.want < il.along * 0.05 + 40) return { rw: il.rw, leg: null, name: il.name }; const r = [...(this.cm.runways || [])].sort((a, b) => Math.hypot(a.x - this.pos.x, a.z - this.pos.z) - Math.hypot(b.x - this.pos.x, b.z - this.pos.z))[0]; if (!r) return null; const e = y => Math.abs(Math.atan2(Math.sin(y - this.yaw), Math.cos(y - this.yaw))), y = e(r.yaw) < e(r.yaw + Math.PI) ? r.yaw : r.yaw + Math.PI; return { rw: { ...r, yaw: y }, leg: 'out', name: r.name }; }
  strain(dt) {                                                        // too fast, too hard, on fire
    const P = this.parts, cm = this.cm, v = this.speed; if (v > 205 || this.load > 4.2 || this.load < -2) { this.strainT = (this.strainT || 0) + dt; cm.shake(this, 0.5); if (this.strainT > 2.5) { this.strainT = 0; this.breakOff(Math.random() < 0.5 ? 'wingL' : 'wingR'); } } else this.strainT = Math.max(0, (this.strainT || 0) - dt);
    if (this.flapK > 0.5 && v > 130) { this.flaps = 0; cm.say('Too fast for flaps: pulled them in.', 3); } if (this.stalled || (this.alpha > lerp(FLAP[0].st, 0.225, this.flapK / 3) - 0.03 && this.airborne)) cm.shake(this, 0.35);
    for (const e of ['engL', 'engR']) if (P[e] > 0 && P[e] < 0.35 && !this.sink) { P[e] = Math.max(0.01, P[e] - dt * 0.01); if (P[e] < 0.05) P.hull = Math.max(0, P.hull - dt * 0.004); } if (P.hull <= 0) this.explode();
  }

  /* ---------- damage ---------- */
  touch(c, dt) {
    const v = c.hit, cm = this.cm, P = this.parts;
    if (c.part === 'gear') {
      if (v > 0.3 && this.flewTouch !== true && this.air) { this.flewTouch = true; this.lastTouch = v; cm.audio?.burst?.(900, 1.2, 0.35, 0.5); cm.audio?.burst?.(90, 0.7, 0.3, 0.5, 'lowpass'); const w = this.local(c.p); for (let i = 0; i < 5; i++) cm.fx.puff(w.clone(), V((Math.random() - 0.5) * 3, 1.5, (Math.random() - 0.5) * 3), { life: 1.4, from: 0.6, to: 4, color: 0xc9cdd2, alpha: 0.45, drag: 1.2 }); } else if (v > 0.3) this.lastTouch = Math.max(this.lastTouch || 0, v);
      if (v < 3.4 || this.hitCool > 0) return; this.hitCool = 0.4; cm.shake(this, v / 6); cm.audio?.play(v > 5 ? 'crash' : 'land'); P.gear = Math.max(0, P.gear - (v - 3.2) * 0.28); P.hull -= Math.max(0, v - 4.5) * 0.09; if (v > 12) return this.explode(); if (P.gear <= 0) { this.gearK = 0.5; cm.say('The landing gear collapsed!', 4); this.sparks(this.local(c.p), 20); } else cm.say('Very hard landing! The gear is damaged.', 3);
    } else {
      const wing = c.part === 'wingL' || c.part === 'wingR', eng = c.part === 'engL' || c.part === 'engR'; if (v > (wing ? 22 : 13)) return this.explode();
      if (c.scr > 6) { const w = this.local(c.p); if (Math.random() < dt * 60) this.sparks(w, 2); cm.shake(this, 0.25); if ((this.scrT = (this.scrT || 0) - dt) <= 0) { this.scrT = 0.12; cm.audio?.burst?.(500 + Math.random() * 1600, 1.5, 0.2, 0.35); } const lose = dt * Math.min(1, c.scr / 60) * 0.1; if (eng) P[c.part] = Math.max(0.02, P[c.part] - lose * 4); else P.hull = Math.max(0.02, P.hull - lose * 0.5); }
      if (v > 1.2 && this.hitCool <= 0) { this.hitCool = 0.25; cm.shake(this, v / 5); cm.audio?.play(v > 4 ? 'crash' : 'hit'); if (c.part === 'tailstrike') { P.hull -= v * 0.02; cm.say('Tail strike! Less nose up next time.', 3); } else if (wing && (v > 5 || c.scr > 45)) this.breakOff(c.part); else if (eng) { P[c.part] = Math.max(0.02, P[c.part] - v * 0.12); cm.say('An engine hit the ground!', 3); } else if (c.part === 'tail' && v > 5) this.breakOff('tail'); else P.hull -= Math.max(0, v - 1.5) * 0.07; }
    }
    if (P.hull <= 0) this.explode();
  }
  sparks(p, n) { for (let i = 0; i < n; i++) this.cm.fx.puff(p.clone().add(V((Math.random() - 0.5), 0.2, Math.random() - 0.5)), this.vel.clone().multiplyScalar(0.6).add(V((Math.random() - 0.5) * 8, 2 + Math.random() * 7, (Math.random() - 0.5) * 8)), { life: 0.35 + Math.random() * 0.5, from: 0.35, to: 0.08, color: 0xffc56a, alpha: 1, add: true, drag: 0.5, rise: -9 }); }
  walls() {
    const W = this.cm.world; for (const [p, r, part] of BALLS) {
      if (this.parts[part] <= 0) continue; const c = this.local(p), hit = (n, push) => { const vn = this.vel.dot(n) + _t.crossVectors(_w.copy(this.w).applyQuaternion(this.q), _r.copy(p).applyQuaternion(this.q)).dot(n); this.pos.addScaledVector(n, push); c.addScaledVector(n, push); if (vn >= 0) return; const v = -vn, light = /wing|tail/.test(part), arm = Math.abs(p.x) > 3 ? 0.35 : 1; this.vel.addScaledVector(n, v * 1.1 * arm); const t = _t.crossVectors(_r, n).multiplyScalar(v).applyQuaternion(_q.copy(this.q).invert()); this.w.x += clamp(t.x / I.x * 0.2, -0.3, 0.3); this.w.y += clamp(t.y / I.y * 0.5, -0.5, 0.5); this.w.z += clamp(t.z / I.z * 0.2, -0.3, 0.3); if (v < 0.8 || this.hitCool > 0) return; this.hitCool = 0.2; this.cm.shake(this, v / 5); this.cm.audio?.play(v > 4 ? 'crash' : 'hit'); this.sparks(c, 6); if (light && v > 7) { this.breakOff(part); if (v > 35) this.explode(); } else if (!light && v > 14) this.explode(); else { if (/eng/.test(part)) this.parts[part] = Math.max(0.02, this.parts[part] - v * 0.08); this.parts.hull = Math.max(0, this.parts.hull - v * (light ? 0.012 : 0.04)); this.cm.say(light ? 'The wing hit something!' : 'You hit something!', 2.5); if (this.parts.hull <= 0) this.explode(); } };
      for (const col of W.physics.nearby(c, r + 1)) { if (col.part.craft === this.id || col.part.collide === false || col.part.soft) continue; const push = W.physics.pushSphere(col, c.clone(), r); if (!push) continue; const l = push.length(); if (l < 1e-4 || push.y / l > 0.7) continue; hit(push.divideScalar(l), Math.min(l, 1)); if (this.wreck) return; }
      for (const [x, z, pr] of W.physics.poles) { const dx = c.x - x, dz = c.z - z; if (Math.abs(dx) > 4 || Math.abs(dz) > 4) continue; const d = Math.hypot(dx, dz), m = pr + r; if (d >= m || d < 1e-3 || c.y - (W.terrain?.heightAt(x, z) ?? 0) > (pr > 0.7 ? 2.5 : 8)) continue; hit(V(dx / d, 0, dz / d), m - d); if (this.wreck) return; }
    }
  }
  // a wing, engine or the tail comes off and tumbles away
  breakOff(part, quiet = false) {
    if (this.parts[part] <= 0) return; this.parts[part] = 0; const g = this.by[part], side = part.slice(-1); if (/wing/.test(part)) this.parts['eng' + side] = 0; const list = /wing/.test(part) ? [g, this.by['eng' + side]] : [g];
    for (const o of list) { if (!o?.visible) continue; o.updateWorldMatrix(true, true); const c = o.clone(true); o.matrixWorld.decompose(c.position, c.quaternion, c.scale); const box = new THREE.Box3().setFromObject(o), mid = box.getCenter(V(0, 0, 0)), piv = new THREE.Group(); piv.position.copy(mid); c.position.sub(mid); piv.add(c); this.cm.world.scene.add(piv); o.visible = false; (this.bits ??= []).push({ m: piv, v: this.vel.clone().multiplyScalar(0.85).add(V((Math.random() - 0.5) * 12, 4 + Math.random() * 6, (Math.random() - 0.5) * 12)), w: V(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 3 - 1.5), r: Math.min(2, (box.max.y - box.min.y) / 2), fire: 6 + Math.random() * 6 }); this.cm.fx.explode(mid, 0.5, []); }
    if (quiet) return; this.cm.audio?.play('crash'); this.cm.shake(this, 1.5); this.cm.say(/wing/.test(part) ? 'A WING BROKE OFF!' : part === 'tail' ? 'THE TAIL BROKE OFF!' : 'AN ENGINE BROKE OFF!', 4);
  }
  flyBits(dt) { if (!this.bits?.length) return; for (const b of this.bits) { if (b.fire > 0) { b.fire -= dt; if (Math.random() < dt * 14) this.cm.fx.fire(b.m.position.clone().add(V(Math.random() * 4 - 2, 1, Math.random() * 4 - 2)), 2.6); } if (b.still) continue; b.v.y -= G * dt; b.m.position.addScaledVector(b.v, dt); b.m.rotation.x += b.w.x * dt; b.m.rotation.y += b.w.y * dt; b.m.rotation.z += b.w.z * dt; const g = this.cm.world.terrain?.heightAt(b.m.position.x, b.m.position.z) ?? -1e9; if (b.m.position.y < g + b.r * 0.6) { b.m.position.y = g + b.r * 0.6; b.v.y = Math.abs(b.v.y) * 0.2; b.v.x *= Math.exp(-dt * 2.5); b.v.z *= Math.exp(-dt * 2.5); b.w.multiplyScalar(Math.exp(-dt * 4)); if (b.v.length() < 1.5) b.still = true; } } }
  water(dt, lvl) {
    if (lvl == null) return; const d = lvl - (this.pos.y - 2.1); if (d <= 0 || (this.cm.world.terrain?.heightAt(this.pos.x, this.pos.z) ?? -99) > lvl) return;
    if (!this.sink) { const ok = -this.vel.y < 4.5 && Math.abs(this.bank) < 0.2 && this.pitch > -0.06 && this.pitch < 0.3 && this.speed < 95; for (let i = -2; i < 3; i++) { const p = this.local(V(0, 0, i * 6)); this.cm.world.splashes?.splash(p.x, lvl, p.z, 14); } this.cm.audio?.play('splash'); this.cm.audio?.burst?.(400, 0.6, 1.4, 1); if (!ok) return this.explode(); this.cm.shake(this, 1.5); this.cm.say('You ditched in the sea! It floats for a minute: press O to open the doors and swim.', 7); this.engine = 'OFF'; this.parts.engL = this.parts.engR = 0.04; this.parts.hull = Math.min(this.parts.hull, 0.6); this.thr = 0; this.ap = null; }
    this.sink += dt; const deep = Math.min(1.6, d / 1.3), keep = this.sink < 45 ? 1 : 0.72; this.vel.y += G * deep * keep * dt; this.vel.multiplyScalar(Math.exp(-dt * (0.35 + Math.min(1, this.speed / 40) * 0.9))); this.vel.y *= Math.exp(-dt * 1.6); this.w.multiplyScalar(Math.exp(-dt * 2)); this.w.x += (Math.sin(this.sink * 0.7) * 0.012 - Math.sin(-this.pitch) * 0.6) * dt; this.w.z += (Math.sin(this.sink * 0.9) * 0.02 - this.bank * 0.8) * dt; if (this.speed > 5 && Math.random() < dt * 20) { const p = this.local(V((Math.random() - 0.5) * 8, 0, Math.random() * 16 - 4)); this.cm.world.splashes?.spray(p.x, lvl, p.z, 14, 0.6, 1.8); }
    if (this.sink > 75) { this.wreck = true; this.wreckT = 6; this.cm.crashed(this); }
  }
  explode(boom = true) { if (this.wreck) return; this.wreck = true; this.wreckT = 30; this.engine = 'OFF'; this.thr = 0; this.ap = null; this.push = false; this.settled = false; if (boom) this.boom(); for (const k in this.parts) this.parts[k] = 0; this.cm.crashed(this); }
  boom() {
    const A = this.cm.audio, sea = this.sink || (this.cm.world.water && this.pos.y < this.cm.world.water.level + 4 && (this.cm.world.terrain?.heightAt(this.pos.x, this.pos.z) ?? 0) < this.cm.world.water.level); for (const [p, s] of [[V(0, 1, 3), 6], [V(6, 0, 1), 4.5], [V(-6, 0, 1), 4.5], [V(0, 1.5, -10), 4.5]]) this.cm.fx.explode(this.local(p), s, [this.model.M.white, this.model.M.navy, this.model.M.wing]);
    if (sea) for (let i = 0; i < 8; i++) this.cm.world.splashes?.splash(this.pos.x + Math.random() * 24 - 12, this.cm.world.water.level, this.pos.z + Math.random() * 24 - 12, 16); A?.play('crash'); for (const t of [0, 350, 900]) setTimeout(() => { A?.burst?.(48, 0.6, 2.6, 1.6, 'lowpass'); A?.burst?.(700, 0.5, 0.7, 0.8); }, t);
    for (const p of ['wingL', 'wingR', 'tail']) { if (this.parts[p] <= 0) this.parts[p] = 0.01; this.breakOff(p, true); } this.burnt(true); this.burnT = sea ? 3 : 26;
  }
  burnt(on) { const B = this.cm.burntMat ??= new THREE.MeshStandardMaterial({ color: '#17140f', roughness: 1, side: THREE.DoubleSide }), S = this.cm.burntSkin ??= Object.assign(this.model.M.skin.clone(), { color: new THREE.Color('#2a2723'), roughness: 1, clearcoat: 0, side: THREE.DoubleSide }); this.root.traverse(o => { if (!o.isMesh || /^scr/.test(o.name)) return; if (on) { o.userData.mat ??= o.material; o.material = o.material === this.model.M.skin ? S : B; } else if (o.userData.mat) { o.material = o.userData.mat; delete o.userData.mat; } }); }
  fall(dt) {
    const T = this.cm.world.terrain, g = T ? T.heightAt(this.pos.x, this.pos.z) : 0, lvl = this.cm.world.water?.level, wet = lvl != null && this.pos.y < lvl; this.vel.y -= G * dt * (wet ? 0.2 : 1); if (wet) this.vel.multiplyScalar(Math.exp(-dt * 1.5)); this.pos.addScaledVector(this.vel, dt); if (this.pos.y < g + 1.9) { this.pos.y = g + 1.9; this.vel.y = Math.max(0, this.vel.y); this.vel.multiplyScalar(Math.exp(-dt * 1.1)); const n = T ? T.normalAt(this.pos.x, this.pos.z) : UP, u = _u.set(0, 1, 0).applyQuaternion(this.q); if (u.dot(n) > -0.2) this.q.premultiply(_q.setFromUnitVectors(u, n).slerp(new THREE.Quaternion(), 1 - Math.min(1, dt * 1.6))).normalize(); if (this.speed > 4 && Math.random() < dt * 40) this.sparks(this.local(V(0, -2, Math.random() * 16 - 8)), 2); }
    this.visual(dt); if ((this.wreckT -= dt) <= 0) this.respawn();
  }
  respawn() { this.reset(); const h = this.cm.airport?.homeFor(this) || this.home; this.pos.copy(h.pos); this.q.setFromAxisAngle(UP, h.yaw); this.vel.set(0, 0, 0); this.w.set(0, 0, 0); this.repair(); this.x = { tr: {}, bl: {}, lv: {}, ov: {}, ml: {} }; this.furnish(); this.sync(); this.rv = (this.rv || 0) + 1; this.cm.net?.clearX(this); this.cm.net?.send(this, true); }
  repair() { for (const k in this.parts) this.parts[k] = 1; this.burnt(false); this.burnT = 0; for (const p of ['wingL', 'wingR', 'tail', 'engL', 'engR']) this.by[p].visible = true; for (const b of this.bits || []) b.m.removeFromParent(); this.bits = []; }

  /* ---------- doors, switches ---------- */
  doors(open, k = null) { if (open && k !== 1 && !this.sink) this.cm.airport?.dock(this); [0, 1].forEach(i => { if (k != null && k !== i) return; if (open && i === 0 && !this.sink && !this.cm.airport?.docked(this)) return; if (this.door[i] !== open) { this.door[i] = open; this.cm.audio?.play?.(open ? 'doorOpen' : 'door'); } }); }
  // trays, blinds, bathroom doors: shown from this.x (shared between players)
  furnish() {
    const B = this.by, tr = B.trays, bl = B.blinds; if (!tr) return; PLANE_SEATS.filter(s => s.pax).forEach((s, i) => tr.setMatrixAt(i, trayMatrix(s, !!this.x.tr['t' + PLANE_SEATS.indexOf(s)]))); tr.instanceMatrix.needsUpdate = true; let i = 0; for (const z of WINS) for (const s of [1, -1]) { bl.setMatrixAt(i, blindMatrix(z, s, !!this.x.bl['b' + i])); i++; } bl.instanceMatrix.needsUpdate = true;
    this.cm.cabin?.meals(this);
  }
  sync() { this.root.position.copy(this.pos); this.root.quaternion.copy(this.q); this.root.updateMatrixWorld(true); this.cols.forEach(c => this.cm.world.physics.refresh(c)); for (const l of this.lights || []) { this.local(l.local, l.pos); } this.synced = this.pos.clone(); }
  visual(dt) {
    const B = this.by, P = this.parts, t = performance.now() / 1000, W = this.cm.world, moved = !this.synced || this.synced.distanceToSquared(this.pos) > 1e-8 || !this.settled; if (moved) this.sync(); const dist = W.camera.position.distanceTo(this.pos), near = dist < 60, night = W.env?.night ?? 0; this.flyBits(dt);
    B.cabin.visible = dist < 42; const rot = (n, a) => { const g = B[n]; if (g?.userData.axis) g.quaternion.setFromAxisAngle(_u.fromArray(g.userData.axis), a); };
    if (dist < 900) {
      const f = this.flapK / 3, sx = this.stick.x, sz = this.stick.z; for (const s of ['L', 'R']) { const m = s === 'L' ? 1 : -1; rot('flapA' + s, f * 0.62 * m); rot('flapB' + s, f * 0.62 * m); rot('ail' + s, (sz * 0.35 * m + f * 0.12) * m); rot('spoil' + s, -(this.spoil * 0.85 + Math.max(0, -sz * m) * 0.3) * m); rot('elev' + s, (sx * 0.38) * m); this.spin += 0; const fan = B['fan' + s], n = this.n1[s === 'L' ? 0 : 1]; fan.rotation.z += n * dt * 46; B['blur' + s].material.opacity = clamp((n - 0.16) * 3, 0, 0.8); B['blur' + s].visible = n > 0.16; } rot('rudder', -this.stick.y * 0.4);
      const g = this.gearK, bad = P.gear <= 0; B.gearN.rotation.x = (1 - g) * -1.75 * 1; B.gearL.rotation.z = (1 - g) * -1.5 - (bad ? 0.5 : 0); B.gearR.rotation.z = (1 - g) * 1.5 + (bad ? 0.5 : 0); B.gearNS.rotation.y = this.steer; B.gearN.visible = B.gearL.visible = B.gearR.visible = g > 0.02; ['gearNS', 'gearLS', 'gearRS'].forEach((n, i) => { const c = this.settled ? SAG : this.comp[i]; B[n].position.y += (c - SAG - B[n].position.y) * Math.min(1, dt * 14); });
    }
    DOORS.forEach((d, i) => { const k = this.doorK[i] += clamp((this.door[i] ? 1 : 0) - this.doorK[i], -dt * 0.7, dt * 0.7), g = B['door' + i], o = clamp(k * 3, 0, 1), sl = clamp((k - 0.25) / 0.75, 0, 1); g.position.set(o * 0.26, 0, sl * sl * (3 - 2 * sl) * 1.18); this.cabinW.doors[i].part.collide = k < 0.7; }); const st = this.doorK[1] > 0.55 && !this.airborne && !this.sink && P.gear > 0; if (st !== this.stairsOn) { this.stairsOn = st; B.stairs.visible = st; } this.stairCol.part.collide = this.stepCol.part.collide = st && !this.muted;
    if (near) LAVS.forEach((_, i) => { const op = !!this.x.lv['l' + i], g = B['lav' + i]; g.rotation.y += ((op ? 1.35 : 0) - g.rotation.y) * Math.min(1, dt * 7); this.cabinW.lavs[i].part.collide = !op; const occ = !op && this.cm.inLav?.(this, i); B['lavS' + i].material.emissive.set(occ ? '#ff3b30' : '#2fd06b'); });
    const live = this.engine !== 'OFF' || this.busy, on = (n, v) => { if (B[n]) B[n].material.emissiveIntensity = v; }; on('navL', live ? 14 : 0.3); on('navR', live ? 14 : 0.3); on('navT', live ? 10 : 0.3); const str = this.engine !== 'OFF' && (t % 1.2 < 0.05 || (t % 1.2 > 0.14 && t % 1.2 < 0.19)), bea = this.engine !== 'OFF' && t % 1 < 0.1; on('strL', str ? 90 : 0); on('strR', str ? 90 : 0); on('beaT', bea ? 50 : 0.2); on('beaB', bea ? 50 : 0.2);
    const L = !this.wreck && this.engine !== 'OFF' && (this.lamp ?? (night > 0.3 || (this.agl < 400 && this.flapK > 0.5))); on('lanL', L ? 40 : 0.2); on('lanR', L ? 40 : 0.2); if (L && dist < 500) this.cm.beamQ.push([dist, this]); for (const l of this.lights) l.intensity = this.wreck || dist > 40 ? 0 : l.max;
    if (B.thrL && near) { B.thrL.rotation.x = B.thrR.rotation.x = -0.5 + (this.thr - this.rev * 0.4) * 1.0; B.flapLv.rotation.x = -0.4 + this.flapK * 0.27; B.gearLv.rotation.x = this.gear ? 0.4 : -0.4; }
    // smoke, fire, wingtip trails, tyres
    if (this.burnT > 0) { this.burnT -= dt; if (dist < 1500) { const n = (r) => { const x = dt * r; return Math.floor(x) + (Math.random() < x % 1 ? 1 : 0); };
      for (let i = n(60); i > 0; i--) { const q = this.local(V((Math.random() - 0.5) * 3.4, Math.random() * 1.5, Math.random() * 24 - 12)), z = 4 + Math.random() * 5; this.cm.fx.puff(q, V(Math.random() * 2, 4 + Math.random() * 4, Math.random() * 2 - 1), { life: 0.9, from: z * 0.6, to: z * 1.2, color: Math.random() < 0.55 ? 0xff6a14 : 0xffb83a, alpha: 0.95, add: true }); }
      for (let i = n(14); i > 0; i--) this.cm.fx.puff(this.local(V(0, 3, Math.random() * 18 - 9)), V(3 + Math.random() * 2, 8, Math.random() * 2 - 1), { life: 8, from: 5, to: 30, color: 0x14110e, alpha: 0.8, drag: 0.15 }); } }
    if (!this.wreck) for (const [e, x] of [['engL', 5.75], ['engR', -5.75]]) if (P[e] > 0 && P[e] < 0.5 && !this.sink && Math.random() < dt * 26) { const p = this.local(V(x, -1.9, 1.2)); if (P[e] < 0.35) this.cm.fx.fire(p, 1); this.cm.fx.puff(p, this.vel.clone().multiplyScalar(0.4), { life: 2.6, from: 0.8, to: 7, color: P[e] < 0.35 ? 0x1b1917 : 0x777777, alpha: 0.55 }); }
    if (this.airborne && this.load > 1.5 && dist < 800 && Math.random() < dt * 50) for (const x of [17.2, -17.2]) this.cm.fx.puff(this.local(V(x, 0.4, -4.5)), V(0, 0, 0), { life: 0.9, from: 0.25, to: 0.9, color: 0xffffff, alpha: 0.35 });
    if (this.model.screens.length && dist < 22 && (this.scrT2 = (this.scrT2 || 0) - dt) <= 0) { this.scrT2 = 0.1; const s = this.instruments(); this.model.screens.forEach((d, i) => { d.g.fillStyle = '#05080c'; d.g.fillRect(0, 0, 384, 372); if (!this.wreck) (i === 0 || i === 4 ? pfd : i === 2 ? jetSystems : jetSystems)(d.g, 0, 0, 384, 372, s); d.t.needsUpdate = true; }); }
  }
  instruments() {
    const P = this.parts, warn = [], a = this.agl, air = this.airborne, il = air ? this.ils() : null; this.il = il; if (this.stalled || (air && this.alpha > 0.19)) warn.push('STALL'); if (P.engL < 0.35 || P.engR < 0.35) warn.push('ENGINE FIRE'); if (air && this.vsi < -(6 + a * 0.06) && a < 250) warn.push(a < 90 ? 'PULL UP' : 'SINK RATE'); if (air && a < 130 && this.gearK < 0.9 && this.vsi < 1 && this.speed < 105) warn.push('GEAR UP'); if (Math.abs(this.bank) > 0.75 && air) warn.push('BANK ANGLE'); if (this.speed > 195) warn.push('OVERSPEED'); if (this.fuel < 0.1) warn.push('LOW FUEL'); if (P.gear <= 0 || (P.gear < 0.5)) warn.push('GEAR DAMAGE'); if (this.sink) warn.splice(0, 9, 'EVACUATE');
    return { pitch: this.pitch, roll: this.bank, speed: this.speed * 3.6, alt: this.pos.y - GEAR - (this.cm.world.water?.level ?? 0), agl: Math.max(0, a), vs: this.vsi, hdg: ((-this.yaw * 57.3 + 180) % 360 + 360) % 360, warn, vmax: 740, vamb: 690, mode: this.ap ? (this.ap.mode === 'LAND' ? 'AUTOLAND' : 'AUTOPILOT') : '', ils: il && { loc: clamp(il.off / (40 + Math.max(0, il.along) * 0.04) * -1, -1, 1), gs: clamp((il.want - (this.pos.y - GEAR)) / (12 + Math.max(0, il.along) * 0.014), -1, 1) }, n1: this.n1, engine: this.engine, flaps: Math.round(this.flaps), gear: this.gearK, gearBad: P.gear < 0.5, fuel: this.fuel, brake: this.brake || this.braking > 0.3, doors: this.door, parts: P, spoil: this.spoil, rev: this.rev > 0.1, push: this.push, map: { r: a < 5 && this.speed < 40 ? 1500 : 6000, x: this.pos.x, z: this.pos.z, yaw: this.yaw, runways: this.cm.runways || [] } };
  }

  /* ---------- network ---------- */
  pack() { const r = (a, n) => a.map(x => +x.toFixed(n)); return { k: 3, p: r(this.pos.toArray(), 2), q: r(this.q.toArray(), 4), v: r(this.vel.toArray(), 2), w: r(this.w.toArray(), 3), th: +this.thr.toFixed(2), n: r(this.n1, 2), e: this.engine, f: +this.fuel.toFixed(3), fl: this.flaps, g: this.gear ? 1 : 0, sp: +this.spoil.toFixed(1), rv: +this.rev.toFixed(1), br: this.brake ? 1 : 0, dr: this.door.map(d => (d ? 1 : 0)), dm: r(Object.values(this.parts), 2), st: this.settled ? 1 : 0, gr: this.onGround ? 1 : 0, wr: this.wreck ? 1 : 0, sk: +this.sink.toFixed(1), ap: this.ap?.mode || 0, pb: this.push ? 1 : 0, c: r([this.stick.x, this.stick.y, this.stick.z, this.steer], 1), lp: this.lamp == null ? null : this.lamp ? 1 : 0 }; }
  unpack(v) {
    this.net = { p: V(...v.p), q: new THREE.Quaternion(...v.q), v: V(...(v.v || [0, 0, 0])), w: V(...(v.w || [0, 0, 0])), at: performance.now() }; this.thr = v.th || 0; this.n1T = v.n || [0, 0]; this.engine = v.e || 'OFF'; this.fuel = v.f ?? 1; this.flaps = v.fl || 0; this.gear = !!v.g; this.spoilT = v.sp || 0; this.rev = v.rv || 0; this.brake = !!v.br; this.settled = !!v.st; this.onGround = !!v.gr; this.sink = v.sk || 0; this.push = !!v.pb; this.lamp = v.lp == null ? undefined : !!v.lp; this.ap = v.ap ? { mode: v.ap, hdg: 0, alt: 0, spd: 80 } : null; this.stickT = v.c || [0, 0, 0, 0];
    (v.dr || []).forEach((d, i) => { this.door[i] = !!d; }); const old = { ...this.parts }; Object.keys(this.parts).forEach((k, i) => { this.parts[k] = v.dm?.[i] ?? 1; });
    if (v.wr && !this.wreck) { Object.assign(this.parts, old); this.wreck = true; this.wreckT = 30; this.pos.copy(this.net.p); if (this.sink < 5) this.boom(); this.cm.crashed(this); } else if (!v.wr && this.wreck) { this.wreck = false; this.repair(); (v.dm || []).forEach((d, i) => { this.parts[Object.keys(this.parts)[i]] = d; }); }
    else if (!v.wr) for (const p of ['wingL', 'wingR', 'tail']) if (old[p] > 0 && this.parts[p] <= 0) { this.parts[p] = 0.01; this.breakOff(p); }
  }
  follow(dt) {
    const n = this.net; if (n) { const lag = Math.min(0.4, (performance.now() - n.at) / 1000 + 0.08), k = 1 - Math.exp(-dt * 8), t = n.p.clone().addScaledVector(n.v, this.settled ? 0 : lag), a = n.w.length() * (this.settled ? 0 : lag), q = n.q.clone(); if (a > 1e-4) q.multiply(_q.setFromAxisAngle(_u.copy(n.w).normalize(), a)); if (this.pos.distanceTo(t) > 80) { this.pos.copy(t); this.q.copy(q); } else { if (!this.settled) this.pos.addScaledVector(n.v, dt); this.pos.lerp(t, k); this.q.slerp(q, k); } this.vel.copy(n.v); this.vsi = n.v.y; this.w.copy(n.w); }
    const s = Math.min(1, dt * 4); (this.n1T || []).forEach((v, i) => { this.n1[i] += (v - this.n1[i]) * s; }); this.spoil += ((this.spoilT || 0) - this.spoil) * s; const c = this.stickT || [0, 0, 0, 0]; this.stick.x += (c[0] - this.stick.x) * s; this.stick.y += (c[1] - this.stick.y) * s; this.stick.z += (c[2] - this.stick.z) * s; this.steer += (c[3] - this.steer) * s; this.flapK += clamp(this.flaps - this.flapK, -dt * 0.4, dt * 0.4); this.gearK = clamp(this.gearK + (this.gear ? dt : -dt) / 5, 0, 1);
    const g = this.cm.world.terrain?.heightAt(this.pos.x, this.pos.z) ?? 0; this.agl = this.pos.y - GEAR - Math.max(g, this.cm.world.water?.level ?? -1e9); this.comp = this.comp.map(() => (this.onGround ? SAG : 0)); if (this.wreck) this.wreckT -= dt; this.visual(dt);
  }
}
