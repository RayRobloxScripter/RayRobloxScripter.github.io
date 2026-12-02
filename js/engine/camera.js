// Third-person camera that orbits the player, never goes through walls, and zooms into first person.
import * as THREE from 'three';
import * as S from '../core/settings-store.js';

export class FollowCamera {
  constructor(camera, physics) {
    this.camera = camera; this.physics = physics;
    this.yaw = Math.PI; this.pitch = 0.28; this.dist = S.get('camDistance'); this.cur = this.dist;
    this.target = new THREE.Vector3(); this.inited = false; this.shake = 0;
  }
  rotate(dx, dy, mul = 1) {
    const s = 0.0032 * S.get('sensitivity') * mul;
    this.yaw -= dx * s;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * s * (S.get('invertY') ? -1 : 1), -1.25, 1.35);
  }
  zoom(delta) { this.dist = THREE.MathUtils.clamp(this.dist * (1 + delta * 0.0012), 0.5, this.maxDist || 30); }
  get firstPerson() { return this.cur < 1; }
  forward(out = new THREE.Vector3()) { return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }
  update(dt, feet, head = 1.62) {
    const want = new THREE.Vector3(feet.x, feet.y + head, feet.z);
    const smooth = S.get('camSmooth');
    if (!this.inited) { this.target.copy(want); this.inited = true; }
    else this.target.lerp(want, 1 - Math.exp(-dt * (34 - smooth * 26)));
    const dir = new THREE.Vector3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
    const fp = this.dist < 1;
    let free = fp ? 0 : this.physics.raycast(this.target, dir, this.dist + 0.4) - 0.35;
    free = Math.max(fp ? 0 : 0.6, Math.min(this.dist, free));
    this.cur += (free - this.cur) * (free < this.cur ? 1 - Math.exp(-dt * 30) : 1 - Math.exp(-dt * 5));
    if (fp) this.cur = 0;
    const pos = this.target.clone().addScaledVector(dir, this.cur);
    if (this.physics.terrain) pos.y = Math.max(pos.y, this.physics.terrain.heightAt(pos.x, pos.z) + 0.35);
    if (this.shake > 0) { this.shake = Math.max(0, this.shake - dt * 2); pos.x += (Math.random() - 0.5) * this.shake * 0.2; pos.y += (Math.random() - 0.5) * this.shake * 0.2; }
    this.camera.position.copy(pos);
    if (fp) this.camera.lookAt(this.target.clone().addScaledVector(dir, -5));
    else this.camera.lookAt(this.target);
    const aspect = this.camera.aspect || 1, fov = Math.min(105, S.get('fov') * (aspect < 1 ? 1 + (1 - aspect) * 0.6 : 1));   // portrait phones see wider
    if (this.camera.fov !== fov) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
  }
}
