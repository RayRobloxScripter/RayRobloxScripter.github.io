// Water effects: splash spray and foam when something hits the water. The ripples themselves are real waves
// in the water surface (ripples.js) — the splash, swimming wake, wading steps and raindrops all start them.
import * as THREE from 'three';
import { makePoints } from './gpu.js';
import { addRipple, addRaindrop } from './ripples.js';

const MAX_DROPS = 900;

function dropSprite() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.35, 'rgba(235,248,255,.85)'); grd.addColorStop(1, 'rgba(220,240,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function foamTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  for (let i = 0; i < 260; i++) {           // speckled white foam, thicker towards the middle
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 58, s = 1 + Math.random() * 4;
    g.fillStyle = `rgba(255,255,255,${0.25 + Math.random() * 0.5 * (1 - r / 64)})`;
    g.beginPath(); g.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, s, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export class Splashes {
  constructor(scene, quality = 'high') {
    this.scene = scene; this.k = quality === 'low' ? 0.4 : quality === 'medium' ? 0.7 : 1;
    // spray droplets (one Points object, recycled)
    this.pos = new Float32Array(MAX_DROPS * 3); this.vel = new Float32Array(MAX_DROPS * 3);
    this.life = new Float32Array(MAX_DROPS); this.floor = new Float32Array(MAX_DROPS); this.next = 0;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo = g;
    this.points = makePoints(g, new THREE.PointsMaterial({ map: dropSprite(), size: 0.22, transparent: true, depthWrite: false, color: 0xe6f6ff, opacity: 0.9 }));
    this.points.frustumCulled = false; this.points.layers.set(2);
    for (let i = 0; i < MAX_DROPS; i++) this.pos[i * 3 + 1] = -9999;
    scene.add(this.points);
    const rg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.rainT = 0;
    const ft = foamTexture();
    this.foams = Array.from({ length: 12 }, () => {
      const m = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ map: ft, transparent: true, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2 }));
      m.visible = false; m.renderOrder = 2; m.layers.set(2); scene.add(m);
      return { m, age: 0, life: 3, size: 2 };
    });
    this.foamNext = 0;
  }
  // droplets fly up and fall back to `floor` (the water surface)
  spray(x, y, z, count, power = 1, spread = 1) {
    count = Math.round(count * this.k);
    for (let n = 0; n < count; n++) {
      const i = this.next = (this.next + 1) % MAX_DROPS, a = Math.random() * Math.PI * 2, r = Math.random();
      const out = (0.6 + r * 2.2) * spread * power, up = (2.5 + Math.random() * 4.5) * power * (1 - r * 0.5);
      this.pos.set([x + Math.cos(a) * r * 0.4 * spread, y + 0.05, z + Math.sin(a) * r * 0.4 * spread], i * 3);
      this.vel.set([Math.cos(a) * out, up, Math.sin(a) * out], i * 3);
      this.life[i] = 1.6; this.floor[i] = y;
    }
  }
  // a real wave in the water surface (alpha ≈ how strong, size ≈ how big the disturbance was)
  ring(x, y, z, size = 1, life = 1.2, alpha = 0.6) { addRipple(x, z, Math.min(2.2, size * alpha * 1.6)); }
  foam(x, y, z, size = 2, life = 3) {
    const f = this.foams[this.foamNext = (this.foamNext + 1) % this.foams.length];
    f.m.position.set(x, y + 0.015, z); f.m.rotation.y = Math.random() * 6.28; f.age = 0; f.life = life; f.size = size; f.m.visible = true;
  }
  // something hit the water: speed in m/s (how hard it landed)
  splash(x, y, z, speed = 8) {
    const p = Math.min(2, Math.max(0.35, speed / 10));
    this.spray(x, y, z, 120 * p, p, 1);
    this.spray(x, y, z, 50 * p, p * 1.6, 0.25);    // a taller central column
    this.foam(x, y, z, 2.6 * p, 3.5);
    this.ring(x, y, z, 1.2 * p, 1.6, 0.75); this.ring(x, y, z, 2.2 * p, 2.4, 0.4);
  }
  wake(x, y, z, speed) {                            // swimming: foam and a few drops
    this.ring(x, y, z, 0.7 + speed * 0.12, 1.4, 0.35);
    if (Math.random() < 0.35) this.foam(x, y, z, 1 + speed * 0.1, 1.8);
    if (speed > 1) this.spray(x, y, z, 6, 0.35, 0.6);
  }
  step(x, y, z) { this.ring(x, y, z, 0.45, 0.9, 0.5); this.spray(x, y, z, 10, 0.4, 0.5); }   // wading footstep
  update(dt, cam, water, raining) {
    const p = this.pos, v = this.vel;
    for (let i = 0; i < MAX_DROPS; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      v[i * 3 + 1] -= 16 * dt;
      p[i * 3] += v[i * 3] * dt; p[i * 3 + 1] += v[i * 3 + 1] * dt; p[i * 3 + 2] += v[i * 3 + 2] * dt;
      if (p[i * 3 + 1] < this.floor[i] || this.life[i] <= 0) {
        if (this.life[i] > 0 && Math.random() < 0.05) this.ring(p[i * 3], this.floor[i], p[i * 3 + 2], 0.15, 0.6, 0.35);
        this.life[i] = 0; p[i * 3 + 1] = -9999;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
    for (const f of this.foams) {
      if (!f.m.visible) continue;
      f.age += dt; const k = f.age / f.life;
      if (k >= 1) { f.m.visible = false; continue; }
      const sc = f.size * (0.6 + 0.6 * Math.sqrt(k)); f.m.scale.set(sc, 1, sc); f.m.material.opacity = 0.85 * (1 - k);
    }
    // raindrops landing on the water near the camera
    if (raining && water && cam.y > water.level - 1 && cam.y - water.level < 40) {
      this.rainT += dt * 13 * this.k;
      while (this.rainT > 1) {
        this.rainT--;
        const a = Math.random() * Math.PI * 2, d = 1.5 + Math.random() * 22;
        addRaindrop(cam.x + Math.cos(a) * d, cam.z + Math.sin(a) * d);
      }
    }
  }
}
