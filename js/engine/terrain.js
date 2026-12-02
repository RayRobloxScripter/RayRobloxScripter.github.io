// Procedural terrain: island, alpine valley, desert canyon. One mesh with a splat shader that blends
// grass, sand, rock (on steep slopes, projected sideways so cliffs don't stretch) and snow by height and slope.
// heightAt() reads the same triangles the GPU draws, so players stand exactly on the visible ground.
import * as THREE from 'three';
import { simplex, fbm, ridged, smooth, lerp, clamp } from './noise.js';
import { proc, photo } from './textures.js';
import { GPU, valueNoise, ownShader } from './gpu.js';
import { ISLANDS, Y as AIR_Y, built } from '../worlds/airport-layout.js';

const TYPES = {
  island: { size: 1500, height: 95, water: 0, snow: 999 },
  alpine: { size: 1800, height: 260, water: 24, snow: 175 },
  desert: { size: 1600, height: 120, water: -999, snow: 999 },
  airfield: { size: 8400, height: 0, water: 0, snow: 999 },          // two long flat islands with a runway each (worlds/airport)
  flat: { size: 1200, height: 0, water: -3, snow: 999 },          // "Sculptable land": flat grass to shape in Studio
};
// Studio's terrain brushes save two grids in the world's env (world-space cells, so they don't depend on the
// graphics quality): sculpt = { c: cell size, d: { "ix,iz": height change at that grid point } } and
// paint = { c, d: { "ix,iz": [kind 0 grass | 1 sand | 2 rock | 3 snow, amount 0-1] } }.
export const PAINTS = ['grass', 'sand', 'rock', 'snow'];
const CELL = 4;

export class Terrain {
  constructor({ type = 'island', seed = 7, flats = [], segments = 300, ...over } = {}) {
    this.type = type;
    Object.assign(this, TYPES[type] || TYPES.island, over);
    this.seed = seed; this.flats = flats;
    this.n1 = simplex(seed); this.n2 = simplex(seed + 101); this.n3 = simplex(seed + 202);
    this.seg = segments; this.cell = this.size / segments; this.half = this.size / 2;
    this.loadEdits(over.sculpt, over.paint);
    this.build();
  }
  raw(x, z) {
    const { n1, n2, n3, height: H } = this;
    let h;
    if (this.type === 'airfield') {
      h = -30; const wob = n3(x * 0.0016, z * 0.0016) * 70 + n3(x * 0.006, z * 0.006) * 18;
      for (const I of ISLANDS) {
        const dx = Math.max(0, Math.abs(x - I.x) - I.a), dz = Math.max(0, Math.abs(z - I.z) - I.b), d = Math.hypot(dx, dz), land = smooth(330 + wob, 95 + wob * 0.2, d), away = smooth(60, 170, d);
        const back = smooth(90, 420, I.z - I.b - z) * smooth(1250, 500, Math.abs(x - I.x + 150)), hill = back * (60 + ridged(n1, x * 0.0021, z * 0.0021, 5) * 150) * smooth(1250, 620, I.z - I.b - z), hl = smooth(1150, 700, I.z - I.b - z + wob) * smooth(1300, 900, Math.abs(x - I.x)) * (z < I.z ? 1 : 0);
        h = Math.max(h, -30 + Math.max(land, hl * smooth(0, 60, I.z - I.b - z)) * (36 + away * (fbm(n2, x * 0.004, z * 0.004, 4) * 3.5 + hill)));
      }
      for (const [ix, iz, r2, t] of [[-250, -620, 190, 46], [320, 520, 150, 30], [-520, 900, 240, 70], [700, -1250, 260, 90], [-60, 1900, 300, 80]]) { const d = Math.hypot(x - ix, z - iz) + wob * 0.6; h = Math.max(h, -30 + smooth(r2, r2 * 0.2, d) * (30 + t * (0.5 + 0.5 * fbm(n1, x * 0.006, z * 0.006, 4)))); }
    } else if (this.type === 'alpine') {
      const d = Math.hypot(x * 0.9, z) / (this.size * 0.5);
      const valley = smooth(0.05, 0.55, d + n3(x * 0.003, z * 0.003) * 0.12);
      const peaks = ridged(n1, x * 0.0018, z * 0.0018, 6);
      h = this.water - 14 + valley * (peaks * H * 1.05 + fbm(n2, x * 0.004, z * 0.004, 4) * 18 + 14) + fbm(n2, x * 0.02, z * 0.02, 3) * 1.5;
    } else if (this.type === 'desert') {
      const dunes = (Math.sin(x * 0.03 + n2(x * 0.004, z * 0.004) * 4) * 0.5 + 0.5) * 6 + fbm(n1, x * 0.006, z * 0.006, 4) * 10;
      const m = fbm(n3, x * 0.0022, z * 0.0022, 5) * 0.5 + 0.5;
      const mesa = smooth(0.56, 0.6, m) * H * 0.75 + smooth(0.7, 0.72, m) * H * 0.3;
      h = dunes + mesa + fbm(n1, x * 0.05, z * 0.05, 2) * 0.6;
    } else {
      const d = Math.hypot(x, z) / (this.size * 0.4);
      const mask = smooth(1.05 + n3(x * 0.0021, z * 0.0021) * 0.28, 0.5, d);
      const base = fbm(n1, x * 0.0019, z * 0.0019, 6) * 0.5 + 0.5;
      const mount = ridged(n2, x * 0.0023 + 3.1, z * 0.0023 - 7.7, 5) * smooth(0.35, 0.75, base);
      h = (base * 0.32 + mount * 0.85) * H * mask + (1 - mask) * -22 + mask * 2.5 + fbm(n3, x * 0.03, z * 0.03, 3) * 0.8;
    }
    if (this.type === 'flat') h = 0;
    for (const f of this.flats) {           // flattened areas for towns, cabins, spawn
      const t = smooth(f.r, f.r + (f.fall || 60), Math.hypot(x - f.x, z - f.z));
      h = lerp(f.h, h, t);
    }
    return this.sd.size ? h + this.sculptAt(x, z) : h;
  }
  // ---------- Studio edits (sculpt + paint) ----------
  loadEdits(sculpt, paint) {
    this.ec = CELL;
    this.sd = new Map(Object.entries(sculpt?.d || {}).map(([k, v]) => [k, Number(v) || 0]));
    this.pd = new Map(Object.entries(paint?.d || {}).filter(([, v]) => Array.isArray(v)));
  }
  // the sculpt grid, smoothly interpolated between its points
  sculptAt(x, z) {
    const c = this.ec, fx = x / c, fz = z / c, ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz, g = (a, b) => this.sd.get(a + ',' + b) || 0;
    return (g(ix, iz) * (1 - tx) + g(ix + 1, iz) * tx) * (1 - tz) + (g(ix, iz + 1) * (1 - tx) + g(ix + 1, iz + 1) * tx) * tz;
  }
  // what to save in env.sculpt / env.paint
  edits() {
    const d = {}, p = {};
    for (const [k, v] of this.sd) if (Math.abs(v) >= 0.01) d[k] = Math.round(v * 100) / 100;
    for (const [k, v] of this.pd) if (v[1] >= 0.02) p[k] = [v[0], Math.round(v[1] * 100) / 100];
    return { sculpt: Object.keys(d).length ? { c: this.ec, d } : null, paint: Object.keys(p).length ? { c: this.ec, d: p } : null };
  }
  // recompute the drawn ground in a box (world x/z), after the sculpt grid changed
  reshape(x0 = -this.half, z0 = -this.half, x1 = this.half, z1 = this.half, normals = true) {
    const n = this.seg + 1, pos = this.geometry.attributes.position;
    const i0 = Math.max(0, Math.floor((x0 + this.half) / this.cell)), i1 = Math.min(this.seg, Math.ceil((x1 + this.half) / this.cell));
    const j0 = Math.max(0, Math.floor((z0 + this.half) / this.cell)), j1 = Math.min(this.seg, Math.ceil((z1 + this.half) / this.cell));
    for (let iz = j0; iz <= j1; iz++) for (let ix = i0; ix <= i1; ix++) {
      const i = iz * n + ix, h = this.raw(-this.half + ix * this.cell, -this.half + iz * this.cell);
      this.heights[i] = h; pos.setY(i, h);
    }
    pos.needsUpdate = true;
    if (normals) { this.geometry.computeVertexNormals(); this.geometry.computeBoundingSphere(); }
  }
  // the paint texture: one texel per cell (red = grass, green = sand, blue = rock, alpha = snow)
  paintTexture() {
    const W = Math.ceil(this.size / this.ec) + 2, o = Math.ceil(this.half / this.ec) + 1;
    if (!this.ptex) {
      this.ptex = new THREE.DataTexture(new Uint8Array(W * W * 4), W, W, THREE.RGBAFormat);
      this.ptex.magFilter = this.ptex.minFilter = THREE.LinearFilter; this.ptex.generateMipmaps = false;
      this.pW = W; this.pO = o;
    }
    return this.ptex;
  }
  repaint(cells = null) {
    const t = this.paintTexture(), data = t.image.data, W = this.pW, o = this.pO;
    const write = k => {
      const [ix, iz] = k.split(',').map(Number), tx = ix + o, tz = iz + o; if (tx < 0 || tz < 0 || tx >= W || tz >= W) return;
      const i = (tz * W + tx) * 4, v = this.pd.get(k);
      data[i] = data[i + 1] = data[i + 2] = data[i + 3] = 0;
      if (v) data[i + v[0]] = Math.round(Math.min(1, v[1]) * 255);
    };
    if (cells) cells.forEach(write); else { data.fill(0); for (const k of this.pd.keys()) write(k); }
    t.needsUpdate = true;
  }
  // replace all edits (undo / redo, or loading)
  setEdits(sculpt, paint) { this.loadEdits(sculpt, paint); this.reshape(); this.repaint(); }
  build() {
    const s = this.seg, n = s + 1;
    this.heights = new Float32Array(n * n);
    const geo = new THREE.PlaneGeometry(this.size, this.size, s, s).rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) {
      const i = iz * n + ix, x = -this.half + ix * this.cell, z = -this.half + iz * this.cell, h = this.raw(x, z);
      this.heights[i] = h; pos.setY(i, h);
    }
    geo.computeVertexNormals();
    this.geometry = geo;
    this.material = this.makeMaterial();
    this.repaint();
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.receiveShadow = true; this.mesh.castShadow = true; this.mesh.name = 'Terrain';
  }
  // exact height of the drawn triangles at (x, z)
  heightAt(x, z) {
    const fx = (x + this.half) / this.cell, fz = (z + this.half) / this.cell;
    if (fx < 0 || fz < 0 || fx >= this.seg || fz >= this.seg) return -60;
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz, n = this.seg + 1, H = this.heights;
    const a = H[iz * n + ix], b = H[(iz + 1) * n + ix], c = H[(iz + 1) * n + ix + 1], d = H[iz * n + ix + 1];
    return tx + tz <= 1 ? a + (d - a) * tx + (b - a) * tz : c + (b - c) * (1 - tx) + (d - c) * (1 - tz);
  }
  normalAt(x, z, out = new THREE.Vector3()) {
    const e = this.cell;
    return out.set(this.heightAt(x - e, z) - this.heightAt(x + e, z), 2 * e, this.heightAt(x, z - e) - this.heightAt(x, z + e)).normalize();
  }
  // how "grassy" a spot is (0..1) — used for grass blades and trees
  grassAt(x, z) {
    if (this.type === 'desert' || (this.type === 'airfield' && built(x, z))) return 0;
    const h = this.heightAt(x, z), up = this.normalAt(x, z).y;
    return smooth(this.water + 2.2, this.water + 4.5, h) * smooth(0.8, 0.9, up) * (1 - smooth(this.snow - 30, this.snow - 8, h));
  }
  makeMaterial() {
    const desert = this.type === 'desert';
    const g = desert ? proc('sand') : { map: photo('textures/terrain/grasslight-big.jpg', 'grass'), normalMap: proc('grass').normalMap };
    const rock = proc('rock'), sand = proc('sand'), snow = proc('snow');
    const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, color: this.tint?.all || '#ffffff' });
    const u = {
      tG: { value: g.map }, tGN: { value: g.normalMap }, tR: { value: rock.map }, tRN: { value: rock.normalMap },
      tS: { value: sand.map }, tSN: { value: sand.normalMap }, tW: { value: snow.map },
      uWater: { value: this.water }, uSnow: { value: this.snow },
      tP: { value: this.paintTexture() }, uPaint: { value: new THREE.Vector3(this.ec, this.pO, this.pW) },
      uGTint: { value: new THREE.Color(this.tint?.grass || (desert ? '#e2b48a' : '#ffffff')) }, uRTint: { value: new THREE.Color(this.tint?.rock ? this.tint.rock : desert ? '#c27a52' : this.type === 'alpine' ? '#a9a6a4' : '#b8aa98') },
    };
    m.userData.u = u;
    if (GPU.webgpu) return terrainNodes(m, u);
    m.customProgramCacheKey = () => 'terrain';
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTP; varying vec3 vTN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTP = (modelMatrix * vec4(transformed,1.0)).xyz; vTN = normalize(mat3(modelMatrix) * objectNormal);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vTP; varying vec3 vTN;
        uniform sampler2D tG, tGN, tR, tRN, tS, tSN, tW, tP; uniform float uWater, uSnow; uniform vec3 uGTint, uRTint, uPaint;
        float tHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float tNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(tHash(i), tHash(i+vec2(1,0)), f.x), mix(tHash(i+vec2(0,1)), tHash(i+vec2(1,1)), f.x), f.y); }
        vec4 tRock(sampler2D t, vec3 w){ return texture2D(t, vTP.zy*0.06)*w.x + texture2D(t, vTP.xz*0.06)*w.y + texture2D(t, vTP.xy*0.06)*w.z; }
        float wSand, wRock, wSnow; vec3 tw;`)
        .replace('#include <map_fragment>', `
        tw = pow(abs(vTN), vec3(4.0)); tw /= (tw.x + tw.y + tw.z);
        float slope = 1.0 - vTN.y, h = vTP.y;
        float nz = tNoise(vTP.xz * 0.05) * 0.6 + tNoise(vTP.xz * 0.21) * 0.4;
        wSand = 1.0 - smoothstep(uWater + 1.4, uWater + 3.6 + nz * 2.0, h);
        wRock = smoothstep(0.22, 0.42, slope + (nz - 0.5) * 0.12);
        wSnow = smoothstep(uSnow - 10.0, uSnow + 6.0, h + nz * 18.0) * (1.0 - smoothstep(0.45, 0.62, slope));
        vec2 guv = vTP.xz * 0.11;
        vec3 grass = texture2D(tG, guv).rgb * 0.6 + texture2D(tG, guv * 0.21 + 0.3).rgb * 0.4;
        grass *= uGTint * mix(0.78, 1.12, nz);
        vec3 sand = texture2D(tS, vTP.xz * 0.09).rgb;
        sand *= mix(1.0, 0.62, 1.0 - smoothstep(uWater - 0.4, uWater + 0.9, h));   // wet sand at the waterline
        vec3 rock = tRock(tR, tw).rgb * uRTint * 1.25;
        vec3 snow = texture2D(tW, vTP.xz * 0.08).rgb;
        vec3 col = mix(grass, sand, wSand); col = mix(col, rock, wRock); col = mix(col, snow, wSnow);
        // painted in Studio: grass / sand / rock / snow on top
        vec4 pw = texture2D(tP, (vTP.xz / uPaint.x + uPaint.y) / uPaint.z); float pt = pw.r + pw.g + pw.b + pw.a;
        if (pt > 0.004) col = mix(col, (grass * pw.r + sand * pw.g + rock * pw.b + snow * pw.a) / pt, clamp(pt, 0.0, 1.0));
        diffuseColor.rgb *= col;`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(mix(0.93, 0.97, wRock), 0.5, wSnow);
        roughnessFactor = mix(roughnessFactor, 0.35, (1.0 - smoothstep(uWater - 0.4, uWater + 0.9, vTP.y)) * wSand);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec3 gn = texture2D(tGN, vTP.xz * 0.11).xyz * 2.0 - 1.0;
          vec3 sn = texture2D(tSN, vTP.xz * 0.09).xyz * 2.0 - 1.0;
          vec3 rx = texture2D(tRN, vTP.zy*0.06).xyz*2.0-1.0, ry = texture2D(tRN, vTP.xz*0.06).xyz*2.0-1.0, rz = texture2D(tRN, vTP.xy*0.06).xyz*2.0-1.0;
          vec3 rp = vec3(0.0, rx.y, rx.x) * tw.x + vec3(ry.x, 0.0, ry.y) * tw.y + vec3(rz.x, rz.y, 0.0) * tw.z;
          vec3 fp = vec3(gn.x, 0.0, gn.y) * (1.0 - wSand) + vec3(sn.x, 0.0, sn.y) * wSand;
          vec3 p = mix(fp * 0.7, rp * 1.4, wRock) * (1.0 - wSnow * 0.7);
          normal = normalize(normal + (viewMatrix * vec4(p, 0.0)).xyz); }`);
    };
    return m;
  }
  // a random spot that suits a tree/rock: returns null if unsuitable
  scatterOK(x, z, kind) {
    const h = this.heightAt(x, z), up = this.normalAt(x, z).y;
    if (h < this.water + 3 || up < 0.86) return null;
    if (kind === 'pine' && h > Math.max(this.snow, 175) + 20) return null;
    if (kind === 'palm' && h > 22) return null;
    if (kind === 'broad' && ((this.type !== 'island' && this.type !== 'airfield') || h > 70)) return null;
    if (this.type === 'airfield') { for (const I of ISLANDS) if (Math.abs(x - I.x) < I.a + 40 && Math.abs(z - I.z) < I.b + 10) return null; }
    for (const f of this.flats) if (Math.hypot(x - f.x, z - f.z) < f.r + 6) return null;
    return h;
  }
}

// WebGPU: the same splat shader as nodes (grass / sand / rock / snow by height and slope)
function terrainNodes(m, u) {
  const { texture, positionWorld: P, normalWorldGeometry: N, normalViewGeometry, vec3, vec4, pow, abs, mix, smoothstep, float, uniform, normalize, cameraViewMatrix, materialColor } = GPU.T;
  const noise = valueNoise();
  const water = uniform(u.uWater.value), snowH = uniform(u.uSnow.value), gt = uniform(u.uGTint.value), rt = uniform(u.uRTint.value);
  const tw0 = pow(abs(N), vec3(4)), tw = tw0.div(tw0.x.add(tw0.y).add(tw0.z));
  const slope = float(1).sub(N.y), h = P.y;
  const nz = noise(P.xz.mul(0.05)).mul(0.6).add(noise(P.xz.mul(0.21)).mul(0.4));
  const wSand = float(1).sub(smoothstep(water.add(1.4), water.add(3.6).add(nz.mul(2)), h));
  const wRock = smoothstep(0.22, 0.42, slope.add(nz.sub(0.5).mul(0.12)));
  const wSnow = smoothstep(snowH.sub(10), snowH.add(6), h.add(nz.mul(18))).mul(float(1).sub(smoothstep(0.45, 0.62, slope)));
  const wet = float(1).sub(smoothstep(water.sub(0.4), water.add(0.9), h));
  const rock3 = t => texture(t, P.zy.mul(0.06)).mul(tw.x).add(texture(t, P.xz.mul(0.06)).mul(tw.y)).add(texture(t, P.xy.mul(0.06)).mul(tw.z));
  const guv = P.xz.mul(0.11);
  const grass = texture(u.tG.value, guv).rgb.mul(0.6).add(texture(u.tG.value, guv.mul(0.21).add(0.3)).rgb.mul(0.4)).mul(gt).mul(mix(0.78, 1.12, nz));
  const sand = texture(u.tS.value, P.xz.mul(0.09)).rgb.mul(mix(1, 0.62, wet));
  const rock = rock3(u.tR.value).rgb.mul(rt).mul(1.25);
  const snow = texture(u.tW.value, P.xz.mul(0.08)).rgb;
  const col0 = mix(mix(mix(grass, sand, wSand), rock, wRock), snow, wSnow);
  // painted in Studio (see Terrain.repaint)
  const pu = uniform(u.uPaint.value), pw = texture(u.tP.value, P.xz.div(pu.x).add(pu.y).div(pu.z)), pt = pw.r.add(pw.g).add(pw.b).add(pw.a);
  const pc = grass.mul(pw.r).add(sand.mul(pw.g)).add(rock.mul(pw.b)).add(snow.mul(pw.a)).div(pt.max(0.004));
  const col = mix(col0, pc, pt.clamp(0, 1));
  m.colorNode = materialColor.mul(vec4(col, 1));
  m.roughnessNode = mix(mix(mix(0.93, 0.97, wRock), 0.5, wSnow), 0.35, wet.mul(wSand));
  const n2 = (t, k) => texture(t, k).xyz.mul(2).sub(1);
  const gn = n2(u.tGN.value, guv), sn = n2(u.tSN.value, P.xz.mul(0.09));
  const rx = n2(u.tRN.value, P.zy.mul(0.06)), ry = n2(u.tRN.value, P.xz.mul(0.06)), rz = n2(u.tRN.value, P.xy.mul(0.06));
  const rp = vec3(0, rx.y, rx.x).mul(tw.x).add(vec3(ry.x, 0, ry.y).mul(tw.y)).add(vec3(rz.x, rz.y, 0).mul(tw.z));
  const fp = vec3(gn.x, 0, gn.y).mul(float(1).sub(wSand)).add(vec3(sn.x, 0, sn.y).mul(wSand));
  const p = mix(fp.mul(0.7), rp.mul(1.4), wRock).mul(float(1).sub(wSnow.mul(0.7)));
  m.normalNode = normalize(normalViewGeometry.add(cameraViewMatrix.mul(vec4(p, 0)).xyz));
  return ownShader(m);
}
