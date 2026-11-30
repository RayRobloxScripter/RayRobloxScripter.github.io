// Car bodywork: opening doors and crash damage.
//
// Doors — the car model is one solid body, so the doors are cut out of it: every separate piece of the
// mesh (door skin, mirror, handle, inner door card…) that sits inside the door opening is moved onto a
// hinge at the front of the door, so the door can swing open and shut.
//
// Dents — each car gets its own copy of its outer panels. A crash pushes the panel vertices near the hit
// point inwards (deepest in the middle, fading out to the edge, a little uneven so it looks crumpled) and
// re-shades them. Damage also scuffs the paint, makes the engine smoke and saps its power. Repairing puts
// every vertex back where it was.
import * as THREE from 'three';

// door opening in car space (metres; +Z forward, +Y up, +X is the driver's side)
const DOOR = { minSide: 0.55, z0: -0.53, z1: 0.68, y0: 0.16, y1: 1.02 };
const HINGE = { x: 0.8, y: 0.5, z: 0.64 };
export const DOOR_OPEN = 1.12;                           // ≈ 64°
// panels that can be dented (outside of the car). Interior meshes only get split for the doors.
const DEFORM = /^(body|trim|lights_red|plastic_gray|metal|lights|leds|glass|chrome|carbon_fibre_trim|carbon_fibre|grills|blue|wipers|yellow_trim)$/;
const MAX_DENT = 0.3;                                    // metres

const splitCache = new Map();                            // mesh name → { main, L, R } triangle index lists

// which triangles of this mesh belong to the left / right door? (connected pieces inside the opening)
function splitDoors(mesh, toCar) {
  if (splitCache.has(mesh.name)) return splitCache.get(mesh.name);
  const g = mesh.geometry, pos = g.attributes.position, n = pos.count;
  const idx = g.index ? g.index.array : Uint32Array.from({ length: n }, (_, i) => i);
  // union–find over shared vertices, plus vertices welded at the same position (seams)
  const par = new Int32Array(n); for (let i = 0; i < n; i++) par[i] = i;
  const find = i => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
  const join = (a, b) => { a = find(a); b = find(b); if (a !== b) par[a] = b; };
  for (let i = 0; i < idx.length; i += 3) { join(idx[i], idx[i + 1]); join(idx[i], idx[i + 2]); }
  const weld = new Map();
  for (let i = 0; i < n; i++) {
    const k = Math.round(pos.getX(i) * 1e4) + ',' + Math.round(pos.getY(i) * 1e4) + ',' + Math.round(pos.getZ(i) * 1e4);
    const j = weld.get(k); if (j === undefined) weld.set(k, i); else join(i, j);
  }
  // bounding box of each piece, in car space
  const boxes = new Map(), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const r = find(i); v.fromBufferAttribute(pos, i).applyMatrix4(toCar);
    let b = boxes.get(r); if (!b) boxes.set(r, b = new THREE.Box3());
    b.expandByPoint(v);
  }
  const side = new Map();
  for (const [r, b] of boxes) {
    if (b.min.z < DOOR.z0 || b.max.z > DOOR.z1 || b.min.y < DOOR.y0 || b.max.y > DOOR.y1) continue;
    if (b.min.x >= DOOR.minSide) side.set(r, 'L'); else if (b.max.x <= -DOOR.minSide) side.set(r, 'R');
  }
  let out = null;
  if (side.size) {
    const main = [], L = [], R = [];
    for (let i = 0; i < idx.length; i += 3) (side.get(find(idx[i])) === 'L' ? L : side.get(find(idx[i])) === 'R' ? R : main).push(idx[i], idx[i + 1], idx[i + 2]);
    out = { main: Uint32Array.from(main), L: L.length ? Uint32Array.from(L) : null, R: R.length ? Uint32Array.from(R) : null };
  }
  splitCache.set(mesh.name, out);
  return out;
}

let smokeTex = null;
function smokeTexture() {
  if (smokeTex) return smokeTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 2, 32, 32, 31);
  gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  return (smokeTex = new THREE.CanvasTexture(c));
}

export class CarBody {
  // car: the Car (root = car space). Call after the model is placed in car.root.
  constructor(car, paint) {
    this.car = car; this.paint = paint; this.health = 1;
    this.doors = { L: { angle: 0, openUntil: 0, hinge: null }, R: { angle: 0, openUntil: 0, hinge: null } };
    this.sets = [];                                       // dentable vertex sets: { attr, orig, toCar, fromCar, users }
    const root = car.root; root.updateMatrixWorld(true);
    const rootInv = root.matrixWorld.clone().invert();
    const meshes = []; root.traverse(o => { if (o.isMesh && o.name !== 'aoShadow' && !/^(wheel|tire|rim|brake|centre|nuts|steering)/.test(o.name)) meshes.push(o); });
    for (const L of ['L', 'R']) {
      const h = new THREE.Group(); h.name = 'door' + L; h.position.set(L === 'L' ? HINGE.x : -HINGE.x, HINGE.y, HINGE.z);
      root.add(h); this.doors[L].hinge = h;
    }
    root.updateMatrixWorld(true);
    for (const m of meshes) {
      const toCar = rootInv.clone().multiply(m.matrixWorld);
      const dent = DEFORM.test(m.name);
      if (dent) m.geometry = m.geometry.clone();                 // this car's own copy of the panel
      const geo = m.geometry, split = splitDoors(m, toCar);
      const users = [geo];
      if (split) {
        geo.setIndex(new THREE.BufferAttribute(split.main, 1));
        for (const L of ['L', 'R']) {
          if (!split[L]) continue;
          const dg = new THREE.BufferGeometry();
          for (const [k, a] of Object.entries(geo.attributes)) dg.setAttribute(k, k === 'normal' && dent ? a.clone() : a);
          dg.setIndex(new THREE.BufferAttribute(split[L], 1));
          const dm = new THREE.Mesh(dg, m.material); dm.name = m.name + '_door' + L;
          dm.castShadow = m.castShadow; dm.receiveShadow = m.receiveShadow;
          m.parent.add(dm); dm.position.copy(m.position); dm.quaternion.copy(m.quaternion); dm.scale.copy(m.scale);
          dm.updateMatrixWorld(true); this.doors[L].hinge.attach(dm);
          users.push(dg);
        }
      }
      if (dent) {
        const attr = geo.attributes.position;
        this.sets.push({ attr, orig: attr.array.slice(), toCar, fromCar: toCar.clone().invert(), users: users.map(u => ({ g: u, orig: u.attributes.normal?.array.slice() })) });
      }
    }
    this.hasDoors = !!(this.doors.L.hinge.children.length || this.doors.R.hinge.children.length);
    // engine smoke (mid-engine car: it comes out of the rear deck)
    this.smoke = Array.from({ length: 30 }, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTexture(), color: 0x555555, transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false; s.layers.set(2); car.vm.world.scene.add(s); return { s, age: 9, life: 1 };   // layer 2: drawn after AO, like splashes
    });
    this.smokeT = 0; this.smokeNext = 0;
  }
  // swing a door open now and shut again after `hold` seconds
  cycleDoor(side, hold = 1) { const d = this.doors[side]; if (d) d.openUntil = Math.max(d.openUntil, performance.now() / 1000 + hold); }
  update(dt) {
    const now = performance.now() / 1000;
    for (const L of ['L', 'R']) {
      const d = this.doors[L], want = now < d.openUntil ? DOOR_OPEN : 0, was = d.angle;
      // opens briskly, swings shut a bit faster and stops with a thunk
      d.angle += (want - d.angle) * (1 - Math.exp(-dt * (want ? 7 : 9)));
      if (!want && d.angle < 0.02) d.angle = 0;
      if (was > 0.05 && d.angle === 0) this.car.vm.audio?.play?.('door');
      if (want && was === 0 && d.angle > 0) this.car.vm.audio?.play?.('doorOpen');
      d.hinge.rotation.y = L === 'L' ? -d.angle : d.angle;
    }
    // smoke when badly damaged
    const W = this.car.vm.world;
    if (this.health < 0.45 && !this.car.sinking) {
      this.smokeT -= dt;
      if (this.smokeT <= 0) {
        this.smokeT = this.health < 0.2 ? 0.05 : 0.1;
        const p = this.smoke[this.smokeNext = (this.smokeNext + 1) % this.smoke.length];
        p.age = 0; p.life = 1.6 + Math.random(); p.s.visible = true;
        p.s.position.copy(this.car.local(new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.95, -1.3 + Math.random() * 0.3)));
        p.s.material.color.setScalar(this.health < 0.2 ? 0.08 : 0.35);
        p.v = new THREE.Vector3((Math.random() - 0.5) * 0.35, 0.7 + Math.random() * 0.5, (Math.random() - 0.5) * 0.35);
      }
    }
    for (const p of this.smoke) {
      if (p.age >= p.life) { if (p.s.visible) p.s.visible = false; continue; }
      p.age += dt; const t = Math.min(1, p.age / p.life);   // past 1, (1 - t) ** 1.3 is NaN and bloom smears it into black squares
      p.s.position.addScaledVector(p.v, dt); p.v.x += (W.env?.windX || 0.3) * dt;
      p.s.scale.setScalar(0.6 + t * 2.4); p.s.material.opacity = Math.min(1, t / 0.12) * (1 - t) ** 1.3 * (this.health < 0.2 ? 0.85 : 0.6);
    }
  }
  // dent at `point` (car space) pushed along `dir` (car space, unit), `depth` metres over `radius` metres
  dent(point, dir, depth, radius) {
    depth = Math.min(MAX_DENT, depth);
    const c = new THREE.Vector3(), o = new THREE.Vector3(), d = new THREE.Vector3();
    for (const set of this.sets) {
      const a = set.attr.array, orig = set.orig, moved = new Uint8Array(set.attr.count);
      let any = false;
      for (let i = 0, j = 0; i < a.length; i += 3, j++) {
        c.set(a[i], a[i + 1], a[i + 2]).applyMatrix4(set.toCar);
        const dist = c.distanceTo(point); if (dist >= radius) continue;
        const f = 1 - (dist / radius) ** 2, w = f * f;
        // a little uneven, so it looks crumpled rather than smooth
        o.set(orig[i], orig[i + 1], orig[i + 2]).applyMatrix4(set.toCar);
        // crumple: deepest in the middle, plus folds and creases across the panel
        const fold = Math.sin(o.x * 23.0 + o.y * 17.0) * Math.cos(o.z * 19.0 - o.y * 13.0);
        const n = 0.75 + 0.5 * Math.abs(Math.sin(o.x * 37.1 + o.y * 91.7 + o.z * 53.3));
        c.addScaledVector(dir, depth * w * (n + fold * 0.45));
        c.x += depth * w * fold * 0.25 * (1 - Math.abs(dir.x)); c.y += depth * w * Math.sin(o.z * 29.0 + o.x * 11.0) * 0.3 * (1 - Math.abs(dir.y));
        d.subVectors(c, o); if (d.length() > MAX_DENT) c.copy(o).addScaledVector(d.normalize(), MAX_DENT);
        c.applyMatrix4(set.fromCar); a[i] = c.x; a[i + 1] = c.y; a[i + 2] = c.z; moved[j] = 1; any = true;
      }
      if (!any) continue;
      set.attr.needsUpdate = true;
      for (const u of set.users) reshade(u.g, moved);
      for (const u of set.users) u.g.computeBoundingSphere();
    }
    this.health = Math.max(0, this.health - depth * 1.5);
    this.scuff();
  }
  scuff() {
    if (!this.paint) return;
    const k = 1 - this.health;
    this.paint.roughness = 0.35 + k * 0.4; this.paint.clearcoat = 1 - k * 0.75; this.paint.clearcoatRoughness = 0.05 + k * 0.5;
  }
  repair() {
    for (const set of this.sets) {
      set.attr.array.set(set.orig); set.attr.needsUpdate = true;
      for (const u of set.users) if (u.orig) { u.g.attributes.normal.array.set(u.orig); u.g.attributes.normal.needsUpdate = true; }
    }
    this.health = 1; this.scuff();
  }
  dispose() { for (const p of this.smoke) p.s.removeFromParent(); }
}

// recompute the normals of the vertices that moved (the rest keep the model's own smooth normals)
function reshade(g, moved) {
  const nAttr = g.attributes.normal; if (!nAttr || !g.index) return;
  const p = g.attributes.position.array, idx = g.index.array, acc = new Float32Array(moved.length * 3);
  let touched = false;
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i], b = idx[i + 1], c = idx[i + 2];
    if (!moved[a] && !moved[b] && !moved[c]) continue;
    const ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2];
    const e1x = p[b * 3] - ax, e1y = p[b * 3 + 1] - ay, e1z = p[b * 3 + 2] - az;
    const e2x = p[c * 3] - ax, e2y = p[c * 3 + 1] - ay, e2z = p[c * 3 + 2] - az;
    const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    for (const v of [a, b, c]) { acc[v * 3] += nx; acc[v * 3 + 1] += ny; acc[v * 3 + 2] += nz; }
    touched = true;
  }
  if (!touched) return;
  const n = nAttr.array;
  for (let v = 0; v < moved.length; v++) {
    if (!moved[v]) continue;
    const x = acc[v * 3], y = acc[v * 3 + 1], z = acc[v * 3 + 2], l = Math.hypot(x, y, z);
    if (l < 1e-12) continue;
    // keep the model's winding: flip if it disagrees with the old normal
    const s = (x * n[v * 3] + y * n[v * 3 + 1] + z * n[v * 3 + 2]) < 0 ? -1 : 1;
    n[v * 3] = s * x / l; n[v * 3 + 1] = s * y / l; n[v * 3 + 2] = s * z / l;
  }
  nAttr.needsUpdate = true;
}
