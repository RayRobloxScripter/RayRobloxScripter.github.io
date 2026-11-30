// Ocean / lake: a real-time reflective, rippling water surface (or a lighter version on low settings).
import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import { photo } from './textures.js';
import { reflecting } from './reflections.js';
import { rippleWater, rippleStandard } from './ripples.js';

export function createWater(scene, q, { level = 0, color = 0x0b3d4c, size = 9000 } = {}) {
  const geo = new THREE.PlaneGeometry(size, size, 1, 1);
  const normals = photo('textures/waternormals.jpg', 'snow', 'normalMap');
  normals.wrapS = normals.wrapT = THREE.RepeatWrapping;
  let mesh;
  if (q.water === 'high') {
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
