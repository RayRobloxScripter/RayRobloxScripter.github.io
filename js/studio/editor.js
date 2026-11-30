// Studio viewport: fly-around camera, click to select, move / rotate / scale gizmos, undo and redo.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { World } from '../engine/world.js';
import { defaults, clonePart } from '../engine/parts.js';
import { windUniform } from '../engine/vegetation.js';
import * as S from '../core/settings-store.js';

export class Editor extends EventTarget {
  constructor(canvas, def) {
    super();
    this.canvas = canvas; this.world = new World(canvas, def, { mode: 'studio' });
    this.selected = null; this.undoStack = []; this.redoStack = []; this.dirty = false;
  }
  async init(progress) {
    await this.world.init(progress);
    const w = this.world, cam = w.camera;
    const sp = w.spawnPoint();
    cam.position.set(sp.x + 22, sp.y + 16, sp.z + 26);
    this.orbit = new OrbitControls(cam, this.canvas);
    this.orbit.target.copy(sp); this.orbit.enableDamping = true; this.orbit.dampingFactor = 0.12; this.orbit.maxDistance = 2500; this.orbit.screenSpacePanning = true;
    this.gizmo = new TransformControls(cam, this.canvas);
    this.gizmo.setSize(0.9);
    this.gizmo.addEventListener('dragging-changed', e => { this.orbit.enabled = !e.value; if (e.value) this.snapshot(); else this.commitGizmo(); });
    w.scene.add(this.gizmo);
    this.applySnap(); S.onChange(() => this.applySnap());
    if (S.get('grid')) { this.grid = new THREE.GridHelper(512, 128, 0x4f8cff, 0x3a4150); this.grid.material.opacity = 0.25; this.grid.material.transparent = true; this.grid.position.y = 0.02; w.scene.add(this.grid); }
    // click to select
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let down = null;
    this.canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; });
    this.canvas.addEventListener('pointerup', e => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5 || this.gizmo.dragging) return;
      const r = this.canvas.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, cam);
      const meshes = [...w.parts.values()].filter(p => !p.data.locked).map(p => p.mesh);
      const hit = ray.intersectObjects(meshes, true)[0];
      let o = hit?.object; while (o && !o.userData.part) o = o.parent;
      this.select(o ? o.userData.part.id : null);
    });
    // keyboard fly (WASD/QE) when the viewport has focus
    this.keys = new Set();
    this.canvas.tabIndex = 0;
    this.canvas.addEventListener('keydown', e => this.keys.add(e.code));
    this.canvas.addEventListener('keyup', e => this.keys.delete(e.code));
    this.canvas.addEventListener('blur', () => this.keys.clear());
    this.clock = new THREE.Clock();
    cancelAnimationFrame(this.raf);
    const loop = () => { this.raf = requestAnimationFrame(loop); this.frame(); };
    loop();
  }
  frame() {
    const dt = Math.min(0.05, this.clock.getDelta()), w = this.world, cam = w.camera;
    const sp = (this.keys.has('ShiftLeft') ? 60 : 20) * dt;
    const f = new THREE.Vector3(); cam.getWorldDirection(f); const r = new THREE.Vector3().crossVectors(f, cam.up).normalize();
    const mv = new THREE.Vector3();
    if (this.keys.has('KeyW')) mv.add(f); if (this.keys.has('KeyS')) mv.sub(f);
    if (this.keys.has('KeyD')) mv.add(r); if (this.keys.has('KeyA')) mv.sub(r);
    if (this.keys.has('KeyE')) mv.y += 1; if (this.keys.has('KeyQ')) mv.y -= 1;
    if (mv.lengthSq() && !(this.keys.has('ControlLeft') || this.keys.has('MetaLeft'))) { mv.normalize().multiplyScalar(sp); cam.position.add(mv); this.orbit.target.add(mv); }
    this.orbit.update();
    w.t += dt; windUniform.value = w.t;
    const d = cam.position.distanceTo(this.orbit.target);
    w.env.update(this.orbit.target, d); w.water?.update(w.t, w.env.sunDir, this.orbit.target); w.lights.update(dt, cam.position);
    w.clouds?.update(dt, cam.position, w.env); w.renderer.cinematic?.update(cam, w.env); w.renderer.volumetric?.update(w.env);
    w.render(dt);
    this.dispatchEvent(new Event('frame'));
  }
  applySnap() {
    const s = Number(S.get('snap')), rs = Number(S.get('rotSnap'));
    this.gizmo?.setTranslationSnap(s || null); this.gizmo?.setRotationSnap(rs ? THREE.MathUtils.degToRad(rs) : null); this.gizmo?.setScaleSnap(s ? s / 4 : null);
  }
  setMode(m) { this.gizmo.setMode(m); this.mode = m; }
  select(id) {
    this.selected = id && this.world.parts.has(id) ? id : null;
    const e = this.selected && this.world.parts.get(this.selected);
    if (e) this.gizmo.attach(e.mesh); else this.gizmo.detach();
    this.dispatchEvent(new Event('select'));
  }
  part(id = this.selected) { return this.world.parts.get(id)?.data || null; }
  // after dragging the gizmo: write the new transform back into the part
  commitGizmo() {
    const e = this.world.parts.get(this.selected); if (!e) return;
    const m = e.mesh, toDeg = THREE.MathUtils.radToDeg, r2 = v => Math.round(v * 1000) / 1000;
    const props = { pos: m.position.toArray().map(r2), rot: [m.rotation.x, m.rotation.y, m.rotation.z].map(v => r2(toDeg(v))) };
    if (m.scale.x !== 1 || m.scale.y !== 1 || m.scale.z !== 1) { props.size = e.data.size.map((v, i) => r2(Math.max(0.05, v * m.scale.toArray()[i]))); m.scale.set(1, 1, 1); }
    this.update(this.selected, props, false);
  }
  // change a part (records undo unless snap=false because the caller already did)
  update(id, props, snap = true) {
    if (snap) this.snapshot();
    const e = this.world.updatePart(id, props);
    if (e && id === this.selected) this.gizmo.attach(e.mesh);
    this.changed();
  }
  insert(shape = 'box', extra = {}) {
    this.snapshot();
    const t = this.orbit.target, p = defaults(shape === 'light' ? 'sphere' : shape);
    if (shape === 'light') Object.assign(p, { name: 'Light', size: [0.6, 0.6, 0.6], material: 'neon', color: '#ffd9a0', collide: false, light: { color: '#ffd9a0', intensity: 30, range: 20 } });
    const ground = this.world.terrain ? this.world.terrain.heightAt(t.x, t.z) : 0;
    p.pos = [Math.round(t.x), Math.max(ground, Math.round(t.y - 2)) + p.size[1] / 2 + 0.5, Math.round(t.z)];
    Object.assign(p, extra);
    this.world.addPart(p); this.select(p.id); this.changed();
    return p;
  }
  duplicate() {
    const d = this.part(); if (!d) return;
    this.snapshot();
    const c = clonePart(d); c.pos = [d.pos[0] + 2, d.pos[1], d.pos[2] + 2];
    this.world.addPart(c); this.select(c.id); this.changed();
  }
  remove() { if (!this.selected) return; this.snapshot(); this.world.removePart(this.selected); this.select(null); this.changed(); }
  // undo / redo keep whole copies of the part list (simple and reliable)
  state() { return JSON.stringify(this.world.serialize().parts); }
  snapshot() { this.undoStack.push(this.state()); if (this.undoStack.length > 60) this.undoStack.shift(); this.redoStack.length = 0; }
  restore(json) {
    const parts = JSON.parse(json), sel = this.selected;
    for (const id of [...this.world.parts.keys()]) if (!this.world.parts.get(id).data.locked) this.world.removePart(id);
    parts.forEach(p => this.world.addPart(p));
    this.select(this.world.parts.has(sel) ? sel : null); this.changed();
  }
  undo() { if (!this.undoStack.length) return; this.redoStack.push(this.state()); this.restore(this.undoStack.pop()); }
  redo() { if (!this.redoStack.length) return; this.undoStack.push(this.state()); this.restore(this.redoStack.pop()); }
  changed() { this.dirty = true; this.dispatchEvent(new Event('change')); }
  focusSelected() { const e = this.world.parts.get(this.selected); if (!e) return; const p = e.mesh.position, d = Math.max(8, Math.max(...e.data.size) * 2); this.orbit.target.copy(p); this.world.camera.position.copy(p).add(new THREE.Vector3(d, d * 0.7, d)); }
  // change the world's base (terrain type) or environment: rebuilds the whole world
  async rebuild(def, progress) {
    const keep = this.world.serialize().parts;
    this.world.renderer.r.dispose();
    const canvas = this.canvas.cloneNode(); this.canvas.replaceWith(canvas); this.canvas = canvas;
    this.world = new World(canvas, { ...def, parts: def.parts || keep }, { mode: 'studio' });
    await this.init(progress);
  }
}
