// Grass that sways in the wind, broadleaf and pine trees made of leaf cards, and scattered rocks.
// Grass is laid out in fixed cells around the player, so moving never makes blades jump around.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, hashStr } from './noise.js';
import { proc, leafCard } from './textures.js';
import { triplanar } from './triplanar.js';
import { getMaterial } from './materials.js';
import { GPU, sharedUniform, ownShader } from './gpu.js';

const WIND = sharedUniform(0);
export const windUniform = WIND;
function windPatch(mat, amount, key, fade = null) {
  if (GPU.webgpu) return windNodes(mat, amount, key, fade);
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = sh => {
    sh.uniforms.uTime = WIND;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { vec3 ip = vec3(0.0);
          #ifdef USE_INSTANCING
            ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
          #endif
          float hh = max(position.y, 0.0);
          float w = sin(uTime * 1.7 + ip.x * 0.31 + ip.z * 0.23) * 0.6 + sin(uTime * 3.3 + ip.x * 1.1 + position.x * 2.0) * 0.25;
          transformed.x += w * hh * hh * ${amount.toFixed(4)}; transformed.z += w * hh * hh * ${(amount * 0.6).toFixed(4)}; }`);
    // thin double-sided cards: light both faces the same way (no dark back faces)
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>',
      'float faceDirection = 1.0;\nvec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;');
  };
  return mat;
}

// WebGPU: wind sway (and the grass fade-out) as nodes. Runs after instancing, so the sway is in world
// directions; each tree/blade gets its own phase from where it stands.
function windNodes(mat, amount, key, fade) {
  const { positionLocal, positionGeometry, sin, vec3, max, float, smoothstep, distance, cameraPosition, instanceIndex, normalViewGeometry } = GPU.T;
  const t = WIND.node(), hh = max(positionGeometry.y, 0);
  const grass = key === 'grass';
  // grass blades are tiny, so their own position is a fine phase; trees use their instance number
  const ph = grass ? positionLocal.x.mul(0.31).add(positionLocal.z.mul(0.23)) : float(instanceIndex).mul(1.37);
  const w = sin(t.mul(1.7).add(ph)).mul(0.6).add(sin(t.mul(3.3).add(ph.mul(3.6)).add(positionGeometry.x.mul(2))).mul(0.25));
  const sc = 1;
  let p = positionLocal.add(vec3(w.mul(hh).mul(hh).mul(amount * sc), 0, w.mul(hh).mul(hh).mul(amount * 0.6 * sc)));
  if (fade) {
    const d = distance(positionLocal.xz, cameraPosition.xz), f = GPU.T.uniform(fade.value);
    p = p.sub(vec3(0, hh.mul(0.6).mul(smoothstep(f.mul(0.62), f, d)), 0));     // far blades sink into the ground
  }
  mat.positionNode = p;
  mat.normalNode = normalViewGeometry;              // light both faces of thin cards the same way
  return ownShader(mat);
}

/* ---------------- Grass ---------------- */
export class Grass {
  constructor(scene, terrain, density = 1, radius = 58) {
    this.terrain = terrain; this.radius = radius; this.cell = 4;
    this.perCell = Math.round(80 * density);
    const max = Math.ceil(Math.PI * (radius / this.cell + 1) ** 2) * this.perCell;
    this.mesh = null;
    if (!this.perCell || terrain.type === 'desert') return;
    // a blade: tapered, slightly curved strip, normals pointing up for soft lighting
    const segs = 4, pos = [], col = [], nor = [], idx = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs, w = 0.04 * (1 - t * 0.9), bend = t * t * 0.16;
      pos.push(-w, t, bend, w, t, bend);
      const c = new THREE.Color('#4a6a26').lerp(new THREE.Color('#a8c766'), Math.pow(t, 0.8));
      col.push(c.r, c.g, c.b, c.r, c.g, c.b); nor.push(0, 1, 0.15, 0, 1, 0.15);
      if (i < segs) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.82 });
    const fade = { value: radius };
    windPatch(mat, 0.32, 'grass', fade);
    const inner = mat.onBeforeCompile;
    if (!GPU.webgpu) mat.onBeforeCompile = sh => {
      inner(sh); sh.uniforms.uFade = fade;
      sh.vertexShader = sh.vertexShader.replace('uniform float uTime;', 'uniform float uTime; uniform float uFade;')
        .replace('#include <project_vertex>', `{ vec4 wp = modelMatrix * instanceMatrix * vec4(0.0,0.0,0.0,1.0);
          float d = distance(wp.xz, cameraPosition.xz); transformed *= 1.0 - smoothstep(uFade * 0.62, uFade, d); }
          #include <project_vertex>`);
    };
    this.mesh = new THREE.InstancedMesh(g, mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.layers.set(2);
    this.mesh.count = 0; this.center = new THREE.Vector2(1e9, 1e9);
    this.colors = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.mesh.instanceColor = this.colors;
    scene.add(this.mesh);
  }
  update(p) {
    if (!this.mesh) return;
    if (Math.hypot(p.x - this.center.x, p.z - this.center.y) < this.radius * 0.3) return;
    this.center.set(p.x, p.z);
    const T = this.terrain, m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), e = new THREE.Euler();
    const c = this.cell, r = this.radius, cx0 = Math.floor((p.x - r) / c), cx1 = Math.floor((p.x + r) / c), cz0 = Math.floor((p.z - r) / c), cz1 = Math.floor((p.z + r) / c);
    let n = 0; const max = this.mesh.instanceMatrix.count, col = new THREE.Color();
    for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) {
      const mx = cx * c + c / 2, mz = cz * c + c / 2;
      if (Math.hypot(mx - p.x, mz - p.z) > r + c) continue;
      const g = T.grassAt(mx, mz); if (g <= 0.02) continue;
      const R = rng(hashStr(cx + ',' + cz));
      for (let i = 0; i < this.perCell && n < max; i++) {
        const x = cx * c + R() * c, z = cz * c + R() * c, keep = R();
        if (keep > g) continue;
        const y = T.heightAt(x, z);
        if (this.blocked && this.blocked(x, y, z)) continue;
        e.set((R() - 0.5) * 0.5, R() * Math.PI * 2, (R() - 0.5) * 0.5); q.setFromEuler(e);
        const h = 0.22 + R() * 0.38; s.set(0.8 + R() * 0.7, h, 1);
        m.compose(v.set(x, y - 0.03, z), q, s); this.mesh.setMatrixAt(n, m);
        const k = 0.8 + R() * 0.4; col.setRGB(k * (0.9 + R() * 0.2), k, k * (0.8 + R() * 0.2)); this.colors.setXYZ(n, col.r, col.g, col.b);
        n++;
      }
    }
    this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true; this.colors.needsUpdate = true;
  }
}

/* ---------------- Trees ---------------- */
function bent(geo, R, amt) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setX(i, p.getX(i) + Math.sin(y * 0.7 + R() * 0.2) * amt * y * 0.1); }
  geo.computeVertexNormals(); return geo;
}
function leafCards(centers, count, size, R, spherical = true) {
  const parts = [];
  for (let i = 0; i < count; i++) {
    const c = centers[i % centers.length];
    const g = new THREE.PlaneGeometry(size * (0.7 + R() * 0.6), size * (0.7 + R() * 0.6));
    g.rotateX(R() * Math.PI); g.rotateY(R() * Math.PI * 2); g.rotateZ(R() * Math.PI);
    const off = new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).normalize().multiplyScalar(c.r * Math.cbrt(R()));
    g.translate(c.x + off.x, c.y + off.y, c.z + off.z);
    // normals point away from the canopy centre: makes cards light like one soft, round crown
    const p = g.attributes.position, nr = g.attributes.normal;
    for (let k = 0; k < p.count; k++) {
      const n = new THREE.Vector3(p.getX(k) - c.x, (p.getY(k) - c.y) * (spherical ? 1 : 0.3), p.getZ(k) - c.z).normalize();
      n.y = n.y * 0.6 + 0.4; n.normalize(); nr.setXYZ(k, n.x, n.y, n.z);
    }
    parts.push(g);
  }
  return mergeGeometries(parts);
}
function broadTree(seed) {
  const R = rng(seed), H = 4.2 + R() * 1.6;
  const trunk = bent(new THREE.CylinderGeometry(0.16, 0.34, H, 9, 6).translate(0, H / 2, 0), R, 1.2);
  const branches = [], centers = [{ x: 0, y: H + 1.2, z: 0, r: 2.4 }];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + R(), tilt = 0.6 + R() * 0.4, len = 1.8 + R() * 1.4, y0 = H * (0.6 + R() * 0.35);
    const b = new THREE.CylinderGeometry(0.05, 0.11, len, 6).translate(0, len / 2, 0).rotateZ(-tilt).rotateY(a).translate(0, y0, 0);
    branches.push(b);
    centers.push({ x: Math.cos(-a) * Math.sin(tilt) * len, y: y0 + Math.cos(tilt) * len + 0.4, z: Math.sin(-a) * Math.sin(tilt) * len, r: 1.5 + R() * 0.5 });
  }
  return { wood: mergeGeometries([trunk, ...branches]), leaves: leafCards(centers, 120, 1.25, R) };
}
function pineTree(seed) {
  const R = rng(seed), H = 9 + R() * 5;
  const trunk = new THREE.CylinderGeometry(0.1, 0.32, H, 8, 4).translate(0, H / 2, 0);
  const cards = [];
  const layers = 11;
  for (let l = 0; l < layers; l++) {
    const t = l / layers, y = H * (0.22 + t * 0.78), rad = (1 - t) * 2.6 + 0.3, n = Math.round(9 * (1 - t * 0.5));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + R() * 0.5, len = rad * (0.9 + R() * 0.3);
      const g = new THREE.PlaneGeometry(len, len * 0.9).translate(len / 2, 0, 0).rotateX(Math.PI / 2 + 0.15).rotateZ(-0.45 - R() * 0.2).rotateY(a).translate(0, y, 0);
      const p = g.attributes.position, nr = g.attributes.normal;
      for (let k = 0; k < p.count; k++) { const nn = new THREE.Vector3(p.getX(k), 0.8, p.getZ(k)).normalize(); nr.setXYZ(k, nn.x, nn.y, nn.z); }
      cards.push(g);
    }
  }
  return { wood: trunk, leaves: mergeGeometries(cards) };
}

// a coconut palm: a leaning, ringed trunk with a crown of drooping fronds (each a bent strip of the frond picture)
function palmTree(seed) {
  const R = rng(seed), H = 7.5 + R() * 3, lean = 0.9 + R() * 1.2, at = t => new THREE.Vector3(lean * t * t, H * t, 0);
  const wood = new THREE.CylinderGeometry(0.15, 0.27, H, 10, 14).translate(0, H / 2, 0), wp = wood.attributes.position;
  for (let i = 0; i < wp.count; i++) { const t = wp.getY(i) / H, k = 1 + 0.07 * (Math.round(t * 14) % 2); wp.setX(i, wp.getX(i) * k + lean * t * t); wp.setZ(i, wp.getZ(i) * k); }
  wood.computeVertexNormals();
  const top = at(1), fronds = [], nuts = [];
  for (let i = 0; i < 17; i++) {
    const a = i / 17 * Math.PI * 2 * 2.618, up = 0.95 - (i / 17) * 1.15 + R() * 0.1, L = 3.3 + R() * 0.8, g = new THREE.PlaneGeometry(1.5, L, 2, 7).translate(0, L / 2, 0), p = g.attributes.position, nr = g.attributes.normal;
    for (let k = 0; k < p.count; k++) { const d = p.getY(k), side = p.getX(k), ang = up - d * 0.34; let x = 0, y = 0; for (let q = 0; q < 8; q++) { const b = up - (d * (q + 0.5) / 8) * 0.42; x += Math.cos(b) * d / 8; y += Math.sin(b) * d / 8; } y -= Math.abs(side) * 0.45; p.setXYZ(k, x, y, side); nr.setXYZ(k, -Math.sin(ang) * 0.4, 0.9, side * 0.3); }
    g.rotateY(a).translate(top.x, top.y - 0.05, top.z); fronds.push(g);
  }
  for (let i = 0; i < 5; i++) { const a = i * 1.3; nuts.push(new THREE.SphereGeometry(0.15, 8, 6).translate(top.x + Math.cos(a) * 0.25, top.y - 0.25, top.z + Math.sin(a) * 0.25)); }
  return { wood: mergeGeometries([wood, ...nuts].map(g => { const n = g.index ? g.toNonIndexed() : g; return n; })), leaves: mergeGeometries(fronds) };
}

// leaf: broadleaf colours as [hue, saturation, lightness] (autumn, blossom); frost: snow on the pines;
// spots: { pine|broad|palm: [[x, z], …] } = trees at exact places (around a house), on top of the random ones
export class Forest {
  constructor(scene, terrain, { broad = 0, pine = 0, palm = 0, rocks = 0, seed = 3, shadows = true, leaf = null, frost = false, spots: fixed = {} } = {}) {
    this.trunks = [];   // [x, z, radius] for collisions
    const bark = proc('bark');
    const woodOf = color => triplanar(new THREE.MeshStandardMaterial({ color, roughness: 1 }), { map: bark.map, normalMap: bark.normalMap, scale: 0.9, normalScale: 1.4 });
    const woodMat = woodOf('#b9a48f'); let palmWood;
    const cardOf = (kind, vi) => kind === 'broad' && leaf?.length ? leafCard('broad:' + leaf[vi % leaf.length].join(':')) : kind === 'pine' && frost ? leafCard('pine:frost') : leafCard(kind);
    const leafMat = (kind, vi) => {
      const m = new THREE.MeshStandardMaterial({ map: cardOf(kind, vi), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.78, color: kind === 'pine' && !frost ? '#d8e6d0' : '#ffffff' });
      // WebGPU shadows don't read the colour map, so give them the leaf cut-out explicitly
      if (GPU.webgpu) m.castShadowNode = GPU.T.vec4(0, 0, 0, GPU.T.texture(m.map).a);
      return windPatch(m, kind === 'pine' ? 0.0016 : 0.004, 'leaf-' + kind);
    };
    const depth = (kind, vi) => new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: cardOf(kind, vi), alphaTest: 0.42, side: THREE.DoubleSide });
    const R = rng(seed);
    const place = (kind, count, variants) => {
      const own = (fixed?.[kind] || []).map(([x, z]) => [x, terrain.heightAt(x, z), z]); if (!count && !own.length) return;
      const spots = [];
      for (let tries = 0; spots.length < count && tries < count * 12; tries++) {
        const x = (R() - 0.5) * terrain.size * 0.94, z = (R() - 0.5) * terrain.size * 0.94;
        const y = terrain.scatterOK(x, z, kind);
        if (y != null) spots.push([x, y, z]);
      }
      for (const s of own) spots.splice(Math.floor(R() * (spots.length + 1)), 0, s);      // mixed in, so every kind of tree turns up near the house
      const per = Math.ceil(spots.length / variants.length);
      variants.forEach((geo, vi) => {
        const mine = spots.slice(vi * per, (vi + 1) * per);
        if (!mine.length) return;
        const mk = (g, mat, depthMat) => {
          const im = new THREE.InstancedMesh(g, mat, mine.length);
          im.castShadow = shadows; im.receiveShadow = true; if (depthMat && !GPU.webgpu) im.customDepthMaterial = depthMat;
          return im;
        };
        const wood = mk(geo.wood, kind === 'palm' ? palmWood ??= woodOf('#fff0d8') : woodMat), leaves = mk(geo.leaves, leafMat(kind, vi), depth(kind, vi));
        const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
        mine.forEach(([x, y, z], i) => {
          const k = 0.75 + R() * 0.6; q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), R() * Math.PI * 2); s.set(k, k * (0.9 + R() * 0.25), k);
          m.compose(new THREE.Vector3(x, y - 0.15, z), q, s); wood.setMatrixAt(i, m); leaves.setMatrixAt(i, m);
          this.trunks.push([x, z, 0.35 * k]);
        });
        wood.computeBoundingSphere(); leaves.computeBoundingSphere();
        scene.add(wood, leaves);
      });
    };
    place('broad', broad, [broadTree(11), broadTree(23), broadTree(37)]);
    place('pine', pine, [pineTree(5), pineTree(9)]);
    place('palm', palm, [palmTree(3), palmTree(8)]);
    if (rocks) {
      const geo = new THREE.IcosahedronGeometry(1, 3), p = geo.attributes.position, n = new THREE.Vector3();
      const nz = rng(99);
      const bumps = Array.from({ length: 6 }, () => [new THREE.Vector3(nz() - 0.5, nz() - 0.5, nz() - 0.5).normalize(), nz() * 0.25]);
      for (let i = 0; i < p.count; i++) { n.fromBufferAttribute(p, i); let d = 1; for (const [dir, a] of bumps) d += Math.max(0, n.dot(dir)) ** 3 * a; d -= Math.max(0, -n.y) * 0.3; p.setXYZ(i, n.x * d, n.y * d * 0.7, n.z * d); }
      geo.computeVertexNormals();
      const im = new THREE.InstancedMesh(geo, getMaterial('rock', '#9a948c'), rocks);
      im.castShadow = shadows; im.receiveShadow = true;
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();
      let k = 0;
      for (let tries = 0; k < rocks && tries < rocks * 10; tries++) {
        const x = (R() - 0.5) * terrain.size * 0.9, z = (R() - 0.5) * terrain.size * 0.9, y = terrain.heightAt(x, z);
        if (y < terrain.water + 0.5 || terrain.flats.some(f => Math.hypot(x - f.x, z - f.z) < f.r)) continue;
        const sc = 0.5 + R() ** 3 * 4; q.setFromEuler(new THREE.Euler(R(), R() * 6, R())); s.set(sc, sc * (0.6 + R() * 0.5), sc * (0.8 + R() * 0.4));
        m.compose(new THREE.Vector3(x, y + sc * 0.15, z), q, s); im.setMatrixAt(k++, m);
        if (sc > 1) this.trunks.push([x, z, sc * 0.8]);
      }
      im.count = k; im.computeBoundingSphere(); scene.add(im);
    }
  }
}
