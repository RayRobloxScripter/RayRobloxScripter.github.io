// Character physics: a capsule (three spheres) against rotated boxes, ramps, round obstacles, the
// terrain and water. Parts sit in a spatial hash so only nearby ones are tested.
import * as THREE from 'three';

const CELL = 8;
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3(), inv = new THREE.Quaternion();

export class Physics {
  constructor({ terrain = null, water = null, voidY = -120, gravity = 24 } = {}) {
    this.terrain = terrain; this.water = water; this.voidY = voidY; this.gravity = gravity;
    this.colliders = new Set(); this.grid = new Map(); this.poles = [];
  }
  key(x, z) { return x + ',' + z; }
  // part collider from a mesh + its part data
  add(mesh, part) {
    const c = { mesh, part, center: new THREE.Vector3(), quat: new THREE.Quaternion(), inv: new THREE.Quaternion(), half: new THREE.Vector3(), cells: [], shape: part.shape };
    this.colliders.add(c); this.refresh(c); mesh.userData.collider = c; return c;
  }
  refresh(c) {
    const m = c.mesh; m.updateWorldMatrix(true, false);
    m.matrixWorld.decompose(c.center, c.quat, tmp);
    const sz = c.part.size || [4, 1, 2];
    c.half.set(sz[0] / 2, sz[1] / 2, sz[2] / 2);
    c.inv.copy(c.quat).invert();
    for (const k of c.cells) this.grid.get(k)?.delete(c);
    c.cells = [];
    const r = c.half.length();
    for (let x = Math.floor((c.center.x - r) / CELL); x <= Math.floor((c.center.x + r) / CELL); x++)
      for (let z = Math.floor((c.center.z - r) / CELL); z <= Math.floor((c.center.z + r) / CELL); z++) {
        const k = this.key(x, z); if (!this.grid.has(k)) this.grid.set(k, new Set()); this.grid.get(k).add(c); c.cells.push(k);
      }
    c.top = c.center.y + r; c.bottom = c.center.y - r;
  }
  remove(c) { if (!c) return; for (const k of c.cells) this.grid.get(k)?.delete(c); this.colliders.delete(c); }
  nearby(p, extra = 2) {
    const out = new Set();
    for (let x = Math.floor((p.x - extra) / CELL); x <= Math.floor((p.x + extra) / CELL); x++)
      for (let z = Math.floor((p.z - extra) / CELL); z <= Math.floor((p.z + extra) / CELL); z++) this.grid.get(this.key(x, z))?.forEach(c => out.add(c));
    return out;
  }
  // Push a sphere (centre p, radius r) out of collider c. Returns the push vector (world) or null.
  pushSphere(c, p, r) {
    const local = tmp.copy(p).sub(c.center).applyQuaternion(c.inv), h = c.half;
    if (c.shape === 'wedge') {
      // ramp rising towards +Z: solid where y <= z * (h.y / h.z)
      if (Math.abs(local.x) > h.x + r || local.y < -h.y - r || local.y > h.y + r || Math.abs(local.z) > h.z + r) return null;
      const n = new THREE.Vector3(0, h.z, -h.y).normalize(), sd = local.dot(n);
      if (sd >= r) return null;                                   // above the slope
      if (sd > -r && Math.abs(local.x) <= h.x && local.z <= h.z && local.y >= -h.y) return n.multiplyScalar(r - sd).applyQuaternion(c.quat);
      // otherwise it's against the back or bottom: treat it like a box below
    }
    if (c.shape === 'cylinder' || c.shape === 'sphere') {
      // round collision on the X-Z plane for cylinders (axis Y) and spheres
      if (c.shape === 'sphere') {
        const rr = Math.max(h.x, h.y, h.z), d = local.length();
        if (d >= r + rr) return null;
        return local.clone().normalize().multiplyScalar(r + rr - d).applyQuaternion(c.quat);
      }
      const rad = Math.max(h.x, h.z), dxz = Math.hypot(local.x, local.z);
      if (local.y > h.y + r || local.y < -h.y - r || dxz > rad + r) return null;
      const sideP = rad + r - dxz, topP = h.y + r - local.y, botP = local.y + h.y + r;
      if (topP < sideP && topP < botP && dxz < rad + r * 0.5) return new THREE.Vector3(0, topP, 0).applyQuaternion(c.quat);
      if (botP < sideP) return new THREE.Vector3(0, -botP, 0).applyQuaternion(c.quat);
      return new THREE.Vector3(local.x, 0, local.z).normalize().multiplyScalar(sideP).applyQuaternion(c.quat);
    }
    const cx = THREE.MathUtils.clamp(local.x, -h.x, h.x), cy = THREE.MathUtils.clamp(local.y, -h.y, h.y), cz = THREE.MathUtils.clamp(local.z, -h.z, h.z);
    const dx = local.x - cx, dy = local.y - cy, dz = local.z - cz, d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= r * r) return null;
    if (d2 > 1e-8) { const d = Math.sqrt(d2); return new THREE.Vector3(dx, dy, dz).multiplyScalar((r - d) / d).applyQuaternion(c.quat); }
    // centre inside the box: push out along the shallowest axis
    const px = h.x - Math.abs(local.x), py = h.y - Math.abs(local.y), pz = h.z - Math.abs(local.z);
    const v = px < py && px < pz ? new THREE.Vector3(Math.sign(local.x) * (px + r), 0, 0) : py < pz ? new THREE.Vector3(0, Math.sign(local.y) * (py + r), 0) : new THREE.Vector3(0, 0, Math.sign(local.z) * (pz + r));
    return v.applyQuaternion(c.quat);
  }
  // Move a body {pos (feet), vel, radius, height}. Fills body.grounded, body.ground (collider), body.touching, body.swimming.
  step(body, dt) {
    const r = body.radius, H = body.height;
    body.swimming = !!(this.water && body.pos.y < this.water.level - H * 0.6);
    if (body.swimming) { body.vel.y += (this.water.level - H * 0.62 - body.pos.y) * 6 * dt; body.vel.y *= 1 - Math.min(1, dt * 2.5); }
    else if (!body.fly) body.vel.y -= this.gravity * dt;
    const steps = Math.max(1, Math.ceil(body.vel.length() * dt / (r * 0.8)));
    body.grounded = false; body.ground = null; body.touching = new Set();
    for (let s = 0; s < steps; s++) {
      body.pos.addScaledVector(body.vel, dt / steps);
      const near = this.nearby(body.pos, H);
      for (let it = 0; it < 3; it++) {
        for (const c of near) {
          if (c.bottom > body.pos.y + H + 0.2 || c.top < body.pos.y - 0.2) continue;
          for (const oy of [r, H * 0.5, H - r]) {
            const center = tmp2.set(body.pos.x, body.pos.y + oy, body.pos.z);
            const push = this.pushSphere(c, center.clone(), r + (c.part.collide === false ? 0.06 : 0));
            if (!push) continue;
            body.touching.add(c);
            if (c.part.collide === false) continue;
            const len = push.length(), ny = push.y / (len || 1);
            if (c.part.craft && ny > 0.93) body.pos.y += len / ny; else body.pos.add(push);          // a leaning deck holds you: you don't slide down it
            if (ny > 0.55) { body.grounded = true; body.ground = c; if (body.vel.y < 0) body.vel.y = 0; }
            else if (ny < -0.5) { if (body.vel.y > 0) body.vel.y = 0; }
            else { const n = push.clone().setY(0).normalize(), vn = body.vel.dot(n); if (vn < 0) body.vel.addScaledVector(n, -vn); }
          }
        }
      }
      for (const [x, z, pr] of this.poles) {        // tree trunks and boulders
        const dx = body.pos.x - x, dz = body.pos.z - z, d = Math.hypot(dx, dz), min = pr + r;
        if (d < min && d > 1e-4) { body.pos.x = x + dx / d * min; body.pos.z = z + dz / d * min; }
      }
      if (this.terrain) {
        const g = this.terrain.heightAt(body.pos.x, body.pos.z);
        if (body.pos.y <= g) {
          body.pos.y = g;
          const n = this.terrain.normalAt(body.pos.x, body.pos.z);
          if (n.y < 0.62) { body.vel.x += n.x * 18 * dt; body.vel.z += n.z * 18 * dt; }  // too steep: slide
          else { body.grounded = true; }
          if (body.vel.y < 0) body.vel.y = 0;
        }
      }
    }
    if (body.pos.y < this.voidY) body.fell = true;
    return body;
  }
  // is there a part sitting on the ground at (x, y, z)? (keeps grass from growing through floors)
  covers(x, y, z) {
    const set = this.grid.get(this.key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!set) return false;
    const p = new THREE.Vector3();
    for (const c of set) {
      p.set(x, y, z).sub(c.center).applyQuaternion(c.inv);
      if (Math.abs(p.x) <= c.half.x + 0.1 && Math.abs(p.z) <= c.half.z + 0.1 && p.y <= c.half.y + 0.15 && p.y >= -c.half.y - 0.8) return true;
    }
    return false;
  }
  // distance along a ray to the first solid thing (for the camera), or max
  raycast(origin, dir, max, parts = false) {   // parts = true: parts only (callers that sample the terrain exactly themselves)
    let best = max; this.lastHit = null;           // lastHit: the part the ray stopped at (null = nothing / terrain)
    const step = 2, end = origin.clone().addScaledVector(dir, max), set = new Set();
    for (let t = 0; t <= max; t += step) { const p = origin.clone().addScaledVector(dir, t); this.nearby(p, 1).forEach(c => set.add(c)); }
    this.nearby(end, 1).forEach(c => set.add(c));
    for (const c of set) {
      if (c.part.collide === false || (c.part.transparency || 0) > 0.6 || (this.ignoreCraft && c.part.craft === this.ignoreCraft)) continue;
      const o = origin.clone().sub(c.center).applyQuaternion(c.inv), d = dir.clone().applyQuaternion(c.inv), h = c.half;
      let t0 = 0, t1 = best, hit = true;
      for (const a of ['x', 'y', 'z']) {
        if (Math.abs(d[a]) < 1e-8) { if (Math.abs(o[a]) > h[a]) { hit = false; break; } continue; }
        let ta = (-h[a] - o[a]) / d[a], tb = (h[a] - o[a]) / d[a]; if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta); t1 = Math.min(t1, tb); if (t0 > t1) { hit = false; break; }
      }
      if (hit && c.shape === 'wedge') {
        // a ramp is only solid under its slope (y <= z * h.y / h.z), not a full box
        const nx = 0, ny = h.z, nz = -h.y, so = o.y * ny + o.z * nz, sd = d.y * ny + d.z * nz;
        if (Math.abs(sd) < 1e-9) { if (so > 0) hit = false; }
        else { const tp = -so / sd; if (sd < 0) t0 = Math.max(t0, tp); else t1 = Math.min(t1, tp); if (t0 > t1) hit = false; }
      }
      if (hit && t0 < best) { best = t0; this.lastHit = c.part; }
    }
    if (this.terrain && !parts) for (let t = 0.5; t < best; t += 0.5) { const p = origin.clone().addScaledVector(dir, t); if (p.y < this.terrain.heightAt(p.x, p.z) + 0.3) { best = t; this.lastHit = null; break; } }
    return best;
  }
}
