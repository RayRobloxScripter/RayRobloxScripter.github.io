// A 44-metre motor yacht you can walk around on while someone else steers: a saloon with a bar and dining table, a
// master bedroom, a bridge with working radar, a hot tub, sun loungers, a swim platform and a helipad on the roof.
// Everything solid on it moves with the hull, so you can stand, jump and sit while it's under way.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Kit, scan, paintMat, glassMat, canvasTex, place as placeModel } from './craft-kit.js';
import { yachtHelm } from './instruments.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = THREE.MathUtils.clamp, PI = Math.PI;
export const MAIN = 1.7, UPPER = 4.5, ROOF = 7.3, STERN = -17.5, BOW = 22, TANK = 1500;
const tOf = z => (z - STERN) / (BOW - STERN);
const beam = z => { const t = tOf(z); return 4.4 * (t < 0.5 ? 1 : Math.max(0, 1 - ((t - 0.5) / 0.5) ** 2.5)); };
const water = z => { const t = tOf(z); return 4.05 * (t < 0.42 ? 1 : Math.max(0, 1 - ((t - 0.42) / 0.52) ** 1.9)); };
const sheer = z => 2.55 + 0.9 * Math.max(0, tOf(z)) ** 2, keel = z => -1.55 * Math.min(1, (1 - tOf(z)) * 5);

// seats: where your hips go (yacht space), which way you face, and where you stand up
const seat = (name, x, y, z, yaw, sx, sz, o = {}) => ({ name, hip: V(x, y, z), yaw, door: V(sx, o.sy ?? Math.round(0) + (o.deck ?? MAIN), sz), ...o });
export const YACHT_SEATS = [
  seat('captain’s chair', 0.55, UPPER + 0.78, 3.15, 0, 0.55, 2.2, { drive: true, deck: UPPER }),
  seat('navigator’s chair', -0.75, UPPER + 0.78, 3.15, 0, -0.75, 2.2, { deck: UPPER }),
  seat('sofa', 2.25, MAIN + 0.5, -7.6, -PI / 2, 1.3, -7.6), seat('sofa', 2.25, MAIN + 0.5, -6.8, -PI / 2, 1.3, -6.8), seat('sofa', 2.25, MAIN + 0.5, -6.0, -PI / 2, 1.3, -6.0),
  seat('bar stool', -0.95, MAIN + 0.86, 4.0, -PI / 2 + PI, -1.8, 4.0 - 0.9), seat('bar stool', -0.95, MAIN + 0.86, 4.9, -PI / 2 + PI, -1.8, 5.6),
  seat('deck sofa', -0.9, MAIN + 0.55, -16.4, 0, -0.9, -15.2), seat('deck sofa', 0, MAIN + 0.55, -16.4, 0, 0, -15.2), seat('deck sofa', 0.9, MAIN + 0.55, -16.4, 0, 0.9, -15.2),
  seat('hot tub', 0.75, UPPER + 0.42, -9.4, -PI / 2, 1.9, -9.4, { deck: UPPER, wet: true }), seat('hot tub', -0.75, UPPER + 0.42, -9.4, PI / 2, -1.9, -9.4, { deck: UPPER, wet: true }), seat('hot tub', 0, UPPER + 0.42, -8.65, PI, 0, -7.4, { deck: UPPER, wet: true }),
  seat('bow sofa', -0.7, MAIN + 0.55, 9.6, 0, -0.7, 10.7), seat('bow sofa', 0.7, MAIN + 0.55, 9.6, 0, 0.7, 10.7),
];

function hullGeometry(lo, hi) {                     // lo..hi: which band of the side (0 = keel, 1 = top edge)
  const pos = [], idx = [], uv = [], NZ = 70, NY = 12;
  for (let i = 0; i <= NZ; i++) {
    const z = STERN + (BOW - STERN) * (i / NZ) ** 0.92, B = beam(z), W = Math.min(B, water(z)), k = keel(z), S = sheer(z);
    const prof = f => { const y = k + (S - k) * f; if (y <= 0) { const t = k ? 1 - y / k : 1; return [W * (0.25 + 0.75 * t ** 0.6) * Math.min(1, t * 6), y]; } const t = y / S; return [W + (B - W) * t ** 1.5, y]; };
    const f0 = typeof lo === 'function' ? lo(k, S) : lo, f1 = typeof hi === 'function' ? hi(k, S) : hi;
    for (const s of [1, -1]) for (let j = 0; j <= NY; j++) { const [x, y] = prof(f0 + (f1 - f0) * j / NY); pos.push(s * x, y, z + Math.max(0, y) * 0.16 * tOf(z) ** 3); uv.push(z, y); }
  }
  const r = NY + 1, row = r * 2;
  for (let i = 0; i < NZ; i++) for (const s of [0, 1]) for (let j = 0; j < NY; j++) { const a = i * row + s * r + j, b = a + row; s ? idx.push(a, b, a + 1, b, b + 1, a + 1) : idx.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const band = (y0, y1) => [(k, S) => (y0 - k) / (S - k), (k, S) => (Math.min(y1, S) - k) / (S - k)];

export function buildYacht(color = '#12253f', name = 'SEA BREEZE') {
  const root = new THREE.Group(), K = new Kit(), inside = new THREE.Group(), out = { root, inside };
  root.add(inside);                                  // furniture: only drawn when you're near (it's the heaviest part)
  const place = (_, ...a) => { const h = placeModel(inside, ...a); h.ready.then(g => g?.traverse(o => { if (o.isMesh) o.castShadow = false; })); return h; };
  const white = paintMat('#f4f5f5', { roughness: 0.22 }), navy = paintMat(color, { roughness: 0.2 }), red = new THREE.MeshStandardMaterial({ color: '#5c1a17', roughness: 0.8 }), black = new THREE.MeshStandardMaterial({ color: '#121417', roughness: 0.4, metalness: 0.2 }), steel = new THREE.MeshStandardMaterial({ color: '#dfe4e8', roughness: 0.13, metalness: 1 });
  const teak = scan('deck', '#ffe3c2', { rough: 0.95 }), walnut = scan('teak', '#b9825c', { rough: 0.6 }), parquet = scan('parquet', '#d9c2a3', { rough: 0.7 }), marble = scan('marble', '#f2efe9', { rough: 0.4 }), carpet = scan('carpet', '#c9c2b6'), leather = scan('leather', '#e9e2d4'), tan = scan('leather', '#8a5a38'), cushion = scan('velvet', '#f0ede6'), blue = scan('velvet', '#2f4a6b'), head = new THREE.MeshStandardMaterial({ color: '#f3f0ea', roughness: 0.9 });
  const tint = glassMat('#0d151b', 0.62), clear = glassMat('#9fc0cf', 0.2), glow = new THREE.MeshStandardMaterial({ color: '#222', emissive: '#ffe2b4', emissiveIntensity: 1.5 }), under = new THREE.MeshStandardMaterial({ color: '#111', emissive: '#37b6ff', emissiveIntensity: 2 });
  out.glow = glow; out.under = under;
  /* hull */
  const hm = (g, m) => { const o = new THREE.Mesh(g, m); o.castShadow = o.receiveShadow = true; root.add(o); return o; };
  white.side = navy.side = THREE.DoubleSide;
  hm(hullGeometry(0, band(0, 0.12)[1]), red); hm(hullGeometry(...band(0.12, 0.3)), white); hm(hullGeometry(band(0.3, 1)[0], 1), navy);
  const tr = new THREE.Shape([[-4.4, 2.55], [-4.05, 0], [-3.2, -1.1], [0, -1.55], [3.2, -1.1], [4.05, 0], [4.4, 2.55]].map(p => new THREE.Vector2(...p))); K.add(new THREE.ShapeGeometry(tr).rotateY(PI), navy, [0, 0, STERN]);
  const label = (text, w, h, px, pos, yaw) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ transparent: true, roughness: 0.2, metalness: 0.9, map: canvasTex(1024, 1024 * h / w, (g, W, H) => { g.fillStyle = '#e8eef2'; g.font = `600 ${px}px Georgia, serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, W / 2, H / 2, W * 0.96); }) })); m.position.set(...pos); m.rotation.y = yaw; m.layers.set(2); root.add(m); };
  label(name, 3.6, 0.55, 110, [0, 1.35, STERN - 0.02], PI);
  // rub rail, portholes, anchors
  for (const s of [1, -1]) {
    const rail = [], cap = []; for (let z = STERN; z <= BOW - 0.4; z += 1.3) { rail.push([s * (water(z) + (beam(z) - water(z)) * 0.55 + 0.05), 1.75, z + 0.28 * tOf(z) ** 3]); cap.push([s * Math.max(0.02, beam(z) - 0.05), sheer(z) + 0.02, z + sheer(z) * 0.16 * tOf(z) ** 3]); }
    K.tube(cap, 0.06, walnut, { seg: 90 });
    for (let z = -13; z < 13; z += 3.2) { const x = water(z) + (beam(z) - water(z)) * 0.36, a = Math.atan2(beam(z + 0.5) - beam(z - 0.5), 1); K.box([s * (x + 0.035), 1.1, z], [0.06, 0.42, 1.5], black, { r: 0.03, rot: [0, s * a, 0] }); K.box([s * (x + 0.02), 1.1, z], [0.05, 0.5, 1.6], steel, { r: 0.025, rot: [0, s * a, 0] }); }
    K.box([s * 1.35, 1.6, 18.3], [0.12, 0.8, 0.35], steel, { r: 0.04, rot: [0, s * -0.75, 0] }); K.box([s * 1.52, 1.25, 18.35], [0.1, 0.12, 0.9], steel, { r: 0.04, rot: [0, s * -0.75, 0] });
    for (const z of [-16.8, -4, 8, 16]) { K.cyl([s * (beam(z) - 0.32), MAIN + 0.1, z], 0.035, 0.2, steel); K.cyl([s * (beam(z) - 0.32), MAIN + 0.2, z], 0.03, 0.36, steel, { rot: [PI / 2, 0, 0] }); }
  }
  /* main deck floor + hull walls (solid pieces follow the curved outline) */
  const step = 2.05; let floorShape = new THREE.Shape(); const edge = []; for (let z = STERN; z <= BOW - 0.7; z += 0.6) edge.push([beam(z) - 0.06, z]);
  floorShape.moveTo(edge[0][0], -edge[0][1]); edge.forEach(([x, z]) => floorShape.lineTo(x, -z)); [...edge].reverse().forEach(([x, z]) => floorShape.lineTo(-x, -z));
  K.add(new THREE.ShapeGeometry(floorShape).rotateX(-PI / 2), teak, [0, MAIN + 0.005, 0]);
  for (let z = STERN; z < BOW - 1; z += step) {
    const z2 = Math.min(BOW - 0.6, z + step), b1 = beam(z), b2 = beam(z2), m = (z + z2) / 2, L = Math.hypot(z2 - z, b2 - b1), a = Math.atan2(b2 - b1, z2 - z), S = sheer(m);
    K.solid([0, MAIN - 0.35, m], [Math.max(0.4, Math.min(b1, b2) * 2 - 0.1), 0.7, z2 - z + 0.02]);
    for (const s of [1, -1]) { K.solid([s * ((b1 + b2) / 2 - 0.08), (S - 1.6) / 2, m], [0.22, S + 1.6, L + 0.1], [0, s * a, 0]); K.add(new THREE.BoxGeometry(0.05, S - MAIN, L), white, [s * ((b1 + b2) / 2 - 0.13), (S + MAIN) / 2, m], [0, s * a, 0]); }
  }
  // transom with two gates down to the swim platform
  for (const [x, w] of [[0, 5.4], [4.1, 0.7], [-4.1, 0.7]]) K.box([x, 2.12, STERN + 0.16], [w, 0.88, 0.2], white, { solid: true, r: 0.04 });
  K.box([0, 0.36, -19.4], [8.2, 0.22, 3.9], teak, { solid: true }); K.box([0, 0.2, -19.4], [8.24, 0.2, 3.94], white, { r: 0.08 }); K.box([0, 0.28, -21.36], [7.6, 0.05, 0.04], under);
  for (const s of [1, -1]) { for (let i = 0; i < 5; i++) { const top = 0.7 + i * 0.25; K.box([s * 3.22, top - 0.02, STERN - 1.22 + i * 0.29], [1.0, 0.05, 0.33], teak); K.box([s * 3.22, (top + 0.4) / 2, STERN - 1.2 + i * 0.29], [1.04, top - 0.46, 0.31], white); } K.solid([s * 3.22, 1.085, STERN - 0.6], [1.05, 1.23, 1.6], [0, 0, 0], 'wedge'); K.box([s * 3.22, 0.9, STERN - 0.2], [1.05, 1.0, 0.4], white); for (const q of [-0.2, 0.2]) K.cyl([s * 0.9 + q, -0.2, -21.4], 0.02, 1.3, steel); }
  /* railings */
  const railing = (x1, z1, x2, z2, y, o = {}) => {
    const L = Math.hypot(x2 - x1, z2 - z1), a = Math.atan2(x2 - x1, z2 - z1), mx = (x1 + x2) / 2, mz = (z1 + z2) / 2, H = o.h || 1.02;
    K.cyl([mx, y + H, mz], 0.028, L, steel, { rot: [PI / 2, 0, 0], seg: 12 }); const last = K.by.get(steel).pop(); last.translate(-mx, -y - H, -mz).rotateY(a).translate(mx, y + H, mz); K.by.get(steel).push(last);
    K.add(new THREE.BoxGeometry(0.016, H - 0.16, L - 0.06), clear, [mx, y + H / 2, mz], [0, a, 0]);
    for (let i = 0, n = Math.max(1, Math.round(L / 1.6)); i <= n; i++) K.cyl([x1 + (x2 - x1) * i / n, y + H / 2, z1 + (z2 - z1) * i / n], 0.02, H, steel, { seg: 10 });
    K.solid([mx, y + H / 2, mz], [0.1, H, L], [0, a, 0]);
  };
  /* main deck house (saloon) */
  const HX = 3.0, Z1 = -10, Z2 = 7.5;
  for (const s of [1, -1]) { K.box([s * HX, MAIN + 0.35, (Z1 + Z2) / 2], [0.14, 0.7, Z2 - Z1], white, { r: 0.02 }); K.box([s * HX, MAIN + 1.42, (Z1 + Z2) / 2], [0.07, 1.46, Z2 - Z1 - 0.1], tint); K.box([s * HX, MAIN + 2.42, (Z1 + Z2) / 2], [0.16, 0.6, Z2 - Z1], white, { r: 0.02 }); for (let z = Z1 + 0.1; z <= Z2; z += 3.45) K.box([s * HX, MAIN + 1.4, z], [0.12, 1.5, 0.09], black); K.solid([s * HX, MAIN + 1.4, (Z1 + Z2) / 2], [0.16, 2.8, Z2 - Z1]); }
  K.box([0, MAIN + 1.4, Z2 + 0.25], [6.1, 2.8, 0.16], tint, { rot: [-0.22, 0, 0] }); K.box([0, MAIN + 0.4, Z2 + 0.5], [6.15, 0.8, 0.12], white, { rot: [-0.22, 0, 0] }); K.solid([0, MAIN + 1.4, Z2 + 0.2], [6.1, 2.8, 0.3]);
  for (const s of [1, -1]) { K.box([s * 2.2, MAIN + 1.3, Z1], [1.6, 2.5, 0.06], tint, { solid: true }); K.box([s * 1.42, MAIN + 1.3, Z1], [0.07, 2.6, 0.1], steel); }
  K.box([0, MAIN + 2.66, Z1], [6, 0.28, 0.16], white);
  K.box([0, MAIN + 0.012, (Z1 + Z2) / 2], [5.86, 0.02, Z2 - Z1 - 0.1], parquet); K.box([0, UPPER - 0.25, (Z1 + Z2) / 2], [5.9, 0.04, Z2 - Z1], head);
  for (const x of [-2.6, 2.6, 0]) K.box([x, UPPER - 0.275, (Z1 + Z2) / 2], [x ? 0.05 : 0.12, 0.02, Z2 - Z1 - 1], glow);
  for (const s of [1, -1]) K.box([s * 2.9, MAIN + 0.36, (Z1 + Z2) / 2], [0.04, 0.68, Z2 - Z1 - 0.1], walnut);
  // lounge
  K.box([1.2, MAIN + 0.03, -6.8], [3.1, 0.025, 4.2], carpet); place(root, 'sofa_03', [2.35, MAIN, -6.8], -PI / 2); place(root, 'mid_century_lounge_chair', [0.1, MAIN, -8.6], 0.35); place(root, 'modern_coffee_table_01', [1.05, MAIN + 0.03, -6.8], 0, 1); place(root, 'ceramic_vase_01', [1.05, MAIN + 0.42, -7.0], 0, 0.8);
  K.box([-2.7, MAIN + 0.3, -6.8], [0.45, 0.5, 2.8], walnut, { r: 0.02, solid: true }); K.box([-2.86, MAIN + 1.5, -6.8], [0.05, 1.12, 1.96], black, { r: 0.02 }); place(root, 'boombox', [-2.68, MAIN + 0.55, -5.75], PI / 2, 0.8); place(root, 'calathea_orbifolia_01', [-2.5, MAIN, -9.4], 0, 1.5); place(root, 'anthurium_botany_01', [2.4, MAIN, -9.3], 0, 1); K.solid([2.35, MAIN + 0.3, -6.8], [0.95, 0.6, 2.7]); K.solid([1.05, MAIN + 0.2, -6.8], [0.6, 0.4, 1.2]);
  const tv = document.createElement('canvas'); tv.width = 512; tv.height = 288; const tvT = new THREE.CanvasTexture(tv); tvT.colorSpace = THREE.SRGBColorSpace; const tvM = new THREE.Mesh(new THREE.PlaneGeometry(1.88, 1.05), new THREE.MeshStandardMaterial({ color: '#000', emissive: '#fff', emissiveMap: tvT, roughness: 0.15 })); tvM.position.set(-2.83, MAIN + 1.5, -6.8); tvM.rotation.y = PI / 2; root.add(tvM); out.tv = { g: tv.getContext('2d'), t: tvT };
  // dining
  place(root, 'dining_table', [0.9, MAIN, -1.2], PI / 2); K.solid([0.9, MAIN + 0.4, -1.2], [1.3, 0.8, 2.2]); for (const z of [-1.95, -1.2, -0.45]) { place(root, 'dining_chair_02', [1.85, MAIN, z], -PI / 2); place(root, 'dining_chair_02', [-0.05, MAIN, z], PI / 2); } place(root, 'Chandelier_03', [0.9, UPPER - 1.3, -1.2], 0, 1); place(root, 'ceramic_vase_03', [0.9, MAIN + 0.88, -1.2]); place(root, 'fancy_picture_frame_02', [-2.82, MAIN + 1.2, -1.2], PI / 2, 0.01 + 1);
  // bar + galley
  K.box([-0.1, MAIN + 0.5, 4.6], [0.6, 1.0, 3.0], walnut, { r: 0.02, solid: true }); K.box([-0.1, MAIN + 1.03, 4.6], [0.85, 0.06, 3.2], marble, { r: 0.015 }); K.box([-0.43, MAIN + 0.1, 4.6], [0.03, 0.04, 2.9], glow); for (const z of [4.0, 4.9, 5.7]) place(root, 'bar_chair_round_01', [-0.95, MAIN, z], 0);
  K.box([2.55, MAIN + 0.45, 4.6], [0.65, 0.9, 5.0], white, { r: 0.015, solid: true }); K.box([2.54, MAIN + 0.93, 4.6], [0.7, 0.05, 5.05], marble, { r: 0.012 }); place(root, 'electric_stove', [2.5, MAIN, 3.2], -PI / 2, 1.06); place(root, 'vintage_microwave', [2.6, MAIN + 0.95, 5.5], -PI / 2, 0.55); place(root, 'vintage_electric_kettle', [2.55, MAIN + 0.95, 4.6], 0.4, 0.8); K.box([2.5, MAIN + 1.05, 2.4], [0.42, 1.0, 0.65], steel, { r: 0.03, solid: true }); K.box([2.5, MAIN + 0.96, 6.4], [0.4, 0.02, 0.5], steel); K.tube([[2.75, MAIN + 0.95, 6.4], [2.75, MAIN + 1.25, 6.4], [2.6, MAIN + 1.3, 6.4], [2.5, MAIN + 1.2, 6.4]], 0.018, steel);
  for (let i = 0; i < 9; i++) K.cyl([-0.05 + (i % 2) * 0.1, MAIN + 1.2, 5.75 + i * 0.045], 0.032, 0.28, [tint, black, navy][i % 3], { r2: 0.016, seg: 12 });
  /* upper deck */
  const UX = 3.9; K.box([0, UPPER - 0.11, -2.4], [UX * 2, 0.22, 19.8], white, { r: 0.06, solid: true }); K.box([0, UPPER + 0.006, -2.4], [UX * 2 - 0.2, 0.014, 19.6], teak); for (const s of [1, -1]) K.box([s * (UX - 0.02), UPPER - 0.12, -2.4], [0.05, 0.05, 19.4], glow);
  railing(UX - 0.1, -12.2, UX - 0.1, 7.3, UPPER); railing(-UX + 0.1, -12.2, -UX + 0.1, 7.3, UPPER); railing(-UX + 0.1, 7.3, UX - 0.1, 7.3, UPPER); railing(-UX + 0.1, -12.2, 2.65, -12.2, UPPER);
  const stairs = (x, y, z, run, rise, w = 1.05) => { const n = Math.round(rise / 0.2); for (let i = 0; i < n; i++) K.box([x, y + (i + 1) * rise / n - 0.03, z + (i + 0.5) * run / n], [w, 0.055, run / n + 0.05], teak, { r: 0.01 }); for (const s of [1, -1]) { K.box([x + s * w / 2, y + rise / 2 - 0.12, z + run / 2], [0.06, 0.22, Math.hypot(run, rise)], white, { rot: [-Math.atan2(rise, run), 0, 0] }); K.tube([[x + s * w / 2, y + 0.95, z], [x + s * w / 2, y + rise + 0.95, z + run]], 0.024, steel, { seg: 2 }); } K.solid([x, y + rise / 2, z + run / 2], [w, rise, run], [0, 0, 0], 'wedge'); };
  stairs(3.25, MAIN, -16.5, 4.25, UPPER - MAIN); stairs(-3.1, UPPER, -11.9, 4.3, ROOF - UPPER);
  // hot tub
  K.cyl([0, UPPER + 0.3, -9.4], 1.5, 0.6, walnut, { seg: 48 }); K.add(new THREE.TorusGeometry(1.34, 0.13, 12, 48).rotateX(PI / 2), white, [0, UPPER + 0.6, -9.4]); K.add(new THREE.CylinderGeometry(1.26, 1.26, 0.5, 40, 1, true), under, [0, UPPER + 0.36, -9.4]); for (let i = 0; i < 14; i++) { const a = i / 14 * 2 * PI; K.solid([Math.sin(a) * 1.4, UPPER + 0.32, -9.4 + Math.cos(a) * 1.4], [0.65, 0.64, 0.2], [0, a, 0]); }
  out.tub = new THREE.Mesh(new THREE.CircleGeometry(1.27, 40).rotateX(-PI / 2), new THREE.MeshStandardMaterial({ color: '#8fdcf2', transparent: true, opacity: 0.6, roughness: 0.05, emissive: '#1a7fb0', emissiveIntensity: 0.35 })); out.tub.position.set(0, UPPER + 0.54, -9.4); out.tub.layers.set(2); root.add(out.tub);
  const lounger = (x, y, z, yaw) => { const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = yaw; root.add(g); const q = new Kit(); q.box([0, 0.24, 0.25], [0.7, 0.05, 1.35], walnut, { r: 0.02 }); q.box([0, 0.33, 0.25], [0.66, 0.12, 1.32], cushion, { r: 0.05 }); q.box([0, 0.52, -0.68], [0.66, 0.11, 0.75], cushion, { r: 0.05, rot: [-0.62, 0, 0] }); q.box([0, 0.68, -0.86], [0.5, 0.1, 0.22], blue, { r: 0.05, rot: [-0.62, 0, 0] }); for (const a of [-0.3, 0.3]) for (const b of [-0.3, 0.8]) q.box([a, 0.12, b], [0.05, 0.24, 0.05], steel); q.build(g); K.solid([x, y + 0.2, z], [0.75, 0.4, 1.9], [0, yaw, 0]); };
  lounger(2.6, UPPER, -9.6, 0.3); lounger(2.6, UPPER, -6.4, 0.1);
  for (const s of [1, -1]) K.cyl([s * 3.3, (UPPER + ROOF) / 2, -7.0], 0.07, ROOF - UPPER, steel);
  // upper house: master bedroom aft, bridge forward
  const W = 2.75, A = -4.4, B = 5.3, D = 1.35, H = ROOF - UPPER;
  for (const s of [1, -1]) for (const [z1, z2, solid] of [[A, 1.6, true], [s > 0 ? 1.6 : 2.6, B, true]]) { const m = (z1 + z2) / 2, L = z2 - z1; K.box([s * W, UPPER + 0.35, m], [0.12, 0.7, L], white, { r: 0.02 }); K.box([s * W, UPPER + 1.4, m], [0.06, 1.42, L - 0.06], tint); K.box([s * W, UPPER + 2.4, m], [0.13, 0.6, L], white, { r: 0.02 }); if (solid) K.solid([s * W, UPPER + H / 2, m], [0.14, H, L]); }
  K.box([-W, UPPER + 2.45, 2.1], [0.13, 0.5, 1.0], white);
  for (const s of [1, -1]) K.box([s * 1.85, UPPER + H / 2, A], [1.8, H, 0.1], s > 0 ? tint : white, { solid: true }); K.box([0, UPPER + 2.5, A], [1.9, 0.45, 0.1], white);
  K.box([0, UPPER + H / 2, D], [W * 2, H, 0.1], walnut, { solid: true });
  K.box([0, UPPER + 1.75, B + 0.2], [W * 2, 1.75, 0.07], clear, { rot: [0.3, 0, 0] }); K.box([0, UPPER + 0.5, B + 0.05], [W * 2, 1.0, 0.14], white, { r: 0.03 }); for (const x of [-W, -0.95, 0.95, W]) K.box([x, UPPER + 1.75, B + 0.21], [0.07, 1.8, 0.1], black, { rot: [0.3, 0, 0] }); K.solid([0, UPPER + H / 2, B + 0.1], [W * 2, H, 0.3]);
  K.box([0, UPPER + 0.016, (A + D) / 2], [W * 2 - 0.1, 0.02, D - A], carpet); K.box([0, UPPER + 0.016, (B + D) / 2], [W * 2 - 0.1, 0.02, B - D], parquet); K.box([0, ROOF - 0.26, (A + B) / 2], [W * 2, 0.03, B - A], head); for (const x of [-2.3, 2.3]) K.box([x, ROOF - 0.285, (A + B) / 2], [0.05, 0.02, B - A - 0.6], glow);
  // bedroom
  const bed = (x, y, z) => { K.box([x, y + 0.2, z], [2.0, 0.3, 2.15], walnut, { r: 0.03, solid: true }); K.box([x, y + 0.46, z - 0.02], [1.9, 0.26, 2.05], head, { r: 0.1 }); K.box([x, y + 0.6, z - 0.32], [1.98, 0.12, 1.45], cushion, { r: 0.055 }); K.box([x, y + 0.67, z - 0.78], [2.0, 0.06, 0.5], blue, { r: 0.03 }); for (const s of [-0.47, 0.47]) { K.box([x + s, y + 0.69, z + 0.72], [0.78, 0.19, 0.46], head, { r: 0.09, rot: [0.35, 0, 0] }); K.box([x + s, y + 0.76, z + 0.5], [0.5, 0.16, 0.38], blue, { r: 0.075, rot: [0.55, 0, 0] }); } K.box([x, y + 0.85, z + 1.1], [2.5, 1.3, 0.1], tan, { r: 0.04 }); };
  bed(0, UPPER, 0.1); for (const s of [1, -1]) place(root, 'ClassicNightstand_01', [s * 1.5, UPPER, 0.95], PI, 0.9); place(root, 'desk_lamp_arm_01', [1.5, UPPER + 0.63, 0.95], PI, 0.6); place(root, 'brass_vase_02', [-1.5, UPPER + 0.63, 0.95], 0, 0.6); place(root, 'modern_arm_chair_01', [-1.9, UPPER, -3.0], 0.8, 0.9); place(root, 'drawer_cabinet', [2.38, UPPER, -2.9], -PI / 2, 0.8); place(root, 'ornate_mirror_01', [1.2, UPPER + 1.3, 1.28], PI, 1.2);
  // bridge
  K.box([0, UPPER + 0.5, 4.5], [4.6, 1.0, 0.7], black, { r: 0.05, solid: true }); K.box([0, UPPER + 1.03, 4.42], [4.7, 0.07, 0.95], walnut, { r: 0.02, rot: [-0.12, 0, 0] }); K.box([0, UPPER + 1.3, 4.72], [3.9, 0.56, 0.08], black, { r: 0.03, rot: [0.28, 0, 0] });
  out.screens = [-1.25, 0, 1.25].map(x => { const c = document.createElement('canvas'); c.width = 560; c.height = 250; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const m = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.5), new THREE.MeshStandardMaterial({ color: '#000', emissive: '#fff', emissiveMap: t, roughness: 0.2 })); m.position.set(x, UPPER + 1.31, 4.665); m.rotation.set(-0.28, PI, 0, 'YXZ'); root.add(m); return { g: c.getContext('2d'), t }; });
  out.wheel = new THREE.Group(); out.wheel.position.set(0.55, UPPER + 1.08, 3.98); out.wheel.rotation.x = -0.5; root.add(out.wheel); const wk = new Kit(); wk.add(new THREE.TorusGeometry(0.25, 0.02, 12, 40), walnut); for (let i = 0; i < 3; i++) wk.box([0, 0, 0], [0.5, 0.025, 0.015], steel, { rot: [0, 0, i * PI / 3] }); wk.cyl([0, 0, 0], 0.05, 0.04, steel, { rot: [PI / 2, 0, 0] }); wk.build(out.wheel);
  K.box([1.15, UPPER + 1.1, 4.15], [0.22, 0.06, 0.3], steel, { r: 0.02 }); out.lever = new THREE.Group(); out.lever.position.set(1.15, UPPER + 1.12, 4.15); root.add(out.lever); const lk = new Kit(); for (const s of [-0.05, 0.05]) { lk.cyl([s, 0.1, 0], 0.012, 0.2, steel); lk.cyl([s, 0.2, 0], 0.025, 0.07, black, { rot: [0, 0, PI / 2] }); } lk.build(out.lever);
  for (const x of [0.55, -0.75]) { K.cyl([x, UPPER + 0.28, 3.1], 0.07, 0.55, steel); K.cyl([x, UPPER + 0.03, 3.1], 0.3, 0.04, steel); K.box([x, UPPER + 0.6, 3.14], [0.62, 0.16, 0.58], tan, { r: 0.06 }); K.box([x, UPPER + 1.08, 2.83], [0.6, 0.85, 0.16], tan, { r: 0.07, rot: [-0.14, 0, 0] }); for (const s of [1, -1]) K.box([x + s * 0.34, UPPER + 0.82, 3.1], [0.09, 0.07, 0.46], tan, { r: 0.03 }); }
  /* roof: helipad, radar arch */
  K.box([0, ROOF - 0.11, -1.0], [7.4, 0.22, 13.4], white, { r: 0.06, solid: true });
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 8.6).rotateX(-PI / 2), new THREE.MeshStandardMaterial({ roughness: 0.85, map: canvasTex(1024, 1224, (g, w, h) => { g.fillStyle = '#3c4349'; g.fillRect(0, 0, w, h); for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '0,0,0' : '255,255,255'},.05)`; g.fillRect(Math.random() * w, Math.random() * h, 2, 2); } g.strokeStyle = '#f3c613'; g.lineWidth = 22; g.beginPath(); g.arc(w / 2, h / 2, 420, 0, 7); g.stroke(); g.strokeStyle = '#f5f5f5'; g.lineWidth = 46; g.beginPath(); g.moveTo(w / 2 - 110, h / 2 - 170); g.lineTo(w / 2 - 110, h / 2 + 170); g.moveTo(w / 2 + 110, h / 2 - 170); g.lineTo(w / 2 + 110, h / 2 + 170); g.moveTo(w / 2 - 110, h / 2); g.lineTo(w / 2 + 110, h / 2); g.stroke(); g.lineWidth = 8; g.strokeRect(14, 14, w - 28, h - 28); }) })); pad.position.set(0, ROOF + 0.012, -3.2); pad.receiveShadow = true; root.add(pad);
  for (const s of [1, -1]) for (let z = -7; z <= 1; z += 2) K.box([s * 3.55, ROOF + 0.03, z], [0.12, 0.05, 0.12], glow);
  for (const s of [1, -1]) K.tube([[s * 2.6, ROOF, 4.1], [s * 2.2, ROOF + 1.1, 3.7], [0, ROOF + 1.45, 3.5]], 0.1, white, { seg: 16 }); K.cyl([s0(), ROOF + 2.0, 3.5], 0.05, 1.3, white); K.add(new THREE.SphereGeometry(0.42, 24, 16), white, [1.6, ROOF + 1.65, 3.6]); K.add(new THREE.SphereGeometry(0.42, 24, 16), white, [-1.6, ROOF + 1.65, 3.6]); K.cyl([0.3, ROOF + 2.2, 3.5], 0.012, 2.2, black);
  out.radar = new THREE.Group(); out.radar.position.set(0, ROOF + 2.72, 3.5); root.add(out.radar); const rk = new Kit(); rk.box([0, 0, 0], [1.7, 0.12, 0.1], white, { r: 0.03 }); rk.cyl([0, -0.1, 0], 0.1, 0.12, white); rk.build(out.radar);
  /* aft cockpit, bow */
  K.box([0, MAIN + 0.25, -16.4], [3.6, 0.42, 0.95], white, { r: 0.06, solid: true }); K.box([0, MAIN + 0.5, -16.35], [3.5, 0.14, 0.85], cushion, { r: 0.06 }); K.box([0, MAIN + 0.78, -16.8], [3.5, 0.5, 0.18], cushion, { r: 0.07, rot: [-0.15, 0, 0] }); for (const x of [-1.3, 1.3]) K.box([x, MAIN + 0.72, -16.5], [0.45, 0.4, 0.14], blue, { r: 0.06, rot: [-0.3, 0.2, 0] }); place(root, 'CoffeeTable_01', [0, MAIN, -14.6], 0, 0.95); K.solid([0, MAIN + 0.25, -14.6], [1.4, 0.5, 0.9]); place(root, 'planter_box_01', [-3.4, MAIN, -11], PI / 2); place(root, 'life_jacket', [-2.6, MAIN + 0.6, Z1 - 0.1], PI, 0.8);
  K.box([0, MAIN + 0.25, 9.6], [3.2, 0.42, 0.95], white, { r: 0.06, solid: true }); K.box([0, MAIN + 0.5, 9.65], [3.1, 0.14, 0.85], cushion, { r: 0.06 }); K.box([0, MAIN + 0.78, 9.2], [3.1, 0.5, 0.18], cushion, { r: 0.07, rot: [-0.15, 0, 0] }); K.box([0, MAIN + 0.3, 13], [2.6, 0.4, 2.4], white, { r: 0.1, solid: true }); K.box([0, MAIN + 0.56, 13], [2.5, 0.16, 2.3], cushion, { r: 0.07 }); K.box([0, MAIN + 0.7, 12.1], [1.9, 0.15, 0.3], blue, { r: 0.07 });
  K.cyl([0, MAIN + 0.25, 17], 0.22, 0.5, steel, { solid: true }); K.cyl([0, MAIN + 0.52, 17], 0.28, 0.06, steel); K.tube([[0, MAIN + 0.15, 17.2], [0.1, MAIN + 0.05, 18.2], [0.6, MAIN + 0.12, 19.2]], 0.04, steel); K.cyl([0, sheer(21) + 0.75, 20.9], 0.02, 1.4, steel);
  for (const s of [1, -1]) { K.add(new THREE.TorusGeometry(0.33, 0.075, 12, 32), new THREE.MeshStandardMaterial({ color: '#f26a1b', roughness: 0.6 }), [s * (HX + 0.12), MAIN + 1.2, -9.4], [0, PI / 2, 0]); }
  K.build(root); out.cols = K.cols;
  for (const [c, p] of [['#ff2020', [3.95, UPPER + 1.1, 7.3]], ['#20ff50', [-3.95, UPPER + 1.1, 7.3]], ['#ffffff', [0, ROOF + 3.35, 3.5]]]) { const m = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), new THREE.MeshStandardMaterial({ color: '#111', emissive: c, emissiveIntensity: 6 })); m.position.set(...p); root.add(m); }
  return out;
  function s0() { return 0; }
}
const LIGHTS = [[0, MAIN + 2.4, -6.8, 16], [0, MAIN + 2.4, 0, 16], [0.5, MAIN + 2.4, 5, 16], [0, UPPER + 2.3, -1.5, 13], [0, UPPER + 2.3, 3, 8], [0, UPPER - 0.5, -14, 14], [0, UPPER + 1, -9.4, 9]];

export class Yacht {
  constructor(cm, def) {
    this.kind = 'yacht'; this.cm = cm; this.id = def.id; this.color = def.color || '#12253f'; this.seatDefs = YACHT_SEATS; this.seats = YACHT_SEATS.map(() => null); this.camDist = 46; this.camHead = 9; this.size = 23;
    this.lvl = cm.world.water?.level ?? def.pos[1];
    this.home = { pos: V(def.pos[0], this.lvl, def.pos[2]), yaw: (def.yaw || 0) * PI / 180 };
    this.pos = this.home.pos.clone(); this.yawA = this.home.yaw; this.q = new THREE.Quaternion(); this.vel = V(0, 0, 0); this.reset();
    this.model = buildYacht(this.color, def.name || 'SEA BREEZE'); this.root = this.model.root; cm.world.scene.add(this.root);
    this.root.position.copy(this.pos); this.pose(0);
    this.cols = this.model.cols.map((c, i) => cm.addCollider(this, c.pos, c.size, c.rot, c.shape, i));
    this.lamps = LIGHTS.map(([x, y, z, i]) => { const s = cm.world.lights.add(V(x, y, z), '#ffdcae', i, 11); s.local = V(x, y, z); s.max = i; return s; });
    this.root.traverse(o => { o.frustumCulled = true; }); this.sync(true);
  }
  reset() { this.u = 0; this.sway = 0; this.r = 0; this.throttle = 0; this.rudder = 0; this.hull = 1; this.fuel = 1; this.anchor = true; this.lightsOn = true; this.music = false; this.heel = 0; this.trim = 0; this.sunk = 0; this.hitCool = 0; this.moved = 0; this.depth = 20; this.awayT = 0; }
  get yaw() { return this.yawA; } get health() { return this.hull; } get wreck() { return this.sunk > 12; } get busy() { return this.seats.some(Boolean); }
  local(v, out = V(0, 0, 0)) { return out.copy(v).applyQuaternion(this.q).add(this.pos); }
  toLocal(v, out = V(0, 0, 0)) { return out.copy(v).sub(this.pos).applyQuaternion(this.q.clone().invert()); }
  inside(p) { const l = this.toLocal(p); return l.y > 0.2 && l.y < ROOF + 6 && l.z > -21.6 && l.z < BOW && Math.abs(l.x) < (l.z < STERN ? 4.3 : beam(l.z) + 0.4); }
  pose(t) { const still = 1 - Math.min(1, Math.abs(this.u) / 6); this.pos.y = this.lvl - this.sunk * 0.22 + Math.sin(t * 0.7 + this.yawA) * 0.045; this.q.setFromEuler(new THREE.Euler(this.trim + Math.sin(t * 0.55) * 0.0035 * (1 + still) + this.sunk * 0.012, this.yawA, this.heel + Math.sin(t * 0.43) * 0.006 * (1 + still) + this.sunk * 0.02, 'YXZ')); }
  step(dt, inp) {
    this.hitCool = Math.max(0, this.hitCool - dt);
    if (inp) {
      if (inp.up || inp.down) this.throttle = clamp(this.throttle + ((inp.up ? 1 : 0) - (inp.down ? 1 : 0)) * dt * 0.55, -0.5, 1);
      this.rudder += (inp.yaw - this.rudder) * (1 - Math.exp(-dt * 1.8));
    } else { this.throttle *= Math.exp(-dt * 0.7); this.rudder *= Math.exp(-dt); }
    if (this.fuel <= 0 || this.sunk) this.throttle = 0;
    const push = this.anchor ? 0 : this.throttle; if (this.anchor && inp && Math.abs(this.throttle) > 0.08 && (this.nagT = (this.nagT || 0) - dt) <= 0) { this.nagT = 4; this.cm.say('The anchor is down. Press X to raise it.', 3); }
    if (push) this.fuel = Math.max(0, this.fuel - dt * (0.1 + Math.abs(push) * 0.9) / TANK);
    const s = Math.sin(this.yawA), c = Math.cos(this.yawA);
    this.u += (push * (1.55 * (0.5 + this.hull * 0.5)) - this.u * Math.abs(this.u) * 0.0098 - this.u * 0.02 - (this.anchor ? this.u * 1.2 : 0)) * dt;
    const turn = this.rudder * (this.u * 0.024 + (this.anchor ? 0 : 0.045)); this.r += (turn - this.r) * (1 - Math.exp(-dt * 0.8)); this.sway += (-this.r * this.u * 0.35 - this.sway) * (1 - Math.exp(-dt * 0.8));
    this.yawA += this.r * dt; this.vel.set(s * this.u + c * this.sway, 0, c * this.u - s * this.sway); this.pos.addScaledVector(this.vel, dt); this.moved += Math.abs(this.u) * dt;
    this.heel += (clamp(this.r * this.u * 0.055, -0.1, 0.1) - this.heel) * (1 - Math.exp(-dt * 0.9)); this.trim += (-clamp(this.u * 0.0024, -0.01, 0.028) - this.trim) * (1 - Math.exp(-dt * 0.6));
    this.contact(dt);
    if (this.hull <= 0) { if (!this.sunk) this.cm.say('The hull is breached. Abandon ship!', 6); this.sunk += dt; if (this.sunk > 26 && !this.cm.anyAboard(this)) this.respawn(); }
  }
  // shallow water and things in the way
  contact(dt) {
    const W = this.cm.world, T = W.terrain; let deepest = 1e9; this.cm.mute(this, true);
    for (const z of [BOW - 1, 18, 12, 4, -5, -13, -20]) for (const x of z > 20 ? [0] : [1, -1]) {
      const b = (z < STERN ? 4 : water(Math.min(z, 19)) || 0.3) * 0.94, p = this.local(V(x * b, 0.5, z)), g = T ? T.heightAt(p.x, p.z) : -50; deepest = Math.min(deepest, this.lvl - g);
      let n = null, push = 0;
      if (g > this.lvl - 1.5) { const a = T.normalAt(p.x, p.z); n = V(a.x, 0, a.z); if (n.lengthSq() < 1e-5) n.copy(this.pos).sub(p).setY(0); n.normalize(); push = Math.min(0.5, (g - this.lvl + 1.5) * 0.4); }
      for (const y of [0.4, 1.6]) { const q = this.local(V(x * b, y, z)); for (const col of W.physics.nearby(q, 1)) { if (col.part.craft === this.id || col.part.collide === false) continue; const ps = W.physics.pushSphere(col, q.clone(), 0.45); if (!ps) continue; const l = Math.hypot(ps.x, ps.z); if (l > push && l > 1e-3) { push = Math.min(l, 1.5); n = V(ps.x / l, 0, ps.z / l); } } }
      if (!n || push < 1e-3) continue;
      const rel = p.clone().sub(this.pos), pv = this.vel.clone().add(V(this.r * rel.z, 0, -this.r * rel.x)), vn = pv.dot(n); this.pos.addScaledVector(n, push);
      if (vn < 0) {
        this.vel.addScaledVector(n, -vn * 1.1); const s = Math.sin(this.yawA), c = Math.cos(this.yawA); this.u = this.vel.x * s + this.vel.z * c; this.sway = this.vel.x * c - this.vel.z * s; this.r += (rel.z * n.x - rel.x * n.z) * -vn * 0.0035;
        if (-vn > 1.3 && this.hitCool <= 0) { this.hitCool = 0.6; this.hull = Math.max(0, this.hull - (-vn - 1) * 0.055); this.cm.audio?.play('crash'); this.cm.shake(this, Math.min(1, -vn / 6)); this.cm.say(g > this.lvl - 1.5 ? 'You ran aground!' : 'Collision! Check the hull.', 2.5); this.throttle *= 0.4; W.splashes?.splash(p.x, this.lvl, p.z, 9); }
      }
    }
    this.cm.mute(this, false); this.depth = deepest;
  }
  respawn() { this.reset(); this.pos.copy(this.home.pos); this.yawA = this.home.yaw; this.vel.set(0, 0, 0); this.rv = (this.rv || 0) + 1; this.cm.net?.send(this, true); }
  repair() { this.hull = 1; this.sunk = 0; }
  sync(force = false) {
    this.root.position.copy(this.pos); this.root.quaternion.copy(this.q); this.root.updateMatrixWorld(true);
    if (force || this.cm.near(this, 90) || (this.colT = (this.colT || 0) - 1) < 0) { this.colT = 30; for (const c of this.cols) this.cm.world.physics.refresh(c); }
  }
  visual(dt) {
    const m = this.model, t = performance.now() / 1000, W = this.cm.world; this.pose(t); this.sync();
    m.radar.rotation.y += dt * 2.4; m.wheel.rotation.z += ((-this.rudder * 2.2) - m.wheel.rotation.z) * Math.min(1, dt * 5); m.lever.rotation.x = this.throttle * 0.8;
    const dark = W.env?.night ?? 0, on = this.lightsOn && !this.sunk; m.glow.emissiveIntensity = on ? 1.3 + dark * 2.2 : 0; m.under.emissiveIntensity = on ? 1 + dark * 5 : 0.1;
    for (const l of this.lamps) { this.local(l.local, l.pos); l.intensity = on ? l.max * (0.35 + dark * 0.9) : 0; }
    m.tub.material.opacity = 0.56 + Math.sin(t * 5) * 0.05; m.tub.position.y = UPPER + 0.54 + Math.sin(t * 3) * 0.006;
    m.inside.visible = this.cm.near(this, 45);
    // bow wave and wake
    const v = Math.abs(this.u); if (v > 1 && (this.wakeT = (this.wakeT || 0) - dt) <= 0) {
      this.wakeT = 0.06; const S = W.splashes, k = Math.min(1, v / 11); for (const s of [1, -1]) { const p = this.local(V(s * 2.2, 0, 16 + Math.random() * 2)); S?.spray(p.x, this.lvl, p.z, 9 * k, 0.35 + k * 0.45, 1.1); }
      const a = this.local(V((Math.random() - 0.5) * 6, 0, -22 - Math.random() * 2)); S?.spray(a.x, this.lvl, a.z, 14 * k, 0.35, 1.8); S?.ring(a.x, this.lvl, a.z, 2.4 * k, 1.5, 0.8); if (Math.random() < 0.5) S?.foam(a.x, this.lvl, a.z, 5 + 7 * k, 4.5);
    }
    if (this.hull < 0.35 && !this.sunk && Math.random() < dt * 9) this.cm.fx.puff(this.local(V(0, 2.4, -12)), V(0, 1.6, 0), { life: 3, from: 0.8, to: 4, color: 0x2a2826, alpha: 0.45 });
    if (this.cm.near(this, 30) && (this.scrT = (this.scrT || 0) - dt) <= 0) {
      this.scrT = 0.06; const s = this.instruments(); const d = m.screens[this.scrN = ((this.scrN || 0) + 1) % 3]; yachtHelm(d.g, 0, 0, 560, 250, s); d.t.needsUpdate = true;
      const g = m.tv.g; g.fillStyle = '#04070c'; g.fillRect(0, 0, 512, 288); if (this.music) { for (let i = 0; i < 40; i++) { const h = (0.25 + 0.75 * Math.abs(Math.sin(t * (2 + i % 7) + i))) * 170 * (0.6 + 0.4 * Math.sin(t * 4.4)); g.fillStyle = `hsl(${200 + i * 3 + t * 20},85%,60%)`; g.fillRect(16 + i * 12, 250 - h, 8, h); } } else { const q = g.createLinearGradient(0, 0, 0, 288); q.addColorStop(0, '#0f3b6b'); q.addColorStop(0.55, '#f2a45c'); q.addColorStop(0.56, '#0d4a63'); q.addColorStop(1, '#062230'); g.fillStyle = q; g.fillRect(0, 0, 512, 288); g.fillStyle = '#ffe6b0'; g.beginPath(); g.arc(256, 152, 34, PI, 0); g.fill(); for (let i = 0; i < 26; i++) { g.fillStyle = 'rgba(255,220,160,.35)'; g.fillRect(256 + Math.sin(i * 7 + t) * i * 3 - 12, 162 + i * 5, 24, 2); } } m.tv.t.needsUpdate = true;
    }
  }
  instruments() {
    const T = this.cm.world.terrain, s = Math.sin(this.yawA), c = Math.cos(this.yawA), blips = []; const add = (p, col) => { const dx = p.x - this.pos.x, dz = p.z - this.pos.z; blips.push({ x: -(dx * c - dz * s), z: dx * s + dz * c, c: col }); };
    for (const o of this.cm.list) if (o !== this) add(o.pos, o.kind === 'heli' ? '#54d6ff' : '#ffb938');
    if (this.landAt !== (this.landAt = Math.floor(performance.now() / 700))) this.landC = new Map();
    const land = T ? (x, y) => { const k = Math.round(x) + ',' + Math.round(y); if (!this.landC.has(k)) this.landC.set(k, T.heightAt(this.pos.x - x * c + y * s, this.pos.z + x * s + y * c) - this.lvl); return this.landC.get(k); } : null;
    return { knots: Math.abs(this.u) * 1.944, hdg: ((-this.yawA * 57.3 + 180) % 360 + 360) % 360, rudder: this.rudder, throttle: this.throttle, fuel: this.fuel, hull: this.hull, depth: this.depth > 60 ? null : this.depth, anchor: this.anchor, blips, land };
  }
  pack() { const r = (a, n) => a.map(x => +x.toFixed(n)); return { k: 2, p: r([this.pos.x, this.pos.z], 2), y: +this.yawA.toFixed(4), u: +this.u.toFixed(2), sw: +this.sway.toFixed(2), r: +this.r.toFixed(4), th: +this.throttle.toFixed(2), rd: +this.rudder.toFixed(2), f: +this.fuel.toFixed(3), hp: +this.hull.toFixed(3), an: this.anchor ? 1 : 0, li: this.lightsOn ? 1 : 0, mu: this.music ? 1 : 0, sk: +this.sunk.toFixed(1) }; }
  unpack(v) { this.net = { x: v.p[0], z: v.p[1], y: v.y, at: performance.now() }; this.u = v.u || 0; this.sway = v.sw || 0; this.r = v.r || 0; this.throttle = v.th || 0; this.rudder = v.rd || 0; this.fuel = v.f ?? 1; this.hull = v.hp ?? 1; this.anchor = !!v.an; this.lightsOn = !!v.li; this.music = !!v.mu; this.sunk = v.sk || 0; }
  follow(dt) {
    const n = this.net; if (n) {
      const lag = Math.min(0.5, (performance.now() - n.at) / 1000 + 0.08), s = Math.sin(n.y), c = Math.cos(n.y), tx = n.x + (s * this.u + c * this.sway) * lag, tz = n.z + (c * this.u - s * this.sway) * lag, k = 1 - Math.exp(-dt * 5);
      if (Math.hypot(tx - this.pos.x, tz - this.pos.z) > 25) { this.pos.x = tx; this.pos.z = tz; this.yawA = n.y; } else { this.pos.x += (tx - this.pos.x) * k; this.pos.z += (tz - this.pos.z) * k; const d = n.y + this.r * lag - this.yawA; this.yawA += Math.atan2(Math.sin(d), Math.cos(d)) * k; }
      this.vel.set(s * this.u + c * this.sway, 0, c * this.u - s * this.sway);
    }
    this.heel += (clamp(this.r * this.u * 0.055, -0.1, 0.1) - this.heel) * (1 - Math.exp(-dt * 0.9)); this.trim += (-clamp(this.u * 0.0024, -0.01, 0.028) - this.trim) * (1 - Math.exp(-dt * 0.6)); this.visual(dt);
  }
}
