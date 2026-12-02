// Procedural, seamless PBR textures drawn on canvases (colour + normal + roughness), plus photo textures
// loaded from the three.js examples (with a procedural fallback if a download fails).
import * as THREE from 'three';
import { tileNoise, rng, clamp, smooth } from './noise.js';
import { asset, assetBackup } from '../core/config.js';

const cache = new Map();
let anisotropy = 8;
export const setAnisotropy = a => { anisotropy = a; cache.forEach(set => Object.values(set).forEach(t => t && t.isTexture && (t.anisotropy = a, t.needsUpdate = true))); };

function canvasFrom(size, fill) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), img = g.createImageData(size, size);
  fill(img.data); g.putImageData(img, 0, 0); return c;
}
function tex(canvas, srgb) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = anisotropy;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return t;
}
// height field (0..1) → tangent-space normal map
function normalFrom(h, size, strength) {
  return canvasFrom(size, d => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const l = h[y * size + (x - 1 + size) % size], rr = h[y * size + (x + 1) % size];
      const u = h[((y - 1 + size) % size) * size + x], dn = h[((y + 1) % size) * size + x];
      let nx = (l - rr) * strength, ny = (u - dn) * strength, nz = 1;
      const len = Math.hypot(nx, ny, nz); nx /= len; ny /= len; nz /= len;
      const i = (y * size + x) * 4;
      d[i] = (nx * 0.5 + 0.5) * 255; d[i + 1] = (ny * 0.5 + 0.5) * 255; d[i + 2] = (nz * 0.5 + 0.5) * 255; d[i + 3] = 255;
    }
  });
}
function grey(v, size, map = x => x) { return canvasFrom(size, d => { for (let i = 0; i < v.length; i++) { const c = clamp(map(v[i]), 0, 1) * 255; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = c; d[i * 4 + 3] = 255; } }); }
function colored(h, size, colorAt) {
  return canvasFrom(size, d => { for (let i = 0; i < h.length; i++) { const [r, g, b] = colorAt(h[i], i % size, (i / size) | 0); d[i * 4] = r; d[i * 4 + 1] = g; d[i * 4 + 2] = b; d[i * 4 + 3] = 255; } });
}
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// Each generator returns { map, normalMap, roughnessMap } (roughness stored in the green channel, like glTF)
const GEN = {
  concrete(s) {
    const n = tileNoise(s, 4, 6, 11), f = tileNoise(s, 32, 3, 12), st = tileNoise(s, 2, 3, 13);
    const h = n.map((v, i) => v * 0.6 + f[i] * 0.4 - (f[i] > 0.78 ? 0.25 : 0));
    return { map: colored(h, s, (v, x, y) => { const k = 150 + v * 60 - st[y * s + x] * 35; return [k, k * 0.98, k * 0.95]; }), normal: normalFrom(h, s, 3), rough: grey(n, s, v => 0.75 + v * 0.25) };
  },
  rock(s) {
    const a = tileNoise(s, 4, 7, 21), b = tileNoise(s, 16, 4, 22), c = tileNoise(s, 8, 5, 23);
    const h = a.map((v, i) => v * 0.55 + b[i] * 0.3 + Math.pow(1 - Math.abs(c[i] * 2 - 1), 8) * -0.35);
    return { map: colored(h, s, v => mix3([72, 66, 60], [150, 142, 130], clamp(v * 1.3 - 0.1, 0, 1))), normal: normalFrom(h, s, 6), rough: grey(h, s, v => 0.95 - v * 0.2) };
  },
  sand(s) {
    const a = tileNoise(s, 32, 3, 31), w = tileNoise(s, 3, 4, 32);
    const h = a.map((v, i) => { const x = i % s, y = (i / s) | 0; return v * 0.35 + (Math.sin((x / s * 14 + w[i] * 3) * Math.PI * 2) * 0.5 + 0.5) * 0.4 + w[i] * 0.25 + 0 * y; });
    return { map: colored(h, s, v => mix3([182, 160, 120], [222, 203, 160], v)), normal: normalFrom(h, s, 2.2), rough: grey(h, s, () => 0.92) };
  },
  snow(s) {
    const a = tileNoise(s, 8, 6, 41), sp = tileNoise(s, 64, 2, 42);
    const h = a.map((v, i) => v * 0.8 + sp[i] * 0.2);
    return { map: colored(h, s, v => mix3([206, 216, 232], [250, 252, 255], v)), normal: normalFrom(h, s, 1.6), rough: grey(sp, s, v => 0.55 + v * 0.35) };
  },
  asphalt(s) {
    const a = tileNoise(s, 64, 3, 51), b = tileNoise(s, 4, 5, 52);
    const h = a.map((v, i) => v * 0.7 + b[i] * 0.3);
    return { map: colored(h, s, (v, x, y) => { const sp = a[y * s + x] > 0.72 ? 34 : 0, k = 78 + v * 36 + sp - b[y * s + x] * 14; return [k, k, k * 1.03]; }), normal: normalFrom(a, s, 2.5), rough: grey(b, s, v => 0.55 + v * 0.4) };
  },
  marble(s) {
    const w = tileNoise(s, 3, 6, 61), f = tileNoise(s, 16, 3, 62);
    const h = w.map((v, i) => { const x = i % s, y = (i / s) | 0; const t = Math.sin((x / s + y / s * 0.6) * Math.PI * 6 + v * 9); return Math.pow(1 - Math.abs(t), 12) * 0.8 + f[i] * 0.2; });
    return { map: colored(h, s, v => mix3([238, 236, 232], [120, 118, 125], clamp(v, 0, 1))), normal: normalFrom(h, s, 0.4), rough: grey(f, s, v => 0.08 + v * 0.1) };
  },
  bark(s) {
    const a = tileNoise(s, 4, 6, 71), r = rng(72);
    const h = new Float32Array(s * s);
    const cols = Array.from({ length: s }, () => r());
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { const i = y * s + x, c = cols[(x + Math.floor(a[i] * 30)) % s]; h[i] = c * 0.5 + a[(x * 7 % s) + ((y >> 3) % s) * s] * 0.5; }
    return { map: colored(h, s, v => mix3([46, 34, 26], [112, 92, 72], v)), normal: normalFrom(h, s, 7), rough: grey(h, s, () => 0.95) };
  },
  wood(s) {
    const w = tileNoise(s, 2, 5, 81), f = tileNoise(s, 32, 2, 82);
    const h = w.map((v, i) => { const x = i % s; return (Math.sin((x / s * 18 + v * 6) * Math.PI) * 0.5 + 0.5) * 0.7 + f[i] * 0.3; });
    return { map: colored(h, s, v => mix3([96, 60, 34], [170, 120, 74], v)), normal: normalFrom(h, s, 1.2), rough: grey(f, s, v => 0.55 + v * 0.3) };
  },
  brick(s) {
    const n = tileNoise(s, 16, 4, 91), r = rng(92);
    const rows = 8, cols = 4, bh = s / rows, bw = s / cols, tint = Array.from({ length: rows * cols * 2 }, () => r());
    const h = new Float32Array(s * s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const row = Math.floor(y / bh), off = row % 2 ? bw / 2 : 0, bx = (x + off) % bw, by = y % bh;
      const mortar = bx < 3 || by < 3; h[y * s + x] = mortar ? 0.1 + n[y * s + x] * 0.1 : 0.7 + n[y * s + x] * 0.3;
    }
    return { map: colored(h, s, (v, x, y) => { if (v < 0.3) return [168, 162, 150]; const row = Math.floor(y / bh), off = row % 2 ? bw / 2 : 0, t = tint[row * cols * 2 + Math.floor((x + off) / bw)]; return mix3([120, 52, 38], [178, 92, 66], t * 0.7 + v * 0.3); }), normal: normalFrom(h, s, 4), rough: grey(h, s, v => v < 0.3 ? 0.98 : 0.85) };
  },
  metal(s) {
    const a = tileNoise(s, 4, 4, 101);
    const h = new Float32Array(s * s), r = rng(102), lines = Array.from({ length: s }, () => r());
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) h[y * s + x] = lines[y] * 0.6 + a[y * s + x] * 0.4;
    return { map: grey(h, s, v => 0.75 + v * 0.25), normal: normalFrom(h, s, 0.6), rough: grey(h, s, v => 0.22 + v * 0.18) };
  },
  grass(s) {
    const a = tileNoise(s, 16, 5, 111), b = tileNoise(s, 64, 2, 112), c = tileNoise(s, 3, 4, 113);
    const h = a.map((v, i) => v * 0.5 + b[i] * 0.5);
    return { map: colored(h, s, (v, x, y) => mix3([46, 72, 24], [118, 140, 52], clamp(v * 0.8 + c[y * s + x] * 0.4 - 0.1, 0, 1))), normal: normalFrom(b, s, 2), rough: grey(h, s, () => 0.9) };
  },
  fabric(s) {
    const n = tileNoise(s, 8, 3, 121);
    const h = new Float32Array(s * s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) h[y * s + x] = ((Math.sin(x * 1.6) + Math.sin(y * 1.6)) * 0.25 + 0.5) * 0.7 + n[y * s + x] * 0.3;
    return { map: grey(h, s, v => 0.75 + v * 0.25), normal: normalFrom(h, s, 1.5), rough: grey(h, s, () => 0.95) };
  },
};

export function proc(kind, size = 512) {
  const key = kind + size;
  if (cache.has(key)) return cache.get(key);
  const g = GEN[kind](size);
  const set = { map: tex(g.map, true), normalMap: tex(g.normal, false), roughnessMap: g.rough ? tex(g.rough, false) : null };
  cache.set(key, set);
  return set;
}

// Photo textures from the three.js examples, replacing a procedural stand-in when they arrive.
const loader = new THREE.TextureLoader();
loader.setCrossOrigin('anonymous');
export function photo(path, fallbackKind, slot = 'map') {
  const key = 'photo:' + path;
  if (cache.has(key)) return cache.get(key).t;
  const fb = proc(fallbackKind)[slot];
  const t = fb.clone(); t.needsUpdate = true;
  const set = { t };
  cache.set(key, set);
  // its own Source: clones share one, so setting t.image would also change every other photo with the same stand-in
  const apply = img => { t.dispose(); t.source = new THREE.Source(img); t.needsUpdate = true; };
  loader.load(asset(path), x => apply(x.image), undefined, () => loader.load(assetBackup(path), x => apply(x.image)));
  return t;
}

// Leaf / pine-needle cards (alpha cut-outs) for trees
// kind: broad, pine, palm, 'broad:hue:saturation:lightness' (autumn, blossom), 'pine:frost'
export function leafCard(kind = 'broad', size = 256) {
  const key = 'leaf:' + kind;
  if (cache.has(key)) return cache.get(key).t;
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), R = rng(kind.startsWith('broad') ? 7 : 9), [type, a1, a2, a3] = kind.split(':');
  if (type === 'palm') {          // one frond: a rib with leaflets on both sides (the base at the bottom)
    g.lineCap = 'round'; g.strokeStyle = '#7d8a3c'; g.lineWidth = size * 0.02; g.beginPath(); g.moveTo(size / 2, size); g.lineTo(size / 2, size * 0.03); g.stroke();
    for (let i = 0; i < 64; i++) { const t = i / 64, y = size * (0.97 - t * 0.93), s = i % 2 ? 1 : -1, len = size * 0.47 * Math.sin(Math.PI * (0.12 + t * 0.82)) ** 0.6; g.strokeStyle = `hsl(${82 + R() * 22} ${48 + R() * 12}% ${24 + R() * 16}%)`; g.lineWidth = size * 0.02; g.beginPath(); g.moveTo(size / 2, y); g.lineTo(size / 2 + s * len, y - size * 0.07); g.stroke(); }
  } else if (type === 'broad') {
    for (let i = 0; i < 46; i++) {
      const x = size * (0.12 + R() * 0.76), y = size * (0.12 + R() * 0.76), l = size * (0.08 + R() * 0.07), a = R() * Math.PI * 2;
      const tinted = a1 != null, hue = tinted ? +a1 + (R() - 0.5) * 16 : 85 + R() * 30, light = tinted ? +a3 + (R() - 0.5) * 18 : 22 + R() * 22, sat = tinted ? +a2 : 55;
      g.save(); g.translate(x, y); g.rotate(a);
      const grd = g.createLinearGradient(-l, 0, l, 0);
      grd.addColorStop(0, `hsl(${hue} ${sat}% ${light - 8}%)`); grd.addColorStop(1, `hsl(${hue} ${sat + 5}% ${light + 8}%)`);
      g.fillStyle = grd; g.beginPath(); g.ellipse(0, 0, l, l * 0.42, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = `hsla(${hue} 40% ${light + 18}% / .5)`; g.lineWidth = 1; g.beginPath(); g.moveTo(-l, 0); g.lineTo(l, 0); g.stroke();
      g.restore();
    }
  } else {
    g.lineCap = 'round';
    for (let i = 0; i < 9; i++) {
      const y0 = size * (0.1 + i * 0.09);
      g.strokeStyle = `hsl(${120 + R() * 20} 35% ${16 + R() * 10}%)`; g.lineWidth = 3;
      g.beginPath(); g.moveTo(size * 0.5, y0); g.lineTo(size * 0.5, y0 + size * 0.1); g.stroke();
      for (let k = 0; k < 26; k++) {
        const t = k / 26, sx = size * 0.5, sy = y0 + t * size * 0.1, side = k % 2 ? 1 : -1, len = size * (0.16 + R() * 0.12) * (1 - i * 0.05);
        const snowy = a1 === 'frost' && R() < 0.62; g.strokeStyle = snowy ? `hsl(205 25% ${82 + R() * 16}%)` : `hsl(${115 + R() * 30} 40% ${14 + R() * 16}%)`; g.lineWidth = snowy ? 2.6 : 1.6;
        g.beginPath(); g.moveTo(sx, sy); g.lineTo(sx + side * len, sy + len * 0.45); g.stroke();
      }
    }
  }
  const t = tex(c, true); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  cache.set(key, { t });
  return t;
}

// Building facades: dark glass with window frames; an emissive map with randomly lit windows.
export function facade(seed = 1, size = 512) {
  const key = 'facade:' + seed;
  if (cache.has(key)) return cache.get(key);
  const R = rng(seed), cols = 8, rows = 8, cw = size / cols, rh = size / rows;
  const col = document.createElement('canvas'), emi = document.createElement('canvas'); col.width = col.height = emi.width = emi.height = size;
  const g = col.getContext('2d'), e = emi.getContext('2d');
  g.fillStyle = '#2b2f36'; g.fillRect(0, 0, size, size); e.fillStyle = '#000'; e.fillRect(0, 0, size, size);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const px = x * cw + 3, py = y * rh + 4, w = cw - 6, h = rh - 8;
    const glass = g.createLinearGradient(px, py, px + w, py + h); glass.addColorStop(0, '#1c2430'); glass.addColorStop(1, '#364254');
    g.fillStyle = glass; g.fillRect(px, py, w, h);
    if (R() < 0.3) { const warm = R() < 0.7; e.fillStyle = warm ? `hsl(${35 + R() * 15} 80% ${45 + R() * 25}%)` : `hsl(${190 + R() * 30} 60% ${55 + R() * 20}%)`; e.globalAlpha = 0.45 + R() * 0.55; e.fillRect(px, py, w, h); e.globalAlpha = 1; }
  }
  const set = { map: tex(col, true), emissiveMap: tex(emi, true) };
  cache.set(key, set);
  return set;
}
