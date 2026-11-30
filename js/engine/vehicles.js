// Drivable cars: a detailed sports car with two seats (driver + passenger).
//
// Physics — the car is a sprung body on four wheels. Each wheel finds the ground under it and pushes the
// car up with a damped spring, so the car pitches and rolls over bumps, climbs ramps and keeps its
// momentum when the ground drops away: hit a ramp fast and you launch off it, fly, and land on the
// suspension. The rear wheels drive, the tyres grip sideways (Space is a handbrake that lets the back
// slide), and hills slow you down or roll you back.
//
// Damage — crashes dent the bodywork where you hit (see car-damage.js), scuff the paint, and a badly
// damaged car smokes and loses power. Fill up at a gas station to repair it as well.
// Water — drive into deep water and the car floods and sinks to the bottom; you have to get out and swim.
// Doors open when you get in or out, and you sit down in the seat.
// Fuel runs out after about 5 minutes of driving; gas stations (parts named "GasPump") fill you up.
// In multiplayer the driver's game simulates the car and shares it; everyone else sees it move smoothly.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { asset } from '../core/config.js';
import { CarBody } from './car-damage.js';
import { seatPose } from './seat-pose.js';

const FUEL_SECONDS = 300;            // a full tank = 5 minutes of driving
const REFUEL_SECONDS = 4;            // empty → full at a pump
const REPAIR_SECONDS = 2.5;
const MAX_SPEED = 42, MAX_REVERSE = 9, ACCEL = 15, BRAKE = 26;
const REST = 0.12;                   // suspension sag at rest (m)
const TRAVEL = REST + 0.16;          // past this the suspension bottoms out (the floor pan sits 0.16 m up)
const I_PITCH = 1.6, I_ROLL = 0.6;   // rotational inertia (per unit mass)
// where your hips go in each seat (car space: +Z forward, +X driver's side)
const SEATS = { driver: new THREE.Vector3(0.32, 0.43, -0.4), passenger: new THREE.Vector3(-0.32, 0.43, -0.4) };
const DOOR_SIDE = { driver: 'L', passenger: 'R' };
const SEAT_SCALE = 0.84;             // a little smaller in the seat so you fit under the roofline
const GET_IN = { walk: 0.45, slide: 1.05 }, GET_OUT = { slide: 0.6 };

let template = null;
function loadTemplate() {
  if (template) return template;
  const loader = new GLTFLoader();
  loader.setDRACOLoader(new DRACOLoader().setDecoderPath('/assets/draco/'));
  template = new Promise((res, rej) => loader.load(asset('models/cars/sportscar.glb'), g => {
    const model = g.scene;
    model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    // a soft contact shadow under the car (baked)
    const ao = new THREE.TextureLoader().load(asset('models/cars/sportscar_ao.png'));
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.655 * 4, 1.3 * 4).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: ao, blending: THREE.MultiplyBlending, premultipliedAlpha: true, toneMapped: false, transparent: true, depthWrite: false }));
    shadow.position.y = 0.01; shadow.renderOrder = 2; shadow.name = 'aoShadow';
    model.add(shadow);
    res(model);
  }, undefined, rej));
  return template;
}

// just the car model in a colour (Studio preview): 4.6 m long, facing +Z, wheels at y = 0
export async function carModel(color = '#b0161e') {
  const m = (await loadTemplate()).clone(true);
  const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.9, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.05 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.25, roughness: 0, transmission: 1.0 });
  m.traverse(o => { if (!o.isMesh) return; if (/body/i.test(o.material.name)) o.material = paint; else if (/^glass/i.test(o.name) || /Glass_Gray/i.test(o.material.name)) o.material = glass; });
  m.updateMatrixWorld(true);
  const fl = m.getObjectByName('wheel_fl'), rl = m.getObjectByName('wheel_rl'), pivot = new THREE.Group(); pivot.add(m);
  if (fl && rl && fl.getWorldPosition(new THREE.Vector3()).z < rl.getWorldPosition(new THREE.Vector3()).z) m.rotation.y = Math.PI;
  pivot.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(m), size = box.getSize(new THREE.Vector3()), k = 4.6 / Math.max(size.x, size.z);
  pivot.scale.setScalar(k);
  pivot.position.set(-(box.min.x + box.max.x) / 2 * k, -box.min.y * k, -(box.min.z + box.max.z) / 2 * k);
  const g = new THREE.Group(); g.add(pivot);
  g.traverse(o => { o.raycast = () => {}; });                        // clicks go to the Car block itself
  return g;
}

const ease = t => t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t);
const angLerp = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
const _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _f = new THREE.Vector3(), _s = new THREE.Vector3(), _u = new THREE.Vector3(), _p = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

class Car {
  constructor(vm, def) {
    this.vm = vm; this.id = def.id;
    this.pos = new THREE.Vector3(...def.pos); this.yaw = (def.yaw || 0) * Math.PI / 180;
    this.home = { pos: this.pos.clone(), yaw: this.yaw };
    this.vel = new THREE.Vector3(); this.groundN = new THREE.Vector3(0, 1, 0); this.pitch = 0; this.roll = 0; this.wPitch = 0; this.wRoll = 0; this.yawRate = 0;
    this.speed = 0; this.steer = 0; this.fuel = def.fuel ?? 1; this.onGround = true; this.airTime = 0; this.minVy = 0;
    this.seats = { driver: null, passenger: null };
    this.sinking = null; this.rv = 0; this.crashCool = 0; this.repairT = 0;
    this.target = null;                // network target (when someone else drives)
    this.root = new THREE.Group(); this.root.name = 'Car';
    this.color = def.color || '#b0161e';
  }
  build(tpl) {
    const m = tpl.clone(true);
    // body paint: clearcoat car paint in this car's colour
    const paint = new THREE.MeshPhysicalMaterial({ color: this.color, metalness: 0.9, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.05 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.25, roughness: 0, transmission: 1.0 });
    m.traverse(o => {
      if (!o.isMesh) return;
      if (/body/i.test(o.material.name)) o.material = paint;
      else if (/^glass/i.test(o.name) || /Glass_Gray/i.test(o.material.name)) o.material = glass;
    });
    this.wheels = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'].map(n => m.getObjectByName(n)).filter(Boolean);
    this.wheels.forEach(w => { w.rotation.order = 'YXZ'; });
    this.steeringWheel = m.getObjectByName('steering_wheel');
    // orientation: make the car face +Z (front wheels have the larger z) with its wheels on the ground
    m.updateMatrixWorld(true);
    const fl = m.getObjectByName('wheel_fl'), rl = m.getObjectByName('wheel_rl');
    const pivot = new THREE.Group(); pivot.add(m);
    if (fl && rl && fl.getWorldPosition(new THREE.Vector3()).z < rl.getWorldPosition(new THREE.Vector3()).z) m.rotation.y = Math.PI;
    pivot.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(m), size = box.getSize(new THREE.Vector3());
    const k = 4.6 / Math.max(size.x, size.z);
    pivot.scale.setScalar(k);
    pivot.position.set(-(box.min.x + box.max.x) / 2 * k, -box.min.y * k, -(box.min.z + box.max.z) / 2 * k);
    this.size = new THREE.Vector3(size.x * k, size.y * k, size.z * k);
    this.root.add(pivot);
    this.root.position.copy(this.pos); this.root.rotation.set(0, this.yaw, 0);
    this.root.updateMatrixWorld(true);
    // where the tyres touch the ground (car space)
    const inv = this.root.matrixWorld.clone().invert();
    this.wheelPts = this.wheels.map(w => { const p = w.getWorldPosition(new THREE.Vector3()).applyMatrix4(inv); return { x: p.x, z: p.z, r: p.y, c: 0, contact: false }; });
    if (this.wheelPts.length < 4) this.wheelPts = [[0.75, 1.02], [-0.75, 1.02], [0.75, -1.32], [-0.75, -1.32]].map(([x, z]) => ({ x, z, r: 0.32, c: 0, contact: false }));
    this.body = new CarBody(this, paint);
    // a box the players can bump into / stand on
    this.colPart = { id: 'car_' + this.id, name: 'Car', shape: 'box', size: [this.size.x * 0.92, this.size.y * 0.8, this.size.z * 0.95], collide: true, carCollider: true };
    this.colMesh = new THREE.Object3D(); this.vm.world.scene.add(this.colMesh);
    this.syncCollider();
    this.collider = this.vm.world.physics.add(this.colMesh, this.colPart);
  }
  syncCollider() {
    this.colMesh.position.copy(this.pos).add(new THREE.Vector3(0, this.size.y * 0.42, 0));
    this.colMesh.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
    this.colMesh.updateMatrixWorld(true);
    if (this.collider) this.vm.world.physics.refresh(this.collider);
  }
  quat() { return _q.setFromEuler(_e.set(this.pitch, this.yaw, this.roll, 'YXZ')); }
  forward() { return new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }
  local(v) { return v.clone().applyEuler(new THREE.Euler(this.pitch, this.yaw, this.roll, 'YXZ')).add(this.pos); }
  toLocal(w) { return w.clone().sub(this.pos).applyQuaternion(this.quat().clone().invert()); }
  seatWorld(seat) { return this.local(SEATS[seat]); }
  get dented() { return this.body && this.body.health < 0.999; }

  // the driver's game runs the physics. input = null: nobody at the wheel (coasting, sinking)
  drive(dt, input) {
    const W = this.vm.world, G = W.physics.gravity;
    const m = input ? input.move() : { x: 0, z: 0 };
    let throttle = this.sinking ? 0 : m.z;
    const steerIn = this.sinking ? 0 : -m.x, handbrake = !!input?.down('Space') || (!input && !this.sinking);
    if (this.fuel <= 0 && Math.sign(throttle) !== -Math.sign(this.speed)) throttle = 0;          // out of gas: brakes only
    if (input && throttle !== 0) this.fuel = Math.max(0, this.fuel - dt * (0.15 + 0.85 * Math.abs(throttle)) / FUEL_SECONDS);
    else if (input && Math.abs(this.speed) > 0.5) this.fuel = Math.max(0, this.fuel - dt * 0.1 / FUEL_SECONDS);
    this.steer += (steerIn - this.steer) * (1 - Math.exp(-dt * 6));
    this.crashCool = Math.max(0, this.crashCool - dt);
    const prev = this.pos.clone(), wasAir = !this.onGround;
    this.collider.part.collide = false;                                   // don't drive on top of ourselves
    const steps = Math.min(6, Math.max(1, Math.ceil(dt * 120))), h = dt / steps;
    for (let i = 0; i < steps; i++) this.step(h, G, throttle, handbrake);
    this.walls();
    this.collider.part.collide = true;
    // landing from a jump
    if (wasAir && this.onGround && this.airTime > 0.25) {
      const impact = -this.minVy;
      if (impact > 7) { this.vm.audio?.play('land'); if (this.vm.cam) this.vm.cam.shake = Math.min(0.8, impact / 25); }
      if (impact > 16) this.hit(new THREE.Vector3(0, 0.12, 0), new THREE.Vector3(0, 1, 0), impact - 10, 1.1);   // bottoms out hard
    }
    if (this.onGround) { this.airTime = 0; this.minVy = 0; } else { this.airTime += dt; this.minVy = Math.min(this.minVy, this.vel.y); }
    // deep water: the car floods and sinks
    const lvl = W.water?.level;
    if (lvl != null && !this.sinking && this.pos.y < lvl - 0.15) {                // wading: drag, spray and a wake
      this.vel.x *= Math.exp(-dt * 1.4); this.vel.z *= Math.exp(-dt * 1.4);
      if (Math.abs(this.speed) > 1.5 && (this.wakeT = (this.wakeT || 0) - dt) <= 0) {
        this.wakeT = 0.09; const f = this.forward();
        for (const s of [-1, 1]) W.splashes?.wake(this.pos.x + f.z * s * 1.1 + f.x * 1.5, lvl, this.pos.z - f.x * s * 1.1 + f.z * 1.5, Math.abs(this.speed));
      }
    }
    if (lvl != null && !this.sinking && this.pos.y + 0.55 < lvl && this.vm.groundAt(this.pos.x, lvl, this.pos.z) < lvl - 0.9) this.startSinking();
    if (this.pos.y < W.physics.voidY) this.respawn();
    const moved = _p.subVectors(this.pos, prev); moved.y = 0;
    this.updateVisual(dt, moved.length() / Math.max(dt, 1e-3) * Math.sign(this.speed));
  }
  step(h, G, throttle, handbrake) {
    const q = this.quat(), fwd = _f.set(0, 0, 1).applyQuaternion(q), side = _s.set(1, 0, 0).applyQuaternion(q), up = _u.set(0, 1, 0).applyQuaternion(q);
    const K = G / (4 * REST), D = 0.75 * Math.sqrt(K);
    // suspension: each wheel pushes up on the car with a damped spring
    let F = 0, tp = 0, tr = 0, contacts = 0, rear = 0, lift = 0;
    for (const w of this.wheelPts) {
      const p = _p.set(w.x, 0, w.z).applyQuaternion(q).add(this.pos);
      const g = this.vm.groundAt(p.x, p.y + 0.7, p.z);
      w.c = g - p.y + REST; w.contact = w.c > 0; w.gx = p.x; w.gy = g; w.gz = p.z;
      if (!w.contact) continue;
      const pv = this.vel.y - this.wPitch * w.z + this.wRoll * w.x;      // how fast this corner moves up
      const f = Math.max(0, K * Math.min(w.c, TRAVEL) - D * pv);
      F += f; tp -= f * w.z; tr += f * w.x; contacts++; if (w.z < 0) rear++;
      if (w.c > TRAVEL) lift = Math.max(lift, w.c - TRAVEL);
    }
    // the ground's slope under the car (only re-measured while most wheels touch it, so the car keeps the
    // ramp's angle as it leaves the lip and flies off)
    if (contacts >= 3 && this.wheelPts.length >= 4) {
      const [a, b, c, d] = this.wheelPts;
      const d1 = new THREE.Vector3(b.gx - c.gx, b.gy - c.gy, b.gz - c.gz), d2 = new THREE.Vector3(a.gx - d.gx, a.gy - d.gy, a.gz - d.gz);
      const n = d1.cross(d2).normalize(); if (n.y < 0) n.negate();
      if (n.y > 0.3) this.groundN.copy(n);
    } else if (!contacts) this.groundN.set(0, 1, 0);
    let buoy = 0;
    if (this.sinking) { buoy = G * (this.sinking.t < 2.5 ? 0.93 : 0.82); this.vel.multiplyScalar(Math.exp(-h * 1.8)); }
    this.vel.y += (F + buoy - G) * h;
    this.wPitch += tp / I_PITCH * h; this.wRoll += tr / I_ROLL * h;
    this.onGround = contacts > 0;
    if (contacts && !this.sinking) {
      const grip = contacts / 4, drive = rear / 2, top = MAX_SPEED * (0.55 + 0.45 * this.body.health);
      const s0 = this.vel.dot(fwd), lat = this.vel.dot(side); let s = s0;
      if (throttle > 0) s += (s < -0.3 ? BRAKE * grip : ACCEL * drive * (1 - Math.max(0, s) / top)) * throttle * h;
      else if (throttle < 0) s += (s > 0.3 ? BRAKE * grip : ACCEL * 0.6 * drive * (1 - Math.max(0, -s) / MAX_REVERSE)) * throttle * h;
      s -= (s * (handbrake ? 2.4 : 0.06) * h + Math.sign(s) * Math.min(Math.abs(s), (handbrake || !throttle ? 1.4 : 0.6) * h)) * grip;   // rolling resistance + brakes
      s -= G * fwd.y * h * grip * 0.85;                                   // hills
      this.vel.addScaledVector(fwd, s - s0);                              // engine, brakes, drag: push along the car
      this.vel.addScaledVector(side, lat * (Math.exp(-h * (handbrake ? 2.2 : 11) * grip) - 1));   // tyres grip sideways
      // the wheels roll along the ground: don't drive into it (this is what carries you up a ramp)
      const vn = this.vel.dot(this.groundN); if (vn < -1.5) this.vel.addScaledVector(this.groundN, -(vn + 1.5));
      const turn = this.steer * 1.9 / (1 + Math.abs(s) * 0.04) * (s / (Math.abs(s) + 3)) * (handbrake ? 1.5 : 1);
      this.yawRate += (turn - this.yawRate) * Math.min(1, grip * 1.5);
      const dy = this.yawRate * h; this.yaw += dy;
      this.vel.applyAxisAngle(UP, dy * (handbrake ? 0.55 : 0.95));       // momentum follows the heading
      const damp = Math.exp(-h * 5); this.wPitch *= damp; this.wRoll *= damp;
    } else {
      // in the air (or flooded): keep spinning a little, slowly level out, nose follows the flight path
      this.yaw += this.yawRate * h; this.yawRate *= Math.exp(-h * (this.sinking ? 2 : 0.6));
      const hs = Math.hypot(this.vel.x, this.vel.z);
      const wantPitch = this.sinking ? -0.22 : THREE.MathUtils.clamp(Math.atan2(-this.vel.y, hs + 2) * 0.55, -0.5, 0.5);
      this.wPitch += (wantPitch - this.pitch) * 2.2 * h; this.wRoll += -this.roll * 2.5 * h;
      const damp = Math.exp(-h * 1.2); this.wPitch *= damp; this.wRoll *= damp;
    }
    this.pitch = THREE.MathUtils.clamp(this.pitch + this.wPitch * h, -1.1, 1.1);
    this.roll = THREE.MathUtils.clamp(this.roll + this.wRoll * h, -1.1, 1.1);
    this.pos.addScaledVector(this.vel, h);
    // bottomed out on a wheel or the floor pan scraping (a kerb, the lip of a ramp): push up, stop sinking in
    const under = this.vm.groundAt(this.pos.x, this.pos.y + 1, this.pos.z) - (this.pos.y + 0.16);
    lift = Math.max(lift, under);
    if (lift > 0) { this.pos.y += lift; if (this.vel.y < 0) this.vel.y = 0; }
    this.speed = this.vel.dot(_f.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)));
  }
  // walls, buildings, other cars, trees: slide along them, bounce a little, and dent
  walls() {
    const W = this.vm.world, f = this.forward(), r = this.size.x * 0.46;
    for (const along of [-0.34, 0, 0.34]) {
      const c = this.pos.clone().addScaledVector(f, along * this.size.z).add(new THREE.Vector3(0, 1.0, 0));
      for (const col of W.physics.nearby(c, 3)) {
        if (col === this.collider || col.part.collide === false) continue;
        const push = W.physics.pushSphere(col, c.clone(), r);
        if (!push || push.y / (push.length() || 1) > 0.55) continue;      // ramps and slopes are driven over, not hit
        push.y = 0; if (push.lengthSq() < 1e-8) continue;
        this.pos.add(push); c.add(push);
        const n = push.normalize(), vn = this.vel.x * n.x + this.vel.z * n.z;
        if (vn < 0) {
          this.vel.x -= n.x * vn * 1.3; this.vel.z -= n.z * vn * 1.3;     // bounce back a little
          this.vel.x *= 0.92; this.vel.z *= 0.92;
          const contact = c.clone().addScaledVector(n, -r);
          this.crash(n, -vn, contact, col.part.carCollider ? this.vm.carByCollider(col) : null);
        }
      }
    }
    for (const [x, z, pr] of W.physics.poles) {                           // tree trunks and boulders
      for (const along of [-0.3, 0.3]) {
        const cx = this.pos.x + f.x * along * this.size.z, cz = this.pos.z + f.z * along * this.size.z;
        const dx = cx - x, dz = cz - z, d = Math.hypot(dx, dz), min = pr + r;
        if (d >= min || d < 1e-3) continue;
        const n = new THREE.Vector3(dx / d, 0, dz / d);
        this.pos.x += n.x * (min - d); this.pos.z += n.z * (min - d);
        const vn = this.vel.x * n.x + this.vel.z * n.z;
        if (vn < 0) { this.vel.x -= n.x * vn * 1.25; this.vel.z -= n.z * vn * 1.25; this.crash(n, -vn, new THREE.Vector3(x + n.x * pr, this.pos.y + 0.6, z + n.z * pr)); }
      }
    }
  }
  // a hit at `contact` (world) along `n` (world, away from the thing we hit) at `impact` m/s
  crash(n, impact, contact, other = null) {
    if (impact < 5 || this.crashCool > 0) return;
    this.crashCool = 0.25;
    this.vm.audio?.play(impact > 12 ? 'crash' : 'hit');
    if (this.vm.cam && this.vm.mine?.car === this) this.vm.cam.shake = Math.min(0.9, impact / 22);
    const p = this.toLocal(contact); p.y = THREE.MathUtils.clamp(p.y, 0.3, 0.9);
    const nl = n.clone().applyQuaternion(this.quat().clone().invert()); nl.y = 0; nl.normalize();
    this.hit(p, nl, impact);
    if (other) {                                                          // the other car gets dented too
      const p2 = other.toLocal(contact); p2.y = THREE.MathUtils.clamp(p2.y, 0.3, 0.9);
      const n2 = n.clone().negate().applyQuaternion(other.quat().clone().invert()); n2.y = 0; n2.normalize();
      other.hit(p2, n2, impact);
    }
  }
  // dent this car (car-space point and push direction), and tell everyone else
  hit(p, dir, impact, spread = 1) {
    const depth = THREE.MathUtils.clamp((impact - 4) * 0.013, 0.02, 0.3), radius = (0.45 + impact * 0.02) * spread;
    this.body.dent(p, dir, depth, radius);
    this.vm.net?.dent(this, p, dir, depth, radius);
  }
  startSinking() {
    const W = this.vm.world, lvl = W.water.level;
    this.sinking = { t: 0, fx: 0 };
    W.splashes?.splash(this.pos.x, lvl, this.pos.z, Math.max(8, Math.abs(this.speed) * 1.4));
    W.splashes?.ring(this.pos.x, lvl, this.pos.z, 3, 2, 1);
    this.vm.audio?.play('splash');
    this.vm.onSink?.(this);
  }
  updateVisual(dt, wheelSpeed = this.speed) {
    this.root.position.copy(this.pos);
    this.root.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
    const spin = wheelSpeed * dt / 0.34;
    this.wheels.forEach((w, i) => {
      w.rotation.x += spin; if (i < 2) w.rotation.y = this.steer * 0.5;
    });
    if (this.steeringWheel) this.steeringWheel.rotation.z = -this.steer * 1.6;
    this.syncCollider();
  }
  respawn(at) {
    const p = at || this.home;
    this.pos.copy(p.pos); this.yaw = p.yaw; this.vel.set(0, 0, 0); this.speed = 0; this.pitch = this.roll = this.wPitch = this.wRoll = this.yawRate = 0; this.onGround = true;
    this.sinking = null; this.target = null; this.awayT = 0;
    this.updateVisual(0);
  }
}

export class Vehicles {
  // world, { audio, cam, input, player, me (account), roomKey, hud, net }
  constructor(world, opts) {
    Object.assign(this, opts); this.world = world; this.cars = new Map();
    this.mine = null;            // { car, seat } while I'm in a car
    this.trans = null;           // getting in / out
    this.pumps = [];
  }
  async init() {
    const defs = [...(this.world.def.cars || [])];
    // cars placed in Studio: a part marked `car` turns into a drivable car where it stands (and the block itself disappears)
    for (const e of this.world.parts.values()) {
      const d = e.data; if (!d.car) continue;
      const p = e.mesh.position, h = (d.size?.[1] || 1.1) / 2;
      defs.push({ id: 'p' + String(d.id).replace(/[^A-Za-z0-9_-]/g, ''), pos: [p.x, p.y - h, p.z], yaw: THREE.MathUtils.radToDeg(e.mesh.rotation.y), color: d.color });
      e.mesh.visible = false; d.collide = false;
    }
    this.pumps = [...this.world.parts.values()].filter(e => /^GasPump/i.test(e.data.name)).map(e => e.mesh.position.clone());
    if (!defs.length) return;
    const tpl = await loadTemplate();
    for (const d of defs) { const c = new Car(this, d); c.build(tpl); this.world.scene.add(c.root); this.cars.set(c.id, c); }
    this.onSink = car => { if (this.mine?.car === car) this.hud?.notify('Your car is sinking! Get out and swim! 🌊', 4); };
    if (this.net) await this.net.start(this);
  }
  carByCollider(col) { for (const c of this.cars.values()) if (c.collider === col) return c; return null; }
  // highest ground (terrain or a part's top) under (x, z), searching down from y
  groundAt(x, y, z) {
    const W = this.world;
    let g = W.terrain ? W.terrain.heightAt(x, z) : -1e9;
    const d = W.physics.raycast(new THREE.Vector3(x, y, z), new THREE.Vector3(0, -1, 0), y - Math.max(g, W.physics.voidY) + 1, true);
    if (d < y - g + 1) g = Math.max(g, y - d);
    if (g < -1e8) g = W.physics.voidY - 10;
    return g;
  }
  nearest(pos, max = 4) {
    let best = null, bd = max;
    for (const c of this.cars.values()) { const d = c.pos.distanceTo(pos); if (d < bd) { bd = d; best = c; } }
    return best;
  }
  // really sinking: flagged AND below the water surface
  underWater(car) { const lvl = this.world.water?.level; return !!car.sinking && lvl != null && car.pos.y < lvl; }
  nearPump(car) { return this.pumps.some(p => Math.hypot(p.x - car.pos.x, p.z - car.pos.z) < 7); }
  // the spot just outside a seat's door (world, on the ground or the water surface)
  doorSpot(car, seat) {
    const p = car.local(new THREE.Vector3(seat === 'driver' ? 1.55 : -1.55, 0, 0.05));
    const lvl = this.world.water?.level;
    p.y = this.groundAt(p.x, car.pos.y + 2.5, p.z) + 0.02;
    if (car.sinking && lvl != null && p.y < lvl) p.y = lvl - 0.4;
    return p;
  }
  doorYaw(car, seat) { return car.yaw + (seat === 'driver' ? -Math.PI / 2 : Math.PI / 2); }
  // E: get in (driver seat if free, else passenger) or get out
  async toggleSeat() {
    if (this.trans) return false;
    const P = this.player;
    if (this.mine) return this.exit();
    const car = this.nearest(P.body.pos, 4.5);
    if (!car) return false;
    if (this.underWater(car)) { this.hud?.notify('That car is under water.'); return false; }
    car.sinking = null;                                   // a stale flag on a car that's back on land
    const seat = !car.seats.driver ? 'driver' : !car.seats.passenger ? 'passenger' : null;
    if (!seat) { this.hud?.notify('This car is full.'); return false; }
    if (this.net && !(await this.net.claim(car, seat))) { this.hud?.notify('Someone just got in.'); return false; }
    car.seats[seat] = this.me.pid; this.mine = { car, seat };
    P.inCar = true; P.body.vel.set(0, 0, 0); P.character.stopEmote?.();
    this.trans = { kind: 'in', t: 0, from: P.body.pos.clone(), fromYaw: P.yaw ?? P.character.root.rotation.y };
    car.body.cycleDoor(DOOR_SIDE[seat], GET_IN.slide);
    if (seat === 'driver') { car.simByMe = true; this.audio?.engineStart?.(); }
    this.hud?.notify(seat === 'driver' ? 'W/S to drive · A/D to steer · Space handbrake · E to get out' : 'You’re riding along. Press E to get out.');
    return true;
  }
  // get out: the door opens and you climb out (instantly if you're bailing out of a sinking car)
  exit(now = false) {
    if (!this.mine || (this.trans && !now)) return false;
    const { car, seat } = this.mine;
    if (now) return this.finishExit();
    car.body.cycleDoor(DOOR_SIDE[seat], GET_OUT.slide + 0.15);
    this.trans = { kind: 'out', t: 0 };
    return true;
  }
  finishExit() {
    const { car, seat } = this.mine, P = this.player;
    P.body.pos.copy(this.doorSpot(car, seat)); P.body.vel.set(0, 0, 0); P.inCar = false;
    P.yaw = this.doorYaw(car, seat) + Math.PI;
    const ch = P.character; ch.root.visible = true; ch.root.scale.setScalar(1);
    car.seats[seat] = null; this.net?.release(car, seat);
    if (seat === 'driver') this.audio?.engineStop?.();
    this.mine = null; this.trans = null;
    return true;
  }
  // put a character into a seat (pose weight w: 0 standing at the door … 1 seated)
  place(ch, car, seat, w, standAt = null, yawFrom = null) {
    const yaw = yawFrom == null ? car.yaw : angLerp(yawFrom, car.yaw, w);
    ch.root.rotation.set(0, yaw, 0);
    ch.root.scale.setScalar(1 + (SEAT_SCALE - 1) * w);
    const stand = seatPose(ch, yaw, 0, seat === 'driver').clone();       // hips over the feet when standing
    const off = seatPose(ch, yaw, w, seat === 'driver');
    const hip = car.seatWorld(seat);
    if (standAt && w < 1) {
      const from = standAt.clone().add(stand);
      hip.lerpVectors(from, hip, w); hip.y += Math.sin(Math.PI * w) * 0.12;   // duck in under the roof
    }
    ch.root.position.copy(hip).sub(off);
    ch.root.updateMatrixWorld(true);
  }
  update(dt) {
    const P = this.player, I = this.input;
    for (const car of this.cars.values()) {
      const iDrive = this.mine?.car === car && this.mine.seat === 'driver';
      const atWheel = iDrive && !this.trans;
      if (iDrive || (car.simByMe && (car.sinking || Math.abs(car.speed) > 0.3 || !car.onGround) && !car.seats.driver)) {
        // refuel + repair at a pump
        if (atWheel && I.down('KeyF') && this.nearPump(car) && Math.abs(car.speed) < 2 && (car.fuel < 1 || car.dented)) {
          car.fuel = Math.min(1, car.fuel + dt / REFUEL_SECONDS); this.refueling = true;
          if (car.dented && (car.repairT += dt) >= REPAIR_SECONDS) { car.body.repair(); car.repairT = 0; car.rv++; this.net?.repaired(car); this.hud?.notify('Repaired! 🔧'); }
        } else { this.refueling = false; car.repairT = 0; }
        car.drive(dt, atWheel ? I : null);
        if (car.sinking) this.sinkStep(car, dt, true);
        this.net?.send(car);
      } else if (car.target) {                                            // someone else drives: follow smoothly
        const t = car.target, k = 1 - Math.exp(-dt * 10);
        if (car.pos.distanceTo(t.pos) > 15) car.pos.copy(t.pos); else car.pos.lerp(t.pos, k);
        const dy = Math.atan2(Math.sin(t.yaw - car.yaw), Math.cos(t.yaw - car.yaw)); car.yaw += dy * k;
        car.pitch += (t.pitch - car.pitch) * k; car.roll += (t.roll - car.roll) * k; car.speed = t.speed; car.steer += (t.steer - car.steer) * k; car.fuel = t.fuel;
        if (car.sinking) this.sinkStep(car, dt, false);
        car.updateVisual(dt);
      }
      car.body.update(dt);
      // a car that's been left away from its parking spot (or sunk) for 30 s comes back there, repaired and fuelled
      const away = !car.seats.driver && !car.seats.passenger && (car.sinking || car.pos.distanceTo(car.home.pos) > 6 || car.dented);
      car.awayT = away ? (car.awayT || 0) + dt : 0;
      if (car.awayT >= 30) {
        car.awayT = 0; car.respawn(); car.body.repair(); car.fuel = 1; car.rv++; car.simByMe = false; car.target = null;
        this.net?.send(car, true); this.net?.repaired(car);          // position + 'not sinking' first, then the repair
      }
    }
    // me: getting in, sitting, getting out
    if (this.mine) {
      const { car, seat } = this.mine, ch = P.character, tr = this.trans;
      if (car.sinking && seat && (car.sinking.kick = (car.sinking.kick || 0) + dt) > 1.6 && !(tr?.kind === 'out')) {
        this.finishExit(); this.hud?.notify('Your car sank! Swim up to the surface. 🌊', 4); return;
      }
      if (tr?.kind === 'in') {
        tr.t += dt;
        const spot = this.doorSpot(car, seat), dyaw = this.doorYaw(car, seat);
        if (tr.t < GET_IN.walk) {                                         // walk up to the door
          const a = ease(tr.t / GET_IN.walk), p = tr.from.clone().lerp(spot, a);
          ch.root.scale.setScalar(1); ch.root.position.copy(p); ch.root.rotation.y = angLerp(tr.fromYaw, dyaw, a);
          ch.animate(dt, tr.from.distanceTo(spot) / GET_IN.walk, true);
        } else {                                                          // turn and slide into the seat
          const b = ease((tr.t - GET_IN.walk) / (GET_IN.slide - GET_IN.walk));
          ch.animate(dt, 0, true); this.place(ch, car, seat, b, spot, dyaw);
          if (tr.t >= GET_IN.slide) this.trans = null;
        }
        P.body.pos.copy(ch.root.position);
      } else if (tr?.kind === 'out') {
        tr.t += dt;
        const spot = this.doorSpot(car, seat), b = 1 - ease(tr.t / GET_OUT.slide);
        ch.animate(dt, 0, true); this.place(ch, car, seat, b, spot, this.doorYaw(car, seat));
        P.body.pos.copy(ch.root.position);
        if (tr.t >= GET_OUT.slide) { this.finishExit(); return; }
      } else {
        ch.animate(dt, 0, true); this.place(ch, car, seat, 1);
        P.body.pos.copy(car.seatWorld(seat));
      }
      ch.root.visible = !this.cam.firstPerson || !!tr;
      // camera swings round behind the car
      const want = car.yaw + Math.PI; let d = want - this.cam.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(car.speed) > 1.5) this.cam.yaw += d * (1 - Math.exp(-dt * 2.2));
      if (seat === 'driver') { if (car.sinking) this.audio?.engineStop?.(); else this.audio?.engine?.(car.speed, this.trans ? 0 : I.move().z, car.fuel > 0); }
    }
  }
  // bubbles and rings while a car goes under; it's brought back after a while
  sinkStep(car, dt, mine) {
    const S = car.sinking, W = this.world, lvl = W.water?.level; if (!S || lvl == null) return;
    S.t += dt; S.fx -= dt;
    if (S.fx <= 0 && S.t < 9) {
      S.fx = 0.18 + S.t * 0.04;
      const x = car.pos.x + (Math.random() - 0.5) * 2, z = car.pos.z + (Math.random() - 0.5) * 3;
      W.splashes?.spray(x, lvl, z, 6, 0.25 + Math.max(0, 1 - S.t / 9) * 0.3, 0.5);
      W.splashes?.ring(x, lvl, z, 0.9 * Math.max(0.3, 1 - S.t / 10), 1.2, 0.7);
    }
    if (mine && S.t > 15 && !car.seats.driver && !car.seats.passenger) {
      car.respawn(); car.body.repair(); car.rv++; car.simByMe = false; car.target = null; car.awayT = 0; this.net?.send(car, true); this.net?.repaired(car);
    }
  }
  // pose other players who are sitting in cars (after the multiplayer update has placed them)
  poseRemotes(mp) {
    if (!mp) return;
    for (const car of this.cars.values()) for (const seat of ['driver', 'passenger']) {
      const pid = car.seats[seat]; if (!pid || pid === this.me?.pid) continue;
      const rp = mp.remotes.get(pid); if (!rp?.ch?.model) continue;
      rp.s = 0; rp.g = 1;
      this.place(rp.ch, car, seat, 1);
      rp.pos.copy(rp.ch.root.position);
    }
  }
  // what the HUD should show
  status() {
    if (this.mine) {
      const c = this.mine.car, nearPump = this.nearPump(c) && Math.abs(c.speed) < 2;
      return { inCar: true, seat: this.mine.seat, speed: Math.abs(c.speed) * 3.6, fuel: c.fuel, health: c.body.health, dented: c.dented, nearPump, refueling: this.refueling, empty: c.fuel <= 0, sinking: !!c.sinking };
    }
    const car = this.nearest(this.player.body.pos, 4.5);
    if (!car) return { inCar: false };
    const sunk = this.underWater(car);
    return { inCar: false, near: true, sunk, seatFree: sunk ? null : !car.seats.driver ? 'driver' : !car.seats.passenger ? 'passenger' : null };
  }
  // R when out of gas: a tow truck brings your car to the nearest gas station with a little fuel
  tow() {
    if (!this.mine || this.mine.seat !== 'driver' || this.trans) return;
    const car = this.mine.car;
    let best = null, bd = Infinity;
    for (const p of this.pumps) { const d = p.distanceTo(car.pos); if (d < bd) { bd = d; best = p; } }
    if (best) car.respawn({ pos: new THREE.Vector3(best.x + 4, this.groundAt(best.x + 4, best.y + 5, best.z), best.z), yaw: car.yaw }); else car.respawn();
    car.fuel = Math.max(car.fuel, 0.3);
    this.hud?.notify('A tow truck brought your car to the gas station.');
  }
}
