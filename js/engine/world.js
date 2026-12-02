// A whole world: renderer, sky, terrain, water, plants, weather, parts, lights and physics together.
// Used by the game (play.html) and Playerr Studio.
import * as THREE from 'three';
import { Renderer } from './renderer.js';
import { Environment } from './environment.js';
import { Terrain } from './terrain.js';
import { createWater } from './water.js';
import { Grass, Forest, windUniform } from './vegetation.js';
import { Weather } from './particles.js';
import { Splashes } from './splashes.js';
import { tickRipples } from './ripples.js';
import { Clouds } from './clouds.js';
import * as S from '../core/settings-store.js';
import { LightPool } from './lights.js';
import { Physics } from './physics.js';
import { buildPart, applyTransform, defaults } from './parts.js';
import { resolveQuality } from './quality.js';
import { NO_REFLECT, markNoReflect } from './gpu.js';
import { Joints } from './joints.js';

export const BASES = {
  baseplate: 'Grass baseplate', island: 'Tropical island (open world)', alpine: 'Alpine valley (open world)',
  desert: 'Desert canyon (open world)', flat: 'Sculptable land (shape it with ⛰ Terrain)', ocean: 'Open ocean', city: 'Flat city ground', void: 'Empty sky',
};

export class World {
  constructor(canvas, def, { mode = 'play' } = {}) {
    this.canvas = canvas; this.def = normalise(def); this.mode = mode;
    this.q = resolveQuality();
    this.parts = new Map();    // id → { data, mesh, collider }
    this.dynamic = new Set();
    this.t = 0;
  }
  async init(progress = () => {}) {
    const d = this.def, q = this.q;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.1, 12000);
    this.camera.layers.enable(2); this.camera.layers.enable(NO_REFLECT);
    this.renderer = await Renderer.create(this.canvas, q);
    this.canvas = this.renderer.canvas;
    progress(0.1, 'Lighting the sky…');
    if (d.env.bloom != null) { this.renderer.bloomK = d.env.bloom; const b = this.renderer.bloom; if (b) typeof b.strength === 'number' ? b.strength = 0.32 * d.env.bloom : b.strength.value = 0.32 * d.env.bloom; }
    this.env = new Environment(this.scene, this.renderer, q, d.env);
    await frame();
    progress(0.25, 'Shaping the land…');
    const base = d.base;
    if (['island', 'alpine', 'desert', 'flat', 'airfield'].includes(base)) {
      this.terrain = new Terrain({ type: base, seed: d.env.seed ?? 7, flats: d.env.flats || [], segments: base === 'flat' ? Math.min(q.terrainSeg, 300) : base === 'airfield' ? Math.max(q.terrainSeg, 280) : q.terrainSeg, sculpt: d.env.sculpt, paint: d.env.paint, ...(d.env.snow != null ? { snow: d.env.snow } : {}), tint: d.env.tint });
      this.scene.add(this.terrain.mesh);
    }
    const waterLevel = base === 'alpine' || base === 'flat' || base === 'airfield' ? this.terrain.water : base === 'desert' ? null : base === 'island' || base === 'ocean' || d.env.water != null ? (d.env.water ?? 0) : null;
    if (waterLevel != null && d.env.water !== false) this.water = createWater(this.scene, q, { level: waterLevel, ...(base === 'airfield' ? { size: 26000 } : {}), color: d.env.sea ? new THREE.Color(d.env.sea).getHex() : base === 'alpine' ? 0x0d3b40 : 0x0b3d4c });
    if (base === 'baseplate') this.addPart({ ...defaults('box'), id: '__baseplate', name: 'Baseplate', locked: true, pos: [0, -0.5, 0], size: [512, 1, 512], material: 'grass', color: '#7fa34f' });
    if (base === 'city') this.addPart({ ...defaults('box'), id: '__baseplate', name: 'Ground', locked: true, pos: [0, -0.5, 0], size: [600, 1, 600], material: 'asphalt', color: '#5a5d63', wet: d.env.weather === 'rain', reflectance: d.env.weather === 'rain' ? 0.5 : 0 });
    await frame();
    progress(0.45, 'Growing trees…');
    if (this.terrain) {
      const v = d.env.veg || {};
      const k = this.mode === 'studio' ? 0.5 : 1;
      this.forest = new Forest(this.scene, this.terrain, {
        broad: Math.round((v.broad ?? (base === 'island' ? 700 : 0)) * q.trees * k), pine: Math.round((v.pine ?? (base === 'alpine' ? 1400 : 0)) * q.trees * k),
        rocks: Math.round((v.rocks ?? (base === 'flat' ? 0 : 160)) * q.trees * k), seed: d.env.seed ?? 3, shadows: q.shadows, palm: Math.round((v.palm ?? 0) * q.trees * k), leaf: v.leaf, frost: v.frost, spots: v.spots,
      });
    }
    this.physics = new Physics({ terrain: this.terrain, water: this.water, voidY: d.env.voidY ?? -120, gravity: d.env.gravity ?? 24 });
    if (this.forest) this.physics.poles.push(...this.forest.trunks);
    this.lights = new LightPool(this.scene, q.lights);
    progress(0.65, 'Building…');
    let i = 0;
    for (const p of d.parts) { this.addPart(p); if (++i % 200 === 0) await frame(); }
    for (const pc of this.parts.values()) if (pc.collider === true) pc.collider = this.physics.add(pc.mesh, pc.data);
    if (this.terrain && this.mode === 'play') {
      this.grass = new Grass(this.scene, this.terrain, q.grass * (d.env.veg?.grass ?? 1), q.preset === 'ultra' ? 70 : 56);
      if (this.grass.mesh && d.env.tint?.blade) this.grass.mesh.material.color.set(d.env.tint.blade);
      this.grass.blocked = (x, y, z) => this.physics.covers(x, y, z);
    }
    this.weather = new Weather(this.scene, d.env.weather, q);
    if (this.mode === 'play') this.joints = new Joints(this);     // motors, hinges, ropes, springs (part.joint)
    this.splashes = new Splashes(this.scene, q.preset);
    if (S.get('clouds')) this.clouds = new Clouds(this.scene, { quality: q.preset, coverage: d.env.clouds ?? { desert: 0.18, city: 0.8, alpine: 0.38, void: 0.5 }[base] ?? 0.45 });
    // indoor worlds: the sky shouldn't light the inside as strongly as the outside
    if (d.env.ibl != null) {
      const seen = new Set();
      this.scene.traverse(o => { if (!o.isMesh) return; for (const m of [].concat(o.material)) if (m && !seen.has(m)) { seen.add(m); m.envMapIntensity = (m.envMapIntensity ?? 1) * d.env.ibl; } });
      this.env.hemi.intensity *= d.env.ibl;
    }
    this.renderer.setup(this.scene, this.camera);
    this.renderer.setSun(this.env.sun);
    this.renderer.isDay = () => this.env.elev > 8 && !this.under;
    progress(0.85, 'Polishing reflections…');
    await frame();
    if (this.renderer.webgpu) await this.renderer.r.compileAsync(this.scene, this.camera).catch(e => console.warn('[Playerr] shader warm-up', e));
    else this.renderer.r.compile(this.scene, this.camera);
    progress(1, 'Ready');
  }
  addPart(p) {
    const data = { ...defaults(p.shape || 'box'), ...p };
    this.reflCount ??= { n: 0 };
    const mesh = buildPart(data, { q: this.q, reflCount: this.reflCount, maxRefl: this.q.refl === 'high' ? 3 : 2 });
    markNoReflect(mesh);
    this.scene.add(mesh);
    const entry = { data, mesh, collider: null, light: null };
    this.parts.set(data.id, entry);
    if (this.physics) entry.collider = this.physics.add(mesh, data);
    else entry.collider = true;                // added once physics exists (during init)
    if (data.light) entry.light = this.lights?.add(mesh.position, data.light.color || '#ffd9a0', data.light.intensity ?? 25, data.light.range ?? 18);
    if (data.anchored === false) this.dynamic.add(entry);
    // helipads get their markings and edge lights; in Studio, Helicopter and Yacht blocks show the real thing
    if (data.pad) import('./crafts.js').then(m => { if (this.parts.get(data.id)?.mesh === mesh) m.padDecor(mesh, data.size, data.shape === 'cylinder'); }).catch(e => console.warn('[Playerr] helipad', e));
    if ((data.heli || data.yacht) && this.mode === 'studio') {
      mesh.material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material).clone(); mesh.material.visible = false;
      import('./crafts.js').then(m => { if (this.parts.get(data.id)?.mesh !== mesh) return; const g = m.craftModel(data.heli ? 'heli' : 'yacht', data.color); g.position.y = -data.size[1] / 2 + (data.yacht ? 1.6 : 0); mesh.add(g); }).catch(e => console.warn('[Playerr] preview', e));
    }
    // Studio: a Car part shows the real car model (the block stays as an invisible, clickable box)
    if (data.car && this.mode === 'studio') {
      mesh.material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material).clone(); mesh.material.visible = false;
      import('./vehicles.js').then(m => m.carModel(data.color)).then(model => {
        if (this.parts.get(data.id)?.mesh !== mesh) return;              // removed or rebuilt meanwhile
        model.position.y = -data.size[1] / 2; mesh.add(model);
      }).catch(e => console.warn('[Playerr] car preview', e));
    }
    return entry;
  }
  removePart(id) {
    const e = this.parts.get(id); if (!e) return;
    e.mesh.traverse(o => o.userData.reflector && o.dispose?.());
    if (e.mesh.children.some(c => c.userData.reflector)) this.reflCount.n--;
    this.scene.remove(e.mesh); e.mesh.geometry.dispose();
    if (e.collider && e.collider !== true) this.physics.remove(e.collider);
    if (e.light) this.lights.remove(e.light);
    this.dynamic.delete(e); this.parts.delete(id);
  }
  // change a part; rebuilds the mesh if its look changed, otherwise just moves it
  updatePart(id, props) {
    const e = this.parts.get(id); if (!e) return null;
    const lookKeys = ['size', 'shape', 'color', 'material', 'transparency', 'reflectance', 'light', 'shadow'];
    const rebuild = lookKeys.some(k => k in props && JSON.stringify(props[k]) !== JSON.stringify(e.data[k]));
    const data = { ...e.data, ...props };
    if (rebuild) { this.removePart(id); return this.addPart(data); }
    e.data = data; applyTransform(e.mesh, data); e.mesh.userData.part = data;
    if (e.collider && e.collider !== true) { e.collider.part = data; this.physics.refresh(e.collider); }
    if (e.light) e.light.pos.copy(e.mesh.position);
    if (data.anchored === false) this.dynamic.add(e); else this.dynamic.delete(e);
    return e;
  }
  findByName(name) { for (const e of this.parts.values()) if (e.data.name === name) return e; return null; }
  allByName(name) { return [...this.parts.values()].filter(e => e.data.name === name); }
  spawnPoint() {
    const sp = [...this.parts.values()].find(e => e.data.shape === 'spawn');
    if (sp) return new THREE.Vector3(sp.data.pos[0], sp.data.pos[1] + sp.data.size[1] / 2 + 0.05, sp.data.pos[2]);
    const s = this.def.spawn || [0, 0, 0];
    const v = new THREE.Vector3(...s);
    if (this.terrain) v.y = Math.max(v.y, this.terrain.heightAt(v.x, v.z) + 0.5);
    else if (!this.def.spawn) v.y = 2;
    return v;
  }
  // loose (unanchored) parts fall and settle
  stepDynamic(dt) {
    for (const e of this.dynamic) {
      const d = e.data; d._vy = (d._vy || 0) - this.physics.gravity * dt;
      const half = d.size[1] / 2, p = e.mesh.position;
      let ground = this.terrain ? this.terrain.heightAt(p.x, p.z) : -1e9;
      const down = this.physics.raycast(new THREE.Vector3(p.x, p.y - half + 0.05, p.z), new THREE.Vector3(0, -1, 0), 50);
      if (down < 50) ground = Math.max(ground, p.y - half + 0.05 - down);
      p.y += d._vy * dt;
      if (p.y - half <= ground) { p.y = ground + half; d._vy = 0; }
      d.pos = [p.x, p.y, p.z];
      if (e.collider && e.collider !== true) this.physics.refresh(e.collider);
      if (p.y < this.physics.voidY) this.removePart(d.id);
    }
  }
  update(dt, focus) {
    this.t += dt; this.windT = (this.windT || 0) + dt * (this.windScale ?? 1); windUniform.value = this.windT; tickRipples(this.t);
    this.env.update(focus, this.camera.position.distanceTo(focus));
    this.clouds?.update(dt, this.camera.position, this.env);
    this.renderer.cinematic?.update(this.camera, this.env);
    this.renderer.volumetric?.update(this.env);
    this.water?.update(this.t, this.env.sunDir, focus);
    this.grass?.update(focus);
    this.weather?.update(this.t, this.camera.position);
    this.splashes?.update(dt, this.camera.position, this.water, this.def.env.weather === 'rain' && this.q.particles);
    this.lights.update(dt, this.camera.position);
    if (this.dynamic.size) this.stepDynamic(dt);
    const under = this.water && this.camera.position.y < this.water.level - 0.1;
    if (under !== this.under) { this.under = under; this.env.applyFog(under); }
  }
  render(dt) { this.renderer.render(dt); }
  // world data for saving (Studio)
  serialize() {
    const parts = [...this.parts.values()].filter(e => !e.data.locked).map(e => { const { _vy, ...d } = e.data; return d; });
    return { base: this.def.base, env: this.def.env, spawn: this.def.spawn, parts, cars: this.def.cars, crafts: this.def.crafts || [], ...(this.def.airport ? { airport: true } : {}), folders: this.def.folders || [], gui: this.def.gui || [], tools: this.def.tools || [] };
  }
}
const frame = () => new Promise(r => requestAnimationFrame(() => r()));
function normalise(def = {}) {
  return { base: def.base || 'baseplate', env: { time: 14, weather: 'clear', ...(def.env || {}) }, parts: Array.isArray(def.parts) ? def.parts : Object.values(def.parts || {}), spawn: def.spawn, script: def.script || '', airport: def.airport || null, cars: Array.isArray(def.cars) ? def.cars : [], crafts: Array.isArray(def.crafts) ? def.crafts : Object.values(def.crafts || {}), folders: Array.isArray(def.folders) ? def.folders : [],
    gui: Array.isArray(def.gui) ? def.gui : Object.values(def.gui || {}), tools: Array.isArray(def.tools) ? def.tools : Object.values(def.tools || {}) };   // Studio → UI: screen layout and starter tools
}
