// Paid avatars from the shop: one of the base characters with a special finish (gold, chrome, lava, ice…)
// and 3D accessories (crowns, halos, wings, capes, hats…). Accessories follow the head or the back as the
// character moves.
import * as THREE from 'three';

export const SKINS = {
  gold_vanguard: { name: 'Golden Vanguard', m: 'soldier', price: 500, finish: 'gold', acc: ['crown'], bg: 'linear-gradient(135deg,#5a4310,#e8b931)', icon: '👑' },
  shadow_ninja: { name: 'Shadow Ninja', m: 'soldier', price: 300, finish: 'shadow', acc: ['headband'], bg: 'linear-gradient(135deg,#0b0b12,#4a2a6b)', icon: '🥷' },
  angel: { name: 'Angel', m: 'michelle', price: 750, finish: 'pearl', acc: ['halo', 'wings'], bg: 'linear-gradient(135deg,#a7c8ff,#fff6d6)', icon: '😇' },
  royal_riley: { name: 'Royal Riley', m: 'avatar', price: 600, finish: null, acc: ['crown', 'cape'], bg: 'linear-gradient(135deg,#3a0d18,#c2183a)', icon: '🤴' },
  captain_vegas: { name: 'Captain Vegas', m: 'vegas', price: 250, finish: null, acc: ['pirateHat'], bg: 'linear-gradient(135deg,#142a3a,#c8a050)', icon: '🏴‍☠️' },
  lava_goblin: { name: 'Lava Goblin', m: 'goblin', price: 400, finish: 'lava', acc: ['horns'], bg: 'linear-gradient(135deg,#1a0a05,#ff5a12)', icon: '🌋' },
  frost_bot: { name: 'Frost Bot', m: 'xbot', price: 350, finish: 'ice', acc: ['iceCrown'], bg: 'linear-gradient(135deg,#0d3b57,#bfeaff)', icon: '❄️' },
  chrome_bot: { name: 'Chrome Bot', m: 'xbot', price: 450, finish: 'chrome', acc: ['visor'], bg: 'linear-gradient(135deg,#3a4050,#e8edf5)', icon: '🤖' },
  astronaut: { name: 'Astronaut', m: 'soldier', price: 650, finish: 'suit', acc: ['helmet', 'pack'], bg: 'linear-gradient(135deg,#0b1030,#5b6bd6)', icon: '🧑‍🚀' },
  neon_jester: { name: 'Neon Jester', m: 'clown', price: 300, finish: 'neon', acc: ['topHat'], bg: 'linear-gradient(135deg,#2a0a3a,#ff2d95 55%,#00e5ff)', icon: '🃏' },
};

// ---------- finishes ----------
const FIN = {
  gold: m => { m.color.set('#d9a93a'); m.metalness = 1; m.roughness = 0.25; },
  chrome: m => { m.color.set('#e6eaf2'); m.metalness = 1; m.roughness = 0.06; },
  shadow: m => { m.color.set('#1b1a24'); m.metalness = 0.35; m.roughness = 0.55; m.emissive?.set('#2a1240'); m.emissiveIntensity = 0.35; },
  pearl: m => { m.color.lerp(new THREE.Color('#fbf6ff'), 0.6); m.roughness = 0.35; m.emissive?.set('#fff3d0'); m.emissiveIntensity = 0.12; },
  lava: m => { m.color.set('#2b140c'); m.roughness = 0.8; m.emissive?.set('#ff4a0a'); m.emissiveIntensity = 0.75; if (m.map) m.emissiveMap = m.map; },
  ice: m => { m.color.set('#bfe9ff'); m.metalness = 0.15; m.roughness = 0.05; m.transparent = true; m.opacity = 0.86; m.emissive?.set('#2a7fb0'); m.emissiveIntensity = 0.2; },
  suit: m => { m.color.set('#ffffff'); m.roughness = 0.55; m.metalness = 0.05; m.emissive?.set('#ffffff'); m.emissiveIntensity = 0.08; },
  neon: m => { m.color.set('#160a22'); m.emissive?.set('#ff2d95'); m.emissiveIntensity = 0.55; if (m.map) m.emissiveMap = m.map; },
};
export function applyFinish(model, finish) {
  const f = FIN[finish]; if (!f) return;
  model.traverse(o => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) { if (!/Visor|Eye/i.test(m.name)) { f(m); m.needsUpdate = true; } }
  });
}

// ---------- accessories ----------
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.2, ...o });
const GOLD = () => mat('#e2b43a', { metalness: 1, roughness: 0.22 });
function crown(ice = false) {
  const g = new THREE.Group(), m = ice ? mat('#bff2ff', { metalness: 0.2, roughness: 0.05, transparent: true, opacity: 0.85, emissive: '#3ab8ff', emissiveIntensity: 0.4 }) : GOLD();
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.105, 0.06, 24, 1, true), m); band.material.side = THREE.DoubleSide; g.add(band);
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2, spike = new THREE.Mesh(new THREE.ConeGeometry(0.026, ice ? 0.12 : 0.08, 6), m);
    spike.position.set(Math.cos(a) * 0.105, 0.06, Math.sin(a) * 0.105); g.add(spike);
    if (!ice) { const gem = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), mat(['#e0115f', '#1e6bff', '#16c47f'][i % 3], { metalness: 0.1, roughness: 0.1 })); gem.position.set(Math.cos(a) * 0.112, 0.005, Math.sin(a) * 0.112); g.add(gem); }
  }
  g.userData.anchor = 'top'; g.userData.offset = [0, 0.01, 0];
  return g;
}
function halo() {
  const t = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.014, 12, 40), mat('#ffe27a', { emissive: '#ffd34d', emissiveIntensity: 1.4, metalness: 0.4 }));
  t.rotation.x = Math.PI / 2; t.userData.anchor = 'top'; t.userData.offset = [0, 0.13, 0]; t.userData.bob = true;
  const g = new THREE.Group(); g.add(t); g.userData = t.userData; return g;
}
function wings() {
  const g = new THREE.Group(), m = mat('#ffffff', { roughness: 0.6, side: THREE.DoubleSide, emissive: '#fff4d8', emissiveIntensity: 0.15 });
  const shape = new THREE.Shape(); shape.moveTo(0, 0); shape.bezierCurveTo(0.15, 0.35, 0.5, 0.42, 0.62, 0.28); shape.bezierCurveTo(0.5, 0.2, 0.52, 0.05, 0.42, -0.02); shape.bezierCurveTo(0.35, -0.2, 0.15, -0.25, 0, 0);
  const geo = new THREE.ShapeGeometry(shape, 16);
  for (const s of [1, -1]) { const w = new THREE.Mesh(geo, m); w.scale.set(s, 1, 1); w.rotation.y = s * 0.35; w.userData.flap = s; g.add(w); }
  g.userData.anchor = 'back'; g.userData.offset = [0, 0.05, -0.12];
  return g;
}
function cape() {
  const geo = new THREE.PlaneGeometry(0.46, 0.9, 6, 10); geo.translate(0, -0.45, 0);
  const c = new THREE.Mesh(geo, mat('#b3122f', { roughness: 0.8, side: THREE.DoubleSide }));
  c.userData.cape = geo.attributes.position.array.slice();
  const g = new THREE.Group(); g.add(c); g.userData.anchor = 'back'; g.userData.offset = [0, 0.18, -0.13]; g.userData.capeMesh = c;
  return g;
}
function pirateHat() {
  const g = new THREE.Group(), m = mat('#1a1a1a', { roughness: 0.7 });
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 3), m); brim.rotation.y = Math.PI / 6; g.add(brim);
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.12, 16), m); top.position.y = 0.06; g.add(top);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.132, 0.132, 0.025, 16, 1, true), GOLD()); band.position.y = 0.025; g.add(band);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 8), mat('#f2f2f2')); skull.position.set(0, 0.07, 0.11); g.add(skull);
  g.userData.anchor = 'top'; g.userData.offset = [0, -0.01, 0];
  return g;
}
function horns() {
  const g = new THREE.Group(), m = mat('#3a0d08', { roughness: 0.5, emissive: '#ff3a0a', emissiveIntensity: 0.25 });
  for (const s of [1, -1]) { const h = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.16, 10), m); h.position.set(s * 0.075, 0.03, 0.01); h.rotation.z = -s * 0.5; g.add(h); }
  g.userData.anchor = 'top'; g.userData.offset = [0, -0.03, 0];
  return g;
}
function topHat() {
  const g = new THREE.Group(), m = mat('#120a18', { roughness: 0.5 });
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.015, 24), m); g.add(brim);
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.2, 24), m); tube.position.y = 0.1; g.add(tube);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.102, 0.102, 0.03, 24, 1, true), mat('#00e5ff', { emissive: '#00e5ff', emissiveIntensity: 1.2 })); band.position.y = 0.03; g.add(band);
  g.userData.anchor = 'top'; g.userData.offset = [0, -0.015, 0];
  return g;
}
function headband() {
  const g = new THREE.Group(), m = mat('#c4161c', { roughness: 0.7, side: THREE.DoubleSide });
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.108, 0.108, 0.035, 24, 1, true), m); g.add(band);
  for (const s of [1, -1]) { const tail = new THREE.Mesh(new THREE.PlaneGeometry(0.04, 0.22), m); tail.position.set(s * 0.025, -0.08, -0.11); tail.rotation.set(0.5, 0, s * 0.25); g.add(tail); }
  g.userData.anchor = 'head'; g.userData.offset = [0, 0.04, 0];
  return g;
}
function visor() {
  const g = new THREE.Group();
  const v = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.045, 0.03), mat('#08121a', { metalness: 0.8, roughness: 0.1, emissive: '#00e5ff', emissiveIntensity: 0.9 })); v.position.z = 0.1; g.add(v);
  g.userData.anchor = 'head'; g.userData.offset = [0, 0.02, 0];
  return g;
}
function helmet() {
  const g = new THREE.Group();
  const glass = new THREE.Mesh(new THREE.SphereGeometry(0.2, 32, 24), new THREE.MeshPhysicalMaterial({ color: '#cfe6ff', roughness: 0.02, metalness: 0, transmission: 0.95, transparent: true, opacity: 0.35, side: THREE.DoubleSide }));
  g.add(glass);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.025, 12, 32), mat('#e9edf4', { metalness: 0.6 })); ring.rotation.x = Math.PI / 2; ring.position.y = -0.14; g.add(ring);
  g.userData.anchor = 'head'; g.userData.offset = [0, 0.02, 0];
  return g;
}
function pack() {
  const g = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.38, 0.14), mat('#e9edf4', { metalness: 0.3 })); g.add(box);
  for (const s of [1, -1]) { const t = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.32, 14), mat('#9aa6b8', { metalness: 0.7, roughness: 0.3 })); t.position.set(s * 0.11, 0, -0.06); g.add(t); }
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), mat('#39ff88', { emissive: '#39ff88', emissiveIntensity: 2 })); light.position.set(0, 0.12, -0.075); g.add(light);
  g.userData.anchor = 'back'; g.userData.offset = [0, 0.02, -0.2];
  return g;
}
const MAKE = { crown: () => crown(false), iceCrown: () => crown(true), halo, wings, cape, pirateHat, horns, topHat, headband, visor, helmet, pack };

// build the accessories for a character (call once its model is ready)
export function addAccessories(ch, skin) {
  const s = SKINS[skin]; if (!s) return [];
  const key = n => String(n).replace(/^mixamorig:?/i, '');
  const bones = {};
  ch.model.traverse(o => { if (o.isBone) { const k = key(o.name); if (['Head', 'HeadTop_End', 'Spine2', 'Spine1', 'Neck'].includes(k) && !bones[k]) bones[k] = o; } });
  const list = (s.acc || []).map(id => { const g = MAKE[id]?.(); if (!g) return null; g.traverse(o => { if (o.isMesh) o.castShadow = true; }); ch.root.add(g); return g; }).filter(Boolean);
  ch.acc = { list, bones, t: 0, scale: (ch.cfg.h || 1) };
  return list;
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
// keep accessories on the head / back (in the character's own space, so they turn with it)
export function updateAccessories(ch, dt) {
  const A = ch.acc; if (!A || !A.list.length) return;
  A.t += dt;
  ch.root.updateMatrixWorld(true);
  const sc = A.scale, B = A.bones;
  const local = bone => (bone ? ch.root.worldToLocal(bone.getWorldPosition(_a)).clone() : null);
  const head = local(B.Head) || new THREE.Vector3(0, 1.6 * sc, 0);
  const top = local(B.HeadTop_End) || head.clone().add(new THREE.Vector3(0, 0.2 * sc, 0));
  const back = local(B.Spine2 || B.Spine1) || new THREE.Vector3(0, 1.3 * sc, 0);
  const s = ch.root.scale.x || 1;
  for (const g of A.list) {
    const u = g.userData, base = u.anchor === 'top' ? top : u.anchor === 'back' ? back : _b.copy(head).lerp(top, 0.45);
    g.position.copy(base).add(_a.set(...(u.offset || [0, 0, 0])).multiplyScalar(sc / s));
    g.scale.setScalar(sc / s);
    if (u.bob) g.position.y += Math.sin(A.t * 2) * 0.012 * sc;
    g.children.forEach(c => { if (c.userData.flap) c.rotation.y = c.userData.flap * (0.35 + Math.sin(A.t * 3) * 0.18); });
    if (u.capeMesh) {                                   // a little sway
      const p = u.capeMesh.geometry.attributes.position, o = u.capeMesh.userData.cape;
      for (let i = 0; i < p.count; i++) { const y = o[i * 3 + 1]; p.array[i * 3 + 2] = o[i * 3 + 2] - y * y * 0.35 + Math.sin(A.t * 2.2 + y * 4) * 0.02 * -y; }
      p.needsUpdate = true;
    }
  }
}
