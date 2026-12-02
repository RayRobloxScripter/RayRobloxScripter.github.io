// The Sync Air jet: a 36-metre twin-engine airliner you can walk around in. Outside: fuselage with real window holes,
// swept wings with flaps, slats' worth of shine, spoilers and ailerons, turbofans, folding landing gear, doors and stairs.
// Inside: cockpit with working screens, 12 business and 96 economy seats with screens, tray tables and window blinds,
// two bathrooms and a galley with ovens. Built once; every plane in the world is a copy that shares the geometry.
// Plane space: +z = nose, +x = the left side, y = 0 in the middle of the fuselage.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Kit, scan, paintMat, glassMat, canvasTex } from './craft-kit.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = THREE.MathUtils.clamp, PI = Math.PI;
export const NOSE = 17, TAIL = -19.5, LEN = NOSE - TAIL, FLOOR = -0.55, GEAR = 3.95, SPAN = 17.1;      // GEAR = ground to the middle of the fuselage
export const DOORS = [{ z: 11.7, name: 'front', w: 1.1 }, { z: -10.6, name: 'rear', w: 1.1 }];         // both on the left (+x) side
const NAVY = '#0b1f4b', CYAN = '#19a9f5', WHITE = '#f6f8fa';

/* ---------- seats ---------- */
export const LAVS = [[10.95, 9.53], [-7.78, -8.9]];
// hip = where your hips go, door = where you stand up (in the aisle)
export const PLANE_SEATS = [], BIZ = 3, ECO = 16, rowZ = r => (r < BIZ ? 8.75 - r * 1.0 : 5.72 - (r - BIZ) * 0.84), ROWS = BIZ + ECO;
const seat = (name, x, y, z, yaw, dx, dz, o = {}) => PLANE_SEATS.push({ name, hip: V(x, y, z), yaw, door: V(dx, FLOOR, dz), ...o });
seat('captain’s seat', 0.56, FLOOR + 0.56, 13.62, 0, 0, 12.95, { drive: true, crew: true });
seat('first officer’s seat', -0.56, FLOOR + 0.56, 13.62, 0, 0, 12.95, { crew: true });
for (let r = 0; r < ROWS; r++) for (const [l, x] of r < BIZ ? [['A', 1.5], ['C', 0.8], ['D', -0.8], ['F', -1.5]] : [['A', 1.6], ['B', 1.14], ['C', 0.68], ['D', -0.68], ['E', -1.14], ['F', -1.6]]) seat(`seat ${r + 1}${l}`, x, FLOOR + 0.5, rowZ(r), 0, 0, rowZ(r) + 0.05, { row: r, l, biz: r < BIZ, pax: true });
seat('crew seat', 0.95, FLOOR + 0.5, -9.0, PI, 0, -9.6, { crew: true });
LAVS.forEach(([zf, zb], i) => seat('toilet', -1.36, FLOOR + 0.47, zb + 0.4, PI / 2, -0.85, (zf + zb) / 2, { lav: i }));
export const PAX = PLANE_SEATS.filter(s => s.pax).length;

/* ---------- the shape of the fuselage ---------- */
export function shape(z) {
  if (z > 11.8) {
    const s = clamp((NOSE - z) / 5.2, 0, 1), c = -0.55;
    return { w: 2.05 * (1 - (1 - s) ** 2) ** 0.55, t: c + (2.1 - c) * (1 - (1 - s) ** 1.75) ** 0.72, b: c + (-2.1 - c) * (1 - (1 - s) ** 2.6) ** 0.5 };
  }
  const s = clamp((-9.5 - z) / 10, 0, 1);
  return { w: 2.05 * (1 - s ** 1.7 * 0.88), t: 2.1 - 0.35 * s * s, b: -2.1 + 3.3 * s ** 1.5 };
}
// angle 0 = left side, π/2 = top, π = right side
const onHull = (z, a, off = 0) => { const s = shape(z), c = (s.t + s.b) / 2, h = (s.t - s.b) / 2; return [Math.cos(a) * Math.max(0.001, s.w + off), c + Math.sin(a) * Math.max(0.001, h + off), z]; };
const uOf = z => (z - TAIL) / LEN;
function hull(z0, z1, rings, off = 0, a0 = 0, a1 = PI * 2, around = 72) {
  const pos = [], uv = [], idx = [], row = around + 1;
  for (let i = 0; i <= rings; i++) {
    let k = i / rings; if (z1 === NOSE) k = 1 - (1 - k) ** 2; const z = z0 + (z1 - z0) * k;
    for (let j = 0; j <= around; j++) { const a = a0 + (a1 - a0) * j / around; pos.push(...onHull(Math.min(z, NOSE - 0.0005), a, off)); uv.push(uOf(z), a / (PI * 2)); }
  }
  for (let i = 0; i < rings; i++) for (let j = 0; j < around; j++) { const a = i * row + j, b = a + row; idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  if (a1 - a0 > 6.28) { const N = g.attributes.normal, p = V(0, 0, 0), q = V(0, 0, 0); for (let i = 0; i <= rings; i++) { const a = i * row, b = a + around; p.fromBufferAttribute(N, a).add(q.fromBufferAttribute(N, b)).normalize(); N.setXYZ(a, p.x, p.y, p.z); N.setXYZ(b, p.x, p.y, p.z); } }
  return g;
}
// wings and fins: an aerofoil between sections { p: front point, c: chord, t: thickness, n: which way is "up" }. from..to = part of the chord
const FOIL = [0, 0.012, 0.05, 0.12, 0.22, 0.35, 0.5, 0.65, 0.8, 0.9, 1], thick = x => 5 * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
function foil(secs, from = 0, to = 1, cap = true) {
  const pos = [], uv = [], idx = [], pts = [], xs = FOIL.map(k => from + (to - from) * k);
  for (const x of xs) pts.push([x, 1]); for (const x of [...xs].reverse()) pts.push([x, -1]);
  let run = 0; secs.forEach((s, i) => { if (i) run += Math.hypot(...s.p.map((v, k) => v - secs[i - 1].p[k])); const n = s.n || [0, 1, 0]; for (const [x, side] of pts) { const h = thick(x) * s.t * s.c * (side > 0 ? 1.12 : 0.88) * side; pos.push(s.p[0] + n[0] * h, s.p[1] + n[1] * h, s.p[2] - x * s.c); uv.push(run, x * s.c); } });
  const m = pts.length; for (let i = 0; i < secs.length - 1; i++) for (let j = 0; j < m; j++) { const k = (j + 1) % m, a = i * m + j, b = i * m + k, c = a + m, d = b + m; idx.push(a, b, c, c, b, d); }
  if (cap) for (const i of [0, secs.length - 1]) for (let j = 0; j < m / 2 - 1; j++) { const a = i * m + j, b = i * m + j + 1, c = i * m + m - 1 - j, d = i * m + m - 2 - j; idx.push(a, b, c, c, b, d); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); const o = g.toNonIndexed(); o.computeVertexNormals(); return smooth(o);
}
// smooth shading, but keep edges sharper than ~50°
function smooth(g) {
  const p = g.attributes.position, n = g.attributes.normal, by = new Map(), out = new Float32Array(n.count * 3), key = i => `${Math.round(p.getX(i) * 2e3)},${Math.round(p.getY(i) * 2e3)},${Math.round(p.getZ(i) * 2e3)}`;
  for (let i = 0; i < p.count; i++) { const k = key(i); if (!by.has(k)) by.set(k, []); by.get(k).push(i); }
  for (const l of by.values()) for (const i of l) { let x = 0, y = 0, z = 0; for (const j of l) if (n.getX(i) * n.getX(j) + n.getY(i) * n.getY(j) + n.getZ(i) * n.getZ(j) > 0.64) { x += n.getX(j); y += n.getY(j); z += n.getZ(j); } const d = Math.hypot(x, y, z) || 1; out.set([x / d, y / d, z / d], i * 3); }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3)); return g;
}
const wingAt = x => { const le = 4.6 - (x - 1.6) * 0.51, c = x < 6.4 ? 6.6 + (x - 1.6) / 4.8 * (4.15 - 6.6) : 4.15 + (x - 6.4) / 10.2 * (1.5 - 4.15); return { p: [x, -1.15 + (x - 1.6) * 0.087, le], c, t: 0.15 - x * 0.0025 }; };
export const wingY = x => wingAt(Math.abs(x)).p[1];

/* ---------- paint ---------- */
const WIN = []; for (let z = 9.2; z > -7.6; z -= 0.533) WIN.push(z);
export const WIN_Y = 0.46;
function livery() {
  const W = 4096, H = 2048, px = z => uOf(z) * W, py = a => (1 - a / (PI * 2)) * H, m = W / LEN, ma = H / (2 * PI * 2.08);
  return canvasTex(W, H, g => {
    g.fillStyle = WHITE; g.fillRect(0, 0, W, H);
    // the belly and a wave that climbs into the tail, the same on both sides
    for (const [col, d] of [[CYAN, 0.16], [NAVY, 0]]) { g.fillStyle = col; for (const s of [0, 1]) { g.beginPath(); for (let i = 0; i <= 200; i++) { const z = NOSE + (TAIL - NOSE) * i / 200, k = clamp((2 - z) / 15, 0, 1), a = -0.62 + d + k * k * (3 - 2 * k) * 1.95; i ? g.lineTo(px(z), py(s ? PI - a : a)) : g.moveTo(px(z), py(s ? PI - a : a)); } g.lineTo(px(TAIL), py(PI * (s ? 1.5 : -0.5))); g.lineTo(px(NOSE), py(PI * (s ? 1.5 : -0.5))); g.fill(); } }
    // the part of the left side below the middle sits at the top edge of the picture (angles run 0 … 2π)
    g.drawImage(g.canvas, 0, 0, 1, 1, 0, 0, 1, 1);
    for (const [col, d] of [[CYAN, 0.16], [NAVY, 0]]) { g.fillStyle = col; g.beginPath(); for (let i = 0; i <= 200; i++) { const z = NOSE + (TAIL - NOSE) * i / 200, k = clamp((2 - z) / 15, 0, 1), a = Math.min(-0.0, -0.62 + d + k * k * (3 - 2 * k) * 1.95); i ? g.lineTo(px(z), py(PI * 2 + a)) : g.moveTo(px(z), py(PI * 2 + a)); } g.lineTo(px(TAIL), py(PI * 1.5)); g.lineTo(px(NOSE), py(PI * 1.5)); g.fill(); }
    // draw(side, z, angle, fn): fn draws in metres, the right way round for someone looking at that side
    const draw = (side, z, a, fn) => { for (const o of [0, H, -H]) { g.save(); g.translate(px(z), py(side > 0 ? a : PI - a) + o); g.scale(side > 0 ? -m : m, side > 0 ? ma : -ma); fn(g); g.restore(); } };
    // panel lines and rivets
    g.strokeStyle = 'rgba(40,55,80,.16)'; g.lineWidth = 1.5; for (let z = 12; z > -17; z -= 2.13) { g.beginPath(); g.moveTo(px(z), 0); g.lineTo(px(z), H); g.stroke(); } for (const a of [0.75, PI - 0.75, 5.5, 3.9]) { g.beginPath(); g.moveTo(px(-17), py(a)); g.lineTo(px(12.4), py(a)); g.stroke(); }
    for (const s of [1, -1]) {
      draw(s, 3.4, 0.62, c => { c.fillStyle = NAVY; c.font = '900 1.2px "Avenir Next", "Segoe UI", system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('SYNC AIR', 0, 0); });
      draw(s, 8.0, 0.62, c => { logo(c, 0.62); });
      draw(s, -15.2, 0.35, c => { c.fillStyle = '#fff'; c.font = '700 0.4px system-ui, sans-serif'; c.textAlign = 'center'; c.fillText('VH-SYN', 0, 0); });
      draw(s, 10.2, 0.1, c => { c.fillStyle = NAVY; c.font = '600 0.17px system-ui, sans-serif'; c.textAlign = 'center'; c.fillText('sync air', 0, -0.35); });
      // window frames, then the holes
      for (const z of WIN) draw(s, z, Math.asin(WIN_Y / 2.1), c => { c.fillStyle = 'rgba(120,135,155,.75)'; c.beginPath(); c.roundRect(-0.165, -0.225, 0.33, 0.45, 0.13); c.fill(); });
      // doors (the right side ones are painted on), cargo doors
      for (const d of DOORS) draw(s, d.z, 0.21, c => { c.strokeStyle = 'rgba(30,40,60,.8)'; c.lineWidth = 0.025; c.beginPath(); c.roundRect(-0.57, -1.0, 1.14, 1.95, 0.16); c.stroke(); c.fillStyle = 'rgba(60,70,90,.9)'; c.fillRect(0.2, 0, 0.2, 0.06); c.fillStyle = '#c22'; c.font = '700 0.07px system-ui'; c.textAlign = 'center'; c.fillText('EXIT', 0, -1.04); });
      for (const z of [6.3, 0.4]) if (s < 0) draw(-1, z + (z < 1 ? -7.6 : 0), -0.72, c => { c.strokeStyle = 'rgba(200,215,235,.55)'; c.lineWidth = 0.03; c.strokeRect(-0.9, -0.55, 1.8, 1.1); });
    }
    // the cockpit windows' black surround
    const poly = (pts, col) => { g.beginPath(); pts.forEach(([z, y], i) => { const s = shape(z), a = Math.asin(clamp((y - (s.t + s.b) / 2) / ((s.t - s.b) / 2), -1, 1)); i ? g.lineTo(px(z), py(a)) : g.moveTo(px(z), py(a)); }); g.closePath(); g.fillStyle = col; g.fill(); };
    const mirror = f => { f(); g.save(); g.translate(0, py(PI / 2) * 2); g.scale(1, -1); f(); g.restore(); };
    const ang = (z, a) => [px(z), py(a)], pane = (pts, col) => { g.beginPath(); pts.forEach(([z, a], i) => { const q = ang(z, a); i ? g.lineTo(...q) : g.moveTo(...q); }); g.closePath(); g.fillStyle = col; g.fill(); };
    const A = PANES; mirror(() => { pane([[15.98, PI / 2 + 0.02], [15.98, 1.1], [15.62, 0.62], [14.9, 0.3], [13.0, 0.27], [12.92, 0.62], [13.7, 0.92], [14.45, 1.2], [14.5, PI / 2 + 0.02]], '#10151c'); });
    g.globalCompositeOperation = 'destination-out'; mirror(() => { for (const p of A) pane(p, '#000'); });
    for (const s of [1, -1]) for (const z of WIN) draw(s, z, Math.asin(WIN_Y / 2.1), c => { c.beginPath(); c.roundRect(-0.135, -0.19, 0.27, 0.38, 0.11); c.fill(); });
    for (const d of DOORS) draw(1, d.z, 0.21, c => { c.beginPath(); c.roundRect(-0.555, -0.985, 1.11, 1.92, 0.15); c.fill(); });
    g.globalCompositeOperation = 'source-over';
  });
}
const PANES = [[[15.86, PI / 2 - 0.05], [15.84, 1.14], [14.62, 1.27], [14.6, PI / 2 - 0.05]], [[15.78, 1.06], [15.48, 0.68], [14.28, 0.98], [14.52, 1.2]], [[15.3, 0.6], [14.86, 0.38], [13.95, 0.36], [13.9, 0.82], [14.16, 0.92]], [[13.8, 0.36], [13.12, 0.35], [13.06, 0.6], [13.75, 0.8]]];
export function logo(c, s, col = NAVY, col2 = CYAN) { for (const [o, k] of [[0, col], [0.3, col2]]) { c.fillStyle = k; c.beginPath(); c.moveTo(-s, s * (0.45 - o)); c.quadraticCurveTo(0, s * (0.35 - o * 1.2), s, s * (-0.75 - o * 0.2)); c.quadraticCurveTo(s * 0.35, s * (0.35 - o), -s, s * (0.62 - o * 0.55)); c.fill(); } }

/* ---------- build ---------- */
let TPL = null;
export function planeTemplate() {
  if (TPL) return TPL;
  const root = new THREE.Group(), skin = livery(), named = (n, parent = root) => { const g = new THREE.Group(); g.name = n; parent.add(g); return g; };
  const M = {
    skin: new THREE.MeshPhysicalMaterial({ map: skin, alphaTest: 0.5, roughness: 0.3, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.08 }),
    lining: new THREE.MeshStandardMaterial({ map: canvasTex(8, 8, g => { g.fillStyle = '#fff'; g.fillRect(0, 0, 8, 8); }), color: '#5b6470', roughness: 0.85, side: THREE.BackSide }),
    white: paintMat(WHITE), navy: paintMat(NAVY), cyan: paintMat(CYAN), wing: new THREE.MeshStandardMaterial({ color: '#c9ced4', roughness: 0.38, metalness: 0.45 }), flap: new THREE.MeshStandardMaterial({ color: '#b9bfc6', roughness: 0.45, metalness: 0.4 }),
    chrome: new THREE.MeshStandardMaterial({ color: '#dfe4ea', roughness: 0.16, metalness: 1 }), dark: new THREE.MeshStandardMaterial({ color: '#1c1f24', roughness: 0.7, metalness: 0.3 }), steel: new THREE.MeshStandardMaterial({ color: '#9aa2ab', roughness: 0.35, metalness: 0.85 }), tyre: new THREE.MeshStandardMaterial({ color: '#17181a', roughness: 0.95 }),
    cream: new THREE.MeshStandardMaterial({ color: '#e9ecef', roughness: 0.62 }), grey: new THREE.MeshStandardMaterial({ color: '#aeb6bf', roughness: 0.6 }), panel: new THREE.MeshStandardMaterial({ color: '#3a434d', roughness: 0.75 }), carpet: scan('carpet', '#3c4a6b'), tile: new THREE.MeshStandardMaterial({ color: '#4b545e', roughness: 0.75 }),
    leather: scan('leather', '#22396e'), biz: scan('leather', '#c4b49a'), accent: new THREE.MeshStandardMaterial({ color: CYAN, roughness: 0.5 }), glow: new THREE.MeshStandardMaterial({ color: '#111', emissive: '#dcecff', emissiveIntensity: 1.7 }), mood: new THREE.MeshStandardMaterial({ color: '#111', emissive: '#3f8dff', emissiveIntensity: 1.6 }),
    pane: glassMat('#9fb6c4', 0.1), screenGlass: glassMat('#1a2a33', 0.16), tray: new THREE.MeshStandardMaterial({ color: '#d4d8dd', roughness: 0.5 }), blind: new THREE.MeshStandardMaterial({ color: '#dfe3e8', roughness: 0.7, side: THREE.DoubleSide }),
  };
  M.lining.alphaMap = null; M.lining.map = skin; M.lining.alphaTest = 0.5; M.lining.color.set('#4b535e');
  const mesh = (g, m, p = root, o = {}) => { const x = new THREE.Mesh(g, m); x.castShadow = !m.transparent; x.receiveShadow = true; if (m.transparent) { x.layers.set(2); x.renderOrder = 3; } Object.assign(x, o); p.add(x); return x; };

  /* body */
  const body = named('body'); mesh(hull(-12.2, 11.8, 56), M.skin, body); mesh(hull(11.8, NOSE, 44), M.skin, body);
  // the inside of the nose is grey (the paint would be mirrored there)
  const inM = new THREE.MeshStandardMaterial({ color: '#59616c', roughness: 0.9, side: THREE.BackSide, alphaMap: alphaOf(skin), alphaTest: 0.5 }); mesh(hull(12.55, NOSE, 40, -0.05), inM, body, { castShadow: false });
  mesh(hull(12.7, 16.1, 26, -0.025, 0.2, PI - 0.2, 40), M.screenGlass, body);
  for (const a of [[0.1, 0.36], [PI - 0.36, PI - 0.1]]) mesh(hull(-8, 9.6, 12, -0.035, a[0], a[1], 4), M.pane, body);
  // wing-to-body fairing, antennas, probes
  { const K = new Kit(); const f = new THREE.SphereGeometry(1, 40, 24); f.scale(2.25, 0.85, 5.6); K.add(f, M.white, [0, -1.62, 0.2]); K.box([0, 2.2, 5], [0.04, 0.34, 0.5], M.white, { r: 0.015 }); K.box([0, 2.2, -3], [0.04, 0.3, 0.4], M.white, { r: 0.015 }); K.box([0, -2.2, 8], [0.04, 0.3, 0.36], M.white, { r: 0.015 }); for (const s of [1, -1]) K.cyl([s * 1.72, -0.35, 14.9], 0.018, 0.28, M.steel, { rot: [PI / 2, 0, 0] }); K.cyl([0, 1.47, -19.3], 0.16, 0.5, M.dark, { rot: [PI / 2, 0, 0], r2: 0.2 }); K.build(body); }

  /* wings */
  const moving = {}, hinge = (name, parent, geo, mat, a, b) => { const g = named(name, parent), p = V(...a); geo.translate(-p.x, -p.y, -p.z); g.position.copy(p); g.userData.axis = V(...b).sub(p).normalize().toArray(); mesh(geo, mat, g); moving[name] = g; return g; };
  const flip = flipX;
  const at = (x, k) => { const s = wingAt(x); return [s.p[0], s.p[1], s.p[2] - s.c * k]; };
  for (const s of [1, -1]) {
    const S = s > 0 ? 'L' : 'R', w = named('wing' + S), fx = g => (s > 0 ? g : flip(g)), mx = p => [p[0] * s, p[1], p[2]];
    const tip = wingAt(16.6), secs = [1.2, 1.6, 4, 6.4, 9, 12, 14.5, 16.6].map(wingAt);
    mesh(fx(foil(secs, 0, 0.745)), M.wing, w); mesh(fx(foil([wingAt(1.6), wingAt(6.4), wingAt(16.6)].map(q => ({ ...q, p: [q.p[0], q.p[1], q.p[2] + 0.035], c: q.c * 0.12, t: q.t * 8.2 })), 0, 0.3)), M.chrome, w);
    mesh(fx(foil([tip, { p: [16.95, 0.42, tip.p[2] - 0.35], c: 1.3, t: 0.1, n: [-0.75, 0.66, 0] }, { p: [17.15, 1.2, tip.p[2] - 0.95], c: 0.95, t: 0.09, n: [-1, 0.1, 0] }, { p: [17.3, 2.35, tip.p[2] - 1.85], c: 0.5, t: 0.08, n: [-1, 0.06, 0] }])), M.cyan, w);
    const piece = (name, x0, x1, mat = M.flap, k = 0.75) => hinge(name + S, w, fx(foil([wingAt(x0), wingAt((x0 + x1) / 2), wingAt(x1)], k, 1)), mat, mx(at(x0, k)), mx(at(x1, k)));
    piece('flapA', 2.0, 6.3); piece('flapB', 6.5, 11.9); piece('ail', 12.1, 16.4);
    // spoilers lie on top, in front of the flaps
    { const a = wingAt(6.7), b = wingAt(11.2), y = (q, k) => q.p[1] + thick(k) * q.t * q.c * 1.12 + 0.012, g = new THREE.BufferGeometry(), P = [[a, 0.6], [b, 0.6], [b, 0.74], [a, 0.74]].map(([q, k]) => [q.p[0] * s, y(q, k), q.p[2] - q.c * k]), tri = s > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]; g.setAttribute('position', new THREE.Float32BufferAttribute(tri.flatMap(i => P[i]), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(tri.flatMap(() => [0, 0]), 2)); g.computeVertexNormals(); hinge('spoil' + S, w, g, M.flapD ??= Object.assign(M.flap.clone(), { side: THREE.DoubleSide }), P[0], P[1]); }
    // flap track fairings
    const K = new Kit(); for (const x of [4.2, 8, 10.8]) { const q = wingAt(x), g = new THREE.SphereGeometry(1, 14, 10); g.scale(0.14, 0.2, 1.25); K.add(g, M.wing, [x * s, q.p[1] - 0.22, q.p[2] - q.c * 0.82]); } K.build(w);
    /* engine */
    const E = named('eng' + S), ex = 5.75 * s, ey = -1.98, ez = 3.7; E.position.set(ex, ey, ez); moving['eng' + S] = E;
    const lathe = (pts, mat, o) => { const g = new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), 56); g.rotateX(PI / 2); return mesh(g, mat, E, o); };
    const two = m => { const c = m.clone(); c.side = THREE.DoubleSide; return c; };
    lathe([[1.0, 1.74], [1.07, 1.55], [1.13, 1.1], [1.15, 0.4], [1.1, -0.5], [0.95, -1.35]], M.navy2 ??= two(M.navy)); lathe([[0.89, 1.55], [0.93, 1.72], [0.98, 1.77], [1.03, 1.71], [1.075, 1.53]], M.chrome2 ??= two(M.chrome)); lathe([[0.9, 1.56], [0.86, 1.2], [0.9, 0.7], [0.9, -0.4], [0.9, -1.34], [0.95, -1.35]], M.dark2 ??= two(M.dark));
    lathe([[0.62, -0.6], [0.64, -1.2], [0.48, -1.95], [0.42, -2.02], [0.4, -1.6]], M.steel2 ??= two(M.steel)); lathe([[0.33, -1.6], [0.2, -2.1], [0.02, -2.5]], M.steel2); lathe([[0.64, -0.6], [0.88, -0.62]], M.dark2);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.155, 1.155, 0.12, 56, 1, true).rotateX(PI / 2), M.cyan); ring.position.z = 0.35; E.add(ring);
    const fan = named('fan' + S, E); fan.position.z = 1.0; { const gs = []; for (let i = 0; i < 24; i++) { const b = new THREE.PlaneGeometry(0.2, 0.66, 1, 4), p = b.attributes.position; for (let j = 0; j < p.count; j++) { const y = p.getY(j) + 0.33, tw = 0.5 + y * 1.0, x = p.getX(j); p.setXYZ(j, x * Math.cos(tw), y + 0.22, x * Math.sin(tw)); } b.rotateZ(i / 24 * PI * 2); gs.push(b); } const g = mergeGeometries(gs); g.computeVertexNormals(); mesh(g, M.blade ??= new THREE.MeshStandardMaterial({ color: '#6d747d', roughness: 0.3, metalness: 0.9, side: THREE.DoubleSide }), fan); }
    const sp = new THREE.ConeGeometry(0.25, 0.46, 28).rotateX(PI / 2), spT = M.spin ??= new THREE.MeshStandardMaterial({ roughness: 0.4, map: canvasTex(256, 128, g => { g.fillStyle = '#22262c'; g.fillRect(0, 0, 256, 128); g.strokeStyle = '#fff'; g.lineWidth = 12; g.beginPath(); for (let i = 0; i <= 60; i++) g.lineTo(i * 4.26, 110 - i * 1.6); g.stroke(); }) }); mesh(sp, spT, fan).position.z = 0.2;
    const blur = mesh(new THREE.CircleGeometry(0.88, 40), M.blur ??= new THREE.MeshStandardMaterial({ color: '#3a3f46', transparent: true, opacity: 0.75, roughness: 0.4, metalness: 0.6, depthWrite: false }), E, { name: 'blur' + S }); blur.position.z = 0.98; blur.castShadow = false;
    // pylon
    const q = wingAt(5.75), py = new THREE.BoxGeometry(0.26, 1, 3.8, 1, 1, 1); { const p = py.attributes.position; for (let j = 0; j < p.count; j++) { const f = p.getZ(j) > 0, top = p.getY(j) > 0; p.setXYZ(j, p.getX(j) * (f ? 0.5 : 1), top ? q.p[1] - ey + (f ? -0.12 : 0) : 0.85, f ? 1.15 : -2.6); } py.computeVertexNormals(); } mesh(py, M.white, E);
    if (s < 0) { /* both engines turn the same way */ }
  }
  /* tail */
  const tail = named('tail'), N = [1, 0, 0]; mesh(hull(TAIL, -12.2, 20), M.skin, tail);
  const fin = [{ p: [0, 1.5, -11.9], c: 6.0, t: 0.1, n: N }, { p: [0, 2.6, -12.9], c: 5.2, t: 0.1, n: N }, { p: [0, 7.7, -17.1], c: 2.0, t: 0.09, n: N }];
  const finM = M.fin = new THREE.MeshPhysicalMaterial({ color: '#fff', roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08, side: THREE.DoubleSide, map: canvasTex(1024, 1024, g => { g.fillStyle = NAVY; g.fillRect(0, 0, 1024, 1024); g.save(); g.translate(512, 560); g.scale(1, 1); logo(g, 330, '#ffffff', CYAN); g.restore(); g.fillStyle = CYAN; g.fillRect(0, 0, 1024, 26); }) });
  const finUV = g => { const p = g.attributes.position, u = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { const left = g.attributes.normal.getX(i) > 0, z = (p.getZ(i) + 19.2) / 6.4; u[i * 2] = left ? 1 - z : z; u[i * 2 + 1] = (p.getY(i) - 1.7) / 6.0; } g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); return g; };
  mesh(finUV(foil(fin, 0, 0.7)), finM, tail); hinge('rudder', tail, finUV(foil([{ ...fin[1] }, fin[2]], 0.71, 1)), finM, [0, 2.6, -12.9 - 5.2 * 0.71], [0, 7.7, -17.1 - 2 * 0.71]);
  for (const s of [1, -1]) { const sec = [[0.2, 1.05, -15.1, 3.0], [1.2, 1.12, -15.7, 2.75], [6.1, 1.65, -18.4, 1.25]].map(([x, y, z, c]) => ({ p: [x, y, z], c, t: 0.1 })), fx = g => (s > 0 ? g : flip(g)); mesh(fx(foil(sec, 0, 0.68)), M.wing, tail); hinge('elev' + (s > 0 ? 'L' : 'R'), tail, fx(foil([sec[1], sec[2]], 0.69, 1)), M.flap, [1.2 * s, 1.12, -15.7 - 2.75 * 0.69], [6.1 * s, 1.65, -18.4 - 1.25 * 0.69]); }

  /* landing gear: each leg swings on a hinge */
  const leg = (name, x, y, z, len, wheels, R) => {
    const g = named(name); g.position.set(x, y, z); moving[name] = g; const K = new Kit(), st = named(name + 'S', g); K.cyl([0, -len * 0.32, 0], 0.1, len * 0.64, M.steel); K.box([0, -len * 0.4, x ? 0.0 : -0.2], [0.05, len * 0.5, 0.22], M.steel, { rot: [x ? 0 : 0.35, 0, 0] }); if (x) K.box([-Math.sign(x) * 0.55, -0.5, 0], [1.25, 0.07, 0.07], M.steel, { rot: [0, 0, Math.sign(x) * 0.55] }); K.build(g);
    const L = new Kit(); L.cyl([0, -len * 0.72, 0], 0.065, len * 0.5, M.chrome); L.cyl([0, -len + R, 0], 0.055, wheels * 2 + 0.2, M.steel, { rot: [0, 0, PI / 2] }); for (const s of [1, -1]) { const t = new THREE.TorusGeometry(R * 0.72, R * 0.29, 14, 36).rotateY(PI / 2); L.add(t, M.tyre, [s * wheels, -len + R, 0]); L.cyl([s * wheels, -len + R, 0], R * 0.62, R * 0.4, M.chrome, { rot: [0, 0, PI / 2], seg: 28 }); } L.build(st);
    if (!x) { const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), M.lampN ??= new THREE.MeshStandardMaterial({ color: '#222', emissive: '#fff4dd', emissiveIntensity: 0.2 })); lamp.position.set(0, -0.7, 0.14); g.add(lamp); }
    return g;
  };
  leg('gearN', 0, -1.75, 11.0, GEAR - 1.75, 0.2, 0.38); leg('gearL', 3.8, -1.0, -1.7, GEAR - 1.0, 0.36, 0.56); leg('gearR', -3.8, -1.0, -1.7, GEAR - 1.0, 0.36, 0.56);

  /* doors: a piece of the same skin, slid out and along when open */
  const doorT = canvasTex(256, 448, (g, w, h) => { g.fillStyle = WHITE; g.fillRect(0, 0, w, h); g.strokeStyle = '#9aa5b3'; g.lineWidth = 5; g.strokeRect(4, 4, w - 8, h - 8); g.fillStyle = '#18202a'; g.beginPath(); g.roundRect(w / 2 - 22, 92, 44, 58, 18); g.fill(); g.fillStyle = '#5a6675'; g.fillRect(150, 200, 60, 16); g.fillStyle = CYAN; g.fillRect(0, h - 34, w, 10); });
  const doorM = new THREE.MeshStandardMaterial({ map: doorT, roughness: 0.35 }), doorIn = new THREE.MeshStandardMaterial({ color: '#dfe3e7', roughness: 0.7, side: THREE.BackSide });
  DOORS.forEach((d, i) => {
    const g = named('door' + i), a0 = Math.asin(-0.62 / 2.1), a1 = 0.21 + 0.93 / 2.08, h = hull(d.z - 0.555, d.z + 0.555, 2, 0.004, a0, a1, 12), u = h.attributes.uv, p = h.attributes.position; for (let j = 0; j < u.count; j++) u.setXY(j, 1 - (p.getZ(j) - d.z + 0.555) / 1.11, ((u.getY(j) * PI * 2) - a0) / (a1 - a0)); mesh(h, doorM, g); mesh(hull(d.z - 0.555, d.z + 0.555, 2, -0.09, a0, a1, 12), doorIn, g, { castShadow: false });
    const K = new Kit(); K.box([1.88, 0.2, d.z - 0.1], [0.04, 0.07, 0.36], M.steel, { r: 0.01 }); K.box([1.83, -0.3, d.z], [0.12, 0.32, 0.8], M.cream, { r: 0.03 }); K.build(g);
  });
  // folding stairs at the back door
  { const g = named('stairs'), K = new Kit(), H = GEAR + FLOOR, run = 4.4, n = 15, z = DOORS[1].z; K.box([2.35, FLOOR - 0.04, z], [0.6, 0.08, 1.1], M.steel); for (let i = 0; i < n; i++) K.box([2.65 + (i + 0.5) * run / n, FLOOR - (i + 1) * H / n + 0.02, z], [run / n + 0.04, 0.05, 1.0], M.steel); const sl = Math.atan2(H, run); for (const s of [-0.54, 0.54]) { K.box([2.65 + run / 2, FLOOR - H / 2 - 0.12, z + s], [Math.hypot(run, H), 0.2, 0.05], M.white, { rot: [0, 0, -sl] }); K.box([2.65 + run / 2, FLOOR - H / 2 + 0.92, z + s], [Math.hypot(run, H), 0.05, 0.05], M.steel, { rot: [0, 0, -sl] }); for (const k of [0.08, 0.36, 0.64, 0.92]) K.box([2.65 + run * k, FLOOR - H * k + 0.45, z + s], [0.04, 0.95, 0.04], M.steel); } K.build(g); g.visible = false; }

  /* lights */
  const lamp = (name, c, p, r = 0.06, i = 5) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), new THREE.MeshStandardMaterial({ color: '#111', emissive: c, emissiveIntensity: i })); m.position.set(...p); m.name = name; root.add(m); return m; };
  lamp('navL', '#ff2020', [16.9, 0.28, -3.1]); lamp('navR', '#20ff50', [-16.9, 0.28, -3.1]); lamp('navT', '#ffffff', [0, 1.5, -19.62]); lamp('strL', '#ffffff', [17.0, 0.3, -3.5], 0.07); lamp('strR', '#ffffff', [-17.0, 0.3, -3.5], 0.07); lamp('beaT', '#ff2a1a', [0, 2.14, 1], 0.09); lamp('beaB', '#ff2a1a', [0, -2.5, 1], 0.09); lamp('lanL', '#fff4d8', [2.3, -1.1, 4.5], 0.11); lamp('lanR', '#fff4d8', [-2.3, -1.1, 4.5], 0.11);

  cabin(root, M, mesh, named);
  root.traverse(o => { if (o.isMesh) { o.geometry.computeBoundingSphere(); } });
  return (TPL = { root, M });
}
// a black-and-white copy of the livery's holes
function alphaOf(t) { const s = t.image, c = document.createElement('canvas'); c.width = s.width; c.height = s.height; const g = c.getContext('2d'); g.drawImage(s, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); return new THREE.CanvasTexture(c); }
const sign = (w, h, draw, o = {}) => { const t = canvasTex(w, h, draw); return new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, ...(o.lit ? { emissive: '#fff', emissiveMap: t, emissiveIntensity: o.lit } : {}) }); };

// mirror left ↔ right and keep the faces pointing out (needs a geometry without an index)
const flipX = g => { g.scale(-1, 1, 1); for (const k of Object.keys(g.attributes)) { const a = g.attributes[k], n = a.itemSize; for (let i = 0; i < a.count; i += 3) for (let c = 0; c < n; c++) { const t = a.array[(i + 1) * n + c]; a.array[(i + 1) * n + c] = a.array[(i + 2) * n + c]; a.array[(i + 2) * n + c] = t; } } return g; };

/* ---------- inside ---------- */
function cabin(root, M, mesh, named) {
  const C = named('cabin'), K = new Kit(), F = FLOOR, IN = 1.93, z0 = -12.0, z1 = 12.55;
  // floor: carpet in the cabin, hard floor at the doors and galley
  K.box([0, F - 0.04, 1.0], [3.86, 0.08, 17.6], M.carpet); K.box([0, F - 0.04, 11.2], [3.7, 0.08, 2.8], M.tile); K.box([0, F - 0.04, -9.95], [3.6, 0.08, 4.3], M.tile); K.box([0, F - 0.04, 14.1], [3.0, 0.08, 3.1], M.panel);
  for (const s of [1, -1]) { K.box([s * 0.43, F + 0.006, 1.0], [0.02, 0.012, 17], M.accent); }
  // side walls with a hole per window, curved like the fuselage
  const A0 = Math.asin((F - 0.02) / 2.1), A1 = 1.0, AW = Math.asin(WIN_Y / 2.1), bend = (g, za, side) => {
    const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const a = p.getY(i), z = za + p.getX(i), k = (shape(z).w - 0.12) / IN; p.setXYZ(i, Math.cos(a) * IN * k * side, Math.sin(a) * IN, z); }
    const ix = g.index.array; if (side < 0) for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; } g.computeVertexNormals(); return g;
  };
  // plain curved piece between two heights (as angles), and one with a window in it
  const plain = (za, zb, side, a0 = A0, a1 = A1) => bend(new THREE.PlaneGeometry(zb - za, a1 - a0, Math.max(1, Math.round((zb - za) / 0.6)), Math.max(1, Math.round((a1 - a0) / 0.09))).translate((zb - za) / 2, (a0 + a1) / 2, 0), za, side);
  const wall = (za, zb, hole, side) => {
    if (!hole) return [plain(za, zb, side)];
    const L = zb - za, w = 0.112, h = 0.165, r = 0.1, cx = L / 2, e = 0.12, sh = new THREE.Shape([[0, AW - e], [L, AW - e], [L, AW], [L, AW + e], [0, AW + e], [0, AW]].map(q => new THREE.Vector2(...q))), p = new THREE.Path(), P = [];
    for (let i = 0; i < 28; i++) { const t = i / 28 * PI * 2, c = Math.cos(t), q = Math.sin(t); P.push(new THREE.Vector2(cx + Math.sign(c) * (w - r) + c * r, AW + (Math.sign(q) * (h - r) + q * r) / IN)); } p.setFromPoints(P); sh.holes.push(p);
    return [plain(za, zb, side, A0, AW - e), bend(new THREE.ShapeGeometry(sh), za, side), plain(za, zb, side, AW + e, A1)];
  };
  const walls = [], reveal = [], dz = 0.533 / 2;
  for (const s of [1, -1]) {
    for (const z of WIN) { walls.push(...wall(z - dz, z + dz, true, s)); const r = new THREE.CylinderGeometry(1, 1, 0.15, 24, 1, true); r.scale(0.165, 1, 0.112); r.rotateZ(PI / 2); r.translate(1.985, 0, 0); r.rotateZ(AW); if (s < 0) r.rotateY(PI); reveal.push(r.translate(0, 0, z).toNonIndexed()); }
    const a = WIN[0] + dz, b = WIN[WIN.length - 1] - dz, D = DOORS; if (s > 0) walls.push(plain(a, D[0].z - 0.56, 1), plain(D[0].z + 0.56, z1, 1), plain(D[1].z + 0.56, b, 1), plain(z0, D[1].z - 0.56, 1), ...D.map(d => plain(d.z - 0.56, d.z + 0.56, 1, 0.66))); else walls.push(plain(a, z1, -1), plain(z0, b, -1));
  }
  const wm = M.cream.clone(); wm.side = THREE.DoubleSide; mesh(mergeGeometries(walls.map(g => { g = g.toNonIndexed(); g.deleteAttribute('uv'); return g; })), wm, C); reveal.forEach(g => { g.deleteAttribute('uv'); }); const rm = M.grey.clone(); rm.side = THREE.DoubleSide; mesh(mergeGeometries(reveal), rm, C, { castShadow: false });
  // ceiling, light strips, overhead bins
  const CL = M.cream.clone(); CL.emissive = new THREE.Color('#ffffff'); CL.emissiveIntensity = 0.16; K.box([0, F + 2.2, 0.35], [1.5, 0.04, 24.4], CL); for (const s of [1, -1]) { K.box([s * 0.98, F + 2.12, 0.35], [0.5, 0.04, 24.4], CL, { rot: [0, 0, -s * 0.42] }); K.box([s * 0.66, F + 2.165, 1], [0.06, 0.02, 17.4], M.glow); K.box([s * 1.2, F + 1.975, 1], [0.03, 0.03, 17.4], M.mood); }
  for (const s of [1, -1]) for (let r = 0; r < 17; r++) { const z = 9.2 - r * 0.97, g = new THREE.Shape(); g.moveTo(1.1, 1.92); g.quadraticCurveTo(1.0, 1.6, 1.22, 1.5); g.lineTo(1.8, 1.48); g.lineTo(1.5, 1.98); const e = new THREE.ExtrudeGeometry(g, { depth: 0.95, bevelEnabled: false, curveSegments: 8 }); if (s < 0) flipX(e); K.add(e, M.cream, [0, F, z - 0.95]); K.box([s * 1.1, F + 1.62, z - 0.475], [0.02, 0.03, 0.2], M.steel, { r: 0.008 }); }
  // reading lights and the call panel over each row
  for (let r = 0; r < ROWS; r++) for (const s of [1, -1]) { K.box([s * 1.4, F + 1.475, rowZ(r) + 0.2], [0.42, 0.02, 0.18], M.grey, { r: 0.008 }); for (const k of [-0.13, 0, 0.13]) K.cyl([s * 1.4 + k, F + 1.462, rowZ(r) + 0.2], 0.022, 0.012, M.glow, { seg: 10 }); }
  // row numbers
  { const t = sign(1024, 1024, g => { g.fillStyle = '#e9ecef'; g.fillRect(0, 0, 1024, 1024); g.fillStyle = NAVY; g.font = '700 64px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; for (let r = 0; r < ROWS; r++) g.fillText(`${r + 1}  ${r < BIZ ? 'AC' : 'ABC'}`, 256, 26 + r * 52), g.fillText(`${r + 1}  ${r < BIZ ? 'DF' : 'DEF'}`, 768, 26 + r * 52); }), gs = []; for (let r = 0; r < ROWS; r++) for (const s of [1, -1]) { const g = new THREE.PlaneGeometry(0.3, 0.06), u = g.attributes.uv, x0 = s > 0 ? 0 : 0.5; for (let i = 0; i < 4; i++) u.setXY(i, x0 + u.getX(i) * 0.5, 1 - (r * 52 + (1 - u.getY(i)) * 52) / 1024); g.rotateY(-s * PI / 2); g.translate(s * 1.052, F + 1.74, rowZ(r) + 0.15); gs.push(g); } mesh(mergeGeometries(gs), t, C, { castShadow: false }); }

  /* seats: one economy and one business shape, drawn many times */
  const seatGeo = (w, biz) => {
    const main = [], hard = [], soft = (x, y, z, sx, sy, sz, r, rx = 0) => { const g = new RoundedBoxGeometry(sx, sy, sz, 3, r); g.rotateX(rx); main.push(g.translate(x, y, z)); }, h = (x, y, z, sx, sy, sz, rx = 0) => { const g = new THREE.BoxGeometry(sx, sy, sz); g.rotateX(rx); hard.push(g.translate(x, y, z).toNonIndexed()); };
    soft(0, 0.4, 0.04, w, 0.13, 0.46, 0.05, -0.06); soft(0, 0.74, -0.235, w, 0.62, 0.11, 0.045, -0.16); soft(0, 1.06, -0.3, w * 0.86, 0.2, 0.1, 0.045, -0.12); for (const s of [1, -1]) soft(s * w * 0.42, 0.72, -0.2, 0.06, 0.5, 0.1, 0.028, -0.16);
    h(0, 0.74, -0.31, w * 0.96, 0.7, 0.03, -0.16); for (const s of [1, -1]) { h(s * w * 0.4, 0.17, 0.12, 0.035, 0.34, 0.05); h(s * w * 0.4, 0.17, -0.16, 0.035, 0.34, 0.05); h(s * (w / 2 + 0.01), 0.6, -0.02, 0.045, 0.04, 0.4); h(s * (w / 2 + 0.01), 0.5, -0.16, 0.03, 0.2, 0.05); } h(0, 0.32, -0.02, w, 0.03, 0.4); if (biz) { h(0, 0.16, 0.3, w * 0.8, 0.22, 0.06, 0.5); }
    return [mergeGeometries(main.map(g => g.index ? g.toNonIndexed() : g)), mergeGeometries(hard)].map(g => { const p = g.attributes.position, n = g.attributes.normal, u = new Float32Array(p.count * 2); for (let i = 0; i < p.count; i++) { const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i)); u[i * 2] = ax > ay && ax > az ? p.getZ(i) : p.getX(i); u[i * 2 + 1] = ay > ax && ay > az ? p.getZ(i) : p.getY(i); } g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); return g; });
  };
  const inst = (g, m, list, name, o = {}) => { const x = new THREE.InstancedMesh(g, m, list.length), q = new THREE.Matrix4(); list.forEach((t, i) => x.setMatrixAt(i, t.isMatrix4 ? t : q.makeTranslation(...t))); x.castShadow = o.shadow ?? false; x.receiveShadow = true; x.name = name; x.frustumCulled = false; C.add(x); return x; };
  const S = PLANE_SEATS.filter(s => s.pax), pos = s => [s.hip.x, F, s.hip.z], [eg, eh] = seatGeo(0.43, false), [bg, bh] = seatGeo(0.6, true), e = S.filter(s => !s.biz).map(pos), b = S.filter(s => s.biz).map(pos);
  inst(eg, M.leather, e, 'seatE'); inst(eh, M.panel, e, 'seatEh'); inst(bg, M.biz, b, 'seatB'); inst(bh, M.panel, b, 'seatBh');
  // headrest covers with the logo
  const cover = sign(256, 128, g => { g.fillStyle = '#f4f7fa'; g.fillRect(0, 0, 256, 128); g.fillStyle = CYAN; g.fillRect(0, 112, 256, 16); g.fillStyle = NAVY; g.font = '800 40px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('SYNC AIR', 128, 60); }), tilt = new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), -0.12);
  inst(new THREE.PlaneGeometry(0.34, 0.17), cover, S.map(s => new THREE.Matrix4().compose(V(s.hip.x, F + 1.06, s.hip.z - 0.243), tilt, V(1, 1, 1))), 'cover');
  // on the back of every seat (for the person behind): a screen and a table
  const back = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.16, PI, 0, 'YXZ')), front = S.filter(s => s.row < ROWS - 1);
  const ife = M.ife = sign(512, 300, (g, w, h) => { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#0a2a66'); q.addColorStop(1, '#081630'); g.fillStyle = q; g.fillRect(0, 0, w, h); g.save(); g.translate(256, 92); logo(g, 74, '#fff', CYAN); g.restore(); g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '700 34px system-ui'; g.fillText('Welcome aboard Sync Air', 256, 178); g.font = '600 20px system-ui'; ['🎬 Films', '🎵 Music', '🗺️ Map', '🎮 Games'].forEach((t, i) => { g.fillStyle = 'rgba(255,255,255,.12)'; g.beginPath(); g.roundRect(20 + i * 120, 214, 110, 56, 10); g.fill(); g.fillStyle = '#fff'; g.fillText(t, 75 + i * 120, 249); }); }, { lit: 0.9 });
  inst(new THREE.PlaneGeometry(0.27, 0.16), ife, front.map(s => new THREE.Matrix4().compose(V(s.hip.x, F + 0.95, s.hip.z - 0.365), back, V(s.biz ? 1.4 : 1, s.biz ? 1.4 : 1, 1))), 'ife');
  // the front row's screens and tables are on the wall
  inst(new RoundedBoxGeometry(0.36, 0.025, 0.24, 2, 0.01).translate(0, 0, -0.12), M.tray, S.map(s => trayMatrix(s, false)), 'trays'); inst(new THREE.BoxGeometry(0.012, 0.34, 0.03), M.steel, S.flatMap(s => [0.19, -0.19].map(k => [s.hip.x + k, F + 0.62, trayZ(s) + 0.0])), 'trayArms');
  // window blinds (pulled up = out of sight)
  inst(new THREE.PlaneGeometry(0.25, 0.36).rotateY(-PI / 2), M.blind, WIN.flatMap(z => [1, -1].map(s => blindMatrix(z, s, false))), 'blinds');

  /* walls between the parts */
  const part = (x, z, w, m = M.cream, inner = 0.43) => { const sd = Math.sign(x), hw = shape(z).w - 0.1, sh = new THREE.Shape(), top = Math.asin(1.64 / 2); sh.moveTo(inner, F); for (let i = 0; i <= 12; i++) { const a = A0 + (top - A0) * i / 12; sh.lineTo(Math.cos(a) * hw, Math.max(F, Math.sin(a) * 2)); } sh.lineTo(inner, 1.64); const g = new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: false }); if (sd < 0) flipX(g); K.add(g, m, [0, 0, z - 0.025]); };
  // cockpit wall with an open door
  part(1, z1 + 0.02); part(-1, z1 + 0.02); K.box([0, F + 2.12, z1 + 0.02], [0.96, 0.2, 0.05], M.cream); K.box([-0.46, F + 1.0, z1 + 0.5], [0.04, 2.0, 0.86], M.grey, { r: 0.01 }); K.box([-0.43, F + 1.0, z1 + 0.85], [0.05, 0.05, 0.1], M.steel);
  // front: cupboard on the left, bathroom on the right; then the business cabin
  part(1, 9.5); part(-1, 9.5); part(1, 11.04); K.box([0.44, F + 1.1, 10.27], [0.04, 2.2, 1.5], M.cream);
  const biz = sign(512, 384, (g, w, h) => { g.fillStyle = NAVY; g.fillRect(0, 0, w, h); g.save(); g.translate(256, 150); logo(g, 130, '#fff', CYAN); g.restore(); g.fillStyle = '#fff'; g.font = '800 62px system-ui'; g.textAlign = 'center'; g.fillText('SYNC AIR', 256, 310); }, { lit: 0.25 });
  for (const s of [1, -1]) { const p = mesh(new THREE.PlaneGeometry(0.8, 0.6), biz, C); p.position.set(s * 1.12, F + 1.35, 9.472); p.rotation.y = PI; }
  // behind business: half-height screens
  for (const s of [1, -1]) { K.box([s * 1.15, F + 0.65, 6.22], [1.4, 1.3, 0.04], M.cream); K.box([s * 1.15, F + 1.31, 6.22], [1.4, 0.03, 0.06], M.accent); }
  // the bathrooms (right side): [front z, back z]
  const exit = sign(256, 96, g => { g.fillStyle = '#0c7a3d'; g.fillRect(0, 0, 256, 96); g.fillStyle = '#fff'; g.font = '800 60px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('EXIT', 128, 50); }, { lit: 1.4 }), wc = sign(256, 128, g => { g.fillStyle = NAVY; g.fillRect(0, 0, 256, 128); g.fillStyle = '#fff'; g.font = '800 58px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('🚻 WC', 128, 66); }, { lit: 0.8 });
  LAVS.forEach(([zf, zb], i) => {
    const zm = (zf + zb) / 2, d = zf - zb; part(-1, zb); part(-1, zf); K.box([-0.44, F + 1.1, zf - 0.11], [0.04, 2.2, 0.22], M.cream); K.box([-0.44, F + 1.1, zb + 0.11], [0.04, 2.2, 0.22], M.cream); K.box([-0.44, F + 2.1, zm], [0.04, 0.2, d], M.cream);
    const door = named('lav' + i, C); door.position.set(-0.44, F, zf - 0.22); const D = new Kit(); D.box([0, 0.99, -(d - 0.44) / 2], [0.035, 1.98, d - 0.46], M.grey, { r: 0.01 }); D.box([0.03, 1.0, -(d - 0.44) + 0.12], [0.03, 0.04, 0.12], M.steel); D.build(door);
    const st = mesh(new THREE.PlaneGeometry(0.16, 0.05), new THREE.MeshStandardMaterial({ color: '#111', emissive: '#2fd06b', emissiveIntensity: 1.6 }), door, { name: 'lavS' + i }); st.position.set(0.022, 1.2, -(d - 0.44) + 0.14); st.rotation.y = PI / 2;
    const sg = mesh(new THREE.PlaneGeometry(0.3, 0.15), wc, C); sg.position.set(-0.412, F + 1.72 + 0.4, zm); sg.rotation.y = PI / 2;
    K.box([-1.2, F + 0.01, zm], [1.46, 0.02, d - 0.06], M.tile);
    // toilet, sink, mirror
    K.box([-1.42, F + 0.2, zb + 0.4], [0.42, 0.4, 0.5], M.steel, { r: 0.06 }); K.cyl([-1.36, F + 0.42, zb + 0.4], 0.21, 0.035, M.white, { seg: 28 }); K.cyl([-1.36, F + 0.43, zb + 0.4], 0.13, 0.04, M.dark, { seg: 24 }); K.box([-1.64, F + 0.66, zb + 0.4], [0.08, 0.46, 0.44], M.white, { r: 0.03 });
    K.box([-1.35, F + 0.42, zf - 0.22], [0.9, 0.84, 0.34], M.grey, { r: 0.02 }); K.box([-1.35, F + 0.86, zf - 0.22], [0.94, 0.04, 0.38], M.white, { r: 0.015 }); K.cyl([-1.2, F + 0.885, zf - 0.22], 0.13, 0.02, M.steel, { seg: 24 }); K.tube([[-1.2, F + 0.88, zf - 0.07], [-1.2, F + 1.02, zf - 0.07], [-1.2, F + 1.02, zf - 0.18]], 0.012, M.chrome); K.box([-1.2, F + 1.42, zf - 0.035], [0.7, 0.8, 0.012], M.chrome); K.box([-1.2, F + 2.12, zm], [0.6, 0.02, 0.3], M.glow);
  });
  for (const [x, z, r] of [[0, 9.46, PI], [0, 12.5, PI], [0, -8.86, 0], [1.55, 11.7, -PI / 2], [1.5, -10.6, -PI / 2]]) { const p = mesh(new THREE.PlaneGeometry(0.3, 0.11), exit, C); p.position.set(x, F + (Math.abs(x) > 1 ? 1.95 : 2.08), z); if (Math.abs(x) > 1) p.position.x -= 0.2; p.rotation.y = r; }
  // rear: cupboard on the left, then the galley
  part(1, -7.75); part(1, -8.85); K.box([0.44, F + 1.1, -8.3], [0.04, 2.2, 1.1], M.cream);
  K.box([0.95, F + 0.47, -9.0], [0.46, 0.08, 0.34], M.leather, { r: 0.03 }); K.box([0.95, F + 0.85, -8.9], [0.46, 0.6, 0.06], M.leather, { r: 0.02 });
  // galley: ovens and coffee at the back wall, counter and carts on the right
  part(1, z0 - 0.02, 0, M.grey, 0); part(-1, z0 - 0.02, 0, M.grey, 0); K.box([0, F + 0.45, -11.68], [3.0, 0.9, 0.58], M.grey); K.box([0, F + 0.915, -11.68], [3.06, 0.03, 0.62], M.steel); K.box([0, F + 1.78, -11.74], [2.3, 0.7, 0.48], M.grey, { r: 0.015 });
  for (let i = -3; i < 3; i++) { K.box([0.25 + i * 0.5, F + 0.45, -11.375], [0.46, 0.84, 0.03], i % 2 ? M.navy : M.white, { r: 0.015 }); K.box([0.25 + i * 0.5, F + 0.76, -11.35], [0.24, 0.035, 0.02], M.steel); if (Math.abs(0.25 + i * 0.5) < 1) K.box([0.25 + i * 0.5, F + 1.86, -11.49], [0.46, 0.46, 0.02], M.cream, { r: 0.01 }); }
  for (const i of [0, 1, 2]) { const x = -1.05 + i * 0.62; K.box([x, F + 1.2, -11.72], [0.56, 0.48, 0.46], M.steel, { r: 0.015 }); K.box([x - 0.05, F + 1.2, -11.485], [0.4, 0.36, 0.02], M.dark, { r: 0.01 }); K.box([x + 0.205, F + 1.2, -11.47], [0.02, 0.3, 0.03], M.chrome); const l = mesh(new THREE.PlaneGeometry(0.36, 0.3), new THREE.MeshStandardMaterial({ color: '#080808', emissive: '#ff8a2b', emissiveIntensity: 0 }), C, { name: 'oven' + i }); l.position.set(x - 0.05, F + 1.2, -11.472); }
  K.box([0.92, F + 1.16, -11.75], [0.34, 0.42, 0.36], M.dark, { r: 0.02 }); K.cyl([0.92, F + 1.03, -11.55], 0.065, 0.13, M.screenGlass, { seg: 18 }); K.box([0.92, F + 1.3, -11.565], [0.2, 0.06, 0.01], M.glow);
  K.box([-1.32, F + 0.45, -10.1], [0.72, 0.9, 1.9], M.grey); K.box([-1.3, F + 0.915, -10.1], [0.78, 0.03, 1.94], M.steel); for (let i = 0; i < 3; i++) { K.box([-0.945, F + 0.45, -9.45 - i * 0.62], [0.03, 0.84, 0.56], i % 2 ? M.white : M.navy, { r: 0.015 }); K.box([-0.925, F + 0.76, -9.45 - i * 0.62], [0.02, 0.035, 0.3], M.steel); }
  for (let i = 0; i < 5; i++) K.cyl([-1.45 + (i % 2) * 0.12, F + 0.99, -9.4 - i * 0.16], 0.036, 0.12, i % 3 ? M.white : M.cyan, { seg: 14 }); for (let i = 0; i < 4; i++) K.box([-1.4, F + 0.945 + i * 0.028, -10.7], [0.34, 0.02, 0.26], M.tray, { r: 0.008 });
  const menu = sign(512, 256, g => { g.fillStyle = NAVY; g.fillRect(0, 0, 512, 256); g.fillStyle = '#fff'; g.font = '800 44px system-ui'; g.textAlign = 'center'; g.fillText('SYNC AIR KITCHEN', 256, 64); g.font = '600 30px system-ui'; g.fillStyle = '#bfe4ff'; g.fillText('Pick a meal · heat it · serve it', 256, 122); g.font = '40px system-ui'; g.fillText('🍝  🍗  🍕  🥞  ☕', 256, 200); }, { lit: 0.35 }); { const p = mesh(new THREE.PlaneGeometry(0.9, 0.45), menu, C); p.position.set(-1.68, F + 1.5, -10.1); p.rotation.y = PI / 2; }
  cockpit(C, K, M, mesh, named);
  K.build(C, { shadow: false });
}
export const OVENS = [0, 1, 2].map(i => V(-1.05 + i * 0.62, FLOOR, -11.0)), MEALS = { pasta: ['🍝', 'pasta', '#e0a13c'], chicken: ['🍗', 'roast chicken', '#b8702f'], pizza: ['🍕', 'pizza', '#e2672e'], pancakes: ['🥞', 'pancakes', '#d99a4e'], coffee: ['☕', 'coffee', '#5b3420'] };
export const trayZ = s => s.hip.z + (s.biz ? 0.62 : 0.455);
export function trayMatrix(s, open) { const z = trayZ(s); return open ? new THREE.Matrix4().compose(V(s.hip.x, FLOOR + 0.665, z), new THREE.Quaternion(), V(s.biz ? 1.2 : 1, 1, s.biz ? 1.35 : 1.12)) : new THREE.Matrix4().compose(V(s.hip.x, FLOOR + 0.83, z + 0.035), new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), -PI / 2 + 0.16), V(s.biz ? 1.2 : 1, 1, 1)); }
export const WINS = WIN;
export const blindMatrix = (z, s, down) => new THREE.Matrix4().compose(V(s * 1.875 * (down ? 1 : 0.985), WIN_Y * 0.96 + (down ? 0 : 0.335), z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, s < 0 ? PI : 0, s * (down ? 0.22 : 0.4), 'ZYX')), V(1, down ? 1 : 0.05, 1));

function cockpit(C, K, M, mesh, named) {
  const F = FLOOR, P = M.panel, seatM = scan('leather', '#2b2f36');
  // seats
  for (const s of [1, -1]) { const x = s * 0.56, z = 13.6; K.box([x, F + 0.42, z], [0.5, 0.13, 0.5], seatM, { r: 0.05 }); K.box([x, F + 0.84, z - 0.29], [0.5, 0.74, 0.12], seatM, { r: 0.05, rot: [-0.12, 0, 0] }); K.box([x, F + 1.27, z - 0.35], [0.28, 0.2, 0.1], seatM, { r: 0.04 }); K.box([x, F + 0.2, z], [0.2, 0.36, 0.34], M.steel); for (const k of [0.29, -0.29]) K.box([x + k, F + 0.68, z], [0.05, 0.05, 0.36], P, { r: 0.015 }); K.box([s * 1.22, F + 0.5, 14.1], [0.4, 0.5, 1.5], P, { r: 0.03 }); K.cyl([s * 1.12, F + 0.83, 14.15], 0.022, 0.2, M.dark, { rot: [0.15, 0, 0] }); K.box([x, F + 0.15, 14.85], [0.3, 0.18, 0.05], M.steel, { rot: [-0.5, 0, 0] }); }
  // main panel, glare shield, pedestal, overhead
  K.box([0, F + 0.72, 15.02], [2.3, 0.62, 0.12], P, { r: 0.02, rot: [-0.2, 0, 0] }); K.box([0, F + 1.045, 14.9], [2.36, 0.07, 0.52], M.dark, { r: 0.03 }); K.box([0, F + 0.99, 14.68], [1.0, 0.1, 0.05], P, { r: 0.01 }); K.box([0, F + 0.3, 14.2], [0.42, 0.6, 1.3], P, { r: 0.03 }); K.box([0, F + 2.0, 13.75], [0.9, 0.05, 1.2], P, { rot: [0.12, 0, 0] });
  const dials = canvasTex(512, 512, g => { g.fillStyle = '#2a3038'; g.fillRect(0, 0, 512, 512); for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) { const k = (x * 7 + y * 13) % 5; g.fillStyle = '#12161b'; g.fillRect(14 + x * 55, 14 + y * 55, 44, 44); if (k < 2) { g.fillStyle = '#c9d2db'; g.fillRect(32 + x * 55, 22 + y * 55, 8, 28); } else if (k === 2) { g.fillStyle = '#b8c0c9'; g.beginPath(); g.arc(36 + x * 55, 36 + y * 55, 13, 0, 7); g.fill(); g.fillStyle = '#111'; g.fillRect(34 + x * 55, 24 + y * 55, 4, 12); } else { g.fillStyle = ['#2fd06b', '#ffb938', '#37a7ff'][(x + y) % 3]; g.fillRect(20 + x * 55, 30 + y * 55, 32, 11); } } }), dm = new THREE.MeshStandardMaterial({ map: dials, emissive: '#fff', emissiveMap: dials, emissiveIntensity: 0.35, roughness: 0.7 });
  { const a = mesh(new THREE.PlaneGeometry(0.86, 1.14), dm, C, { castShadow: false }); a.position.set(0, F + 1.97, 13.75); a.rotation.set(PI / 2 + 0.12, 0, 0); const b = mesh(new THREE.PlaneGeometry(0.38, 0.5), dm, C, { castShadow: false }); b.position.set(0, F + 0.605, 13.8); b.rotation.x = -PI / 2; }
  // six screens (drawn while you look at them)
  for (let i = 0; i < 5; i++) { const x = [0.82, 0.47, 0, -0.47, -0.82][i], m = mesh(new THREE.PlaneGeometry(i === 2 ? 0.36 : 0.31, 0.3), new THREE.MeshBasicMaterial({ color: '#05080c', toneMapped: false }), C, { name: 'scr' + i, castShadow: false }); m.position.set(x, F + 0.8, 14.945); m.rotation.set(0.2, PI, 0, 'YXZ'); }
  const lever = (n, x, c) => { const g = named(n, C); g.position.set(x, F + 0.6, 14.35); const k = new Kit(); k.box([0, 0.08, 0], [0.025, 0.18, 0.025], M.steel); k.box([0, 0.18, 0], [0.06, 0.05, 0.06], c, { r: 0.015 }); k.build(g, { shadow: false }); }; lever('thrL', 0.06, M.white); lever('thrR', -0.06, M.white); lever('flapLv', -0.16, M.cyan); lever('gearLv', 0.16, M.steel);
}

/* ---------- one copy ---------- */
export function buildPlane({ inside = true } = {}) {
  const T = planeTemplate(), root = T.root.clone(true), by = {}; if (!inside) root.getObjectByName('cabin').removeFromParent();
  root.traverse(o => { if (o.name) by[o.name] = o; });
  // these change per plane, so they can't share a material
  for (const n of ['strL', 'strR', 'beaT', 'beaB', 'lanL', 'lanR', 'navL', 'navR', 'navT', 'lavS0', 'lavS1', 'oven0', 'oven1', 'oven2', 'blurL', 'blurR']) if (by[n]) by[n].material = by[n].material.clone();
  const screens = []; if (inside) for (let i = 0; i < 5; i++) { const c = document.createElement('canvas'); c.width = 384; c.height = 372; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; by['scr' + i].material = new THREE.MeshBasicMaterial({ map: t, toneMapped: false }); screens.push({ g: c.getContext('2d'), t, c }); }
  return { root, by, screens, M: T.M };
}
