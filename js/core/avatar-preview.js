// A small turntable that shows a player's 3D character (profile and Settings → Avatar).
import * as THREE from 'three';
import { Character } from '../engine/character.js';

export function avatarPreview(host, avatar, { spin = true, facing = 0.4 } = {}) {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.1;
  r.setPixelRatio(Math.min(2, devicePixelRatio)); host.append(r.domElement);
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  cam.position.set(0, 1.3, 5.2); cam.lookAt(0, 0.95, 0);
  const pm = new THREE.PMREMGenerator(r), env = new THREE.Scene();
  env.background = new THREE.Color('#40506a'); env.add(new THREE.HemisphereLight('#dfe8ff', '#30302a', 3));
  scene.environment = pm.fromScene(env).texture;
  const key = new THREE.DirectionalLight('#ffffff', 2.6); key.position.set(2, 4, 3); scene.add(key);
  const rim = new THREE.DirectionalLight('#8fb4ff', 2); rim.position.set(-3, 2, -3); scene.add(rim);
  let ch = null;
  const set = av => { ch?.dispose(); ch = new Character(av); scene.add(ch.root); ch.root.rotation.y = facing; };
  set(avatar);
  const clock = new THREE.Clock();
  const resize = () => { const w = host.clientWidth || 300; r.setSize(w, w); cam.aspect = 1; cam.updateProjectionMatrix(); };
  resize(); addEventListener('resize', resize);
  let drag = null;
  r.domElement.addEventListener('pointerdown', e => { drag = e.clientX; });
  addEventListener('pointerup', () => { drag = null; });
  addEventListener('pointermove', e => { if (drag != null && ch) { ch.root.rotation.y += (e.clientX - drag) * 0.01; drag = e.clientX; } });
  let paused = false;
  const loop = () => { requestAnimationFrame(loop); const dt = clock.getDelta(); if (paused) return; if (ch) { ch.animate(dt, 0, true); if (drag == null && spin) ch.root.rotation.y += dt * 0.25; } r.render(scene, cam); };
  loop();
  return { set, get ready() { return ch?.ready; }, emote: id => ch?.emote(id), pause: on => { paused = !!on; if (!on) clock.getDelta(); } };
}

