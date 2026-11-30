// Lamps, neon signs and other light-emitting parts. A world can have hundreds of lamps, but each frame
// only the few closest to the camera get a real light (a fixed pool, so shaders never recompile).
import * as THREE from 'three';

export class LightPool {
  constructor(scene, size = 6) {
    this.sources = [];     // { pos: Vector3, color: Color, intensity, range }
    this.pool = Array.from({ length: size }, () => { const l = new THREE.PointLight(0xffffff, 0, 10, 2); scene.add(l); return l; });
    this.t = 0;
  }
  add(pos, color, intensity = 20, range = 18) { const s = { pos: pos.clone(), color: new THREE.Color(color), intensity, range }; this.sources.push(s); return s; }
  remove(src) { const i = this.sources.indexOf(src); if (i >= 0) this.sources.splice(i, 1); }
  clear() { this.sources.length = 0; }
  update(dt, cam) {
    this.t -= dt; if (this.t > 0) return; this.t = 0.25;
    const near = this.sources.map(s => [s, s.pos.distanceToSquared(cam)]).sort((a, b) => a[1] - b[1]).slice(0, this.pool.length);
    this.pool.forEach((l, i) => {
      const s = near[i]?.[0];
      if (!s) { l.intensity = 0; return; }
      l.position.copy(s.pos); l.color.copy(s.color); l.distance = s.range; l.intensity = s.intensity;
    });
  }
}
