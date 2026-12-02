// A realistic light helicopter: five seats, a glass cockpit, a turning rotor and proper flight.
//
// Flight — the rotor pushes along its own axis, so you tilt the whole machine to go anywhere. Collective sets how
// hard it pushes, the cyclic stick tilts it, the pedals turn it. Also modelled: rotor speed, ground effect (a cushion
// of air near the ground), extra lift when moving, the vortex ring (sinking straight down into your own downwash),
// torque, drag, and autorotation (gliding down on a windmilling rotor when the engine quits).
// Damage — hull, engine, main rotor, tail rotor and skids are separate. Touch down gently and nothing happens; drop it
// and the skids bend; clip a tree with the rotor and the blades are gone; lose the tail rotor and you spin.
import * as THREE from 'three';
import { loft, canvasTex, Kit, scan, paintMat, glassMat, metreUV, dent, undent } from './craft-kit.js';
import { pfd, heliSystems } from './instruments.js';

const G = 9.8, R = 5.3, HUB = new THREE.Vector3(0, 3.08, 0), TANK = 720;        // TANK: seconds of fuel
const I = new THREE.Vector3(4.2, 4.2, 1.6);                                    // how hard it is to turn (per unit mass)
const V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = THREE.MathUtils.clamp;
const SKIDS = [V(1.08, 0, 1.75), V(-1.08, 0, 1.75), V(1.08, 0, -1.5), V(-1.08, 0, -1.5)];
const BODY = [[V(0, 0.58, 2.1), 'hull'], [V(0, 0.95, 2.75), 'hull'], [V(0, 0.62, -1.8), 'hull'], [V(0.95, 1.1, 0.4), 'hull'], [V(-0.95, 1.1, 0.4), 'hull'], [V(0, 3.2, 0), 'rotor'], [V(0, 1.15, -7.05), 'tail'], [V(0, 2.95, -7.2), 'tail'], [V(1.2, 1.8, -5.4), 'tail'], [V(-1.2, 1.8, -5.4), 'tail']];
const HULLS = [[V(0, 1.35, 1.3), 0.95, 'hull'], [V(0, 1.45, -0.7), 0.95, 'hull'], [V(0, 2.2, -0.6), 0.6, 'engine'], [V(0, 1.75, -3.6), 0.28, 'tail'], [V(0, 1.95, -6.9), 0.6, 'tail']];
export const HELI_SEATS = [
  { name: 'pilot', hip: V(-0.43, 0.96, 0.95), door: V(-1.7, 0, 0.9), drive: true },
  { name: 'co-pilot', hip: V(0.43, 0.96, 0.95), door: V(1.7, 0, 0.9) },
  { name: 'back seat', hip: V(0.58, 0.96, -0.35), door: V(1.7, 0, -0.4) }, { name: 'back seat', hip: V(-0.58, 0.96, -0.35), door: V(-1.7, 0, -0.4) }, { name: 'back seat', hip: V(0, 0.96, -0.35), door: V(1.7, 0, -0.4) },
];

/* ---------- the model ---------- */
const SECT = [
  { z: 2.78, w: 0.05, t: 0.05, b: 0.05, y: 1.0, e: 2 }, { z: 2.62, w: 0.36, t: 0.25, b: 0.2, y: 1.0, e: 2.1 }, { z: 2.3, w: 0.62, t: 0.52, b: 0.34, y: 1.04, e: 2.2 },
  { z: 1.8, w: 0.82, t: 0.86, b: 0.45, y: 1.1, e: 2.4 }, { z: 1.2, w: 0.92, t: 1.08, b: 0.52, y: 1.14, e: 2.7 }, { z: 0.4, w: 0.95, t: 1.16, b: 0.55, y: 1.15, e: 2.9 },
  { z: -0.6, w: 0.94, t: 1.14, b: 0.55, y: 1.15, e: 2.9 }, { z: -1.3, w: 0.84, t: 1.02, b: 0.44, y: 1.2, e: 2.6 }, { z: -2.0, w: 0.56, t: 0.7, b: 0.24, y: 1.4, e: 2.3 }, { z: -2.7, w: 0.27, t: 0.34, b: 0.14, y: 1.62, e: 2.1 },
];
const Z0 = -2.7, Z1 = 2.78;
const PW = 2048, PH = 1024;
const px = z => (z - Z0) / (Z1 - Z0) * PW, side = (a, s) => ((s > 0 ? a / 360 : 0.5 - a / 360) + 1) % 1, py = v => (1 - v) * PH;
// a patch of the fuselage between two lengths and two angles (degrees above the horizontal), on one side
function patch(g, s, z0, z1, a0, a1, r = 18) {
  const x = px(z0), w = px(z1) - x, h = (a1 - a0) / 360 * PH, top = s > 0 ? py(side(a1, 1)) : py(side(a0, -1));
  for (const dy of [0, PH, -PH]) { g.beginPath(); g.roundRect(x, top + dy, w, h, r); g.fill(); g.stroke(); }
}
const WIN = [[0.98, 2.42, -16, 86, 46], [1.72, 2.42, -52, -22, 26], [0.02, 0.9, -10, 50, 26], [-1.08, -0.08, -6, 47, 26], [0.1, 0.86, 64, 85, 12]];
const DOORS = [[-0.02, 0.95, -44, 58], [-1.14, -0.04, -42, 55]];
function livery(color) {
  const skin = canvasTex(PW, PH, g => {
    g.fillStyle = '#f2f3f4'; g.fillRect(0, 0, PW, PH);
    // two-tone paint: coloured belly and a swept stripe up the sides
    for (const s of [1, -1]) {
      const Y = a => py(side(a, s)) , c = [[color, -90, -14, 8], ['#16191d', -14, -10, 8], [color, -6, 2, 14]];
      for (const [col, a0, a1, rise] of c) {
        g.fillStyle = col; const y = (a, z) => Y(a + Math.max(0, -z + 0.6) * rise);
        for (const dy of [0, PH, -PH]) { g.beginPath(); g.moveTo(0, y(a0, Z0) + dy); for (let z = Z0; z <= Z1; z += 0.1) g.lineTo(px(z), y(a0 === -90 ? -89 : a0, a0 === -90 ? 9 : z) + dy); for (let z = Z1; z >= Z0; z -= 0.1) g.lineTo(px(z), y(a1, z) + dy); g.fill(); }
      }
    }
    // grime and streaks
    g.globalAlpha = 0.05; g.fillStyle = '#2a2520'; for (let i = 0; i < 260; i++) { g.beginPath(); g.ellipse(Math.random() * PW, Math.random() * PH, 10 + Math.random() * 60, 2 + Math.random() * 6, 0, 0, 7); g.fill(); } g.globalAlpha = 1;
    // panel lines, rivets, doors, handles
    g.fillStyle = 'transparent'; g.strokeStyle = 'rgba(20,24,28,.55)'; g.lineWidth = 2;
    for (const z of [-2.1, -1.5, 1.45]) { g.beginPath(); g.moveTo(px(z), 0); g.lineTo(px(z), PH); g.stroke(); }
    g.fillStyle = 'rgba(40,46,52,.5)'; for (const z of [-2.13, -2.07, -1.53, -1.47]) for (let y = 0; y < PH; y += 14) g.fillRect(px(z) - 1, y, 2.4, 2.4);
    g.fillStyle = 'transparent'; g.strokeStyle = 'rgba(12,14,16,.85)'; g.lineWidth = 3.5;
    for (const s of [1, -1]) for (const [a, b, c, d] of DOORS) patch(g, s, a, b, c, d, 34);
    g.fillStyle = '#23272b'; g.strokeStyle = '#8b949b'; g.lineWidth = 1.5; for (const s of [1, -1]) { patch(g, s, 0.04, 0.2, -21, -17, 3); patch(g, s, -1.06, -0.9, -19, -15, 3); patch(g, s, -1.95, -1.6, 4, 16, 4); }
    g.strokeStyle = '#0b0d0f'; g.fillStyle = '#0b0d0f'; g.lineWidth = 15; for (const s of [1, -1]) for (const w of WIN) patch(g, s, ...w);    // rubber seals
    g.globalCompositeOperation = 'destination-out'; g.strokeStyle = 'rgba(0,0,0,0)'; g.fillStyle = '#000'; for (const s of [1, -1]) for (const w of WIN) patch(g, s, ...w);
  });
  const bump = canvasTex(1024, 512, g => {
    g.scale(0.5, 0.5); g.fillStyle = '#999'; g.fillRect(0, 0, PW, PH); g.strokeStyle = '#111'; g.lineWidth = 4; g.fillStyle = 'transparent';
    for (const z of [-2.1, -1.5, 1.45]) { g.beginPath(); g.moveTo(px(z), 0); g.lineTo(px(z), PH); g.stroke(); }
    for (const s of [1, -1]) for (const [a, b, c, d] of DOORS) patch(g, s, a, b, c, d, 34);
    g.fillStyle = '#fff'; for (const z of [-2.13, -2.07, -1.53, -1.47]) for (let y = 0; y < PH; y += 14) g.fillRect(px(z) - 2, y, 4, 4);
  }, { srgb: false });
  return { skin, bump };
}
const reg = id => 'PL-' + (Math.abs([...String(id)].reduce((h, c) => h * 31 + c.charCodeAt(0) | 0, 7)) % 900 + 100);

export function buildHeli(color = '#c8102e', id = 'h') {
  const root = new THREE.Group(), L = livery(color), out = { root, screens: [], hulls: [], mats: [] };
  const skin = paintMat('#ffffff', { map: L.skin, bumpMap: L.bump, bumpScale: 1.2, alphaTest: 0.5, roughness: 0.3 });
  const paint = paintMat(color), white = paintMat('#f2f3f4'), dark = new THREE.MeshStandardMaterial({ color: '#17191c', roughness: 0.55, metalness: 0.3 }), steel = new THREE.MeshStandardMaterial({ color: '#8e979e', roughness: 0.32, metalness: 0.95 }), rubber = new THREE.MeshStandardMaterial({ color: '#0d0e10', roughness: 0.92 });
  const leather = scan('leather', '#5c3a26', { rough: 0.9 }), leather2 = scan('leather', '#2a2523', { rough: 0.9 }), carpet = scan('carpet', '#6a6d72');
  out.mats = [skin, paint, white, dark, steel];
  const mesh = (g, m, parent = root) => { const o = new THREE.Mesh(g, m); o.castShadow = !m.transparent; o.receiveShadow = true; if (m.transparent) { o.layers.set(2); o.renderOrder = 4; } parent.add(o); return o; };
  const cabin = mesh(loft(SECT, { rings: 110, around: 96 }), skin); out.hulls.push(cabin);
  const lining = mesh(loft(SECT, { rings: 60, around: 64, scale: 0.972 }), new THREE.MeshStandardMaterial({ color: '#b9b4aa', roughness: 0.95, map: L.skin, alphaTest: 0.5, side: THREE.BackSide })); lining.castShadow = false; lining.material.map = canvasTex(512, 256, g => { g.scale(0.25, 0.25); g.fillStyle = '#cfcac0'; g.fillRect(0, 0, PW, PH); g.globalCompositeOperation = 'destination-out'; g.fillStyle = '#000'; g.strokeStyle = 'transparent'; for (const s of [1, -1]) for (const w of WIN) patch(g, s, ...w); });
  const pane = mesh(loft(SECT, { rings: 60, around: 64, scale: 0.985 }), glassMat('#16242c', 0.3)); pane.castShadow = false;
  // tail boom with the registration on it
  const boomSkin = paintMat('#ffffff', { map: canvasTex(1024, 256, (g, w, h) => {
    g.fillStyle = '#f2f3f4'; g.fillRect(0, 0, w, h); g.fillStyle = color; g.fillRect(0, h * 0.55, w, h * 0.45); g.fillRect(0, 0, w * 0.16, h); g.fillStyle = '#16191d'; g.fillRect(w * 0.16, 0, 8, h);
    g.font = '800 46px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#16191d'; g.save(); g.translate(w * 0.55, h * (1 - 0.05)); g.scale(-0.8, 0.5); g.fillText(reg(id), 0, 0); g.restore(); g.save(); g.translate(w * 0.55, h * (1 - 0.45)); g.scale(0.8, -0.5); g.fillText(reg(id), 0, 0); g.restore();
    g.strokeStyle = 'rgba(20,24,28,.4)'; g.lineWidth = 1.5; for (let x = 0.1; x < 1; x += 0.15) { g.beginPath(); g.moveTo(w * x, 0); g.lineTo(w * x, h); g.stroke(); }
  }) });
  out.hulls.push(mesh(loft([{ z: -2.45, w: 0.31, t: 0.36, b: 0.17, y: 1.6, e: 2 }, { z: -3.6, w: 0.22, t: 0.24, b: 0.17, y: 1.72, e: 2 }, { z: -5.4, w: 0.15, t: 0.17, b: 0.14, y: 1.78, e: 2 }, { z: -7.0, w: 0.1, t: 0.12, b: 0.1, y: 1.84, e: 2 }, { z: -7.2, w: 0.03, t: 0.04, b: 0.03, y: 1.85, e: 2 }], { rings: 60, around: 40 }), boomSkin));
  out.mats.push(boomSkin);
  // engine cowling, intakes, exhaust
  out.hulls.push(mesh(loft([{ z: 0.85, w: 0.05, t: 0.05, b: 0.1, y: 2.28 }, { z: 0.55, w: 0.28, t: 0.2, b: 0.25, y: 2.3 }, { z: 0.05, w: 0.42, t: 0.4, b: 0.4, y: 2.32, e: 2.8 }, { z: -1.1, w: 0.46, t: 0.42, b: 0.5, y: 2.22, e: 2.8 }, { z: -1.9, w: 0.34, t: 0.3, b: 0.4, y: 2.08 }, { z: -2.35, w: 0.16, t: 0.14, b: 0.2, y: 1.98 }], { rings: 48, around: 40 }), paint));
  const K = new Kit(), tail = new THREE.Group(); root.add(tail);
  for (const s of [1, -1]) { K.box([s * 0.44, 2.36, 0.02], [0.06, 0.3, 0.46], dark, { r: 0.02 }); for (let i = 0; i < 6; i++) K.box([s * 0.475, 2.25 + i * 0.045, 0.02], [0.02, 0.012, 0.42], steel); }
  K.cyl([0.2, 2.32, -2.25], 0.11, 0.6, dark, { rot: [Math.PI / 2 - 0.35, 0, 0], r2: 0.13 }); K.cyl([0.2, 2.33, -2.3], 0.085, 0.58, steel, { rot: [Math.PI / 2 - 0.35, 0, 0] });
  // landing skids: curved cross tubes, toes turned up
  for (const s of [1, -1]) { K.tube([[s * 1.08, 0.34, 2.15], [s * 1.08, 0.12, 2.0], [s * 1.08, 0.05, 1.7], [s * 1.08, 0.05, 0], [s * 1.08, 0.05, -1.75]], 0.045, steel, { seg: 40 }); K.box([s * 1.0, 0.42, 0.55], [0.22, 0.03, 0.9], dark, { r: 0.012 }); }
  for (const z of [1.15, -1.0]) K.tube([[1.08, 0.06, z], [0.92, 0.36, z], [0.5, 0.6, z], [0, 0.66, z], [-0.5, 0.6, z], [-0.92, 0.36, z], [-1.08, 0.06, z]], 0.042, steel, { seg: 40 });
  // fin, stabiliser, antennas, wire cutters
  const fin = (pts, t, m, pos, rot = [0, 0, 0]) => { const sh = new THREE.Shape(pts.map(p => new THREE.Vector2(...p))), g = new THREE.ExtrudeGeometry(sh, { depth: t, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.03, bevelSegments: 2 }); g.translate(0, 0, -t / 2); K.add(g, m, pos, rot); };
  fin([[-0.35, -0.1], [0.3, -0.1], [-0.15, 1.15], [-0.6, 1.15]], 0.05, paint, [0, 1.9, -6.75], [0, -Math.PI / 2, 0]); fin([[-0.3, 0.05], [0.25, 0.05], [-0.25, -0.75], [-0.5, -0.75]], 0.05, paint, [0, 1.8, -6.75], [0, -Math.PI / 2, 0]);
  K.box([0, 1.8, -5.4], [2.4, 0.045, 0.42], white, { r: 0.02 }); for (const s of [1, -1]) K.box([s * 1.2, 1.88, -5.45], [0.035, 0.5, 0.55], paint, { r: 0.015 });
  K.cyl([0, 2.5, 0.95], 0.008, 0.5, dark, { rot: [-0.5, 0, 0] }); K.box([0, 0.55, -0.4], [0.02, 0.22, 0.16], dark); K.cyl([0.06, 0.98, 2.95], 0.012, 0.55, steel, { rot: [Math.PI / 2, 0, 0] });
  // cabin: floor, seats, console
  K.box([0, 0.69, 0.3], [1.6, 0.05, 2.7], carpet); K.box([0, 1.3, -0.95], [1.62, 1.25, 0.06], leather2, { r: 0.02 });
  const seat = (x, z, w = 0.52) => { K.box([x, 0.86, z + 0.04], [w, 0.13, 0.5], leather, { r: 0.05 }); K.box([x, 1.25, z - 0.25], [w, 0.72, 0.13], leather, { r: 0.05, rot: [-0.16, 0, 0] }); K.box([x, 1.7, z - 0.33], [0.28, 0.2, 0.09], leather, { r: 0.04, rot: [-0.16, 0, 0] }); K.box([x, 0.76, z + 0.02], [w * 0.8, 0.12, 0.42], dark); for (const s of [1, -1]) K.box([x + s * 0.13, 1.28, z - 0.175], [0.045, 0.62, 0.012], dark, { rot: [-0.16, 0, s * 0.12] }); };
  seat(-0.43, 0.95); seat(0.43, 0.95); seat(-0.58, -0.35); seat(0, -0.35); seat(0.58, -0.35);
  K.box([0, 0.86, 1.45], [0.3, 0.3, 0.85], dark, { r: 0.03 }); K.box([0, 1.16, 1.86], [1.06, 0.42, 0.14], dark, { r: 0.04, rot: [-0.32, 0, 0] }); K.box([0, 1.38, 1.96], [1.2, 0.05, 0.34], leather2, { r: 0.02 });
  for (const x of [-0.43, 0.43]) { K.tube([[x, 0.72, 1.42], [x, 0.95, 1.38], [x, 1.12, 1.28], [x, 1.2, 1.27]], 0.016, dark); K.cyl([x, 1.22, 1.265], 0.024, 0.12, rubber); for (const s of [1, -1]) K.box([x + s * 0.11, 0.82, 1.82], [0.09, 0.15, 0.02], steel, { rot: [-0.5, 0, 0] }); K.cyl([x + 0.31, 0.92, 0.95], 0.017, 0.5, steel, { rot: [1.05, 0, 0] }); }
  K.build(root);
  for (const x of [-0.33, 0.17]) {
    const c = document.createElement('canvas'); c.width = 384; c.height = 288; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.345), new THREE.MeshStandardMaterial({ color: '#000', emissive: '#fff', emissiveMap: t, emissiveIntensity: 1.1, roughness: 0.2 }));
    s.position.set(x, 1.17, 1.782); s.rotation.set(0.32, Math.PI, 0, 'YXZ'); root.add(s); out.screens.push({ c, g: c.getContext('2d'), t });
  }
  // main rotor: mast, hub, swashplate, four drooping blades, and the blur they become
  const rotor = out.rotor = new THREE.Group(); rotor.position.copy(HUB); root.add(rotor);
  const RK = new Kit(); RK.cyl([0, -0.28, 0], 0.07, 0.62, steel); RK.cyl([0, -0.3, 0], 0.17, 0.05, dark); RK.cyl([0, 0, 0], 0.19, 0.13, dark, { r2: 0.15 }); RK.cyl([0, 0.1, 0], 0.09, 0.1, steel);
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; RK.box([Math.sin(a) * 0.42, 0, Math.cos(a) * 0.42], [0.13, 0.075, 0.6], steel, { rot: [0, a, 0], r: 0.02 }); RK.cyl([Math.sin(a + 0.35) * 0.2, -0.17, Math.cos(a + 0.35) * 0.2], 0.014, 0.28, steel); }
  RK.build(rotor);
  const bladeMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5, map: canvasTex(256, 32, (g, w, h) => { g.fillStyle = '#2b2e33'; g.fillRect(0, 0, w, h); g.fillStyle = '#e8b81c'; g.fillRect(w * 0.93, 0, w * 0.07, h); g.fillStyle = '#9aa2a8'; g.fillRect(0, 0, w, 3); }) });
  out.blades = Array.from({ length: 4 }, (_, i) => {
    const g = new THREE.BoxGeometry(0.3, 0.034, 4.6, 1, 1, 14); g.translate(-0.05, 0, 3.0);
    const p = g.attributes.position, u = g.attributes.uv; for (let k = 0; k < p.count; k++) { const z = p.getZ(k), tw = (1 - z / 5.3) * 0.16, x = p.getX(k), y = p.getY(k); p.setXYZ(k, x * Math.cos(tw) - y * Math.sin(tw), x * Math.sin(tw) + y * Math.cos(tw), z); u.setXY(k, (z - 0.7) / 4.6, (x + 0.2) / 0.3); }
    g.computeVertexNormals(); const h = new THREE.Group(); h.rotation.order = 'YXZ'; h.rotation.y = i * Math.PI / 2; mesh(g, bladeMat, h); rotor.add(h); return h;
  });
  const disc = (r, n) => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0, side: THREE.DoubleSide, map: canvasTex(512, 512, (g, w) => {
    g.translate(w / 2, w / 2); for (let i = 0; i < 360; i += 2) { const k = 0.1 + 0.16 * Math.abs(Math.sin(i / 360 * Math.PI * n)) ** 3; g.fillStyle = `rgba(28,30,34,${k})`; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, w * 0.49, i * Math.PI / 180, (i + 2.4) * Math.PI / 180); g.fill(); }
    g.strokeStyle = 'rgba(232,184,28,.35)'; g.lineWidth = w * 0.02; g.beginPath(); g.arc(0, 0, w * 0.478, 0, 7); g.stroke();
  }) });
  out.blur = mesh(new THREE.CircleGeometry(R, 48).rotateX(-Math.PI / 2), disc(R, 4), rotor);
  // tail rotor (on the right side of the fin), with a guard
  const tr = out.tailRotor = new THREE.Group(); tr.position.set(-0.22, 1.98, -7.08); root.add(tr);
  const TK = new Kit(); TK.cyl([0.06, 0, 0], 0.05, 0.3, steel, { rot: [0, 0, Math.PI / 2] }); TK.box([0, 0, 0], [0.025, 1.78, 0.13], bladeMat, { r: 0.01 }); TK.build(tr);
  out.tailBlur = mesh(new THREE.CircleGeometry(0.92, 32).rotateY(Math.PI / 2), disc(0.92, 2), tr);
  // lights: red left, green right, white tail, red beacon, landing light
  const lamp = (c, p, r = 0.045) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), new THREE.MeshStandardMaterial({ color: '#111', emissive: c, emissiveIntensity: 5 })); m.position.set(...p); root.add(m); return m; };
  lamp('#ff2020', [1.22, 1.9, -5.4]); lamp('#20ff50', [-1.22, 1.9, -5.4]); out.strobe = lamp('#ffffff', [0, 3.08, -7.3]); out.beacon = lamp('#ff2a1a', [0, 2.72, -0.9], 0.07);
  out.landing = lamp('#fff4d8', [0, 0.56, 2.0], 0.1);
  return out;
}

/* ---------- one helicopter in the world ---------- */
const _v = V(0, 0, 0), _r = V(0, 0, 0), _f = V(0, 0, 0), _t = V(0, 0, 0), _w = V(0, 0, 0), _u = V(0, 1, 0), _q = new THREE.Quaternion();
export class Helicopter {
  constructor(cm, def) {
    this.kind = 'heli'; this.cm = cm; this.id = def.id; this.color = def.color || '#c8102e'; this.seatDefs = HELI_SEATS; this.seats = HELI_SEATS.map(() => null);
    this.home = { pos: V(...def.pos), yaw: (def.yaw || 0) * Math.PI / 180 };
    this.pos = this.home.pos.clone(); this.q = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), this.home.yaw);
    this.vel = V(0, 0, 0); this.w = V(0, 0, 0); this.camDist = 14; this.camHead = 2.2; this.size = 5;
    this.reset();
    const m = this.model = buildHeli(this.color, this.id); this.root = m.root; cm.world.scene.add(this.root);
    this.light = new THREE.SpotLight('#fff2d6', 0, 130, 0.42, 0.5, 1.4); this.light.position.set(0, 0.6, 2.1); this.light.target.position.set(0, -6, 13); this.root.add(this.light, this.light.target);
    // solid boxes: cabin and tail (so people can stand next to it, not in it)
    this.cols = [[[0, 1.3, 0.1], [1.75, 1.7, 4.6]], [[0, 1.75, -4.6], [0.35, 0.4, 5]], [[0, 2.3, -0.6], [0.8, 0.8, 2.6]]].map(([p, s], i) => cm.addCollider(this, p, s, [0, 0, 0], 'box', i));
    this.sync();
  }
  reset() {
    this.coll = 0; this.rpm = 0; this.engine = 'OFF'; this.fuel = 1; this.parts = { hull: 1, engine: 1, rotor: 1, tail: 1, skids: 1 };
    this.settled = true; this.wreck = false; this.sink = 0; this.hold = null; this.on = null; this.torque = 0; this.hitCool = 0; this.awayT = 0; this.stick = { x: 0, z: 0, y: 0 }; this.agl = 0; this.vsi = 0; this.spin = 0; this.flown = 0;
  }
  local(v, out = V(0, 0, 0)) { return out.copy(v).applyQuaternion(this.q).add(this.pos); }
  toLocal(v, out = V(0, 0, 0)) { return out.copy(v).sub(this.pos).applyQuaternion(_q.copy(this.q).invert()); }
  get yaw() { const f = _f.set(0, 0, 1).applyQuaternion(this.q); return Math.atan2(f.x, f.z); }
  get health() { const p = this.parts; return Math.min(p.hull, p.engine, p.rotor, p.tail, 0.4 + p.skids * 0.6); }
  get airborne() { return !this.settled; }
  get busy() { return this.seats.some(Boolean); }
  euler() { return new THREE.Euler().setFromQuaternion(this.q, 'YXZ'); }

  // the pilot's game runs the flight. inp = null: nobody flying (a runaway or a parked machine)
  step(dt, inp) {
    const cm = this.cm, P = this.parts;
    this.hitCool = Math.max(0, this.hitCool - dt);
    if (this.wreck) { this.fall(dt); return; }
    // controls
    const k = 1 - Math.exp(-dt * 5), want = inp ? { x: inp.pitch, z: inp.roll, y: inp.yaw } : { x: 0, z: 0, y: 0 };
    for (const a of ['x', 'y', 'z']) this.stick[a] += (want[a] - this.stick[a]) * k;
    if (inp) {
      if (inp.up && this.engine === 'OFF' && this.fuel > 0 && P.engine > 0.05) { this.engine = 'START'; cm.say('Starting the engine… wait for 100% rotor speed', 3); }
      if (inp.up || inp.down) { if (this.hold && inp.up !== inp.down) this.hold.y = null; this.coll = clamp(this.coll + (inp.up ? 0.4 : 0) * dt - (inp.down ? 0.42 : 0) * dt, 0, 1); }
    } else { this.coll = Math.max(0, this.coll - dt * 0.25); this.hold = null; if (this.settled && this.engine !== 'OFF') this.engine = 'OFF'; }
    if (this.engine === 'START') this.coll = Math.min(this.coll, 0.12);                  // keep the blades flat until it's up to speed
    if (this.engine === 'START' && this.rpm > 0.97) this.engine = 'RUN';
    if (P.engine <= 0.05 && this.engine !== 'OFF' && this.engine !== 'FAIL') { this.engine = 'FAIL'; cm.say('ENGINE FAILURE! Lower the collective (Shift) and glide down', 5); }
    if (this.fuel <= 0 && this.engine === 'RUN') { this.engine = 'FAIL'; cm.say('Out of fuel! Lower the collective (Shift) to keep the rotor turning, then pull up (Space) just before landing', 6); }
    const on = this.engine === 'START' || this.engine === 'RUN';
    if (on) this.fuel = Math.max(0, this.fuel - dt * (0.35 + this.coll * 0.9) / TANK);
    const up = _u.set(0, 1, 0).applyQuaternion(this.q), vUp = this.vel.dot(up), flat = Math.hypot(this.vel.x, this.vel.z);
    if (on) this.rpm += clamp(1 - this.rpm, -0.5, 0.17) * dt * (this.engine === 'RUN' ? 2.5 : 1) * (0.5 + P.engine * 0.5) + (this.engine === 'START' ? 0.045 * dt : 0);
    else this.rpm += (-0.07 - 0.16 * this.coll + Math.max(0, -vUp) * 0.023 * (1 - this.coll)) * dt;
    if (this.coll > 0.86) this.rpm -= (this.coll - 0.86) * 0.35 * dt;
    this.rpm = clamp(this.rpm, 0, 1.12);
    // parked and nothing happening: stay put (and ride along on a yacht)
    if (this.settled && this.coll * this.rpm < 0.32) { this.ride(dt); this.visual(dt); return; }
    this.settled = false; this.on = null;

    cm.mute(this, true);
    const g0 = cm.ground(this.pos.x, this.pos.y + 1.2, this.pos.z), lvl = cm.world.water?.level;
    this.agl = this.pos.y - Math.max(g0, lvl ?? -1e9);
    const pts = [...SKIDS.map(p => [p, 'skids']), ...BODY].map(([p, part]) => { const w = this.local(p); return { p, part, g: cm.ground(w.x, w.y + 0.9, w.z), plat: cm.platform(w), hit: 0 }; });
    if (this.hold) this.autopilot(dt);
    // lift: collective × rotor speed², a cushion near the ground, more when moving, less when sinking into your own air
    let lift = 2 * this.coll * this.rpm ** 2 * (0.15 + 0.85 * P.rotor);
    lift *= 1 + 0.16 * Math.exp(-Math.max(0, this.agl) / 2.6); lift *= 1 + 0.12 * clamp((flat - 5) / 14, 0, 1);
    this.vrs = this.vel.y < -4.8 && flat < 8 && this.coll > 0.34 && this.rpm > 0.6 && this.agl > 4;
    if (this.vrs) { lift *= 0.5; this.w.x += (Math.random() - 0.5) * dt * 5; this.w.z += (Math.random() - 0.5) * dt * 5; cm.shake(this, 0.5); }
    const T = Math.max(0, lift * G - vUp * (vUp > 0 ? 0.34 : 0.5 + 0.55 * clamp((0.25 - this.coll) / 0.2, 0, 1)) * this.rpm);      // falling with flat blades, the rotor windmills and brakes you
    this.torque = this.rpm > 0.2 ? this.coll * (1.02 - 0.15 * clamp(flat / 30, 0, 1)) : 0;
    const steps = clamp(Math.ceil(dt * 120), 1, 6), h = dt / steps, auth = this.rpm ** 2 * P.rotor;
    let touching = 0;
    for (let s = 0; s < steps; s++) {
      const qi = _q.copy(this.q).invert(), vb = _v.copy(this.vel).applyQuaternion(qi);
      const drag = _f.set(-vb.x * Math.abs(vb.x) * 0.006, -vb.y * Math.abs(vb.y) * 0.004, -vb.z * Math.abs(vb.z) * 0.00085).applyQuaternion(this.q);
      this.vel.addScaledVector(up, T * h).addScaledVector(drag, h); this.vel.y -= G * h;
      // turning: you ask for a rate; the rotor can only give it if it's turning. Hands off, it slowly levels out.
      const ub = _t.set(0, 1, 0).applyQuaternion(qi), lim = Math.abs(this.stick.x) + Math.abs(this.stick.z) > 0.08 ? 1.35 : 0.6;                  // held: settles at about 36° of nose / 50° of bank
      this.w.x += (this.stick.x * 0.8 + ub.z * lim - this.w.x) * auth * 2.6 * h; this.w.z += (this.stick.z * 1.05 - ub.x * lim - this.w.z) * auth * 2.8 * h;
      const spd = this.vel.length();
      this.w.y += (this.stick.y * 1.1 * P.tail - this.w.y) * (0.5 + auth * 2) * P.tail * h;
      if (spd > 6) this.w.y += clamp(vb.x / spd, -1, 1) * Math.min(spd, 40) * 0.05 * h;                                          // the fin keeps it pointing where it's going
      this.w.y -= this.coll * this.rpm * 5.2 * (1 - P.tail) * h;                                                              // no tail rotor: the body spins against the rotor
      this.w.multiplyScalar(Math.exp(-h * 0.25));
      // what it's touching
      for (const c of pts) {
        _r.copy(c.p).applyQuaternion(this.q); const d = c.g - (this.pos.y + _r.y); if (d <= 0) continue;
        _w.copy(this.w).applyQuaternion(this.q); _t.crossVectors(_w, _r).add(this.vel).sub(c.plat);
        if (c.part === 'skids') touching++;
        c.hit = Math.max(c.hit, -_t.y);
        const n = Math.max(0, 95 * Math.min(d, 0.4) - 13 * _t.y), hs = Math.hypot(_t.x, _t.z), fr = hs > 1e-3 ? Math.min(7, 0.75 * n / hs) : 0;
        _f.set(-_t.x * fr, n, -_t.z * fr); this.vel.addScaledVector(_f, h);
        _t.crossVectors(_r, _f).applyQuaternion(qi); this.w.x += _t.x / I.x * h; this.w.y += _t.y / I.y * h; this.w.z += _t.z / I.z * h;
        if (d > 0.35) this.pos.y += (d - 0.35) * 0.5;
      }
      this.pos.addScaledVector(this.vel, h);
      _q.set(this.w.x * h / 2, this.w.y * h / 2, this.w.z * h / 2, 1).normalize(); this.q.multiply(_q).normalize();
    }
    for (const c of pts) if (c.hit > 0) this.touch(c);
    this.walls(); if (!this.wreck) this.blades();
    cm.mute(this, false);
    this.vsi += (this.vel.y - this.vsi) * Math.min(1, dt * 4);
    // sitting still on its skids?
    if (touching >= 3 * steps * 0.9 && this.vel.length() < 0.25 && this.w.length() < 0.12 && this.coll * this.rpm < 0.32) {
      this.settled = true; this.vel.set(0, 0, 0); this.w.set(0, 0, 0);
      const p = cm.craftAt(this.local(V(0, 0.1, 0)), this); if (p) this.on = { id: p.id, pos: p.toLocal(this.pos), q: p.q.clone().invert().multiply(this.q) };
      cm.landed?.(this);
    }
    this.water(dt, lvl);
    if (this.pos.y < cm.world.physics.voidY) this.explode(false);
    this.visual(dt);
  }
  ride(dt) {
    if (!this.on) return; const c = this.cm.get(this.on.id); if (!c) { this.on = null; return; }
    c.local(this.on.pos, this.pos); this.q.copy(c.q).multiply(this.on.q); this.vel.copy(c.vel);
  }
  // H: hold position and height (real helicopters have this too)
  autopilot(dt) {
    const H = this.hold, yaw = this.yaw, s = Math.sin(yaw), c = Math.cos(yaw);
    if (H.y == null && Math.abs(this.vel.y) < 1) H.y = this.pos.y;
    { const vy = H.y == null ? 0 : clamp((H.y - this.pos.y) * 0.8, -3, 3); this.coll = clamp(0.5 + (vy - this.vel.y) * 0.11, 0.2, 0.85); }
    if (Math.abs(this.stick.x) + Math.abs(this.stick.z) > 0.15) { H.p = null; return; }
    if (!H.p && Math.hypot(this.vel.x, this.vel.z) < 2.5) H.p = this.pos.clone();
    const wx = H.p ? clamp((H.p.x - this.pos.x) * 0.5, -4, 4) : 0, wz = H.p ? clamp((H.p.z - this.pos.z) * 0.5, -4, 4) : 0, ax = clamp((wx - this.vel.x) * 0.1, -0.28, 0.28), az = clamp((wz - this.vel.z) * 0.1, -0.28, 0.28);
    const e = this.euler(), fwd = ax * s + az * c, left = ax * c - az * s;      // tilt towards where we need to push
    this.stick.x = clamp((fwd - e.x) * 2.2, -1, 1); this.stick.z = clamp((-left - e.z) * 2.2, -1, 1);
  }
  // a part of the airframe met the ground at c.hit m/s
  touch(c) {
    const v = c.hit; if (this.hitCool > 0) return;
    if (c.part === 'skids') {
      if (v > 0.15) this.lastTouch = Math.max(this.lastTouch || 0, v);
      if (v < 2.8) return;
      this.hitCool = 0.3; this.parts.skids = Math.max(0, this.parts.skids - (v - 2.8) * 0.2); if (v > 4.5) this.parts.hull -= (v - 4.5) * 0.13;
      this.cm.shake(this, v / 8); this.cm.audio?.play(v > 4.5 ? 'crash' : 'land'); if (v > 10) return this.explode();
      this.crumple(c.p.clone().setY(0.62), V(0, 1, 0), (v - 2.8) * 0.02, 0.9); if (v < 4.5) this.cm.say('Hard landing! The skids are bent.', 3);
    } else {
      if (v < 1.6) { if (c.part === 'rotor' && this.rpm > 0.3) this.breakRotor(); if (c.part === 'tail' && this.rpm > 0.25 && this.parts.tail > 0) this.breakTail(); return; }
      this.hitCool = 0.2; this.impact(c.p, V(0, 1, 0), v, c.part);
    }
    if (this.parts.hull <= 0) this.explode();
  }
  impact(p, dir, v, part) {
    if (v > 11) return this.explode();
    if (part === 'rotor' && this.rpm > 0.3) this.breakRotor();
    if (part === 'tail') { if (v > 2.5 || this.rpm > 0.25) this.breakTail(); }
    if (part === 'engine') this.parts.engine = Math.max(0, this.parts.engine - v * 0.08);
    this.parts.hull = Math.max(0, this.parts.hull - Math.max(0, v - 1.5) * 0.085);
    this.crumple(p, dir, Math.min(0.35, v * 0.03), 0.5 + v * 0.06); this.cm.shake(this, v / 9); this.cm.audio?.play(v > 5 ? 'crash' : 'hit');
    if (this.parts.hull <= 0) this.explode();
  }
  crumple(p, dir, depth, radius) { for (const m of this.model.hulls) dent(m, p, dir, depth, radius); this.cm.net?.dent?.(this, p, dir, depth, radius); }
  walls() {
    const W = this.cm.world, qi = this.q.clone().invert();
    for (const [p, r, part] of HULLS) {
      const c = this.local(p);
      for (const col of W.physics.nearby(c, 2)) {
        if (col.part.craft === this.id || col.part.collide === false) continue;
        const push = W.physics.pushSphere(col, c.clone(), r); if (!push) continue;
        const l = push.length(); if (l < 1e-4) continue; const n = push.clone().divideScalar(l);
        if (n.y > 0.6) continue;                                       // floors and roofs are handled by the skids and belly
        this.pos.add(push); c.add(push); this.bounce(n, p, part, qi);
        if (this.wreck) return;
      }
      for (const [x, z, pr] of W.physics.poles) {
        const dx = c.x - x, dz = c.z - z, d = Math.hypot(dx, dz), min = pr + r; if (d >= min || d < 1e-3) continue;
        if (c.y - (W.terrain?.heightAt(x, z) ?? 0) > (pr > 0.7 ? 2.5 : 8)) continue;
        const n = V(dx / d, 0, dz / d); this.pos.addScaledVector(n, min - d); this.bounce(n, p, part, qi); if (this.wreck) return;
      }
    }
  }
  bounce(n, p, part, qi) {
    const vn = this.vel.dot(n); if (vn >= 0) return; this.vel.addScaledVector(n, -vn * 1.25);
    const t = V(0, 0, 0).crossVectors(p.clone().applyQuaternion(this.q), n).multiplyScalar(-vn).applyQuaternion(qi); this.w.x += t.x / I.x * 0.5; this.w.y += t.y / I.y * 0.5; this.w.z += t.z / I.z * 0.5;
    if (-vn > 1.5 && this.hitCool <= 0) { this.hitCool = 0.15; this.impact(p, n.clone().applyQuaternion(qi), -vn, part); }
  }
  // did the spinning blades hit anything?
  blades() {
    if (this.rpm < 0.3 || this.parts.rotor <= 0) return;
    const W = this.cm.world, p = V(0, 0, 0);
    for (let i = 0; i < 14; i++) {
      const a = i / 14 * Math.PI * 2 + this.spin, r = i % 2 ? R - 0.1 : R * 0.6; this.local(p.set(Math.sin(a) * r, HUB.y, Math.cos(a) * r), p);
      let hit = W.terrain && W.terrain.heightAt(p.x, p.z) > p.y;
      if (!hit) for (const col of W.physics.nearby(p, 0.5)) if (col.part.craft !== this.id && col.part.collide !== false && W.physics.pushSphere(col, p.clone(), 0.08)) { hit = true; break; }
      if (!hit) for (const [x, z, pr] of W.physics.poles) if (Math.abs(x - p.x) < 2 && Math.abs(z - p.z) < 2 && Math.hypot(x - p.x, z - p.z) < pr + (pr > 0.7 ? 0 : 0.9) && p.y - (W.terrain?.heightAt(x, z) ?? 0) < (pr > 0.7 ? 2 : 7.5)) { hit = true; break; }
      if (hit) return this.breakRotor(p);
    }
  }
  breakRotor(at) {
    if (this.parts.rotor <= 0) return; this.parts.rotor = 0; this.rpm *= 0.35; this.cm.say('The main rotor hit something and broke apart!', 4); this.cm.audio?.play('crash'); this.cm.shake(this, 1);
    this.cm.fx.explode((at || this.local(HUB.clone())).clone(), 0.12, [this.model.mats[3]]); this.w.add(V((Math.random() - 0.5) * 2, 1, (Math.random() - 0.5) * 3)); this.parts.engine = Math.min(this.parts.engine, 0.2);
  }
  breakTail() {
    if (this.parts.tail <= 0) return; this.parts.tail = 0; this.cm.say('TAIL ROTOR LOST! Lower the collective (Shift) to stop the spin', 5); this.cm.audio?.play('crash'); this.cm.shake(this, 0.7); this.cm.fx.explode(this.local(V(-0.2, 2, -7.1)), 0.08, [this.model.mats[3]]);
  }
  water(dt, lvl) {
    if (lvl == null) return; const d = lvl - this.pos.y; if (d < 0.1) { this.spray(dt, lvl); return; }
    if (!this.sink) { this.cm.world.splashes?.splash(this.pos.x, lvl, this.pos.z, 8 + Math.abs(this.vel.y)); this.cm.audio?.play('splash'); if (this.vel.length() > 12) return this.explode(); if (this.seats.some(Boolean)) this.cm.say('You’re in the water! Press E to get out.', 4); }
    this.sink += dt; this.vel.multiplyScalar(Math.exp(-dt * 2.2)); this.w.multiplyScalar(Math.exp(-dt * 2)); this.vel.y += G * Math.min(1, d / 1.1) * (this.sink < 4 ? 0.97 : 0.8) * dt;
    this.w.z += Math.sin(this.sink) * 0.1 * dt; if (d > 0.7) { this.engine = 'OFF'; this.parts.engine = 0.04; this.rpm *= Math.exp(-dt * 2); }
    if (Math.random() < dt * 8) this.cm.world.splashes?.spray(this.pos.x + (Math.random() - 0.5) * 2, lvl, this.pos.z + (Math.random() - 0.5) * 3, 6, 0.4, 0.6);
    if (this.sink > 9) { this.wreck = true; this.wreckT = 12; }
  }
  // rotor wash: dust on land, spray on water
  spray(dt, lvl) {
    const a = this.agl, pow = this.coll * this.rpm; if (a > 14 || pow < 0.15) return; this.dustT = (this.dustT || 0) - dt; if (this.dustT > 0) return; this.dustT = 0.05;
    const k = 1 - a / 14, t = Math.random() * 6.28, r = 2 + Math.random() * 4, x = this.pos.x + Math.sin(t) * r, z = this.pos.z + Math.cos(t) * r, gh = this.cm.world.terrain?.heightAt(x, z) ?? -1e9;
    if (lvl != null && gh < lvl) { this.cm.world.splashes?.spray(x, lvl, z, 7 * k, 0.45, 1.6); if (Math.random() < 0.3) this.cm.world.splashes?.ring(x, lvl, z, 1.6 * k, 1, 0.6); }
    else this.cm.fx.puff(V(x, this.pos.y - a + 0.3, z), V(Math.sin(t) * 7 * k, 0.6, Math.cos(t) * 7 * k), { life: 1.1, from: 0.8, to: 3.6, color: this.cm.world.terrain?.type === 'desert' ? 0xc59a68 : 0xb5aa93, alpha: 0.2 * k, drag: 1.2 });
  }
  explode(boom = true) {
    if (this.wreck) return; this.wreck = true; this.wreckT = 22; this.engine = 'OFF'; this.rpm = 0; this.coll = 0; for (const k in this.parts) this.parts[k] = 0; this.settled = false;
    if (boom) this.boom(); this.cm.crashed(this);
  }
  boom() { const p = this.local(V(0, 1.4, -0.3)); this.cm.fx.explode(p, 1, this.model.mats); this.cm.audio?.play('crash'); this.cm.audio?.burst?.(60, 0.7, 1.8, 1.2, 'lowpass'); this.cm.audio?.burst?.(900, 0.5, 0.5, 0.7); this.burnt(true); this.burnT = 14; this.crumple(V(0, 1.3, 1.5), V(0, -0.4, -1), 0.4, 1.8); this.crumple(V(0.8, 1.8, -0.4), V(-1, -0.4, 0), 0.35, 1.2); }
  burnt(on) {
    this.model.mats.forEach(m => { m.userData.col ??= m.color.clone(); m.color.copy(m.userData.col); if (on) m.color.multiplyScalar(0.07); if (m.clearcoat != null) m.clearcoat = on ? 0 : 1; m.roughness = on ? 0.95 : 0.3; });
    this.model.rotor.visible = !on;
  }
  fall(dt) {
    this.cm.mute(this, true); const g = this.cm.ground(this.pos.x, this.pos.y + 1.2, this.pos.z), lvl = this.cm.world.water?.level; this.cm.mute(this, false);
    this.vel.y -= G * dt * (lvl != null && this.pos.y < lvl ? 0.12 : 1); if (lvl != null && this.pos.y < lvl) this.vel.multiplyScalar(Math.exp(-dt * 2));
    this.pos.addScaledVector(this.vel, dt); if (this.pos.y < g - 0.35) { this.pos.y = g - 0.35; this.vel.y = 0; this.vel.multiplyScalar(Math.exp(-dt * 3)); }
    this.visual(dt); if ((this.wreckT -= dt) <= 0 && !this.busy) this.respawn();
  }
  respawn() {
    this.reset(); this.pos.copy(this.home.pos); this.q.setFromAxisAngle(V(0, 1, 0), this.home.yaw); this.vel.set(0, 0, 0); this.w.set(0, 0, 0); this.repair(); this.sync(); this.rv = (this.rv || 0) + 1; this.cm.net?.send(this, true);
  }
  repair() { for (const k in this.parts) this.parts[k] = 1; this.model.hulls.forEach(undent); this.burnt(false); this.burnT = 0; if (this.engine === 'FAIL') this.engine = 'OFF'; }
  sync() { this.root.position.copy(this.pos); this.root.quaternion.copy(this.q); this.root.updateMatrixWorld(true); this.cols.forEach(c => this.cm.world.physics.refresh(c)); }
  visual(dt) {
    const m = this.model, t = performance.now() / 1000; this.sync();
    this.spin += this.rpm * dt * 34; m.rotor.rotation.y = this.spin; m.tailRotor.rotation.x += this.rpm * dt * 70 * (this.parts.tail > 0 ? 1 : 0);
    const fast = clamp((this.rpm - 0.35) / 0.4, 0, 1), broken = this.parts.rotor <= 0; m.blur.material.opacity = broken ? 0 : fast; m.tailBlur.material.opacity = this.parts.tail > 0 ? fast : 0;
    const droop = 0.055 * (1 - this.rpm) - this.coll * this.rpm * 0.045; m.blades.forEach((b, i) => { b.visible = !broken || i === 0; b.rotation.x = droop; b.children[0].visible = fast < 0.95 || i % 2 === 0; b.scale.z = broken ? 0.3 : 1; }); m.tailRotor.visible = this.parts.tail > 0;
    const live = this.rpm > 0.05 || this.engine !== 'OFF', night = this.cm.world.env?.night > 0.3; m.strobe.material.emissiveIntensity = live && t % 1.2 < 0.06 ? 60 : 0; m.beacon.material.emissiveIntensity = live && t % 1.4 < 0.12 ? 30 : 0.3;
    const L = live && (this.lamp ?? night); this.light.intensity += ((L ? 900 : 0) - this.light.intensity) * Math.min(1, dt * 6); m.landing.material.emissiveIntensity = L ? 20 : 0.2;
    // smoke and fire
    const e = this.parts.engine, h = Math.min(e, this.parts.hull);
    if (this.burnT > 0) { this.burnT -= dt; if (!this.sink && Math.random() < dt * 22) this.cm.fx.fire(this.local(V((Math.random() - 0.5) * 1.4, 1.2 + Math.random(), (Math.random() - 0.5) * 3)), 0.9); }
    else if (h < 0.5 && (this.smokeT = (this.smokeT || 0) - dt) <= 0) { this.smokeT = h < 0.25 ? 0.05 : 0.12; const p = this.local(V(0.1, 2.3, -1.6)); if (h < 0.22) this.cm.fx.fire(p, 0.45); this.cm.fx.puff(p, this.vel.clone().multiplyScalar(0.5).add(V(0, 1.2, 0)), { life: 2.2, from: 0.4, to: 3, color: h < 0.25 ? 0x1b1917 : 0x6a6a6a, alpha: 0.5 }); }
    if (h < 0.22 && this.parts.hull > 0 && !this.wreck && this.cm.owns(this)) this.parts.hull = Math.max(0.01, this.parts.hull - dt * 0.004);
    if (this.cm.near(this, 30) && (this.scrT = (this.scrT || 0) - dt) <= 0) { this.scrT = 0.08; const s = this.instruments(); this.model.screens.forEach((d, i) => { d.g.fillStyle = '#05080c'; d.g.fillRect(0, 0, 384, 288); if (live) (i ? heliSystems : pfd)(d.g, 0, 0, 384, 288, s); d.t.needsUpdate = true; }); }
  }
  instruments() {
    const e = this.euler(), P = this.parts, warn = [];
    if (this.vrs) warn.push('VORTEX RING'); if (P.tail <= 0) warn.push('TAIL ROTOR FAIL'); if (P.engine < 0.22 && !this.wreck) warn.push('ENGINE FIRE'); else if (this.engine === 'FAIL') warn.push('ENGINE OUT');
    if (!this.settled && this.rpm < 0.86) warn.push('LOW ROTOR RPM'); if (this.vsi < -5 && this.agl < 35 && !this.settled) warn.push('SINK RATE · PULL UP'); if (this.fuel < 0.12) warn.push('LOW FUEL');
    return { pitch: -e.x, roll: e.z, speed: Math.hypot(this.vel.x, this.vel.z) * 3.6, alt: this.pos.y - (this.cm.world.water?.level ?? 0), agl: Math.max(0, this.agl), vs: this.vsi, hdg: ((-this.yaw * 57.3 + 180) % 360 + 360) % 360, warn, hold: !!this.hold, rotor: this.rpm, torque: this.torque, fuel: this.fuel, coll: this.coll, engine: this.engine, parts: P };
  }
  // network
  pack() { const r = (a, n) => a.map(x => +x.toFixed(n)); return { k: 1, p: r(this.pos.toArray(), 2), q: r(this.q.toArray(), 4), v: r(this.vel.toArray(), 2), c: +this.coll.toFixed(2), rp: +this.rpm.toFixed(2), e: this.engine, f: +this.fuel.toFixed(3), dm: r(Object.values(this.parts), 2), st: this.settled ? 1 : 0, wr: this.wreck ? 1 : 0, sk: +this.sink.toFixed(1), on: this.on ? [this.on.id, ...r(this.on.pos.toArray(), 2), ...r(this.on.q.toArray(), 4)] : null, lp: this.lamp == null ? null : this.lamp ? 1 : 0 }; }
  unpack(v) {
    this.net = { p: V(...v.p), q: new THREE.Quaternion(...v.q), v: V(...(v.v || [0, 0, 0])), at: performance.now() }; this.coll = v.c || 0; this.rpmT = v.rp || 0; this.engine = v.e || 'OFF'; this.fuel = v.f ?? 1; this.settled = !!v.st; this.sink = v.sk || 0; this.lamp = v.lp == null ? undefined : !!v.lp;
    Object.keys(this.parts).forEach((k, i) => { this.parts[k] = v.dm?.[i] ?? 1; }); this.on = v.on ? { id: v.on[0], pos: V(v.on[1], v.on[2], v.on[3]), q: new THREE.Quaternion(v.on[4], v.on[5], v.on[6], v.on[7]) } : null;
    if (v.wr && !this.wreck) { this.wreck = true; this.wreckT = 22; this.pos.copy(this.net.p); if (this.sink < 1) { this.boom(); this.cm.crashed(this); } }                                        // passengers are in the crash too else if (!v.wr && this.wreck) { this.wreck = false; this.repair(); }
  }
  follow(dt) {                                                        // someone else is flying
    if (this.on && this.settled) this.ride(dt);
    else if (this.net) { const n = this.net, lag = Math.min(0.35, (performance.now() - n.at) / 1000 + 0.08), k = 1 - Math.exp(-dt * 9), t = n.p.clone().addScaledVector(n.v, this.settled ? 0 : lag); this.pos.distanceTo(t) > 30 ? this.pos.copy(t) : this.pos.lerp(t, k); this.q.slerp(n.q, k); this.vel.copy(n.v); this.vsi = n.v.y; }
    this.rpm += ((this.rpmT ?? this.rpm) - this.rpm) * Math.min(1, dt * 3); const g = this.cm.world.terrain?.heightAt(this.pos.x, this.pos.z) ?? 0; this.agl = this.pos.y - Math.max(g, this.cm.world.water?.level ?? -1e9);
    if (!this.settled && !this.wreck) this.spray(dt, this.cm.world.water?.level);
    if (this.wreck) this.wreckT -= dt; this.visual(dt);
  }
}
