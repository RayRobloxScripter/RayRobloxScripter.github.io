// Pets: a little animal that follows you in every game (and everyone else sees it). Bought in the Avatar
// Shop, worn from there. Models: Kenney "Cube Pets" (CC0) in assets/models/pets — textured and animated
// (idle, walk, run, eat, dance, gesture-positive, gesture-negative).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { asset } from '../core/config.js';

const P = (id, name, icon, price, extra = {}) => [id, { id, name, icon, price, file: 'models/pets/animal-' + id + '.glb', ...extra }];
// price 0 = everyone has it. fly = floats beside you instead of walking.
export const PETS = Object.fromEntries([
  P('chick', 'Chick', '🐥', 0), P('bunny', 'Bunny', '🐰', 0),
  P('caterpillar', 'Caterpillar', '🐛', 100), P('pig', 'Piglet', '🐷', 150), P('cow', 'Calf', '🐮', 150),
  P('hog', 'Hog', '🐗', 200), P('beaver', 'Beaver', '🦫', 200), P('crab', 'Crab', '🦀', 200),
  P('dog', 'Puppy', '🐶', 250), P('cat', 'Kitten', '🐱', 250), P('bee', 'Bee', '🐝', 250, { fly: 1.5 }),
  P('fox', 'Fox', '🦊', 300), P('penguin', 'Penguin', '🐧', 300), P('koala', 'Koala', '🐨', 300), P('deer', 'Fawn', '🦌', 300),
  P('fish', 'Goldfish', '🐟', 300, { fly: 1.3 }), P('monkey', 'Monkey', '🐵', 350), P('parrot', 'Parrot', '🦜', 350, { fly: 1.7 }),
  P('panda', 'Panda', '🐼', 400), P('giraffe', 'Giraffe', '🦒', 400, { scale: 0.42 }), P('elephant', 'Elephant', '🐘', 450, { scale: 0.45 }),
  P('polar', 'Polar Bear', '🐻‍❄️', 450), P('lion', 'Lion', '🦁', 500), P('tiger', 'Tiger', '🐯', 500),
]);
export const petItem = id => 'pet_' + id;
export const FREE_PETS = Object.values(PETS).filter(p => !p.price).map(p => p.id);

const loader = new GLTFLoader(), jobs = {};
export function loadPet(id) {
  const p = PETS[id]; if (!p) return Promise.reject(new Error('Unknown pet'));
  jobs[id] ??= new Promise((res, rej) => loader.load(asset(p.file), res, undefined, rej)).then(g => {
    g.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; if (o.material?.map) o.material.map.anisotropy = 4; } });
    return g;
  });
  return jobs[id];
}

const _v = new THREE.Vector3(), _t = new THREE.Vector3();
// One pet following one player. owner() → { pos (feet), yaw, speed, emote } each frame.
export class Pet {
  constructor(scene, id, { physics = null, terrain = null } = {}) {
    this.id = id; this.def = PETS[id]; this.scene = scene; this.physics = physics; this.terrain = terrain;
    this.root = new THREE.Group(); this.root.visible = false; scene.add(this.root);
    this.pos = new THREE.Vector3(); this.yaw = 0; this.placed = false; this.idleT = 0; this.anim = '';
    this.ready = loadPet(id).then(g => {
      if (this.disposed) return;
      const model = g.scene.clone(true), s = this.def.scale ?? 0.5;
      model.scale.setScalar(s); this.root.add(model);
      this.mixer = new THREE.AnimationMixer(model);
      this.actions = Object.fromEntries(g.animations.map(c => [c.name, this.mixer.clipAction(c)]));
      this.play('idle');
    }).catch(e => console.warn('[Playerr] pet', id, e));
  }
  play(name, once = false) {
    if (!this.actions || this.anim === name || !this.actions[name]) return;
    const next = this.actions[name], prev = this.actions[this.anim];
    next.reset(); next.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); next.clampWhenFinished = once; next.fadeIn(0.2).play();
    prev?.fadeOut(0.2);
    this.anim = name; this.once = once;
  }
  ground(x, y, z) {
    let g = this.terrain ? this.terrain.heightAt(x, z) : -1e9;
    if (this.physics) { const d = this.physics.raycast(_v.set(x, y + 1.5, z), _t.set(0, -1, 0), 6, true); if (d < 6) g = Math.max(g, y + 1.5 - d); }
    return g < -1e8 ? y : g;
  }
  // o = { pos, yaw, speed, emote, hidden }
  update(dt, o) {
    if (!o || this.disposed) return;
    this.mixer?.update(dt);
    this.root.visible = !o.hidden;
    // where it wants to be: just behind you and off to one side
    const side = this.def.fly ? 0.9 : 1.1, back = this.def.fly ? 0.8 : 1.3;
    _t.set(o.pos.x - Math.sin(o.yaw) * back + Math.cos(o.yaw) * side, o.pos.y, o.pos.z - Math.cos(o.yaw) * back - Math.sin(o.yaw) * side);
    if (!this.placed || this.pos.distanceTo(_t) > 25) { this.pos.copy(_t); this.placed = true; }
    const dx = _t.x - this.pos.x, dz = _t.z - this.pos.z, dist = Math.hypot(dx, dz);
    let moving = 0;
    if (dist > 0.35) {
      const speed = Math.min(dist * 3.2, Math.max(4, (o.speed || 0) + 2));
      const step = Math.min(dist, speed * dt);
      this.pos.x += dx / dist * step; this.pos.z += dz / dist * step; moving = speed;
      const want = Math.atan2(dx, dz); let d = want - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += d * Math.min(1, dt * 10);
    } else { let d = o.yaw - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += d * Math.min(1, dt * 3); }
    // height: walking pets stay on the ground, flying ones bob beside your shoulder
    if (this.def.fly) this.pos.y += (o.pos.y + this.def.fly + Math.sin(performance.now() / 420) * 0.15 - this.pos.y) * Math.min(1, dt * 6);
    else this.pos.y += (this.ground(this.pos.x, o.pos.y, this.pos.z) - this.pos.y) * Math.min(1, dt * 14);
    this.root.position.copy(this.pos); this.root.rotation.y = this.yaw;
    // animation: dance when you dance, walk / run to keep up, and little idle moments
    if (o.emote === 'dance' || o.emote === 'cheer') this.play('dance');
    else if (moving > 6) this.play('run');
    else if (moving > 0.2) this.play('walk');
    else {
      this.idleT += dt;
      if (this.once && this.actions?.[this.anim] && !this.actions[this.anim].isRunning()) this.play('idle');
      else if (this.anim === 'walk' || this.anim === 'run' || this.anim === 'dance') { this.play('idle'); this.idleT = 0; }
      else if (this.idleT > 7) { this.idleT = 0; this.play(['eat', 'gesture-positive', 'idle'][Math.floor(Math.random() * 3)], true); }
    }
  }
  // a trick on demand (P key)
  trick() { this.play(Math.random() < 0.5 ? 'gesture-positive' : 'dance', true); this.idleT = 0; }
  dispose() { this.disposed = true; this.mixer?.stopAllAction(); this.root.removeFromParent(); }
}

// A small turntable of one pet (the Shop)
export function petPreview(host) {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.setPixelRatio(Math.min(2, devicePixelRatio));
  host.append(r.domElement);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, 1, 0.1, 30);
  cam.position.set(0, 1.4, 4.2); cam.lookAt(0, 0.55, 0);
  scene.add(new THREE.HemisphereLight('#e8eeff', '#3a3530', 2.2));
  const key = new THREE.DirectionalLight('#ffffff', 2.4); key.position.set(2, 4, 3); scene.add(key);
  let pet = null, mixer = null, clock = new THREE.Clock(), spin = 0.5;
  const show = async (id, anim = 'idle') => {
    const g = await loadPet(id).catch(() => null); if (!g) return;
    if (pet) scene.remove(pet);
    pet = g.scene.clone(true); pet.scale.setScalar(1.05 * ((PETS[id].scale ?? 0.5) / 0.5)); scene.add(pet);
    mixer = new THREE.AnimationMixer(pet);
    const clip = g.animations.find(c => c.name === anim) || g.animations.find(c => c.name === 'idle');
    if (clip) mixer.clipAction(clip).play();
  };
  const resize = () => { const w = host.clientWidth || 200, h = host.clientHeight || w; r.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  resize(); addEventListener('resize', resize);
  const loop = () => { requestAnimationFrame(loop); const dt = clock.getDelta(); mixer?.update(dt); if (pet) pet.rotation.y += dt * spin; r.render(scene, cam); };
  loop();
  return { show };
}
