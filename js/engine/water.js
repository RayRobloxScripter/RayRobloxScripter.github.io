// Ocean / lake: a real-time reflective, rippling water surface (or a lighter version on low settings).
import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import { photo } from './textures.js';
import { reflecting } from './reflections.js';
import { rippleWater, rippleStandard, rippleSlopeNode } from './ripples.js';
import { GPU, makeReflector } from './gpu.js';

export function createWater(scene, q, { level = 0, color = 0x0b3d4c, size = 9000 } = {}) {
  const geo = new THREE.PlaneGeometry(size, size, 1, 1);
  const normals = photo('textures/waternormals.jpg', 'snow', 'normalMap');
  normals.wrapS = normals.wrapT = THREE.RepeatWrapping;
  let mesh;
  if (q.water === 'high' && GPU.webgpu) {
    mesh = nodeWater(geo, { waterNormals: normals, waterColor: color, distortionScale: 3.2, size: 2.4, resolution: q.preset === 'ultra' ? 0.5 : 0.35 });
  } else if (q.water === 'high') {
    const res = q.preset === 'ultra' ? 1024 : 512;
    mesh = new Water(geo, {
      textureWidth: res, textureHeight: res, waterNormals: normals, sunDirection: new THREE.Vector3(0.3, 0.8, 0.2),
      sunColor: 0xffffff, waterColor: color, distortionScale: 3.2, fog: true, alpha: 1,
    });
    mesh.material.uniforms.size.value = 2.4;
    rippleWater(mesh.material);
    const own = mesh.onBeforeRender;
    mesh.onBeforeRender = function (...a) { if (!reflecting()) own.apply(this, a); };   // no reflections inside reflections
  } else {
    const mat = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(color).multiplyScalar(1.2), roughness: 0.06, metalness: 0, normalMap: normals, normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 1.2, transparent: true, opacity: 0.92 });
    normals.repeat.set(size / 40, size / 40);
    rippleStandard(mat, 0.4);
    mesh = new THREE.Mesh(geo, mat);
  }
  mesh.rotation.x = -Math.PI / 2; mesh.position.y = level; mesh.name = 'Water';
  mesh.receiveShadow = q.water !== 'high';
  scene.add(mesh);
  return {
    mesh, level,
    update(t, sunDir, focus) {
      mesh.position.x = Math.round(focus.x / 50) * 50; mesh.position.z = Math.round(focus.z / 50) * 50;
      if (mesh.material.uniforms?.time) {
        mesh.material.uniforms.time.value = t * 0.6;
        mesh.material.uniforms.sunDirection.value.copy(sunDir);
      } else if (mesh.material.normalMap) mesh.material.normalMap.offset.set(t * 0.01, t * 0.007);
    },
    dispose() { scene.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); },
  };
}

// WebGPU: three.js's WaterMesh (reflective, rippling ocean) with our splash ripples added to its surface normal.
function nodeWater(geometry, o) {
  const { MeshLambertNodeMaterial } = GPU.W;
  const { Fn, add, cameraPosition, div, normalize, positionWorld, sub, texture, vec2, vec3, max, dot, reflect, pow, length, float, uniform, reflector, mul, mix, diffuseColor } = GPU.T;
  const material = new MeshLambertNodeMaterial();
  const mesh = new THREE.Mesh(geometry, material);
  const waterNormals = texture(o.waterNormals), size = uniform(o.size), sunColor = uniform(new THREE.Color(0xffffff));
  const sunDirection = uniform(new THREE.Vector3(0.3, 0.8, 0.2)), waterColor = uniform(new THREE.Color(o.waterColor)), distortionScale = uniform(o.distortionScale);
  const time = uniform(0);
  const getNoise = Fn(([uv]) => {
    const uv0 = add(div(uv, 103), vec2(div(time, 17), div(time, 29)));
    const uv1 = div(uv, 107).sub(vec2(div(time, -19), div(time, 31)));
    const uv2 = add(div(uv, vec2(8907.0, 9803.0)), vec2(div(time, 101), div(time, 97)));
    const uv3 = sub(div(uv, vec2(1091.0, 1027.0)), vec2(div(time, 109), div(time, -113)));
    return waterNormals.sample(uv0).add(waterNormals.sample(uv1)).add(waterNormals.sample(uv2)).add(waterNormals.sample(uv3)).mul(0.5).sub(1);
  });
  const noise = getNoise(positionWorld.xz.mul(size));
  const rs = rippleSlopeNode()(positionWorld.xz);
  const surfaceNormal = normalize(normalize(noise.xzy.mul(1.5, 1.0, 1.5)).add(vec3(rs.x.negate(), 0, rs.y.negate()).mul(0.5)));
  const worldToEye = cameraPosition.sub(positionWorld), eyeDirection = normalize(worldToEye);
  const reflection = normalize(reflect(sunDirection.negate(), surfaceNormal));
  const specularLight = pow(max(0.0, dot(eyeDirection, reflection)), 100).mul(sunColor).mul(2.0);
  const diffuseLight = max(dot(sunDirection, surfaceNormal), 0.0).mul(sunColor).mul(0.5);
  const distortion = surfaceNormal.xz.mul(float(0.001).add(float(1.0).div(length(worldToEye)))).mul(distortionScale);
  material.receivedShadowPositionNode = positionWorld.add(distortion);
  material.setupOutgoingLight = () => diffuseColor.rgb;
  const mirror = makeReflector({ resolutionScale: o.resolution, bounces: false });
  mirror.uvNode = mirror.uvNode.add(distortion);
  mesh.add(mirror.target);                      // faces the plane's +Z, which points up once the mesh is laid flat
  material.colorNode = Fn(() => {
    const theta = max(dot(eyeDirection, surfaceNormal), 0.0), rf0 = float(0.3);
    const reflectance = mul(pow(float(1.0).sub(theta), 5.0), float(1.0).sub(rf0)).add(rf0);
    const scatter = max(0.0, dot(surfaceNormal, eyeDirection)).mul(waterColor);
    return mix(sunColor.mul(diffuseLight).mul(0.3).add(scatter), mirror.rgb.mul(specularLight).add(mirror.rgb.mul(0.9)).add(vec3(0.1)), reflectance);
  })();
  material.uniforms = { time, sunDirection };          // what createWater().update() sets each frame
  return mesh;
}
