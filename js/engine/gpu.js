// Which graphics API the game draws with. WebGL by default; WebGPU when the player turns on Settings →
// Graphics → WebGPU and the browser supports it. The world's shaders come in both flavours: GLSL patches for
// WebGL and node (TSL) versions for WebGPU. GPU.W is three/webgpu and GPU.T is three/tsl once loaded.
import * as THREE from 'three';
import * as S from '../core/settings-store.js';

export const GPU = { webgpu: false, W: null, T: null };

let support = null;
// does this browser have a working WebGPU adapter? (cached; never throws)
export function webgpuSupport() {
  support ??= (async () => {
    try {
      if (!window.isSecureContext || !navigator.gpu || /[?&]nowebgpu=1\b/.test(location.search)) return false;   // ?nowebgpu=1 tests the WebGL path
      return !!(await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }));
    } catch { return false; }
  })();
  return support;
}

// decide for this page: true when we'll use WebGPU. Loads the WebGPU build of three.js only when needed.
export async function chooseBackend() {
  GPU.webgpu = false;
  if (S.get('webgpu') !== true || /[?&]webgl=1\b/.test(location.search)) return false;
  if (!(await webgpuSupport())) return false;
  try {
    const [W, T, sky] = await Promise.all([import('three/webgpu'), import('three/tsl'), import('three/addons/objects/SkyMesh.js')]);
    Object.assign(GPU, { W, T, SkyMesh: sky.SkyMesh, webgpu: true });
  } catch (e) { console.warn('[Playerr] WebGPU build failed to load, using WebGL', e); }
  return GPU.webgpu;
}
// the renderer couldn't start on WebGPU after all: everything built from now on uses WebGL
export function fallBackToWebGL() { GPU.webgpu = false; }

// Particles (rain-free kinds: snow, fireflies, spray, stars). WebGPU only draws 1-pixel points, so there we
// draw each point as an instanced camera-facing sprite that reads the same position buffer.
export function makePoints(geometry, material) {
  if (!GPU.webgpu) return new THREE.Points(geometry, material);
  const { PointsNodeMaterial } = GPU.W, { instancedBufferAttribute, vec4, vec3 } = GPU.T;
  const pos = geometry.attributes.position, col = geometry.attributes.color;
  const m = new PointsNodeMaterial({
    map: material.map, color: material.color, opacity: material.opacity, transparent: material.transparent, depthWrite: material.depthWrite,
    blending: material.blending, sizeAttenuation: material.sizeAttenuation, fog: material.fog,
  });
  m.positionNode = instancedBufferAttribute(pos);
  // sizes match WebGL: world-size points scale by the screen height, fixed-size ones are in pixels
  m.size = material.size;
  if (col && material.vertexColors) m.colorNode = vec4(vec3(instancedBufferAttribute(col)), 1);
  const s = new THREE.Sprite(m);
  s.count = pos.count;
  s.raycast = () => {};                 // particles are never clicked (a sprite would answer at its origin)
  return s;
}

// Material.clone() doesn't copy node properties set on a plain material; carry them over
export function copyNodes(from, to) {
  for (const k of Object.keys(from)) if (/Node$/.test(k) && from[k]?.isNode) to[k] = from[k];
  return to;
}
// GLSL's fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453) hash and the smooth value noise built on it
export function valueNoise() {
  const { Fn, vec2, fract, sin, dot, floor, mix } = GPU.T;
  const h = p => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));
  return Fn(([p]) => {
    const i = floor(p), f0 = fract(p), f = f0.mul(f0).mul(f0.mul(-2).add(3));
    return mix(mix(h(i), h(i.add(vec2(1, 0))), f.x), mix(h(i.add(vec2(0, 1))), h(i.add(vec2(1, 1))), f.x), f.y);
  });
}

// a { value } uniform shared by the GLSL shaders (read directly) and the node shaders (mirrored into a node)
export function sharedUniform(v = 0) {
  return { _v: v, _n: null, get value() { return this._v; }, set value(x) { this._v = x; if (this._n) this._n.value = x; },
    node() { return (this._n ??= GPU.T.uniform(this._v)); } };
}

// WebGPU reflections (water, shiny floors). Glass and other see-through (transmission) surfaces live on
// layer 3, which reflections skip: three.js r180 re-creates their screen copy every frame when they're
// drawn both in a reflection and in the main view.
export const NO_REFLECT = 3;
export function makeReflector(opts) {
  const r = GPU.T.reflector(opts), base = r.reflector, get = base.getVirtualCamera.bind(base);
  base.getVirtualCamera = cam => { const v = get(cam); v.layers.disable(NO_REFLECT); return v; };
  return r;
}
export function markNoReflect(obj) {
  if (!GPU.webgpu) return;
  obj.traverse(o => { if (o.isMesh && [].concat(o.material).some(m => m?.transmission > 0)) o.layers.set(NO_REFLECT); });
}

// Plain materials (MeshStandardMaterial…) with node properties: three.js r180 caches their shader by
// material type and ignores the nodes, so two of them would share one shader and the first one's
// textures. Give each its own cache key.
export function ownShader(m) { m.customProgramCacheKey = () => 'node-' + m.uuid; return m; }

// Rooms can require a graphics system to join (World → "Players need"): 'both' (default), 'webgl' or 'webgpu'.
export const GRAPHICS_NEEDS = { both: 'WebGL or WebGPU', webgl: 'WebGL only', webgpu: 'WebGPU only' };
export const graphicsNeed = def => (GRAPHICS_NEEDS[def?.env?.graphics] ? def.env.graphics : 'both');
// why this player can't join a room that needs `need` (null = fine). Checked before the world loads.
export async function graphicsProblem(need) {
  if (need === 'both') return null;
  const on = S.get('webgpu') === true, ok = await webgpuSupport();
  if (need === 'webgpu') {
    if (!ok) return { title: 'This game needs WebGPU', text: 'This game only runs with WebGPU, and your browser doesn’t support it (or it’s turned off in the browser). Try an up-to-date Chrome, Edge or Safari.' };
    if (!on) return { title: 'Turn on WebGPU to join', text: 'This game only runs with WebGPU. Turn it on in Settings → Graphics → WebGPU, then join again.' };
  }
  if (need === 'webgl' && on && ok) return { title: 'Turn off WebGPU to join', text: 'This game only runs with WebGL. Turn off Settings → Graphics → WebGPU, then join again.' };
  return null;
}
