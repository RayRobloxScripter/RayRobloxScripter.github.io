// Parts: the building blocks of every world (like Roblox parts). Data in, realistic meshes out.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { getMaterial } from './materials.js';
import { ReflectiveFloor } from './reflections.js';
import { hashStr } from './noise.js';

export const SHAPES = ['box', 'sphere', 'cylinder', 'wedge', 'cone', 'torus', 'spawn'];
const D2R = Math.PI / 180;
let uid = 0;
export const newPartId = () => 'p' + Date.now().toString(36) + (uid++).toString(36);

export function defaults(shape = 'box') {
  return {
    id: newPartId(), name: { spawn: 'SpawnLocation', box: 'Part', torus: 'Ring' }[shape] || shape[0].toUpperCase() + shape.slice(1), shape, pos: [0, 2, 0], rot: [0, 0, 0],
    size: shape === 'spawn' ? [6, 0.4, 6] : shape === 'sphere' ? [3, 3, 3] : shape === 'cylinder' ? [2, 4, 2] : [4, 1.2, 2],
    color: shape === 'spawn' ? '#4f8cff' : '#a3a2a5', material: shape === 'spawn' ? 'smooth' : 'plastic',
    anchored: true, collide: true, transparency: 0, reflectance: 0, shadow: true, light: null,
  };
}
export const clonePart = p => ({ ...JSON.parse(JSON.stringify(p)), id: newPartId() });

function wedgeGeometry(x, y, z) {
  // triangular prism: bottom at -y, rising to +y at +z (matches the physics ramp)
  const hx = x / 2, hy = y / 2, hz = z / 2;
  const v = [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz], [-hx, hy, hz], [hx, hy, hz]];
  const faces = [[0, 1, 2, 3], [3, 2, 5, 4], [0, 4, 5, 1], [0, 3, 4], [1, 5, 2]];
  const pos = [];
  for (const f of faces) { const tri = f.length === 4 ? [[f[0], f[1], f[2]], [f[0], f[2], f[3]]] : [f]; for (const t of tri) for (const i of t) pos.push(...v[i]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  // flip faces that point inwards
  const p = g.attributes.position, n = g.attributes.normal, c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    c.set((p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3, (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3);
    const nn = new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i));
    if (nn.dot(c.sub(new THREE.Vector3(0, -hy * 0.33, hz * 0.33))) < 0) {
      for (const a of ['X', 'Y', 'Z']) { const t = p['get' + a](i + 1); p['set' + a](i + 1, p['get' + a](i + 2)); p['set' + a](i + 2, t); }
    }
  }
  g.computeVertexNormals();
  return g;
}
const SMOOTH_EDGES = new Set(['plastic', 'smooth', 'metal', 'marble', 'wood', 'gold', 'chrome', 'concrete']);
export function geometryFor(p) {
  const [x, y, z] = p.size.map(v => Math.max(0.05, v));
  switch (p.shape) {
    case 'sphere': return new THREE.SphereGeometry(0.5, 48, 32).scale(x, y, z);
    case 'cylinder': return new THREE.CylinderGeometry(0.5, 0.5, 1, 48, 1).scale(x, y, z);
    case 'cone': return new THREE.ConeGeometry(0.5, 1, 48, 1).scale(x, y, z);
    case 'torus': return new THREE.TorusGeometry(0.4, 0.1, 24, 64).rotateX(Math.PI / 2).scale(x, y * 5, z);
    case 'wedge': return wedgeGeometry(x, y, z);
    default: {
      const r = Math.min(0.06, Math.min(x, y, z) * 0.12);
      return SMOOTH_EDGES.has(p.material) && r > 0.01 && Math.max(x, y, z) < 120 ? new RoundedBoxGeometry(x, y, z, 2, r) : new THREE.BoxGeometry(x, y, z);
    }
  }
}
let spawnDecal;
function spawnMaterial(color) {
  if (!spawnDecal) {
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 256, 256);
    g.strokeStyle = '#1d2a44'; g.lineWidth = 14; g.beginPath(); g.arc(128, 128, 84, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#1d2a44'; g.font = 'bold 44px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('SPAWN', 128, 130);
    spawnDecal = new THREE.CanvasTexture(c); spawnDecal.colorSpace = THREE.SRGBColorSpace;
  }
  return new THREE.MeshStandardMaterial({ color, map: spawnDecal, roughness: 0.3 });
}

// ctx: { q (quality), reflCount: {n}, maxRefl }
export function buildPart(p, ctx = {}) {
  const geo = geometryFor(p);
  const mat = p.shape === 'spawn' ? spawnMaterial(p.color) : getMaterial(p.material, p.color, { transparency: p.transparency || 0, reflectance: p.reflectance || 0, seed: hashStr(p.id) });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = p.name || 'Part';
  mesh.position.fromArray(p.pos); mesh.rotation.set(p.rot[0] * D2R, p.rot[1] * D2R, p.rot[2] * D2R);
  mesh.castShadow = p.shadow !== false && (p.transparency || 0) < 0.5 && p.material !== 'neon';
  mesh.receiveShadow = true;
  mesh.userData.part = p;
  // flat, shiny floors get a real-time reflection on their top face
  const shiny = (p.reflectance || 0) >= 0.3 || p.material === 'mirror' || (p.material === 'marble' && (p.reflectance ?? 0.3) > 0.1) || p.wet;
  if (ctx.q && ctx.q.refl !== 'off' && shiny && p.shape === 'box' && p.size[1] <= 3 && p.size[0] * p.size[2] >= 12 && Math.abs(p.rot[0]) + Math.abs(p.rot[2]) < 1 && ctx.reflCount.n < ctx.maxRefl) {
    ctx.reflCount.n++;
    const floor = new ReflectiveFloor(new THREE.PlaneGeometry(p.size[0], p.size[2]), mat, {
      resolution: ctx.q.refl === 'high' ? 0.6 : 0.35,
      strength: p.material === 'mirror' ? 1 : Math.max(0.55, p.reflectance || 0.6),
      base: p.material === 'mirror' ? 0.9 : p.wet ? 0.18 : 0.06,
    });
    floor.rotation.x = -Math.PI / 2; floor.position.y = p.size[1] / 2 + 0.004;
    floor.userData.reflector = true;
    mesh.add(floor);
  }
  return mesh;
}
export function applyTransform(mesh, p) {
  mesh.position.fromArray(p.pos); mesh.rotation.set(p.rot[0] * D2R, p.rot[1] * D2R, p.rot[2] * D2R);
}
