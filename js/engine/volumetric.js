// Volumetric light ("god rays" you can see in the air, like shader packs): for every pixel we walk from
// the camera into the scene and, at each step, ask the sun's shadow map whether that point of air is in
// sunlight or in shadow. Sunlit air glows (most strongly when you look towards the sun), so beams appear
// between leaves, through windows and past buildings, with a warm haze in the distance.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import * as S from '../core/settings-store.js';

export class VolumetricPass extends Pass {
  constructor(steps = 24) {
    super();
    this.needsSwap = true;
    this.material = new THREE.ShaderMaterial({
      defines: { STEPS: steps },
      uniforms: {
        tDiffuse: { value: null }, tDepth: { value: null }, tShadow: { value: null },
        uShadowMatrix: { value: new THREE.Matrix4() }, uInvProj: { value: new THREE.Matrix4() }, uCamWorld: { value: new THREE.Matrix4() },
        uCamPos: { value: new THREE.Vector3() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() },
        uDensity: { value: 0.02 }, uMaxDist: { value: 90 }, uFrame: { value: 0 }, uHaze: { value: new THREE.Color() }, uHasShadow: { value: 0 },
      },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        #include <packing>
        uniform sampler2D tDiffuse, tDepth, tShadow;
        uniform mat4 uShadowMatrix, uInvProj, uCamWorld;
        uniform vec3 uCamPos, uSunDir, uSunColor, uHaze;
        uniform float uDensity, uMaxDist, uFrame, uHasShadow;
        varying vec2 vUv;
        float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }   // dither
        float sunlit(vec3 p) {
          if (uHasShadow < 0.5) return 1.0;
          vec4 sc = uShadowMatrix * vec4(p, 1.0); sc.xyz /= sc.w;
          if (sc.x < 0.0 || sc.x > 1.0 || sc.y < 0.0 || sc.y > 1.0 || sc.z > 1.0) return 0.75;   // outside the shadow area
          return step(sc.z - 0.0015, unpackRGBAToDepth(texture2D(tShadow, sc.xy)));
        }
        void main() {
          vec4 base = texture2D(tDiffuse, vUv);
          float depth = texture2D(tDepth, vUv).x;
          vec4 v = uInvProj * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0); v /= v.w;
          vec3 world = (uCamWorld * vec4(v.xyz, 1.0)).xyz;
          vec3 ray = world - uCamPos; float len = length(ray); vec3 dir = ray / len;
          float sky = step(0.9999, depth);
          float dist = min(sky > 0.5 ? uMaxDist : len, uMaxDist);
          float stepLen = dist / float(STEPS);
          float t = stepLen * ign(gl_FragCoord.xy + uFrame * 5.588);
          float light = 0.0;
          for (int i = 0; i < STEPS; i++) { light += sunlit(uCamPos + dir * t); t += stepLen; }
          light *= stepLen;
          // Henyey–Greenstein: air scatters light mostly forwards, so beams are brightest towards the sun
          float g = 0.62, c = dot(dir, uSunDir);
          float phase = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5) * 0.08 + 0.02;
          vec3 scatter = uSunColor * light * uDensity * phase;
          // warm aerial haze over distance (fades out where the scene is already sky)
          float haze = (1.0 - exp(-len * 0.0025)) * (1.0 - sky) * 0.16;
          vec3 add = scatter + uHaze * haze;
          if (any(isnan(add)) || any(isinf(add))) add = vec3(0.0);           // never let a bad sample blank the screen
          gl_FragColor = vec4(base.rgb + add, base.a);
        }`,
    });
    this.quad = new FullScreenQuad(this.material);
    this.frame = 0;
  }
  setup(camera, sun) { this.camera = camera; this.sun = sun; }
  render(renderer, writeBuffer, readBuffer) {
    const u = this.material.uniforms, cam = this.camera, sun = this.sun;
    u.tDiffuse.value = readBuffer.texture;
    u.tDepth.value = readBuffer.depthTexture;
    const map = sun.castShadow && sun.shadow.map ? sun.shadow.map.texture : null;
    u.tShadow.value = map; u.uHasShadow.value = map ? 1 : 0;
    u.uShadowMatrix.value.copy(sun.shadow.matrix);
    u.uInvProj.value.copy(cam.projectionMatrixInverse); u.uCamWorld.value.copy(cam.matrixWorld);
    u.uCamPos.value.setFromMatrixPosition(cam.matrixWorld);
    u.uFrame.value = (this.frame = (this.frame + 1) % 64);
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
  // per frame from the world: sun direction / colour, haze colour, how strong
  update(env) {
    const u = this.material.uniforms, on = S.get('volumetric') !== false;
    this.enabled = on && env.elev > -3 && !!this.camera;
    if (!this.enabled) return;
    const day = THREE.MathUtils.smoothstep(env.elev, -3, 6);
    u.uSunDir.value.copy(env.lightDir);
    u.uSunColor.value.copy(env.sun.color).multiplyScalar(env.sun.intensity * 1.6 * day);
    u.uHaze.value.copy(env.fogColor).lerp(env.sun.color, 0.35).multiplyScalar(0.55 * day + 0.05);
    u.uDensity.value = 0.0028 * Math.min(2, env.opts.fog ?? 1) * (1 + (1 - THREE.MathUtils.smoothstep(env.elev, 2, 25)) * 1.6);   // thicker at golden hour
  }
  dispose() { this.material.dispose(); this.quad.dispose(); }
}
