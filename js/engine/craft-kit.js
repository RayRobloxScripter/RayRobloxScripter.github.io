// Building blocks for the helicopter and the yacht: smooth hulls made from cross-sections, boxes whose photo
// textures stay at real-life scale, scanned materials, furniture models, and smoke / fire / explosions.
// (Part materials are painted in world space, which would slide over something that moves, so vehicles use their own.)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { asset } from '../core/config.js';
import { markNoReflect } from './gpu.js';

/* ---------- textures ---------- */
const texLoader = new THREE.TextureLoader(), texCache = new Map();
export function tex(path, { srgb = false, repeat = 1 } = {}) {
  const key = path + srgb + repeat;
  if (!texCache.has(key)) {
    const t = texLoader.load(asset(path)); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.repeat.setScalar(repeat);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    texCache.set(key, t);
  }
  return texCache.get(key);
}
// how many metres one photo covers
const SIZE = { deck: 2, leather: 0.6, carpet: 2, parquet: 1.6, velvet: 0.6, teak: 1.2, laminate: 2, marble: 1.5, concrete: 2, plaster: 1, wood: 1.5, planks: 1.7, metal: 0.5, tiles: 2.5, brick: 1, rock: 2, asphalt: 3 };
const scanCache = new Map();
// a photo-scanned material for geometry whose UVs are in metres (see metreUV)
export function scan(kind, color = '#ffffff', { rough = 1, metal = 0, bump = 1, ...extra } = {}) {
  const key = JSON.stringify([kind, color, rough, metal, bump, extra]);
  if (!scanCache.has(key)) {
    const b = 'textures/scan/' + kind + '/', repeat = 1 / (SIZE[kind] || 1);
    scanCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, map: tex(b + 'color.jpg', { srgb: true, repeat }), normalMap: tex(b + 'normal.jpg', { repeat }), roughnessMap: tex(b + 'rough.jpg', { repeat }), normalScale: new THREE.Vector2(bump, bump), ...extra }));
  }
  return scanCache.get(key);
}
export const paintMat = (color, o = {}) => new THREE.MeshPhysicalMaterial({ color, metalness: 0.05, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.06, ...o });
// vehicle glass: tinted and shiny. No "transmission" (that redraws the whole scene for every pane).
export const glassMat = (color = '#1a2a33', opacity = 0.32) => new THREE.MeshStandardMaterial({ color, roughness: 0.02, metalness: 0.1, transparent: true, opacity, depthWrite: false, envMapIntensity: 1.8, side: THREE.DoubleSide });

// UVs in metres: every face is mapped from the side it faces, so photo textures have their real size
export function metreUV(g) {
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const [u, v] = ay >= ax && ay >= az ? [p.getX(i), p.getZ(i)] : ax >= az ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)];
    uv[i * 2] = u; uv[i * 2 + 1] = v;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}

/* ---------- a smooth body from cross-sections ---------- */
// sections: [{ z, w (half width), t (height above y), b (depth below y), y, e (2 = oval, 4 = boxy) }], front or back first.
// UV: u = along z (0 at the lowest z), v = around (0 = +x side, 0.25 = top, 0.5 = -x side, 0.75 = bottom)
export function loft(sections, { rings = 64, around = 64, scale = 1, cap = true } = {}) {
  const S = [...sections].sort((a, b) => a.z - b.z), keys = ['z', 'w', 't', 'b', 'y', 'e'];
  S.forEach(s => { s.e ??= 2.4; });
  const at = k => {
    const f = k * (S.length - 1), i = Math.min(S.length - 2, Math.floor(f)), t = f - i, o = {};
    const p0 = S[Math.max(0, i - 1)], p1 = S[i], p2 = S[i + 1], p3 = S[Math.min(S.length - 1, i + 2)];
    for (const key of keys) {
      const a = p0[key], b = p1[key], c = p2[key], d = p3[key];
      o[key] = 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
    }
    for (const q of ['w', 't', 'b']) o[q] = Math.max(0.002, o[q]);
    return o;
  };
  const z0 = S[0].z, z1 = S[S.length - 1].z, pos = [], uv = [], idx = [];
  for (let i = 0; i <= rings; i++) {
    const s = at(i / rings);
    for (let j = 0; j <= around; j++) {
      const a = j / around * Math.PI * 2, c = Math.cos(a), n = Math.sin(a), p = 2 / s.e;
      pos.push(Math.sign(c) * Math.abs(c) ** p * s.w * scale, s.y + Math.sign(n) * Math.abs(n) ** p * (n > 0 ? s.t : s.b) * scale, s.z);
      uv.push((s.z - z0) / (z1 - z0), j / around);
    }
  }
  const row = around + 1;
  for (let i = 0; i < rings; i++) for (let j = 0; j < around; j++) { const a = i * row + j, b = a + row; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  if (cap) for (const [i, flip] of [[0, true], [rings, false]]) {
    const s = at(i / rings), c = pos.length / 3; pos.push(0, s.y, s.z); uv.push(i ? 1 : 0, 0);
    for (let j = 0; j < around; j++) { const a = i * row + j; flip ? idx.push(c, a + 1, a) : idx.push(c, a, a + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  g.computeVertexNormals();
  // the first and last point of each ring are the same spot: share their normals so there's no seam
  const N = g.attributes.normal, v = new THREE.Vector3(), w = new THREE.Vector3();
  for (let i = 0; i <= rings; i++) { const a = i * row, b = a + around; v.fromBufferAttribute(N, a).add(w.fromBufferAttribute(N, b)).normalize(); N.setXYZ(a, v.x, v.y, v.z); N.setXYZ(b, v.x, v.y, v.z); }
  return g;
}
export function canvasTex(w, h, draw, { srgb = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

/* ---------- lots of boxes, few draw calls ---------- */
// Collects geometry per material and merges it; also collects the solid boxes players walk on.
export class Kit {
  constructor() { this.by = new Map(); this.cols = []; this.m = new THREE.Matrix4(); }
  add(geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], uv = true) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (uv) metreUV(g);
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1)));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    g.morphAttributes = {};
    if (!this.by.has(mat)) this.by.set(mat, []);
    this.by.get(mat).push(g); return this;
  }
  // solid: true = a wall / floor players bump into. r = rounded edges (metres)
  box(pos, size, mat, { rot = [0, 0, 0], r = 0, solid = false } = {}) {
    this.add(r ? new RoundedBoxGeometry(...size, 3, Math.min(r, ...size.map(s => s / 2.01))) : new THREE.BoxGeometry(...size), mat, pos, rot);
    if (solid) this.solid(pos, size, rot);
    return this;
  }
  cyl(pos, r, h, mat, { rot = [0, 0, 0], r2 = r, seg = 20, solid = false } = {}) { this.add(new THREE.CylinderGeometry(r2, r, h, seg), mat, pos, rot); if (solid) this.solid(pos, [r * 2, h, r * 2], rot); return this; }
  tube(points, r, mat, { seg = 24, closed = false } = {}) { return this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)), closed), seg, r, 10, closed), mat); }
  solid(pos, size, rot = [0, 0, 0], shape = 'box') { this.cols.push({ pos, size, rot, shape }); return this; }
  build(parent, { shadow = true } = {}) {
    for (const [mat, list] of this.by) {
      const m = new THREE.Mesh(mergeGeometries(list), mat);
      m.castShadow = shadow && !mat.transparent; m.receiveShadow = true;
      if (mat.transparent) { m.layers.set(2); m.renderOrder = 3; }
      parent.add(m);
    }
    this.by.clear(); return this;
  }
}

/* ---------- furniture models (Poly Haven, CC0) ---------- */
const gltf = new GLTFLoader(), homeJobs = new Map();
export function homeModel(id) {
  if (!homeJobs.has(id)) homeJobs.set(id, new Promise((res, rej) => gltf.load(asset(`models/home/${id}/model.gltf`), g => {
    const s = g.scene; s.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; if (o.material.map) o.material.map.anisotropy = 4; } });
    s.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(s), c = box.getCenter(new THREE.Vector3());
    // centred, standing on y = 0
    const g2 = new THREE.Group(); s.position.set(-c.x, -box.min.y, -c.z); g2.add(s);
    g2.userData.size = box.getSize(new THREE.Vector3()); res(g2);
  }, undefined, rej)).catch(e => { homeJobs.delete(id); throw e; }));
  return homeJobs.get(id);
}
// put a model somewhere; it appears when it has loaded
export function place(parent, id, pos, yaw = 0, scale = 1) {
  const h = new THREE.Group(); h.position.set(...pos); h.rotation.y = yaw; h.scale.setScalar(scale); parent.add(h);
  h.ready = homeModel(id).then(m => { h.add(m.clone(true)); return h; }).catch(e => console.warn('[Playerr] model', id, e.message || e));
  return h;
}

/* ---------- smoke, fire, dust, explosions ---------- */
let puffT = null;
const puff = () => puffT ??= canvasTex(128, 128, (g) => {
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * 6.28, r = Math.random() * 30, x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r, s = 14 + Math.random() * 20, q = g.createRadialGradient(x, y, 0, x, y, s);
    q.addColorStop(0, 'rgba(255,255,255,.2)'); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(0, 0, 128, 128);
  }
});
export class Fx {
  constructor(scene, n = 90) {
    this.scene = scene; this.next = 0; this.debris = [];
    this.list = Array.from({ length: n }, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff(), transparent: true, depthWrite: false, opacity: 0 }));
      s.visible = false; s.layers.set(2); scene.add(s); return { s, age: 1, life: 0, v: new THREE.Vector3() };
    });
  }
  puff(pos, vel, { life = 1.5, from = 0.5, to = 2.5, color = 0x888888, alpha = 0.6, add = false, drag = 0.8, rise = 0 } = {}) {
    const p = this.list[this.next = (this.next + 1) % this.list.length];
    p.s.position.copy(pos); p.v.copy(vel); Object.assign(p, { age: 0, life, from, to, alpha, drag, rise });
    p.s.material.color.set(color); p.s.material.blending = add ? THREE.AdditiveBlending : THREE.NormalBlending; p.s.material.rotation = Math.random() * 6.28; p.s.visible = true;
  }
  fire(pos, size = 1) {
    const v = () => new THREE.Vector3((Math.random() - 0.5) * 1.2, 1.5 + Math.random() * 2, (Math.random() - 0.5) * 1.2);
    this.puff(pos, v(), { life: 0.5, from: size * 0.5, to: size * 1.3, color: Math.random() < 0.5 ? 0xff7a1a : 0xffc04a, alpha: 0.9, add: true });
    if (Math.random() < 0.6) this.puff(pos, v(), { life: 2.6, from: size * 0.7, to: size * 4, color: 0x1a1816, alpha: 0.75, rise: 0.8 });
  }
  explode(pos, size = 1, mats = []) {
    for (let i = 0; i < 26; i++) {
      const d = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).normalize();
      this.puff(pos.clone().addScaledVector(d, size), d.clone().multiplyScalar(6 + Math.random() * 10), { life: 0.5 + Math.random() * 0.6, from: size, to: size * 4.5, color: i % 3 ? 0xff7a1a : 0xffe08a, alpha: 1, add: true, drag: 3 });
      this.puff(pos.clone().addScaledVector(d, size), d.multiplyScalar(3 + Math.random() * 6), { life: 3 + Math.random() * 2.5, from: size, to: size * 6, color: 0x161412, alpha: 0.8, drag: 1.6, rise: 1.5 });
    }
    for (let i = 0; i < 22; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.1 + Math.random() * 0.6, 0.03 + Math.random() * 0.1, 0.1 + Math.random() * 0.9), mats[i % (mats.length || 1)] || new THREE.MeshStandardMaterial({ color: 0x222222 }));
      m.position.copy(pos); m.castShadow = true; this.scene.add(m);
      this.debris.push({ m, v: new THREE.Vector3((Math.random() - 0.5) * 22, 5 + Math.random() * 15, (Math.random() - 0.5) * 22), w: new THREE.Vector3(Math.random() * 12, Math.random() * 12, Math.random() * 12), t: 0 });
    }
  }
  // ground(x, y, z) → height under a point (for debris to land on)
  update(dt, ground) {
    for (const p of this.list) {
      if (p.age >= p.life) { if (p.s.visible) p.s.visible = false; continue; }
      p.age += dt; const t = Math.min(1, p.age / p.life);
      p.v.multiplyScalar(Math.exp(-dt * p.drag)); p.v.y += p.rise * dt; p.s.position.addScaledVector(p.v, dt);
      p.s.scale.setScalar(p.from + (p.to - p.from) * Math.sqrt(t)); p.s.material.opacity = p.alpha * Math.min(1, t / 0.08) * (1 - t) ** 1.4;
    }
    this.debris = this.debris.filter(d => {
      d.t += dt; if (d.t > 9) { d.m.removeFromParent(); d.m.geometry.dispose(); return false; }
      if (d.still) return true;
      d.v.y -= 14 * dt; d.m.position.addScaledVector(d.v, dt); d.m.rotation.x += d.w.x * dt; d.m.rotation.z += d.w.z * dt;
      const g = ground?.(d.m.position.x, d.m.position.y + 1, d.m.position.z) ?? -1e9;
      if (d.m.position.y < g + 0.05) { d.m.position.y = g + 0.05; if (d.v.length() < 3) d.still = true; d.v.y *= -0.3; d.v.x *= 0.5; d.v.z *= 0.5; d.w.multiplyScalar(0.5); }
      return true;
    });
  }
}

/* ---------- crumpling ---------- */
// Pushes the vertices near `p` (the mesh's own space) along `dir`, unevenly, and reshades. Keeps the original for repairs.
export function dent(mesh, p, dir, depth, radius) {
  const g = mesh.geometry, a = g.attributes.position;
  g.userData.orig ??= a.array.slice(); const o = g.userData.orig, v = new THREE.Vector3();
  let any = false;
  for (let i = 0; i < a.count; i++) {
    v.fromBufferAttribute(a, i); const d = v.distanceTo(p); if (d > radius) continue;
    const k = (1 - (d / radius) ** 2) ** 2, n = 0.7 + 0.6 * Math.abs(Math.sin(o[i * 3] * 21 + o[i * 3 + 1] * 37 + o[i * 3 + 2] * 29));
    v.addScaledVector(dir, depth * k * n); any = true;
    const dx = v.x - o[i * 3], dy = v.y - o[i * 3 + 1], dz = v.z - o[i * 3 + 2], l = Math.hypot(dx, dy, dz), m = l > 0.45 ? 0.45 / l : 1;
    a.setXYZ(i, o[i * 3] + dx * m, o[i * 3 + 1] + dy * m, o[i * 3 + 2] + dz * m);
  }
  if (any) { a.needsUpdate = true; g.computeVertexNormals(); }
  return any;
}
export function undent(mesh) { const g = mesh.geometry; if (!g.userData.orig) return; g.attributes.position.array.set(g.userData.orig); g.attributes.position.needsUpdate = true; g.computeVertexNormals(); }
export { markNoReflect };
