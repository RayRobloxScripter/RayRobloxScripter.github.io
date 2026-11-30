// Real-time planar reflections for floors: wet streets, polished marble, mirrors.
// Unlike a plain mirror, the reflection is blended into the floor's own material with a Fresnel term and
// blurred by its roughness, so rough asphalt gives a soft sheen and polished stone a crisp image.
import * as THREE from 'three';
import { GPU, copyNodes, makeReflector, ownShader } from './gpu.js';

let REFLECTING = false;
export const reflecting = () => REFLECTING;
const OFFS = [[0, 0], [1, 0.3], [-0.6, 0.9], [-0.9, -0.5], [0.4, -1]].map(([x, y]) => new THREE.Vector2(x, y));

export const FLOORS = new Set();
const frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), box = new THREE.Box3();
// Called once per frame before the main render (never in the middle of another render pass).
export function updateReflections(renderer, scene, camera) {
  if (!FLOORS.size) return;
  camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  for (const f of FLOORS) {
    let o = f, shown = true;
    while (o) { if (!o.visible) { shown = false; break; } if (o === scene) break; o = o.parent; }
    if (!shown || o !== scene) continue;
    f.geometry.boundingBox || f.geometry.computeBoundingBox();
    box.copy(f.geometry.boundingBox).applyMatrix4(f.matrixWorld);
    if (frustum.intersectsBox(box)) f.update(renderer, scene, camera);
  }
}

export class ReflectiveFloor extends THREE.Mesh {
  // geometry: a flat geometry facing +Z (e.g. PlaneGeometry), material: any MeshStandardMaterial
  constructor(geometry, material, { resolution = 0.5, strength = 1, base = 0.12, clipBias = 0.003 } = {}) {
    const mat = material.clone();
    mat.envMapIntensity = (material.envMapIntensity ?? 1) * 0.35;
    super(geometry, mat);
    this.isReflectiveFloor = true;
    this.resolution = resolution; this.clipBias = clipBias;
    if (GPU.webgpu) { this.gpuReflector(material, mat, { resolution, strength, base }); return; }
    this.rt = new THREE.WebGLRenderTarget(256, 256, { type: THREE.HalfFloatType, samples: 0 });
    this.virtualCamera = new THREE.PerspectiveCamera();
    this.textureMatrix = new THREE.Matrix4();
    const u = { uReflTex: { value: this.rt.texture }, uReflMatrix: { value: this.textureMatrix }, uReflStrength: { value: strength }, uReflBase: { value: base }, uReflOff: { value: OFFS } };
    const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey?.bind(mat);
    mat.customProgramCacheKey = () => (prevKey ? prevKey() : '') + '|refl';
    mat.onBeforeCompile = (sh, r) => {
      prev && prev.call(mat, sh, r);
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uReflMatrix; varying vec4 vReflUv;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvReflUv = uReflMatrix * vec4(position, 1.0);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uReflTex; uniform float uReflStrength, uReflBase; uniform vec2 uReflOff[5]; varying vec4 vReflUv;')
        .replace('#include <opaque_fragment>', `
        { vec2 ruv = vReflUv.xy / vReflUv.w;
          vec3 nv = normalize(normal);
          ruv += nv.xy * 0.035 * (0.3 + roughnessFactor);
          float rr = clamp(roughnessFactor, 0.0, 1.0);
          vec3 refl = vec3(0.0);
          for (int i = 0; i < 5; i++) refl += texture2D(uReflTex, ruv + uReflOff[i] * rr * 0.018).rgb;
          refl *= 0.2;
          float ndv = clamp(dot(nv, normalize(vViewPosition)), 0.0, 1.0);
          float fres = uReflBase + (1.0 - uReflBase) * pow(1.0 - ndv, 5.0);
          float k = clamp(uReflStrength * fres * (1.0 - rr * 0.8), 0.0, 1.0);
          outgoingLight = mix(outgoingLight, refl * mix(vec3(1.0), diffuseColor.rgb, metalnessFactor), k);
        }
        #include <opaque_fragment>`);
    };
    this.receiveShadow = true;
    FLOORS.add(this);
  }
  // WebGPU: a reflector node renders the mirrored view; it's blended into the lit floor with the same
  // Fresnel and roughness rules as the WebGL shader below.
  gpuReflector(src, mat, { resolution, strength, base }) {
    copyNodes(src, mat);
    const { reflector, vec4, vec3, mix, clamp, dot, normalize, pow, float, output, roughness, metalness, diffuseColor, normalView, positionView, uniform } = GPU.T;
    const refl = makeReflector({ resolutionScale: resolution, bounces: false });
    const rr = clamp(roughness, 0, 1);
    const uv0 = refl.uvNode.add(normalView.xy.mul(0.035).mul(rr.add(0.3)));
    // blur by roughness: the same 5 taps as the WebGL shader
    let sum = null;
    for (const o of OFFS) { const s = refl.sample(uv0.add(GPU.T.vec2(o.x, o.y).mul(rr).mul(0.018))).rgb; sum = sum ? sum.add(s) : s; }
    const reflCol = sum.mul(0.2);
    this.add(refl.target);
    const ndv = clamp(dot(normalView, normalize(positionView.negate())), 0, 1);
    const b = uniform(base), fres = b.add(float(1).sub(b).mul(pow(float(1).sub(ndv), 5)));
    const k = clamp(fres.mul(strength * 0.75).mul(float(1).sub(rr.mul(0.8))), 0, 1);     // a touch weaker: no SSR-style fade here
    mat.outputNode = vec4(mix(output.rgb, reflCol.mul(mix(vec3(1), diffuseColor.rgb, metalness)), k), output.a);
    ownShader(mat);
    this.receiveShadow = true;
    this.gpuRefl = refl;
  }
  update(renderer, scene, camera) {
    if (REFLECTING || this.gpuRefl) return;
    const rp = new THREE.Vector3().setFromMatrixPosition(this.matrixWorld), cp = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    const rot = new THREE.Matrix4().extractRotation(this.matrixWorld), n = new THREE.Vector3(0, 0, 1).applyMatrix4(rot);
    const view = new THREE.Vector3().subVectors(rp, cp);
    if (view.dot(n) > 0) return;
    view.reflect(n).negate().add(rp);
    rot.extractRotation(camera.matrixWorld);
    const look = new THREE.Vector3(0, 0, -1).applyMatrix4(rot).add(cp);
    const target = new THREE.Vector3().subVectors(rp, look).reflect(n).negate().add(rp);
    const vc = this.virtualCamera;
    vc.position.copy(view); vc.up.set(0, 1, 0).applyMatrix4(rot).reflect(n); vc.lookAt(target);
    vc.far = camera.far; vc.near = camera.near; vc.updateMatrixWorld(); vc.projectionMatrix.copy(camera.projectionMatrix);
    vc.layers.set(0);
    this.textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(vc.projectionMatrix).multiply(vc.matrixWorldInverse).multiply(this.matrixWorld);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, rp).applyMatrix4(vc.matrixWorldInverse);
    const clip = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant), P = vc.projectionMatrix.elements;
    const q4 = new THREE.Vector4((Math.sign(clip.x) + P[8]) / P[0], (Math.sign(clip.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]);
    clip.multiplyScalar(2 / clip.dot(q4));
    P[2] = clip.x; P[6] = clip.y; P[10] = clip.z + 1 - this.clipBias; P[14] = clip.w;
    // size the target to the screen
    const size = renderer.getDrawingBufferSize(new THREE.Vector2()).multiplyScalar(this.resolution);
    if (this.rt.width !== Math.round(size.x) || this.rt.height !== Math.round(size.y)) this.rt.setSize(Math.round(size.x), Math.round(size.y));
    this.visible = false; REFLECTING = true;
    const prevRT = renderer.getRenderTarget(), prevShadow = renderer.shadowMap.autoUpdate, prevXR = renderer.xr.enabled;
    renderer.xr.enabled = false; renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.rt); renderer.state.buffers.depth.setMask(true);
    if (renderer.autoClear === false) renderer.clear();
    renderer.render(scene, vc);
    renderer.xr.enabled = prevXR; renderer.shadowMap.autoUpdate = prevShadow; renderer.setRenderTarget(prevRT);
    if (camera.viewport !== undefined) renderer.state.viewport(camera.viewport);
    REFLECTING = false; this.visible = true;
  }
  dispose() { FLOORS.delete(this); this.rt?.dispose(); this.gpuRefl?.dispose?.(); this.material.dispose(); }
}
