// Real ripples on the water surface. Each splash, wake or raindrop starts a circular wave that travels
// outwards and dies away. The waves bend the water's normals, so they distort the reflections and the
// refraction and catch the sunlight — the water itself moves, rather than shapes being drawn on top.
import * as THREE from 'three';
import { GPU, sharedUniform, ownShader } from './gpu.js';

const N = 20, RAIN = 16;
export const RIPPLES = {
  uRip: { value: Array.from({ length: N }, () => new THREE.Vector4(0, 0, -999, 0)) },     // x, z, start time, strength
  uRain: { value: Array.from({ length: RAIN }, () => new THREE.Vector3(0, 0, -999)) },    // x, z, start time
  uRipTime: sharedUniform(0),
};
let next = 0, rainNext = 0;
export function addRipple(x, z, strength = 1) {
  // reuse the weakest/oldest slot
  let best = next, bestScore = Infinity;
  for (let i = 0; i < N; i++) {
    const r = RIPPLES.uRip.value[i], age = RIPPLES.uRipTime.value - r.z;
    const score = age > 5 ? -1 : r.w * Math.exp(-age * 0.9);
    if (score < bestScore) { bestScore = score; best = i; }
  }
  RIPPLES.uRip.value[best].set(x, z, RIPPLES.uRipTime.value, strength);
  next = (best + 1) % N;
}
export function addRaindrop(x, z) { RIPPLES.uRain.value[rainNext].set(x, z, RIPPLES.uRipTime.value); rainNext = (rainNext + 1) % RAIN; }
export const tickRipples = t => { RIPPLES.uRipTime.value = t; };

// GLSL: slope of the water surface at world position p (a gradient; turn it into a normal tilt)
export const RIPPLE_GLSL = `
uniform vec4 uRip[${N}]; uniform vec3 uRain[${RAIN}]; uniform float uRipTime;
vec2 rippleSlope(vec2 p) {
  vec2 g = vec2(0.0);
  for (int i = 0; i < ${N}; i++) {
    vec4 r = uRip[i]; float t = uRipTime - r.z;
    if (t < 0.0 || t > 5.0) continue;
    vec2 dv = p - r.xy; float d = length(dv) + 1e-4;
    float front = t * 2.6;                                   // how far the wave has travelled
    float width = 0.35 + t * 0.9;                            // the wave train spreads as it travels
    float env = r.w * exp(-t * 0.9) * exp(-(d - front) * (d - front) / width) / (1.0 + d * 0.35);
    float k = 6.0 / (1.0 + t * 0.35);                        // wavelength stretches over time
    g += dv / d * sin((d - front) * k) * k * env;
  }
  for (int i = 0; i < ${RAIN}; i++) {
    vec3 r = uRain[i]; float t = uRipTime - r.z;
    if (t < 0.0 || t > 1.2) continue;
    vec2 dv = p - r.xy; float d = length(dv) + 1e-4; float front = t * 0.9;
    float env = 0.12 * exp(-t * 3.0) * exp(-(d - front) * (d - front) / 0.012);
    g += dv / d * sin((d - front) * 40.0) * 40.0 * env;
  }
  return g;
}`;

// The big reflective ocean / lake (three.js Water): tilt its surface normal by the ripples.
export function rippleWater(material, strength = 0.5) {
  Object.assign(material.uniforms, RIPPLES);
  material.fragmentShader = material.fragmentShader
    .replace('void main() {', RIPPLE_GLSL + '\nvoid main() {')
    .replace('vec3 surfaceNormal = normalize( noise.xzy * vec3( 1.5, 1.0, 1.5 ) );',
      `vec3 surfaceNormal = normalize( noise.xzy * vec3( 1.5, 1.0, 1.5 ) );
       vec2 rs = rippleSlope( worldPosition.xz );
       surfaceNormal = normalize( surfaceNormal + vec3( -rs.x, 0.0, -rs.y ) * ${strength.toFixed(3)} );`);
  material.needsUpdate = true;
}

// Any standard / physical material (low-quality ocean, pools, fountains): same ripples, bending its
// normal so reflections and the glass-like refraction ripple too.
export function rippleStandard(material, strength = 0.35) {
  if (GPU.webgpu) {
    const { normalize, vec4, cameraViewMatrix, materialNormal, positionWorld } = GPU.T;
    const rs = rippleSlopeNode()(positionWorld.xz);
    material.normalNode = normalize(materialNormal.add(cameraViewMatrix.mul(vec4(rs.x.negate(), 0, rs.y.negate(), 0)).xyz.mul(strength)));
    return ownShader(material);
  }
  const prev = material.onBeforeCompile, prevKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|ripple';
  material.onBeforeCompile = (sh, r) => {
    prev && prev.call(material, sh, r);
    Object.assign(sh.uniforms, RIPPLES);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRipW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRipW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRipW;' + RIPPLE_GLSL)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec2 rs = rippleSlope(vRipW.xz); normal = normalize(normal + (viewMatrix * vec4(-rs.x, 0.0, -rs.y, 0.0)).xyz * ${strength.toFixed(3)}); }`);
  };
  material.needsUpdate = true;
  return material;
}

// WebGPU: rippleSlope() as a node function (same maths as RIPPLE_GLSL)
let slopeFn = null;
export function rippleSlopeNode() {
  if (slopeFn) return slopeFn;
  const { Fn, vec2, float, uniformArray, Loop, If, Continue, length, exp, sin } = GPU.T;
  const rip = uniformArray(RIPPLES.uRip.value, 'vec4'), rain = uniformArray(RIPPLES.uRain.value, 'vec3'), now = RIPPLES.uRipTime.node();
  slopeFn = Fn(([p]) => {
    const g = vec2(0).toVar();
    Loop(N, ({ i }) => {
      const r = rip.element(i), t = now.sub(r.z);
      If(t.lessThan(0).or(t.greaterThan(5)), () => { Continue(); });
      const dv = p.sub(r.xy), d = length(dv).add(1e-4);
      const front = t.mul(2.6), width = t.mul(0.9).add(0.35), dd = d.sub(front);
      const env = r.w.mul(exp(t.mul(-0.9))).mul(exp(dd.mul(dd).negate().div(width))).div(d.mul(0.35).add(1));
      const k = float(6).div(t.mul(0.35).add(1));
      g.addAssign(dv.div(d).mul(sin(dd.mul(k))).mul(k).mul(env));
    });
    Loop(RAIN, ({ i }) => {
      const r = rain.element(i), t = now.sub(r.z);
      If(t.lessThan(0).or(t.greaterThan(1.2)), () => { Continue(); });
      const dv = p.sub(r.xy), d = length(dv).add(1e-4), dd = d.sub(t.mul(0.9));
      const env = exp(t.mul(-3)).mul(0.12).mul(exp(dd.mul(dd).negate().div(0.012)));
      g.addAssign(dv.div(d).mul(sin(dd.mul(40))).mul(40).mul(env));
    });
    return g;
  });
  return slopeFn;
}
