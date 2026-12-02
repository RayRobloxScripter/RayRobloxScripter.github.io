// The local player: movement, jumping, swimming, footsteps, respawning and touch events.
import * as THREE from 'three';
import { Character } from './character.js';

const UP = new THREE.Vector3(0, 1, 0);
const SURFACE = { grass: 'grass', sand: 'sand', wood: 'wood', planks: 'wood', metal: 'metal', gold: 'metal', chrome: 'metal', snow: 'snow', water: 'water', plastic: 'plastic', smooth: 'plastic', concrete: 'stone', brick: 'stone', marble: 'stone', rock: 'stone', asphalt: 'stone', glass: 'stone', ice: 'stone' };

export class Player {
  constructor(world, avatar, { input, cam, audio, events = {} }) {
    this.world = world; this.input = input; this.cam = cam; this.audio = audio; this.events = events;
    this.walk = 5.2; this.run = 9.5; this.jumpV = 8.6; this.health = 100;
    this.character = new Character(avatar);
    world.scene.add(this.character.root);
    const h = 1.8 * (Number(avatar.h) || 1);
    this.body = { pos: world.spawnPoint(), vel: new THREE.Vector3(), radius: 0.36, height: h, grounded: false, touching: new Set() };
    this.yaw = 0; this.coyote = 0; this.stepDist = 0; this.wasGrounded = true; this.lastTouch = new Set();
    this.checkpoint = null; this.dead = false;
    this.lastGround = null; this.lastGroundPos = new THREE.Vector3();
  }
  respawn() {
    if (this.cabin) { this.cabin = null; if (this.radius0) this.body.radius = this.radius0; this.character.root.rotation.set(0, this.yaw, 0); }
    const p = this.checkpoint ? this.checkpoint.clone() : this.world.spawnPoint();
    this.body.pos.copy(p).add(new THREE.Vector3((Math.random() - 0.5) * 2, 0.2, (Math.random() - 0.5) * 2));
    this.body.vel.set(0, 0, 0); this.health = 100; this.dead = false;
    this.events.respawn?.();
  }
  kill(reason = '') {
    if (this.dead) return;
    this.dead = true; this.health = 0; this.audio?.play('hit'); this.cam.shake = 0.6;
    this.events.died?.(reason);
    setTimeout(() => this.respawn(), 2200);
  }
  damage(n) { if (this.dead) return; this.health = Math.max(0, this.health - n); this.events.health?.(this.health); if (this.health <= 0) this.kill(); }
  update(dt) {
    const b = this.body, inp = this.input;
    if (this.dead) { this.character.animate(dt, 0, true); return; }
    // aboard a plane you walk in the plane's own space (cabin = the plane, lp = where you are in it)
    if (this.cabin && b.pos.distanceToSquared(this.cabin.local(this.lp)) > 9) { this.cabin = null; if (this.radius0) b.radius = this.radius0; this.character.root.rotation.set(0, this.yaw, 0); }     // (something teleported you)
    const cab = this.cabin, phys = cab ? cab.phys : this.world.physics;
    // carry the player along with moving platforms
    if (!cab && b.grounded && b.ground && b.ground === this.lastGround && !b.ground.part.craft) {     // (yachts carry you themselves: see crafts.js)
      const now = b.ground.center;
      b.pos.add(new THREE.Vector3().subVectors(now, this.lastGroundPos));
    }
    const m = inp.move(), f = this.cam.forward(); if (cab) f.applyAxisAngle(UP, -cab.yaw); const r = new THREE.Vector3(-f.z, 0, f.x);
    const wish = new THREE.Vector3().addScaledVector(f, m.z).addScaledVector(r, m.x);
    const speed = (cab ? (inp.sprinting() ? 4.2 : 2.7) : inp.sprinting() ? this.run : this.walk) * (b.swimming ? 0.55 : 1);
    const want = wish.clone().multiplyScalar(speed);
    const accel = b.grounded ? 14 : b.swimming ? 4 : 2.8, k = 1 - Math.exp(-accel * dt);
    b.vel.x += (want.x - b.vel.x) * k; b.vel.z += (want.z - b.vel.z) * k;
    this.coyote = b.grounded ? 0.12 : Math.max(0, this.coyote - dt);
    if (inp.jumping()) {
      if (b.swimming) b.vel.y = Math.max(b.vel.y, 3.2);
      else if (this.coyote > 0 && !this.jumpHeld) { b.vel.y = cab ? 4 : this.jumpV; this.coyote = 0; this.audio?.play('jump'); }
      this.jumpHeld = true;
    } else this.jumpHeld = false;
    const vyBefore = b.vel.y;
    if (cab) { b.pos.copy(this.lp); phys.step(b, dt); b.swimming = false; this.lp.copy(b.pos); cab.local(this.lp, b.pos); } else phys.step(b, dt);
    this.lastGround = b.grounded ? b.ground : null;
    if (b.ground) this.lastGroundPos.copy(b.ground.center);
    if (b.grounded && !this.wasGrounded && vyBefore < -9) { this.audio?.play('land'); if (vyBefore < -32) this.damage(Math.round((-vyBefore - 32) * 4)); }
    if (!cab) this.waterFx(dt, vyBefore);
    this.wasGrounded = b.grounded; this.wasSwimming = b.swimming;
    // face the way we're going (or the camera in shift lock / first person)
    let targetYaw = this.yaw;
    if (inp.locked || this.cam.firstPerson) targetYaw = this.cam.yaw + Math.PI;
    else if (wish.lengthSq() > 0.01) targetYaw = Math.atan2(wish.x, wish.z) + (cab ? cab.yaw : 0);
    let d = targetYaw - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += d * (1 - Math.exp(-dt * 14));
    const c = this.character.root;
    c.position.copy(b.pos); if (!cab) c.rotation.y = this.yaw;
    c.visible = !this.cam.firstPerson;
    const hs = Math.hypot(b.vel.x, b.vel.z);
    this.character.animate(dt, hs, b.grounded, b.swimming);
    // footsteps
    if (b.grounded && hs > 0.5) {
      this.stepDist += hs * dt;
      if (this.stepDist > (hs > 7 ? 2.1 : 1.45)) { this.stepDist = 0; this.audio?.step(this.surface()); }
    }
    // touch events (entering a part), kill bricks
    for (const col of b.touching) {
      if (!this.lastTouch.has(col)) this.events.touch?.(col.part);
      if (col.part.kill) this.kill(col.part.material === 'lava' ? 'You got burned!' : 'Ouch!');
    }
    this.lastTouch = b.touching;
    if (b.fell) { b.fell = false; this.kill('You fell out of the world'); }
  }
  // splashes: jumping in, swimming, wading, and pools / fountains made of water parts
  waterFx(dt, vy) {
    const b = this.body, fx = this.world.splashes, w = this.world.water;
    if (!fx) return;
    const hs = Math.hypot(b.vel.x, b.vel.z);
    let surface = null;
    if (w && b.pos.y < w.level + 0.2 && b.pos.y > w.level - b.height) surface = w.level;
    for (const c of b.touching) if (c.part.material === 'water') surface = Math.max(surface ?? -1e9, c.center.y + c.half.y);
    const inWater = surface != null && b.pos.y < surface + 0.05;
    if (inWater && !this.wasInWater) {                          // hit the water
      const speed = Math.max(Math.abs(vy), hs * 0.5);
      if (speed > 2.5) { fx.splash(b.pos.x, surface, b.pos.z, speed); this.audio?.play('splash'); this.cam.shake = Math.max(this.cam.shake, Math.min(0.4, speed / 40)); }
      else fx.ring(b.pos.x, surface, b.pos.z, 0.8, 1.2, 0.5);
    } else if (!inWater && this.wasInWater && b.vel.y > 2) fx.spray(b.pos.x, surface ?? b.pos.y, b.pos.z, 25, 0.6, 0.6);   // jumping out
    this.fxT = (this.fxT || 0) - dt;
    if (inWater && this.fxT <= 0) {
      if (b.swimming && hs > 0.3) { fx.wake(b.pos.x, surface, b.pos.z, hs); this.fxT = 0.22; }
      else if (b.grounded && hs > 0.5) { fx.step(b.pos.x, surface, b.pos.z); this.fxT = hs > 7 ? 0.28 : 0.4; if (Math.random() < 0.6) this.audio?.step('water'); }
      else if (b.swimming) { fx.ring(b.pos.x, surface, b.pos.z, 0.6, 1.6, 0.25); this.fxT = 0.9; }   // treading water
    }
    this.wasInWater = inWater;
  }
  surface() {
    const b = this.body;
    if (b.swimming || this.wasInWater) return 'water';
    if (b.ground) return SURFACE[b.ground.part.material] || 'plastic';
    const t = this.world.terrain;
    if (t) { const h = b.pos.y; if (h < t.water + 3) return 'sand'; if (h > t.snow - 10) return 'snow'; return t.type === 'desert' ? 'sand' : 'grass'; }
    return 'plastic';
  }
  netState() {
    const b = this.body, hs = Math.hypot(b.vel.x, b.vel.z);
    return { p: [+b.pos.x.toFixed(2), +b.pos.y.toFixed(2), +b.pos.z.toFixed(2)], y: +this.yaw.toFixed(2), s: +hs.toFixed(1), g: b.grounded ? 1 : 0, w: b.swimming ? 1 : 0, e: this.character.emoting || 0 };
  }
}
