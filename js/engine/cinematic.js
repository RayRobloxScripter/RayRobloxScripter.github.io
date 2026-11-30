// Cinematic post-processing: sun rays (light scattering from the sun through gaps in trees, windows and
// clouds) and colour grading that changes with the time of day — warm golden hour, cool blue night.
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import * as S from '../core/settings-store.js';
import { GPU } from './gpu.js';

// Sun rays: march from each pixel towards the sun on screen, collecting bright sky that is visible
// along the way. Anything dark in front of the sun (trees, buildings, clouds' shadowed undersides)
// blocks it, which is what carves the beams.
const RaysShader = {
  uniforms: { tDiffuse: { value: null }, uSun: { value: new THREE.Vector2(0.5, 0.5) }, uStrength: { value: 0 }, uColor: { value: new THREE.Color(1, 0.9, 0.75) }, uAspect: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec2 uSun; uniform float uStrength, uAspect; uniform vec3 uColor; varying vec2 vUv;
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      if (uStrength <= 0.001) { gl_FragColor = base; return; }
      const int N = 48;
      vec2 delta = (vUv - uSun) * (0.92 / float(N));
      vec2 p = vUv; float decay = 1.0; vec3 acc = vec3(0.0);
      for (int i = 0; i < N; i++) {
        p -= delta;
        vec3 s = texture2D(tDiffuse, clamp(p, 0.0, 1.0)).rgb;
        float lum = dot(s, vec3(0.2126, 0.7152, 0.0722));
        acc += s * smoothstep(5.0, 18.0, lum) * decay;
        decay *= 0.955;
      }
      vec2 d = (vUv - uSun) * vec2(uAspect, 1.0);
      float falloff = 1.0 / (1.0 + dot(d, d) * 14.0);           // strongest near the sun
      gl_FragColor = vec4(base.rgb + min(acc / float(N), vec3(4.0)) * uStrength * uColor * falloff * 0.55, base.a);
    }`,
};

// Colour grading (after tone mapping, in display colour): lift / gamma / gain per channel, saturation,
// contrast and a gentle highlight warmth.
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, uLift: { value: new THREE.Vector3() }, uGamma: { value: new THREE.Vector3(1, 1, 1) }, uGain: { value: new THREE.Vector3(1, 1, 1) }, uSat: { value: 1 }, uContrast: { value: 1 }, uMix: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec3 uLift, uGamma, uGain; uniform float uSat, uContrast, uMix; varying vec2 vUv;
    void main() {
      vec4 src = texture2D(tDiffuse, vUv);
      vec3 c = src.rgb;
      c = (c - 0.5) * uContrast + 0.5;
      c = clamp(c * uGain + uLift * (1.0 - c), 0.0, 1.0);
      c = pow(c, 1.0 / uGamma);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, uSat);
      gl_FragColor = vec4(mix(src.rgb, c, uMix), src.a);
    }`,
};

// looks per time of day: [lift, gamma, gain, saturation, contrast]
const LOOKS = {
  day: [[0.0, 0.005, 0.02], [1.02, 1.0, 0.98], [1.05, 1.01, 0.95], 1.16, 1.1],
  golden: [[0.04, 0.01, -0.02], [1.06, 0.99, 0.9], [1.14, 1.0, 0.82], 1.2, 1.12],
  night: [[-0.01, 0.015, 0.05], [0.95, 1.0, 1.08], [0.92, 1.0, 1.1], 0.9, 1.1],
};
const v3 = a => new THREE.Vector3(...a);

export class Cinematic {
  constructor(renderer, q, nodes = false) {
    this.r = renderer; this.q = q;
    if (nodes) {
      // WebGPU: the renderer builds the shaders from nodes; these are their uniforms. "enabled" is applied
      // through the strength / mix uniforms, so turning an effect on or off never rebuilds anything.
      const U = v => GPU.T.uniform(v);
      const un = sh => Object.fromEntries(Object.entries(sh.uniforms).filter(([k]) => k !== 'tDiffuse').map(([k, v]) => [k, U(v.value?.clone ? v.value.clone() : v.value)]));
      const fx = sh => ({ uniforms: un(sh), _on: true, get enabled() { return this._on; }, set enabled(v) { this._on = v; if (this.uniforms.uMix) this.uniforms.uMix.value = v ? 1 : 0; } });
      this.rays = fx(RaysShader); this.grade = fx(GradeShader);
    } else {
      this.rays = new ShaderPass(RaysShader);
      this.grade = new ShaderPass(GradeShader);
    }
    this.sunScreen = new THREE.Vector3();
  }
  // env: Environment (sun direction, time), camera: the game camera
  update(camera, env) {
    const s = S.load();
    // --- sun rays: only when the sun is up and roughly in front of the camera
    const u = this.rays.uniforms;
    const raysOn = s.sunRays && this.q.preset !== 'low' && env.elev > -2;
    let strength = 0;
    if (raysOn) {
      const sunPos = camera.position.clone().addScaledVector(env.sunDir, 3000);
      this.sunScreen.copy(sunPos).project(camera);
      const fwd = camera.getWorldDirection(new THREE.Vector3()), facing = fwd.dot(env.sunDir);
      const onScreen = Math.max(Math.abs(this.sunScreen.x), Math.abs(this.sunScreen.y));
      strength = THREE.MathUtils.smoothstep(facing, 0.05, 0.45) * (1 - THREE.MathUtils.smoothstep(onScreen, 1.1, 1.9)) * THREE.MathUtils.smoothstep(env.elev, -2, 6);
      u.uSun.value.set(this.sunScreen.x * 0.5 + 0.5, this.sunScreen.y * 0.5 + 0.5);
      u.uColor.value.copy(env.sun.color);
      u.uAspect.value = camera.aspect;
    }
    u.uStrength.value += ((strength * 0.9) - u.uStrength.value) * 0.15;
    this.rays.enabled = this.r.effects !== false && u.uStrength.value > 0.003;
    if (this.r.webgpu && this.r.effects === false) u.uStrength.value = 0;
    // --- grading: blend day / golden hour / night by the sun's height
    this.grade.enabled = !!s.grading && this.r.effects !== false;
    if (!this.grade.enabled) return;
    const golden = 1 - THREE.MathUtils.smoothstep(env.elev, 3, 24), night = env.night;
    const pick = i => {
      const mix = (a, b, t) => (Array.isArray(a) ? a.map((x, k) => x + (b[k] - x) * t) : a + (b - a) * t);
      return mix(mix(LOOKS.day[i], LOOKS.golden[i], golden * (1 - night)), LOOKS.night[i], night);
    };
    const g = this.grade.uniforms;
    g.uLift.value.copy(v3(pick(0))); g.uGamma.value.copy(v3(pick(1))); g.uGain.value.copy(v3(pick(2)));
    g.uSat.value = pick(3); g.uContrast.value = pick(4);
  }
}
