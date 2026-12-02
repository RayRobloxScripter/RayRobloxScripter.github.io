// Sky, sun/moon, image-based lighting from the sky itself, fog, stars, time of day.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { smooth, lerp, rng } from './noise.js';
import * as S from '../core/settings-store.js';
import { setNight } from './materials.js';
import { GPU, makePoints } from './gpu.js';

const newSky = () => (GPU.webgpu ? new GPU.SkyMesh() : new Sky());
const skyUniforms = sky => (sky.material.uniforms || sky);          // SkyMesh keeps its uniforms on itself

export class Environment {
  constructor(scene, renderer, q, opts = {}) {
    this.scene = scene; this.renderer = renderer; this.q = q;
    this.opts = { time: 14, fog: 1, turbidity: 2.6, ...opts };
    this.sky = newSky(); this.sky.scale.setScalar(9000); scene.add(this.sky);
    this.envSky = newSky(); this.envSky.scale.setScalar(100);
    this.envScene = new THREE.Scene(); this.envScene.add(this.envSky);
    this.envGround = new THREE.Mesh(new THREE.CircleGeometry(95, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3a3f36 }));
    this.envGround.position.y = -4; this.envScene.add(this.envGround);
    this.pmrem = GPU.webgpu ? new GPU.W.PMREMGenerator(renderer.r) : new THREE.PMREMGenerator(renderer.r);

    this.sun = new THREE.DirectionalLight(0xfff4e5, 3);
    this.sun.castShadow = q.shadows;
    this.sun.shadow.mapSize.set(q.shadowRes, q.shadowRes);
    const sc = this.sun.shadow.camera, ext = q.shadowRes >= 4096 ? 70 : 55;
    sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 1; sc.far = 400;
    this.sun.shadow.bias = -0.00025; this.sun.shadow.normalBias = 0.035;
    this.ext = ext;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xc8dcff, 0x4a4234, 0.5); scene.add(this.hemi);
    this.stars = makeStars(); scene.add(this.stars);
    if (this.opts.blue) {                                    // a deeper blue overhead (worlds you fly in)
      const g = new THREE.SphereGeometry(1, 32, 24), y = g.attributes.position, c = new Float32Array(y.count * 4); for (let i = 0; i < y.count; i++) c.set([0.16, 0.42, 1.05, this.opts.blue * Math.min(1, Math.max(0, y.getY(i) + 0.02) * 2.4) ** 0.62], i * 4); g.setAttribute('color', new THREE.BufferAttribute(c, 4));
      this.dome = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false, side: THREE.BackSide })); this.dome.scale.setScalar(5200); this.dome.renderOrder = -50; this.dome.frustumCulled = false; this.dome.raycast = () => {}; scene.add(this.dome); this.envDome = new THREE.Mesh(g, this.dome.material.clone()); this.envDome.scale.setScalar(200); this.envScene.add(this.envDome);
    }
    this.sunDir = new THREE.Vector3();
    this.fogColor = new THREE.Color();
    scene.fog = new THREE.FogExp2(0xbfd3e4, 0.0008);
    this.setTime(this.effectiveTime());
  }
  effectiveTime() { const o = S.get('timeOverride'); return o && o !== 'world' ? Number(o) : this.opts.time; }
  setTime(h) {
    this.time = ((h % 24) + 24) % 24;
    // Sun path: rises in the east at 6, highest at 13, sets in the west at 19:30
    const k = (this.time - 6.25) / 13.25;                  // 0 sunrise → 1 sunset
    const elev = Math.sin(k * Math.PI) * 62 - (k < 0 || k > 1 ? 18 * Math.min(1, Math.abs(k < 0 ? k : k - 1) * 4) : 0);
    const az = 100 + k * 160;
    const phi = THREE.MathUtils.degToRad(90 - elev), theta = THREE.MathUtils.degToRad(az);
    this.sunDir.setFromSphericalCoords(1, phi, theta);
    this.elev = elev;
    const day = smooth(-4, 8, elev), golden = 1 - smooth(4, 26, elev);
    this.night = 1 - smooth(-10, 2, elev);
    for (const sky of [this.sky, this.envSky]) {
      const u = skyUniforms(sky);
      u.turbidity.value = this.opts.turbidity + golden * 4; u.rayleigh.value = lerp(1.0, 2.2, golden) * (1 - this.night * 0.7);   // higher values leave a dark disc overhead
      u.mieCoefficient.value = 0.0025 + golden * 0.004; u.mieDirectionalG.value = 0.86;
      u.sunPosition.value.copy(this.sunDir);
    }
    // the moon takes over the light at night
    const moon = this.night > 0.5;
    const dir = moon ? this.sunDir.clone().multiplyScalar(-1).setY(Math.abs(this.sunDir.y) + 0.35).normalize() : this.sunDir;
    this.lightDir = dir.clone();
    this.sun.intensity = moon ? 0.35 : 3.4 * day;
    this.sun.color.set(moon ? 0x9fb4ff : 0xffffff).lerp(new THREE.Color(0xffb46b), moon ? 0 : golden * 0.8);
    this.hemi.intensity = 0.12 + day * 0.45 + this.night * 0.12;
    this.hemi.color.set(moon ? 0x3a4a7a : 0xc8dcff); this.hemi.groundColor.set(moon ? 0x101218 : 0x4a4234);
    this.fogColor.set(0xa9c3dc).lerp(new THREE.Color(0xe7b48f), golden * day).lerp(new THREE.Color(0x0b1220), this.night);
    this.envGround.material.color.set(0x3a3f36).lerp(new THREE.Color(0x0a0c10), this.night);
    if (this.dome) { this.dome.material.opacity = day * (1 - golden * 0.6); this.dome.material.color.setScalar(1.5); this.envDome.material.opacity = this.dome.material.opacity * 0.35; }
    this.stars.material.opacity = this.night;
    this.stars.visible = this.night > 0.02;
    this.renderer.setNightBoost(1 + this.night * 1.2);
    setNight(this.night > 0.5 || this.elev < 3);
    this.applyFog();
    this.rebuildEnvMap();
  }
  applyFog(underwater = false) {
    const f = this.scene.fog;
    if (underwater) { f.color.set(0x0c4a5e); f.density = 0.06; return; }
    f.color.copy(this.fogColor);
    const want = S.get('fog') ? 0.00055 * (this.opts.fog ?? 1) * (1 + this.night * 0.6) : 0.00004;
    f.density = this.opts.far ? want : Math.max(want, 2.2 / (this.q.drawDistance || 1500) * 0.35);          // far: worlds you fly over see a long way
  }
  rebuildEnvMap() {
    // WebGPU: redraw into the same texture (swapping it for a new one and freeing the old one while frames
    // still use it blanks the screen)
    if (GPU.webgpu && this.envRT) { this.pmrem.fromScene(this.envScene, 0.02, 0.1, 300, { renderTarget: this.envRT }); return; }
    const old = this.envRT;
    this.envRT = this.pmrem.fromScene(this.envScene, 0.02, 0.1, 300);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 1;
    old?.dispose();
  }
  // Keep the shadow area centred on the player, snapped to whole shadow texels to stop shimmering.
  update(focus, camDist = 8) {
    // Sharp shadows: shrink the shadow area around you when the camera is close (more detail per metre),
    // grow it when you zoom out so distant things still cast shadows.
    const want = S.get('sharpShadows') ? THREE.MathUtils.clamp(10 + camDist * 2.4, 14, this.ext) : this.ext;
    const sc = this.sun.shadow.camera;
    if (Math.abs(sc.right - want) > 0.5) { sc.left = sc.bottom = -want; sc.right = sc.top = want; sc.updateProjectionMatrix(); }
    const texel = (sc.right * 2) / this.q.shadowRes;
    const fx = Math.round(focus.x / texel) * texel, fz = Math.round(focus.z / texel) * texel;
    this.sun.target.position.set(fx, focus.y, fz);
    this.sun.position.set(fx, focus.y, fz).addScaledVector(this.lightDir, 180);
    this.sky.position.set(focus.x, 0, focus.z);
    this.stars.position.copy(focus); this.dome?.position.set(focus.x, 0, focus.z);
  }
}

function makeStars() {
  const R = rng(5), n = 2600, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = R() * 2 - 1, a = R() * Math.PI * 2, s = Math.sqrt(1 - u * u), y = Math.abs(u);
    pos.set([Math.cos(a) * s * 4000, y * 4000 + 100, Math.sin(a) * s * 4000], i * 3);
    const b = 0.5 + R() * 0.5, warm = R();
    col.set([b, b * (0.9 + warm * 0.1), b * (0.85 + (1 - warm) * 0.15)], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, fog: false });
  const p = makePoints(g, m); p.frustumCulled = false; p.renderOrder = -1;
  return p;
}
