// Weather: rain streaks, snowflakes and night-time fireflies that follow the camera.
import * as THREE from 'three';
import { rng } from './noise.js';
import { makePoints } from './gpu.js';

export class Weather {
  constructor(scene, kind, q) {
    this.kind = kind; this.obj = null;
    if (!q.particles || !kind || kind === 'clear') return;
    const R = rng(4), box = this.box = new THREE.Vector3(70, 40, 70);
    if (kind === 'rain') {
      const n = q.preset === 'low' ? 2500 : q.preset === 'ultra' ? 12000 : 7000;
      const pos = new Float32Array(n * 6); this.seeds = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) this.seeds.set([R() * box.x, R() * box.y, R() * box.z], i * 3);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); this.geo = g;
      this.obj = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xaabbd0, transparent: true, opacity: 0.32, depthWrite: false }));
      this.n = n;
    } else if (kind === 'snow' || kind === 'fireflies') {
      const n = kind === 'snow' ? (q.preset === 'low' ? 1500 : 5000) : 260;
      const pos = new Float32Array(n * 3); this.seeds = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) this.seeds.set([R() * box.x, R() * box.y, R() * box.z], i * 3);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); this.geo = g;
      const c = document.createElement('canvas'); c.width = c.height = 32;
      const x = c.getContext('2d'), grd = x.createRadialGradient(16, 16, 0, 16, 16, 16);
      grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = grd; x.fillRect(0, 0, 32, 32);
      this.obj = makePoints(g, new THREE.PointsMaterial({
        map: new THREE.CanvasTexture(c), size: kind === 'snow' ? 0.12 : 0.16, transparent: true, depthWrite: false,
        color: kind === 'snow' ? 0xffffff : 0xffe27a, blending: kind === 'snow' ? THREE.NormalBlending : THREE.AdditiveBlending,
      }));
      this.n = n;
    }
    if (this.obj) { this.obj.frustumCulled = false; this.obj.layers.set(2); scene.add(this.obj); }
  }
  update(t, cam) {
    if (!this.obj) return;
    const p = this.geo.attributes.position.array, s = this.seeds, b = this.box, wrap = (v, m) => ((v % m) + m) % m;
    const ox = cam.x - b.x / 2, oy = cam.y - b.y / 2, oz = cam.z - b.z / 2;
    if (this.kind === 'rain') {
      for (let i = 0; i < this.n; i++) {
        const x = ox + wrap(s[i * 3] - cam.x, b.x), z = oz + wrap(s[i * 3 + 2] - cam.z, b.z), y = oy + wrap(s[i * 3 + 1] - t * 24 - cam.y, b.y);
        p[i * 6] = x; p[i * 6 + 1] = y; p[i * 6 + 2] = z; p[i * 6 + 3] = x + 0.04; p[i * 6 + 4] = y + 0.55; p[i * 6 + 5] = z + 0.02;
      }
    } else {
      const fall = this.kind === 'snow' ? 1.2 : 0;
      for (let i = 0; i < this.n; i++) {
        const sw = Math.sin(t * 0.8 + i) * (this.kind === 'snow' ? 0.6 : 1.4);
        p[i * 3] = ox + wrap(s[i * 3] + sw - cam.x, b.x);
        p[i * 3 + 1] = oy + wrap(s[i * 3 + 1] - t * fall + (fall ? 0 : Math.sin(t * 0.5 + i * 3) * 1.2) - cam.y, b.y * (fall ? 1 : 0.25));
        p[i * 3 + 2] = oz + wrap(s[i * 3 + 2] + Math.cos(t * 0.6 + i) * 0.5 - cam.z, b.z);
      }
      if (this.kind === 'fireflies') this.obj.material.opacity = 0.6 + Math.sin(t * 3) * 0.3;
    }
    this.geo.attributes.position.needsUpdate = true;
  }
}
