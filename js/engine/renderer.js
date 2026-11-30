// WebGL renderer + post-processing (ambient occlusion, bloom, anti-aliasing, filmic tone mapping).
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

const TONE = { aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, reinhard: THREE.ReinhardToneMapping };

export class Renderer {
  constructor(canvas, q) {
    this.canvas = canvas; this.q = q;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.r.outputColorSpace = THREE.SRGBColorSpace;
    this.r.shadowMap.enabled = q.shadows;
    this.r.shadowMap.type = THREE.PCFSoftShadowMap;
    this.baseExposure = 0.5;
    this.scale = 1;                     // dynamic resolution factor
    this.applySettings();
    setAnisotropy(Math.min(q.anisotropy, this.r.capabilities.getMaxAnisotropy()));
    this.frames = []; this.lastAdjust = performance.now();
  }
  applySettings() {
    const s = S.load();
    this.r.toneMapping = TONE[s.toneMap] || THREE.ACESFilmicToneMapping;
    this.r.toneMappingExposure = this.baseExposure * s.exposure * (this.nightBoost || 1);
  }
  setNightBoost(k) { this.nightBoost = k; this.applySettings(); }
  setup(scene, camera) {
    this.scene = scene; this.camera = camera;
    this.build(S.get('shaders') !== false);
    addEventListener('resize', () => this.resize());
  }
  // Build the post-processing chain. effects = volumetric light, sun rays and colour grading.
  build(effects) {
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
      this.ao.overrideVisibility = function () {
        const cache = this._visibilityCache;
        this.scene.traverse(o => { cache.set(o, o.visible); if (o.isPoints || o.isLine || o.isSprite || (o.material && o.material.depthWrite === false)) o.visible = false; });
      };
      this.ao.blendIntensity = 0.85;
      this.ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.4, thickness: 1.5, scale: 1, samples: q.preset === 'ultra' ? 16 : 12 });
      this.composer.addPass(this.ao);
    }
    if (q.bloom) { this.bloom = new UnrealBloomPass(new THREE.Vector2(size.w, size.h), 0.32, 0.55, 0.92); this.composer.addPass(this.bloom); }
    this.cinematic = new Cinematic(this, q);
    this.cinematic.rays.enabled = this.cinematic.grade.enabled = effects;
    if (effects) this.composer.addPass(this.cinematic.rays);          // sun rays work on the bright HDR image
    this.composer.addPass(new OutputPass());
    if (effects) this.composer.addPass(this.cinematic.grade);         // colour grading on the final colours
    if (aa === 'smaa') this.composer.addPass(new SMAAPass(size.w * this.r.getPixelRatio(), size.h * this.r.getPixelRatio()));
    this.checked = 0; this.blackFrames = 0;
    this.resize();
  }
  setSun(sun) { this.sun = sun; this.volumetric?.setup(this.camera, sun); }
  // Safety net: if the picture comes out black while it should be daylight, turn the effects off.
  // isDay() comes from the world. Checks a few pixels during the first couple of seconds only.
  check(isDay) {
    if (!this.effects || this.checked > 90) return;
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
    if (this.composer) { this.composer.setPixelRatio(this.q.pixelRatio * this.scale); this.composer.setSize(w, h); }
    if (this.camera) { this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  }
  render(dt) {
    updateReflections(this.r, this.scene, this.camera);
    this.composer ? this.composer.render(dt) : this.r.render(this.scene, this.camera);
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
