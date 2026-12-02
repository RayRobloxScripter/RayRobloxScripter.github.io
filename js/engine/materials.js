// The material library parts can use (physically based: colour, roughness, metalness, normal detail).
import * as THREE from 'three';
import { proc, photo, facade } from './textures.js';
import { triplanar } from './triplanar.js';
import { rippleStandard } from './ripples.js';
import * as S from '../core/settings-store.js';

// Photo-scanned materials (Poly Haven, CC0) shipped in assets/textures/scan/<kind>/ — colour, bumps and
// shininess photographed from real surfaces. size = how many metres one texture covers in real life.
// Settings → Graphics → "Photo-scanned textures" turns them off (the generated textures are used instead).
const SCANS = { brick: 1.0, concrete: 2.0, plaster: 1.0, wood: 1.5, planks: 1.7, marble: 1.5, asphalt: 3.0, metal: 0.5, tiles: 2.5, rock: 2.0, parquet: 1.6, carpet: 2.0, deck: 2.0, leather: 0.6, velvet: 0.6, laminate: 2.0, teak: 1.2 };
const FALLBACK = { plaster: 'concrete', tiles: 'brick', planks: 'wood', parquet: 'wood', deck: 'wood', laminate: 'wood', teak: 'wood', carpet: 'fabric', leather: 'fabric', velvet: 'fabric' };
function scanned(kind, c, opts = {}) {
  const base = 'textures/scan/' + kind + '/', fb = { brick: 'brick', concrete: 'concrete', plaster: 'concrete', wood: 'wood', planks: 'wood', marble: 'marble', asphalt: 'asphalt', metal: 'metal', tiles: 'brick', rock: 'rock', parquet: 'wood', deck: 'wood', laminate: 'wood', teak: 'wood', carpet: 'fabric', leather: 'fabric', velvet: 'fabric' }[kind];
  const m = std(c, opts.rough ?? 1, opts.metal ?? 0, opts.extra);
  return triplanar(m, {
    map: photo(base + 'color.jpg', fb), normalMap: photo(base + 'normal.jpg', fb, 'normalMap'), roughnessMap: photo(base + 'rough.jpg', fb, 'roughnessMap'),
    scale: 1 / SCANS[kind], normalScale: opts.ns ?? 1, roughMul: opts.roughMul ?? 0.85, macro: false,
  });
}

export const MATERIALS = {
  plastic: { label: 'Plastic' }, smooth: { label: 'Smooth plastic' }, concrete: { label: 'Concrete' }, brick: { label: 'Brick' },
  wood: { label: 'Wood' }, planks: { label: 'Wood planks' }, metal: { label: 'Metal' }, gold: { label: 'Gold' }, glass: { label: 'Glass' },
  marble: { label: 'Marble' }, neon: { label: 'Neon' }, grass: { label: 'Grass' }, sand: { label: 'Sand' }, rock: { label: 'Rock' },
  snow: { label: 'Snow' }, asphalt: { label: 'Asphalt' }, ice: { label: 'Ice' }, water: { label: 'Water' }, mirror: { label: 'Mirror' },
  fabric: { label: 'Fabric' }, lava: { label: 'Lava' }, facade: { label: 'Skyscraper windows' }, chrome: { label: 'Chrome' },
  plaster: { label: 'Plaster' }, tiles: { label: 'Roof tiles' }, parquet: { label: 'Herringbone parquet' }, laminate: { label: 'Laminate floor' }, deck: { label: 'Wooden deck' }, teak: { label: 'Teak' }, carpet: { label: 'Carpet' }, leather: { label: 'Leather' }, velvet: { label: 'Velvet' },
};
const cache = new Map();

export function getMaterial(kind = 'plastic', color = '#a3a2a5', { transparency = 0, reflectance = 0, seed = 1 } = {}) {
  const key = [kind, color, transparency, reflectance, kind === 'facade' ? seed % 4 : 0].join('|');
  if (cache.has(key)) return cache.get(key);
  const m = make(kind, new THREE.Color(color), seed);
  if (reflectance > 0) { m.roughness = Math.max(0.02, m.roughness * (1 - reflectance * 0.9)); m.envMapIntensity = (m.envMapIntensity ?? 1) * (1 + reflectance); }
  if (transparency > 0 && !m.transmission) { m.transparent = true; m.opacity = 1 - Math.min(0.97, transparency); m.depthWrite = transparency < 0.3; }
  m.userData.kind = kind;
  cache.set(key, m);
  return m;
}

function std(color, rough, metal = 0, extra = {}) { return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra }); }
function tri(color, kind, scale, opts = {}) {
  const t = proc(kind);
  const m = std(color, opts.rough ?? 1, opts.metal ?? 0);
  return triplanar(m, { map: opts.map ?? t.map, normalMap: t.normalMap, roughnessMap: opts.noRough ? null : (opts.roughMap ?? t.roughnessMap), scale, normalScale: opts.ns ?? 0.8, roughMul: opts.roughMul ?? 1 });
}

function make(kind, c, seed) {
  if (SCANS[kind] && S.get('scanTextures') !== false) {
    if (kind === 'metal') return scanned(kind, c, { metal: 1, rough: 0.9, ns: 0.6 });
    if (kind === 'marble') return scanned(kind, c, { rough: 0.55, ns: 0.4, roughMul: 0.5 });
    if (kind === 'rock') return scanned(kind, c, { ns: 1.3 });
    return scanned(kind, c);
  }
  if (FALLBACK[kind] && kind !== 'planks') kind = FALLBACK[kind];
  switch (kind) {
    case 'smooth': return std(c, 0.16);
    case 'concrete': return tri(c, 'concrete', 0.22);
    case 'brick': return tri(c, 'brick', 0.42, { map: photo('textures/brick_diffuse.jpg', 'brick'), ns: 1.1 });
    case 'wood': return tri(c, 'wood', 0.35, { map: photo('textures/hardwood2_diffuse.jpg', 'wood'), roughMap: photo('textures/hardwood2_roughness.jpg', 'wood', 'roughnessMap'), roughMul: 0.9 });
    case 'planks': return tri(c, 'wood', 0.5, { map: photo('textures/hardwood2_diffuse.jpg', 'wood'), ns: 1.2 });
    case 'metal': return tri(c, 'metal', 0.6, { metal: 1, rough: 0.55, ns: 0.25 });
    case 'gold': return std(c.getHex() === 0xa3a2a5 ? new THREE.Color('#d4a64a') : c, 0.2, 1);
    case 'chrome': return std(c, 0.04, 1);
    case 'mirror': return std(c, 0.0, 1, { envMapIntensity: 1.2 });
    case 'glass': return new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.03, metalness: 0, transmission: 0.97, thickness: 0.3, ior: 1.5, specularIntensity: 1, envMapIntensity: 1.3 });
    case 'ice': return new THREE.MeshPhysicalMaterial({ color: c.clone().lerp(new THREE.Color('#bfe4ff'), 0.5), roughness: 0.14, transmission: 0.75, thickness: 1, ior: 1.31 });
    case 'water': return rippleStandard(new THREE.MeshPhysicalMaterial({ color: c.clone().lerp(new THREE.Color('#1c6b8a'), 0.6), roughness: 0.02, transmission: 0.88, thickness: 2, ior: 1.33, normalMap: photo('textures/waternormals.jpg', 'snow', 'normalMap'), normalScale: new THREE.Vector2(0.25, 0.25) }), 0.45);
    case 'marble': return tri(c, 'marble', 0.12, { rough: 0.9, ns: 0.3 });
    case 'neon': return std(new THREE.Color('#111'), 0.3, 0, { emissive: c, emissiveIntensity: 3.2 });
    case 'grass': return tri(c, 'grass', 0.18, { map: photo('textures/terrain/grasslight-big.jpg', 'grass'), ns: 1 });
    case 'sand': return tri(c, 'sand', 0.2);
    case 'rock': return tri(c, 'rock', 0.12, { ns: 1.3 });
    case 'snow': return tri(c, 'snow', 0.15);
    case 'asphalt': return tri(c, 'asphalt', 0.18, { ns: 0.6 });
    case 'fabric': return tri(c, 'fabric', 0.9, { ns: 0.5 });
    case 'lava': { const t = proc('rock'); const m = std(new THREE.Color('#2a1a14'), 0.8, 0, { emissive: new THREE.Color('#ff5a12'), emissiveIntensity: 2.4 }); return triplanar(m, { map: t.map, normalMap: t.normalMap, emissiveMap: t.roughnessMap, scale: 0.15 }); }
    case 'facade': { const f = facade(seed % 4 + 1); const m = std(c, 0.08, 0.6, { emissive: new THREE.Color('#ffffff'), emissiveIntensity: 1.4, envMapIntensity: 1.4 }); return triplanar(m, { map: f.map, emissiveMap: f.emissiveMap, scale: 1 / 24 }); }
    default: return std(c, 0.42);   // plastic
  }
}
// Night worlds light up their windows; day worlds keep them subtle.
export function setNight(on) { cache.forEach(m => { if (m.userData.kind === 'facade') m.emissiveIntensity = on ? 0.55 : 0.08; }); }
