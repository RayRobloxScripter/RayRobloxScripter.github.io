// The renderer + post-processing (ambient occlusion, bloom, sun rays, colour grading, anti-aliasing, filmic
// tone mapping). WebGPU when available (see gpu.js), otherwise WebGL with the same effects.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import * as S from '../core/settings-store.js';
import { setAnisotropy } from './textures.js';
import { updateReflections } from './reflections.js';
import { Cinematic } from './cinematic.js';
import { VolumetricPass } from './volumetric.js';
import { GPU, chooseBackend, fallBackToWebGL } from './gpu.js';

const TONE = { aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, reinhard: THREE.ReinhardToneMapping };

export class Renderer {
  // WebGPU if we can, WebGL if not. Must be awaited before the world builds its materials.
  static async create(canvas, q) {
    if (await chooseBackend()) {
      let r = null;
      try {
        r = new GPU.W.WebGPURenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
        await r.init();
        if (/[?&]gpudebug=1\b/.test(location.search)) gpuDebug(r.backend.device);
        if (!r.backend?.isWebGPUBackend) throw new Error('no WebGPU device');
        return new Renderer(canvas, q, r);
      } catch (e) {
        console.warn('[Playerr] WebGPU didn’t start, using WebGL instead', e);
        try { r?.dispose(); } catch {}
        fallBackToWebGL();
        // the canvas may be tied to a WebGPU context now: swap in a fresh one
        const fresh = canvas.cloneNode(false); canvas.replaceWith(fresh); canvas = fresh;
      }
    }
    return new Renderer(canvas, q);
  }
  constructor(canvas, q, gpuRenderer = null) {
    this.canvas = canvas; this.q = q;
    this.webgpu = !!gpuRenderer;
    this.backend = this.webgpu ? 'WebGPU' : 'WebGL';
    this.r = gpuRenderer || new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.r.outputColorSpace = THREE.SRGBColorSpace;
    this.r.shadowMap.enabled = q.shadows;
    this.r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.baseExposure = 0.5;
    this.scale = 1;                     // dynamic resolution factor
    this.applySettings();
    setAnisotropy(Math.min(q.anisotropy, this.webgpu ? (this.r.getMaxAnisotropy?.() || 16) : this.r.capabilities.getMaxAnisotropy()));
    this.frames = []; this.lastAdjust = performance.now();
  }
  applySettings() {
    const s = S.load();
    this.r.toneMapping = TONE[s.toneMap] || THREE.ACESFilmicToneMapping;
    const tm = this.r.toneMapping;
    this.r.toneMappingExposure = this.baseExposure * s.exposure * (this.nightBoost || 1) * (this.fxExposure ?? 1);
    if (this.post && tm !== this.r.toneMapping) this.post.needsUpdate = true;
  }
  setNightBoost(k) { this.nightBoost = k; this.applySettings(); }
  setup(scene, camera) {
    this.scene = scene; this.camera = camera;
    this.build(S.get('shaders') !== false);
    addEventListener('resize', () => this.resize());
  }
  // Build the post-processing chain. effects = volumetric light, sun rays and colour grading.
  build(effects) {
    if (this.webgpu) return this.buildGPU(effects);
    const q = this.q, size = this.size(), scene = this.scene, camera = this.camera;
    this.composer?.dispose?.(); this.volumetric?.dispose?.();
    this.volumetric = null; this.ao = null; this.bloom = null;
    this.effects = effects;
    const volumetric = effects && S.get('volumetric') !== false && q.shadows && q.preset !== 'low';
    // Reading depth back from an MSAA buffer fails on some browsers/GPUs (Safari especially) and turns the
    // screen black, so with volumetric light we anti-alias with SMAA instead of MSAA.
    const aa = volumetric && q.aa === 'msaa' ? 'smaa' : q.aa;
    const rt = new THREE.WebGLRenderTarget(size.w, size.h, { type: THREE.HalfFloatType, samples: aa === 'msaa' ? 4 : 0 });
    if (volumetric) rt.depthTexture = new THREE.DepthTexture(size.w, size.h);     // the light beams need the scene's depth
    this.composer = new EffectComposer(this.r, rt);
    // the composer's second buffer must have its OWN depth texture: if both share one, the light pass reads
    // the depth it is drawing into and the whole picture comes out black
    if (volumetric) this.composer.renderTarget2.depthTexture = new THREE.DepthTexture(size.w, size.h);
    this.composer.addPass(new RenderPass(scene, camera));
    if (volumetric) { this.volumetric = new VolumetricPass({ medium: 14, high: 24, ultra: 32 }[q.preset] || 20); this.composer.addPass(this.volumetric); if (this.sun) this.volumetric.setup(camera, this.sun); }
    if (q.ao) {
      this.ao = new GTAOPass(scene, camera, size.w, size.h);
      this.ao.output = GTAOPass.OUTPUT.Default;
      // smoke, spray and other see-through effects must not cast ambient occlusion (they'd show as dark squares)
      this.ao._overrideVisibility = function () {
        const cache = this._visibilityCache;
        this.scene.traverse(o => { if (o.visible && (o.isPoints || o.isLine || o.isLine2 || o.isSprite || (o.material && o.material.depthWrite === false))) { o.visible = false; cache.push(o); } });
      };
      this.ao.blendIntensity = 0.85;
      this.ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.4, thickness: 1.5, scale: 1, samples: q.preset === 'ultra' ? 16 : 12 });
      this.composer.addPass(this.ao);
    }
    if (q.bloom) { this.bloom = new UnrealBloomPass(new THREE.Vector2(size.w, size.h), 0.32 * (this.bloomK ?? 1), 0.55, 0.92); this.composer.addPass(this.bloom); }
    this.cinematic = new Cinematic(this, q);
    this.cinematic.rays.enabled = this.cinematic.grade.enabled = effects;
    if (effects) this.composer.addPass(this.cinematic.rays);          // sun rays work on the bright HDR image
    this.composer.addPass(new OutputPass());
    if (effects) this.composer.addPass(this.cinematic.grade);         // colour grading on the final colours
    if (aa === 'smaa') this.composer.addPass(new SMAAPass(size.w * this.r.getPixelRatio(), size.h * this.r.getPixelRatio()));
    this.checked = 0; this.blackFrames = 0;
    this.resize();
  }
  // WebGPU: the same chain built from nodes. Volumetric light isn't ported yet; the rest matches WebGL.
  buildGPU(effects) {
    const q = this.q, scene = this.scene, camera = this.camera, T = GPU.T;
    const { pass, vec4, vec3, vec2, float, mix, renderOutput, Fn, Loop, If, clamp, smoothstep, dot, min, pow } = T;
    this.post?.dispose?.();
    this.effects = effects; this.volumetric = null;
    // ambient occlusion reads the depth buffer, which can't be multisampled: anti-alias with SMAA instead
    const aa = q.ao && q.aa === 'msaa' ? 'smaa' : q.aa;
    const scenePass = pass(scene, camera, { samples: aa === 'msaa' ? 4 : 0 });
    let col = scenePass.getTextureNode('output');
    const imports = [];
    // ambient occlusion
    if (q.ao) imports.push(import('three/addons/tsl/display/GTAONode.js').then(({ ao }) => {
      // normals are rebuilt from depth: a second (normal) colour target breaks materials that are also drawn
      // inside reflections in three.js r180
      const a = ao(scenePass.getTextureNode('depth'), null, camera);
      a.resolutionScale = 1;                     // half resolution leaves see-through bands on distant hills
      a.radius.value = 0.6; a.distanceExponent.value = 1.4; a.thickness.value = 1.5; a.scale.value = 1; a.samples.value = q.preset === 'ultra' ? 16 : 12;
      this.ao = a;
      return c => vec4(c.rgb.mul(mix(float(1), a.getTextureNode().r, 0.85)), c.a);
    }));
    if (q.bloom) imports.push(import('three/addons/tsl/display/BloomNode.js').then(({ bloom }) => c => { const b = bloom(c, 0.32 * (this.bloomK ?? 1), 0.55, 0.92); this.bloom = b; return c.add(b); }));
    if (aa === 'smaa') imports.push(import('three/addons/tsl/display/SMAANode.js').then(({ smaa }) => ({ last: c => smaa(c) })));
    this.cinematic = new Cinematic(this, q, true);
    const cu = this.cinematic.rays.uniforms, gu = this.cinematic.grade.uniforms;
    const sceneTex = scenePass.getTextureNode('output');
    // sun rays: march towards the sun on screen collecting bright sky (as cinematic.js does on WebGL)
    const rays = Fn(([c]) => {
      const res = vec3(c.rgb).toVar();
      If(cu.uStrength.greaterThan(0.001), () => {
        const uvv = T.screenUV, N = 48;
        const delta = uvv.sub(cu.uSun).mul(0.92 / N), p = vec2(uvv).toVar(), decay = float(1).toVar(), acc = vec3(0).toVar();
        Loop(N, () => {
          p.subAssign(delta);
          const sm = sceneTex.sample(clamp(p, 0, 1)).rgb;
          acc.addAssign(sm.mul(smoothstep(5, 18, dot(sm, vec3(0.2126, 0.7152, 0.0722)))).mul(decay));
          decay.mulAssign(0.955);
        });
        const d = uvv.sub(cu.uSun).mul(vec2(cu.uAspect, 1));
        const falloff = float(1).div(dot(d, d).mul(14).add(1));
        res.addAssign(min(acc.div(N), vec3(4)).mul(cu.uStrength).mul(cu.uColor).mul(falloff).mul(0.55));
      });
      return vec4(res, c.a);
    });
    // colour grading after tone mapping (lift / gamma / gain, saturation, contrast)
    const grade = Fn(([src]) => {
      const c = src.rgb.sub(0.5).mul(gu.uContrast).add(0.5).toVar();
      c.assign(clamp(c.mul(gu.uGain).add(gu.uLift.mul(vec3(1).sub(c))), 0, 1));
      c.assign(pow(c, vec3(1).div(gu.uGamma)));
      const l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c.assign(mix(vec3(l), c, gu.uSat));
      return vec4(mix(src.rgb, c, gu.uMix), src.a);
    });
    const post = this.post = new GPU.W.PostProcessing(this.r);
    post.outputColorTransform = false;
    post.outputNode = renderOutput(col);          // shown until the effect modules arrive (a frame or two)
    Promise.all(imports).then(steps => {
      if (this.post !== post) return;
      let last = null;
      for (const s of steps) { if (typeof s === 'function') col = s(col); else last = s.last; }
      if (effects) col = rays(col);
      let out = renderOutput(col);
      if (effects) out = grade(out);
      if (last) out = last(out);
      post.outputNode = out; post.needsUpdate = true;
    }).catch(e => console.warn('[Playerr] WebGPU effects failed to load', e));
    this.checked = 0; this.blackFrames = 0;
    this.resize();
  }
  setSun(sun) { this.sun = sun; this.volumetric?.setup(this.camera, sun); }
  // Safety net: if the picture comes out black while it should be daylight, turn the effects off.
  // isDay() comes from the world. Checks a few pixels during the first couple of seconds only.
  check(isDay) {
    if (this.webgpu || !this.effects || this.checked > 90) return;
    this.checked++;
    if (this.checked < 20 || this.checked % 10) return;
    const gl = this.r.getContext(), px = new Uint8Array(4), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    let sum = 0;
    for (const [x, y] of [[0.5, 0.5], [0.25, 0.75], [0.75, 0.75], [0.5, 0.9], [0.5, 0.2]]) { gl.readPixels(Math.floor(w * x), Math.floor(h * y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); sum += px[0] + px[1] + px[2]; }
    if (sum < 6 && isDay()) this.blackFrames++;
    if (this.blackFrames >= 3) {
      console.warn('[Playerr] the shader effects produced a black screen on this device; turning them off');
      S.set('shaders', false);          // shows as off in Settings, so it can be turned back on there
      this.build(false);
      this.onFallback?.();
    }
  }
  size() { return { w: this.canvas.clientWidth || innerWidth, h: this.canvas.clientHeight || innerHeight }; }
  resize() {
    const { w, h } = this.size();
    this.r.setPixelRatio(this.q.pixelRatio * this.scale);
    this.r.setSize(w, h, false);
    if (this.composer && !this.webgpu) { this.composer.setPixelRatio(this.q.pixelRatio * this.scale); this.composer.setSize(w, h); }
    if (this.camera) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  }
  render(dt) {
    if (this.webgpu) { this.post ? this.post.render() : this.r.render(this.scene, this.camera); }
    else {
      updateReflections(this.r, this.scene, this.camera);
      this.composer ? this.composer.render(dt) : this.r.render(this.scene, this.camera);
    }
    if (this.isDay) this.check(this.isDay);
    if (this.q.dynamicRes) this.adapt(dt);
  }
  // Dynamic resolution: drop to as low as 60% when the frame rate falls under ~45, recover when it's smooth.
  adapt(dt) {
    this.frames.push(dt); if (this.frames.length > 90) this.frames.shift();
    const now = performance.now();
    if (now - this.lastAdjust < 2000 || this.frames.length < 60) return;
    const avg = this.frames.reduce((a, b) => a + b, 0) / this.frames.length, fps = 1 / avg;
    let next = this.scale;
    if (fps < 45) next = Math.max(0.6, this.scale - 0.1); else if (fps > 58 && this.scale < 1) next = Math.min(1, this.scale + 0.05);
    if (next !== this.scale) { this.scale = next; this.resize(); this.frames.length = 0; }
    this.lastAdjust = now;
  }
}

// ?gpudebug=1: log WebGPU shader and pipeline errors with the failing line (window.__gpuErrors)
function gpuDebug(dev) {
  const out = window.__gpuErrors = [];
  const cs = dev.createShaderModule.bind(dev);
  dev.createShaderModule = d => { const m = cs(d); m.getCompilationInfo().then(i => { for (const x of i.messages) if (x.type === 'error') out.push(`${d.label || 'shader'}: ${x.message} @${x.lineNum}: ${d.code.split('\n')[x.lineNum - 1]?.trim()}`); }); return m; };
  const cp = dev.createRenderPipelineAsync.bind(dev);
  dev.createRenderPipelineAsync = d => cp(d).catch(e => { out.push('pipeline ' + d.label + ': ' + e.message); throw e; });
  const cps = dev.createRenderPipeline.bind(dev);
  dev.createRenderPipeline = d => { dev.pushErrorScope('validation'); const p = cps(d); dev.popErrorScope().then(e => e && out.push('pipeline ' + d.label + ': ' + e.message)); return p; };
}
