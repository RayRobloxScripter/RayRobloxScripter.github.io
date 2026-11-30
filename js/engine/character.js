// Realistic animated characters (skinned, motion-captured Mixamo rigs from the three.js examples).
// Michelle borrows the Vanguard's walk cycle; every character can do every emote (see EMOTES).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { asset, assetBackup } from '../core/config.js';
import { SKINS, applyFinish, addAccessories, updateAccessories } from './skins.js';

export const AVATARS = {
  soldier: { label: 'Vanguard', file: 'models/gltf/Soldier.glb' },
  michelle: { label: 'Michelle', file: 'models/gltf/Michelle.glb' },
  xbot: { label: 'X Bot', file: 'models/gltf/Xbot.glb' },
  // detailed characters shipped in assets/models/chars (Mixamo / Ready Player Me rigs, from the Babylon.js asset library)
  avatar: { label: 'Riley', file: 'models/chars/avatar.glb' },
  vegas: { label: 'Big Vegas', file: 'models/chars/vegas.glb' },
  clown: { label: 'Clown', file: 'models/chars/clown.glb' },
  goblin: { label: 'Goblin', file: 'models/chars/goblin.glb', height: 0.82 },
};
// bone names differ slightly between rigs ("mixamorig:Hips", "mixamorigHips", "Hips"): compare without the prefix
const boneKey = n => String(n).replace(/^mixamorig:?/i, '');
const findBone = (root, key) => { let hit = null; root.traverse(o => { if (!hit && o.isBone && boneKey(o.name) === key) hit = o; }); return hit; };
// Emotes work on every character: each comes from whichever model has it and is carried across
// to the others (same world-space matching as the walk cycle). "Additive" ones play on top of
// standing idle (a nod, a slumped sad pose); full ones take over the whole body (dancing).
export const EMOTES = [
  { id: 'dance', label: 'Dance', icon: '💃', src: 'michelle', clip: 'SambaDance' },
  { id: 'nod', label: 'Nod', icon: '👍', src: 'xbot', clip: 'agree', additive: true },
  { id: 'shake', label: 'Shake head', icon: '🙅', src: 'xbot', clip: 'headShake', additive: true },
  { id: 'sad', label: 'Sad', icon: '😢', src: 'xbot', clip: 'sad_pose', additive: true, pose: true },
  { id: 'sneak', label: 'Sneak', icon: '🥷', src: 'xbot', clip: 'sneak_pose', additive: true, pose: true },
  // made in code (see poseClip): arm poses on top of standing idle. `price` = sold in the Shop for coins.
  { id: 'wave', label: 'Wave', icon: '👋', gen: 'wave' },
  { id: 'point', label: 'Point', icon: '👉', gen: 'point' },
  { id: 'clap', label: 'Clap', icon: '👏', gen: 'clap' },
  { id: 'cheer', label: 'Cheer', icon: '🙌', gen: 'cheer', price: 150 },
  { id: 'salute', label: 'Salute', icon: '🫡', gen: 'salute', price: 100 },
  { id: 'shrug', label: 'Shrug', icon: '🤷', gen: 'shrug', price: 100 },
  { id: 'flex', label: 'Flex', icon: '💪', gen: 'flex', price: 200 },
  { id: 'dab', label: 'Dab', icon: '😎', gen: 'dab', price: 250 },
];
// emotes everyone has, and the paid ones (owned = ownedAvatars/<pid>/emote_<id>, bought in the Shop)
export const FREE_EMOTES = EMOTES.filter(e => !e.price).map(e => e.id);
export const emoteItem = id => 'emote_' + id;
// Arm poses for the code-made emotes. Each returns where the upper arm and forearm point, as
// [right, up, forward] in the character's own frame, for side = 1 (right arm) or -1 (left arm; "right" is mirrored).
const DOWN = [0.18, -1, 0.05];
const POSES = {
  wave: { dur: 1.2, arms: (t, side) => side > 0 ? [[0.6, 0.8, 0.1], [0.4 * Math.sin(t * Math.PI * 2 / 0.6), 1, 0.15]] : [DOWN, DOWN] },
  point: { dur: 1, arms: (t, side) => side > 0 ? [[0.1, 0.15, 1], [0.05, 0.12, 1]] : [DOWN, DOWN] },
  clap: { dur: 0.5, arms: t => { const k = (Math.sin(t * Math.PI * 2 / 0.5) + 1) / 2; return [[0.25, -0.35, 0.9], [0.55 - 0.75 * k, 0.25, 0.8]]; } },
  cheer: { dur: 0.8, arms: t => { const k = Math.sin(t * Math.PI * 2 / 0.8); return [[0.35, 0.8 + 0.25 * k, 0.05], [0.12, 1, 0.08]]; } },
  salute: { dur: 1, arms: (t, side) => side > 0 ? [[0.75, 0.15, 0.55], [-0.75, 0.55, 0.15]] : [DOWN, DOWN] },
  shrug: { dur: 1.6, arms: t => { const k = Math.min(1, Math.sin(Math.min(1, t / 0.8) * Math.PI / 2)); return [[0.35, -0.9, 0.15], [0.3 + 0.35 * k, 0.05 + 0.25 * k, 0.8]]; } },
  flex: { dur: 1, arms: t => { const k = Math.sin(t * Math.PI * 2); return [[1, 0.05, 0], [0.15 + 0.1 * k, 1, 0.25]]; } },
  dab: { dur: 1, arms: (t, side) => side > 0 ? [[0.8, 0.55, 0.2], [0.8, 0.6, 0.15]] : [[-0.6, 0.45, 0.6], [-0.7, 0.5, -0.1]] },
};
const loader = new GLTFLoader();
loader.setDRACOLoader(new DRACOLoader().setDecoderPath('/assets/draco/'));   // the goblin is Draco-compressed
const bases = {};
function loadGLB(file) {
  return new Promise((res, rej) => loader.load(asset(file), res, undefined, () => loader.load(assetBackup(file), res, undefined, rej)));
}
async function base(model) {
  if (!AVATARS[model]) model = 'soldier';
  if (!bases[model]) bases[model] = loadGLB(AVATARS[model].file).then(g => {
    g.scene.traverse(o => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach(m => { m.envMapIntensity = 0.9; if (m.roughness !== undefined) m.roughness = Math.max(0.35, m.roughness); });
      }
    });
    return g;
  });
  return bases[model];
}
// Locomotion clips (rotation-only, so they fit any of the rigs)
let clipsPromise;
function locomotion() {
  clipsPromise ??= base('soldier').then(g => {
    const pick = n => g.animations.find(a => a.name === n);
    const clean = c => { const k = c.clone(); k.tracks = k.tracks.filter(t => t.name.endsWith('.quaternion')); return k; };
    return { idle: clean(pick('Idle')), walk: clean(pick('Walk')), run: clean(pick('Run')) };
  });
  return clipsPromise;
}
// Michelle's bones are oriented differently from the Vanguard's, so copying rotations flips her.
// Both models include a reference T-pose, so we line the two skeletons up in world space at that
// T-pose and carry every animation frame across bone by bone. X Bot ships its own idle/walk/run clips.
const fitted = new Map();
const quatOnly = c => { const k = c.clone(); k.tracks = k.tracks.filter(t => t.name.endsWith('.quaternion')); return k; };
function skeletonInfo(scene) {
  scene.updateMatrixWorld(true);
  const bones = [];
  scene.traverse(o => { if (o.isBone) bones.push(o); });
  const info = new Map();
  for (const b of bones) info.set(boneKey(b.name), { bone: b, real: b.name, parent: b.parent?.isBone ? boneKey(b.parent.name) : null, rest: b.quaternion.clone(), pos: b.getWorldPosition(new THREE.Vector3()), outer: b.parent?.isBone ? null : b.parent.getWorldQuaternion(new THREE.Quaternion()) });
  // which way the model faces: its left hip is on its left
  const L = findBone(scene, 'LeftUpLeg'), R = findBone(scene, 'RightUpLeg');
  const side = L && R ? L.getWorldPosition(new THREE.Vector3()).sub(R.getWorldPosition(new THREE.Vector3())) : new THREE.Vector3(1, 0, 0);
  const forward = new THREE.Vector3(-side.z, 0, side.x).normalize();
  return { bones: bones.map(b => boneKey(b.name)), info, forward };
}
// world rotations of every bone, given a function that returns each bone's local rotation
function worlds(sk, local) {
  const w = new Map();
  for (const n of sk.bones) { const i = sk.info.get(n), parent = i.parent ? w.get(i.parent) : i.outer; w.set(n, parent.clone().multiply(local(n))); }
  return w;
}
function firstFrame(clip) {
  const m = new Map();
  for (const t of clip.tracks) if (t.name.endsWith('.quaternion')) m.set(boneKey(t.name.split('.')[0]), new THREE.Quaternion().fromArray(t.values, 0));
  return m;
}
function retarget(clip, src, dst, srcT, dstT, fps = 30) {
  const sk = srcT, interp = new Map();
  for (const t of clip.tracks) if (t.name.endsWith('.quaternion')) interp.set(boneKey(t.name.split('.')[0]), t.createInterpolant());
  const wsT = worlds(src, n => sk.get(n) || src.info.get(n).rest), wdT = worlds(dst, n => dstT.get(n) || dst.info.get(n).rest);
  // The two models may face different ways (the Vanguard faces -Z, Michelle +Z): turn the source's motion
  // to the target's facing first, or every movement comes out mirrored.
  const face = new THREE.Quaternion().setFromUnitVectors(src.forward, dst.forward);
  const offset = new Map();
  for (const n of dst.bones) if (wsT.has(n)) offset.set(n, face.clone().multiply(wsT.get(n)).invert().multiply(wdT.get(n)));
  const frames = Math.max(2, Math.round(clip.duration * fps) + 1), times = new Float32Array(frames), vals = new Map(dst.bones.map(n => [n, new Float32Array(frames * 4)]));
  for (let f = 0; f < frames; f++) {
    const t = Math.min(clip.duration, f / fps); times[f] = t;
    const ws = worlds(src, n => { const ip = interp.get(n); return ip ? new THREE.Quaternion().fromArray(ip.evaluate(t)) : src.info.get(n).rest; });
    const wd = new Map();
    for (const n of dst.bones) {
      const i = dst.info.get(n), parentW = i.parent ? wd.get(i.parent) : i.outer;
      const w = offset.has(n) ? face.clone().multiply(ws.get(n)).multiply(offset.get(n)) : parentW.clone().multiply(i.rest);
      wd.set(n, w);
      parentW.clone().invert().multiply(w).normalize().toArray(vals.get(n), f * 4);
    }
  }
  return new THREE.AnimationClip(clip.name, clip.duration, dst.bones.map(n => new THREE.QuaternionKeyframeTrack(THREE.PropertyBinding.sanitizeNodeName(dst.info.get(n).real) + '.quaternion', times, vals.get(n))));
}
const tposeOf = g => { const t = g.animations.find(a => a.name === 'TPose'); return t ? firstFrame(t) : new Map(); };  // rest pose if none
const skCache = new WeakMap();
const skOf = g => { if (!skCache.has(g)) skCache.set(g, skeletonInfo(SkeletonUtils.clone(g.scene))); return skCache.get(g); };
const between = (clip, srcG, dstG) => retarget(clip, skOf(srcG), skOf(dstG), tposeOf(srcG), tposeOf(dstG));
async function clipsFor(model, targetGltf) {
  if (model === 'soldier') return locomotion();
  if (fitted.has(model)) return fitted.get(model);
  const job = (async () => {
    const own = n => targetGltf.animations.find(a => a.name.toLowerCase() === n);
    if (own('idle') && own('walk') && own('run')) return { idle: quatOnly(own('idle')), walk: quatOnly(own('walk')), run: quatOnly(own('run')) };
    const src = await base('soldier'), out = {};
    for (const [n, name] of [['idle', 'Idle'], ['walk', 'Walk'], ['run', 'Run']]) out[n] = between(src.animations.find(a => a.name === name), src, targetGltf);
    return out;
  })().catch(e => { console.warn('[Playerr] retarget failed', e); return locomotion(); });
  fitted.set(model, job);
  return job;
}
// A code-made emote: the character's own idle, with the arms posed (and moving) on top.
// Works on every rig: the poses are directions in the character's frame, turned into bone rotations here.
function poseClip(e, g, idle, fps = 30) {
  const P = POSES[e.gen], sk = skOf(g), info = sk.info;
  const U = new THREE.Vector3(0, 1, 0), F = sk.forward.clone(), L = new THREE.Vector3().crossVectors(U, F).normalize();
  const dirOf = ([r, u, f], side) => new THREE.Vector3().addScaledVector(L, -r * side).addScaledVector(U, u).addScaledVector(F, f).normalize();
  const restW = worlds(sk, n => info.get(n).rest);
  const chain = [];        // [upper arm, forearm] for each side, with the rest-pose direction each one points
  for (const [side, pre] of [[1, 'Right'], [-1, 'Left']]) {
    const a = pre + 'Arm', f = pre + 'ForeArm', h = pre + 'Hand';
    if (!info.has(a) || !info.has(f) || !info.has(h)) continue;
    chain.push({ side, bone: a, i: 0, rest: info.get(f).pos.clone().sub(info.get(a).pos).normalize() });
    chain.push({ side, bone: f, i: 1, rest: info.get(h).pos.clone().sub(info.get(f).pos).normalize() });
  }
  const driven = new Map(chain.map(c => [c.bone, c]));
  const interp = new Map();
  for (const t of idle?.tracks || []) if (t.name.endsWith('.quaternion')) interp.set(boneKey(t.name.split('.')[0]), t.createInterpolant());
  const frames = Math.round(P.dur * fps) + 1, times = new Float32Array(frames), vals = new Map(sk.bones.map(n => [n, new Float32Array(frames * 4)]));
  for (let fr = 0; fr < frames; fr++) {
    const t = fr / fps; times[fr] = t;
    const it = idle ? t % idle.duration : 0, w = new Map(), arms = { 1: P.arms(t, 1), '-1': P.arms(t, -1) };
    for (const n of sk.bones) {
      const i = info.get(n), parentW = i.parent ? w.get(i.parent) : i.outer, d = driven.get(n);
      let local;
      if (d) {
        const want = dirOf(arms[d.side][d.i], d.side);
        const world = new THREE.Quaternion().setFromUnitVectors(d.rest, want).multiply(restW.get(n));
        local = parentW.clone().invert().multiply(world).normalize();
      } else { const ip = interp.get(n); local = ip ? new THREE.Quaternion().fromArray(ip.evaluate(it)) : i.rest.clone(); }
      w.set(n, parentW.clone().multiply(local));
      local.toArray(vals.get(n), fr * 4);
    }
  }
  return new THREE.AnimationClip(e.id, P.dur, sk.bones.map(n => new THREE.QuaternionKeyframeTrack(THREE.PropertyBinding.sanitizeNodeName(info.get(n).real) + '.quaternion', times, vals.get(n))));
}
// emote clip for a character (downloads the source model the first time it's needed)
const emoteClips = new Map();
function emoteClip(id, model) {
  const key = model + '|' + id;
  if (emoteClips.has(key)) return emoteClips.get(key);
  const e = EMOTES.find(x => x.id === id);
  const job = (async () => {
    if (e.gen) { const g = await base(model), clips = await clipsFor(AVATARS[model] ? model : 'soldier', g); return poseClip(e, g, clips.idle); }
    const [srcG, dstG] = await Promise.all([base(e.src), base(model)]);
    const raw = srcG.animations.find(a => a.name === e.clip);
    if (!raw) return null;
    let clip = e.src === model ? quatOnly(raw) : between(raw, srcG, dstG);
    clip.name = e.id;
    if (e.additive) {
      THREE.AnimationUtils.makeClipAdditive(clip);
      if (e.pose) clip = THREE.AnimationUtils.subclip(clip, e.id, 2, 3, 30);   // hold the pose
    }
    return clip;
  })().catch(err => { console.warn('[Playerr] emote failed', err); emoteClips.delete(key); return null; });
  emoteClips.set(key, job);
  return job;
}
export const preload =(model = 'soldier') => Promise.all([base(model), locomotion()]);

export class Character {
  constructor({ m = 'soldier', c = '#ffffff', h = 1, s = '' } = {}) {
    if (SKINS[s]) m = SKINS[s].m;                   // a shop avatar is built on one of the base characters
    this.skin = SKINS[s] ? s : null;
    this.cfg = { m: AVATARS[m] ? m : 'soldier', c, h: (Number(h) || 1) * (AVATARS[AVATARS[m] ? m : 'soldier'].height || 1) };
    this.root = new THREE.Group(); this.root.name = 'Character';
    this.state = 'idle'; this.ready = this.init();
  }
  async init() {
    const g = await base(this.cfg.m);
    const clips = await clipsFor(this.cfg.m, g);
    const model = SkeletonUtils.clone(g.scene);
    // scale to a real human height (180 cm × the avatar height setting)
    // measure from the skeleton (skinned meshes report misleading bounding boxes)
    model.updateMatrixWorld(true);
    let minY = Infinity, maxY = -Infinity; const v = new THREE.Vector3();
    model.traverse(o => { if (o.isBone) { o.getWorldPosition(v); minY = Math.min(minY, v.y); maxY = Math.max(maxY, v.y); } });
    if (!isFinite(minY)) { const box = new THREE.Box3().setFromObject(model); minY = box.min.y; maxY = box.max.y; }
    const h = ((maxY - minY) / 0.94) || 1.8;              // top bone is the head-top end ≈ 94% of full height
    const k = (1.8 * this.cfg.h) / h;
    model.scale.multiplyScalar(k); model.position.y = -(minY - h * 0.015) * k;
    // Make every character face +Z (the way the game moves it). Some models are exported facing -Z,
    // which made them moonwalk. The toes point forward, so compare foot → toe.
    const foot = findBone(model, 'LeftFoot'), toe = findBone(model, 'LeftToeBase');
    if (foot && toe) {
      model.updateMatrixWorld(true);
      const a = foot.getWorldPosition(new THREE.Vector3()), b = toe.getWorldPosition(new THREE.Vector3());
      if (b.z - a.z < 0) model.rotation.y += Math.PI;
    }
    this.model = model; this.root.add(model);
    this.tint(this.cfg.c);
    if (this.skin) { applyFinish(model, SKINS[this.skin].finish); addAccessories(this, this.skin); }
    this.mixer = new THREE.AnimationMixer(model);
    this.actions = {};
    for (const [n, clip] of Object.entries(clips)) { const a = this.mixer.clipAction(clip); a.enabled = true; a.setEffectiveWeight(n === 'idle' ? 1 : 0); a.play(); this.actions[n] = a; }
    this.weights = { idle: 1, walk: 0, run: 0 };
    return this;
  }
  tint(hex) {
    if (!this.model) return;
    const c = new THREE.Color(hex || '#ffffff');
    this.model.traverse(o => {
      if (!o.isMesh) return;
      o.material = Array.isArray(o.material) ? o.material.map(m => m.clone()) : o.material.clone();
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (/Visor/i.test(m.name)) return; m.color = new THREE.Color(1, 1, 1).lerp(c, 0.55); });
    });
  }
  // speed in m/s along the ground; grounded / swimming flags
  animate(dt, speed, grounded = true, swimming = false) {
    if (!this.mixer) return;
    let target = { idle: 1, walk: 0, run: 0 };
    if (this.emoting && this.emoteFull && speed < 0.3) target = { idle: 0, walk: 0, run: 0 };
    else if (swimming) target = { idle: 0, walk: 0.3, run: 0.7 };
    else if (!grounded) target = { idle: 0.6, walk: 0.4, run: 0 };
    else if (speed > 0.25) { const t = THREE.MathUtils.clamp((speed - 3) / 3.5, 0, 1); target = { idle: 0, walk: 1 - t, run: t }; }
    if (speed > 0.3 && this.emoting) this.stopEmote();
    const k = 1 - Math.exp(-dt * 10);
    for (const n of ['idle', 'walk', 'run']) { this.weights[n] += (target[n] - this.weights[n]) * k; this.actions[n].setEffectiveWeight(this.weights[n]); }
    // match foot speed to ground speed (walk clip ≈ 1.6 m/s, run ≈ 5.6 m/s)
    this.actions.walk.timeScale = THREE.MathUtils.clamp(speed / 1.6, 0.6, 2.2);
    this.actions.run.timeScale = THREE.MathUtils.clamp(speed / 5.6, 0.7, 1.6) * (swimming ? 0.6 : 1);
    this.mixer.update(dt);
    if (this.acc) updateAccessories(this, dt);
  }
  // play an emote by id ('dance', 'nod', 'shake', 'sad', 'sneak'); stops when the character moves
  async emote(id = 'dance') {
    await this.ready;
    const e = EMOTES.find(x => x.id === id); if (!e || !this.mixer) return false;
    const token = this.emoteToken = {};
    const clip = await emoteClip(id, this.cfg.m);
    if (!clip || token !== this.emoteToken) return false;
    this.stopEmote();
    const a = this.mixer.clipAction(clip);
    a.blendMode = e.additive ? THREE.AdditiveAnimationBlendMode : THREE.NormalAnimationBlendMode;
    a.reset().setLoop(THREE.LoopRepeat, Infinity).setEffectiveWeight(1).fadeIn(0.25).play();
    this.emoteAction = a; this.emoting = id; this.emoteFull = !e.additive;
    return true;
  }
  stopEmote() {
    this.emoteToken = null;
    this.emoteAction?.fadeOut(0.25);
    this.emoteAction = null; this.emoting = null; this.emoteFull = false;
  }
  dispose() { this.root.removeFromParent(); this.mixer?.stopAllAction(); }
}
