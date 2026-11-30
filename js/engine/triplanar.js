// Triplanar texturing: textures are projected from the three world axes and blended by the surface
// normal, so a part of any size or shape gets correctly-scaled, seam-free brick, wood, rock… with no UVs.
import * as THREE from 'three';
import { GPU, ownShader } from './gpu.js';

export function triplanar(material, { map, normalMap, roughnessMap, emissiveMap, scale = 0.25, normalScale = 1, roughMul = 1, macro = true }) {
  const u = {
    tpMap: { value: map || null }, tpNormal: { value: normalMap || null }, tpRough: { value: roughnessMap || null }, tpEmissive: { value: emissiveMap || null },
    tpScale: { value: scale }, tpNScale: { value: normalScale }, tpRoughMul: { value: roughMul },
  };
  material.userData.tp = u;
  if (GPU.webgpu) return triplanarNodes(material, { map, normalMap, roughnessMap, emissiveMap, scale, normalScale, roughMul, macro });
  const flags = (macro ? 'M' : '') + (map ? 'm' : '') + (normalMap ? 'n' : '') + (roughnessMap ? 'r' : '') + (emissiveMap ? 'e' : '');
  material.customProgramCacheKey = () => 'tp-' + flags;
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTpPos;\nvarying vec3 vTpNrm;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 tpw = vec4(transformed, 1.0);
        vec3 tpn = objectNormal;
        #ifdef USE_INSTANCING
          tpw = instanceMatrix * tpw; tpn = mat3(instanceMatrix) * tpn;
        #endif
        tpw = modelMatrix * tpw; vTpPos = tpw.xyz; vTpNrm = normalize(mat3(modelMatrix) * tpn);`);
    let fs = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vTpPos; varying vec3 vTpNrm;
      uniform sampler2D tpMap; uniform sampler2D tpNormal; uniform sampler2D tpRough; uniform sampler2D tpEmissive;
      uniform float tpScale; uniform float tpNScale; uniform float tpRoughMul;
      vec3 tpW(){ vec3 b = pow(abs(vTpNrm), vec3(4.0)); return b / (b.x + b.y + b.z + 1e-5); }
      vec4 tpSample(sampler2D t, vec3 w){
        vec2 o = vec2(0.37, 0.71);
        return texture2D(t, vTpPos.zy * tpScale + o) * w.x + texture2D(t, vTpPos.xz * tpScale) * w.y + texture2D(t, vTpPos.xy * tpScale + o.yx) * w.z;
      }`);
    if (map) fs = fs.replace('#include <map_fragment>', `#include <map_fragment>
      { vec3 w = tpW(); vec4 c = tpSample(tpMap, w);
        // break up visible tiling with a second, larger projection
        vec4 c2 = texture2D(tpMap, vTpPos.xz * tpScale * 0.173) * w.y + texture2D(tpMap, vTpPos.zy * tpScale * 0.173) * w.x + texture2D(tpMap, vTpPos.xy * tpScale * 0.173) * w.z;
        diffuseColor *= ${macro ? 'mix(c, c * (0.75 + 0.5 * c2), 0.5)' : 'c'}; }`);
    if (roughnessMap) fs = fs.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = clamp(roughnessFactor * tpSample(tpRough, tpW()).g * tpRoughMul * 1.25, 0.02, 1.0);`);
    if (normalMap) fs = fs.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec3 w = tpW(), s = sign(vTpNrm);
        vec3 nx = texture2D(tpNormal, vTpPos.zy * tpScale + vec2(0.37, 0.71)).xyz * 2.0 - 1.0;
        vec3 ny = texture2D(tpNormal, vTpPos.xz * tpScale).xyz * 2.0 - 1.0;
        vec3 nz = texture2D(tpNormal, vTpPos.xy * tpScale + vec2(0.71, 0.37)).xyz * 2.0 - 1.0;
        vec3 p = vec3(0.0, nx.y, nx.x * s.x) * w.x + vec3(ny.x, 0.0, ny.y * s.y) * w.y + vec3(nz.x * s.z, nz.y, 0.0) * w.z;
        normal = normalize(normal + (viewMatrix * vec4(p, 0.0)).xyz * tpNScale); }`);
    if (emissiveMap) fs = fs.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance *= tpSample(tpEmissive, tpW()).rgb;`);
    shader.fragmentShader = fs;
  };
  material.needsUpdate = true;
  return material;
}

// WebGPU version of the same thing, as nodes
function triplanarNodes(material, { map, normalMap, roughnessMap, emissiveMap, scale, normalScale, roughMul, macro }) {
  const { texture, positionWorld, normalWorldGeometry, normalViewGeometry, vec2, vec3, vec4, pow, abs, clamp, mix, sign, normalize, cameraViewMatrix, materialColor, materialRoughness, materialEmissive, uniform } = GPU.T;
  const P = positionWorld, sc = uniform(scale);
  const w = (() => { const b = pow(abs(normalWorldGeometry), vec3(4)); return b.div(b.x.add(b.y).add(b.z).add(1e-5)); })();
  const o = vec2(0.37, 0.71);
  const tri = (t, k = sc) => texture(t, P.zy.mul(k).add(o)).mul(w.x).add(texture(t, P.xz.mul(k)).mul(w.y)).add(texture(t, P.xy.mul(k).add(o.yx)).mul(w.z));
  if (map) {
    const c = tri(map);
    if (macro) {
      const k2 = sc.mul(0.173);
      const c2 = texture(map, P.xz.mul(k2)).mul(w.y).add(texture(map, P.zy.mul(k2)).mul(w.x)).add(texture(map, P.xy.mul(k2)).mul(w.z));
      material.colorNode = materialColor.mul(mix(c, c.mul(c2.mul(0.5).add(0.75)), 0.5));
    } else material.colorNode = materialColor.mul(c);
  }
  if (roughnessMap) material.roughnessNode = clamp(materialRoughness.mul(tri(roughnessMap).g).mul(roughMul * 1.25), 0.02, 1);
  if (normalMap) {
    const s = sign(normalWorldGeometry);
    const nx = texture(normalMap, P.zy.mul(sc).add(o)).xyz.mul(2).sub(1);
    const ny = texture(normalMap, P.xz.mul(sc)).xyz.mul(2).sub(1);
    const nz = texture(normalMap, P.xy.mul(sc).add(o.yx)).xyz.mul(2).sub(1);
    const p = vec3(0, nx.y, nx.x.mul(s.x)).mul(w.x).add(vec3(ny.x, 0, ny.y.mul(s.y)).mul(w.y)).add(vec3(nz.x.mul(s.z), nz.y, 0).mul(w.z));
    material.normalNode = normalize(normalViewGeometry.add(cameraViewMatrix.mul(vec4(p, 0)).xyz.mul(normalScale)));
  }
  if (emissiveMap) material.emissiveNode = materialEmissive.mul(tri(emissiveMap).rgb);
  ownShader(material);
  material.needsUpdate = true;
  return material;
}
