// Studio viewport: fly-around camera, click to select, move / rotate / scale gizmos, undo and redo.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { World } from '../engine/world.js';
import { defaults, clonePart, newPartId } from '../engine/parts.js';
import { buildPreset } from './presets.js';
import { windUniform } from '../engine/vegetation.js';
import * as S from '../core/settings-store.js';

export class Editor extends EventTarget {
  constructor(canvas, def) {
    super();
    this.canvas = canvas; this.world = new World(canvas, def, { mode: 'studio' });
    this.selected = null; this.folder = null; this.activeFolder = null; this.undoStack = []; this.redoStack = []; this.dirty = false;
  }
  async init(progress) {
    await this.world.init(progress);
    this.canvas = this.world.canvas;               // replaced if WebGPU failed and we fell back to WebGL
    const w = this.world, cam = w.camera;
    const sp = w.spawnPoint();
    cam.position.set(sp.x + 22, sp.y + 16, sp.z + 26);
    this.orbit = new OrbitControls(cam, this.canvas);
    this.orbit.target.copy(sp); this.orbit.enableDamping = true; this.orbit.dampingFactor = 0.12; this.orbit.maxDistance = 2500; this.orbit.screenSpacePanning = true;
    this.gizmo = new TransformControls(cam, this.canvas);
    this.gizmo.setSize(0.9);
    this.gizmo.addEventListener('dragging-changed', e => { this.orbit.enabled = !e.value; if (e.value) { this.snapshot(); this.folderDragStart(); } else this.commitGizmo(); });
    this.gizmo.addEventListener('objectChange', () => this.folderDragMove());
    this.pivot = new THREE.Object3D(); w.scene.add(this.pivot);
    w.scene.add(this.gizmo.getHelper ? this.gizmo.getHelper() : this.gizmo);     // three r169+: the gizmo is drawn by its helper
    this.applySnap(); S.onChange(() => this.applySnap());
    if (S.get('grid')) { this.grid = new THREE.GridHelper(512, 128, 0x4f8cff, 0x3a4150); this.grid.material.opacity = 0.25; this.grid.material.transparent = true; this.grid.position.y = 0.02; w.scene.add(this.grid); }
    // click to select
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    ray.layers.enable(3);                       // glass parts sit on layer 3 with WebGPU (see gpu.js)
    let down = null;
    this.canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; });
    this.canvas.addEventListener('pointerup', e => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5 || this.gizmo.dragging || this.terrainTool) return;
      const r = this.canvas.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, cam);
      const meshes = [...w.parts.values()].filter(p => !p.data.locked).map(p => p.mesh);
      const partOf = h => { let o = h?.object; while (o && !o.userData.part) o = o.parent; return o?.userData.part || null; };
      // prefer parts you can actually see (invisible markers are only picked if nothing else is there)
      const hits = ray.intersectObjects(meshes, true).map(partOf).filter(Boolean);
      const pick = hits.find(p => (p.transparency || 0) < 0.95) || hits[0];
      // Alt-click (or a second click on a part already selected) picks its whole folder
      if (pick && pick.folder && (e.altKey || (this.selected === pick.id && this.folderOf(pick.folder)))) return this.selectFolder(pick.folder);
      this.select(pick ? pick.id : null);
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
    this.folder = null;
    this.selected = id && this.world.parts.has(id) ? id : null;
    this.activeFolder = this.selected ? (this.world.parts.get(this.selected).data.folder || null) : null;   // new parts join the selected part's folder
    const e = this.selected && this.world.parts.get(this.selected);
    if (e) this.gizmo.attach(e.mesh); else this.gizmo.detach();
    this.dispatchEvent(new Event('select'));
  }
  part(id = this.selected) { return this.world.parts.get(id)?.data || null; }
  // ---------- folders ----------
  get folders() { return (this.world.def.folders ||= []); }
  folderOf(id) { return this.folders.find(f => f.id === id) || null; }
  partsIn(fid) { return [...this.world.parts.values()].filter(e => !e.data.locked && e.data.folder === fid); }
  addFolder(name = 'Folder', partIds = []) {
    const f = { id: 'f' + newPartId().slice(-8), name: String(name).slice(0, 40), open: true };
    this.folders.push(f);
    if (partIds.length) { this.snapshot(); partIds.forEach(id => this.world.updatePart(id, { folder: f.id })); }
    this.changed(); return f;
  }
  renameFolder(fid, name) { const f = this.folderOf(fid); if (f) { f.name = String(name || 'Folder').slice(0, 40); this.changed(); } }
  toggleFolder(fid) { const f = this.folderOf(fid); if (f) { f.open = !f.open; this.changed(); } }
  moveToFolder(id, fid) { this.update(id, { folder: fid || null }); }
  // remove a folder: keep its parts (ungroup) or delete them too
  removeFolder(fid, withParts = false) {
    this.snapshot();
    for (const e of this.partsIn(fid)) { if (withParts) this.world.removePart(e.data.id); else this.world.updatePart(e.data.id, { folder: null }); }
    this.world.def.folders = this.folders.filter(f => f.id !== fid);
    if (this.folder === fid) this.select(null);
    if (this.activeFolder === fid) this.activeFolder = null;
    this.changed();
  }
  duplicateFolder(fid) {
    const f = this.folderOf(fid); if (!f) return;
    this.snapshot();
    const copy = { id: 'f' + newPartId().slice(-8), name: f.name + ' copy', open: true };
    this.folders.push(copy);
    for (const e of this.partsIn(fid)) { const c = clonePart(e.data); c.pos = [c.pos[0] + 4, c.pos[1], c.pos[2] + 4]; c.folder = copy.id; this.world.addPart(c); }
    this.changed(); this.selectFolder(copy.id);
  }
  // select a whole folder: the gizmo moves / rotates everything in it together
  selectFolder(fid) {
    const list = this.partsIn(fid);
    this.selected = null; this.folder = fid; this.activeFolder = fid;
    if (!list.length) { this.gizmo.detach(); this.dispatchEvent(new Event('select')); return; }
    const c = new THREE.Vector3(); list.forEach(e => c.add(e.mesh.position)); c.divideScalar(list.length);
    this.pivot.position.copy(c); this.pivot.rotation.set(0, 0, 0); this.pivot.scale.set(1, 1, 1); this.pivot.updateMatrixWorld(true);
    this.gizmo.attach(this.pivot);
    this.dispatchEvent(new Event('select'));
  }
  folderDragStart() {
    if (!this.folder) return;
    this.pivot.updateMatrixWorld(true);
    this.dragFrom = { pivot: this.pivot.matrixWorld.clone(), parts: this.partsIn(this.folder).map(e => { e.mesh.updateMatrixWorld(true); return { e, m: e.mesh.matrixWorld.clone() }; }) };
  }
  folderDragMove() {
    if (!this.folder || !this.dragFrom) return;
    this.pivot.scale.set(1, 1, 1); this.pivot.updateMatrixWorld(true);
    const delta = this.pivot.matrixWorld.clone().multiply(this.dragFrom.pivot.clone().invert());
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    for (const { e, m } of this.dragFrom.parts) { delta.clone().multiply(m).decompose(p, q, sc); e.mesh.position.copy(p); e.mesh.quaternion.copy(q); }
  }
  // after dragging the gizmo: write the new transform back into the part
  commitGizmo() {
    if (this.folder && this.dragFrom) {
      const toDeg = THREE.MathUtils.radToDeg, r2 = v => Math.round(v * 1000) / 1000;
      for (const { e } of this.dragFrom.parts) {
        const m = e.mesh, rot = new THREE.Euler().setFromQuaternion(m.quaternion, m.rotation.order);
        this.world.updatePart(e.data.id, { pos: m.position.toArray().map(r2), rot: [rot.x, rot.y, rot.z].map(v => r2(toDeg(v))) });
      }
      this.dragFrom = null; this.changed(); return;
    }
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
    if (this.activeFolder && this.folderOf(this.activeFolder)) p.folder = this.activeFolder;
    this.world.addPart(p); this.select(p.id); this.changed();
    return p;
  }
  // a ready-made object (tree, house, fence…); several parts go into their own folder
  insertPreset(id) {
    const t = this.orbit.target, ground = this.world.terrain ? this.world.terrain.heightAt(t.x, t.z) : 0;
    const built = buildPreset(id, Math.round(t.x), Math.max(ground, Math.round(t.y - 2)) + 0.02, Math.round(t.z)); if (!built) return;
    this.snapshot();
    let fid = this.activeFolder && this.folderOf(this.activeFolder) ? this.activeFolder : null;
    if (built.parts.length > 1) { const f = { id: 'f' + newPartId().slice(-8), name: built.label, open: false }; this.folders.push(f); fid = f.id; }
    built.parts.forEach(p => { if (fid) p.folder = fid; this.world.addPart(p); });
    this.changed();
    if (built.parts.length > 1) this.selectFolder(fid); else this.select(built.parts[0].id);
  }
  duplicate() {
    if (this.folder) return this.duplicateFolder(this.folder);
    const d = this.part(); if (!d) return;
    this.snapshot();
    const c = clonePart(d); c.pos = [d.pos[0] + 2, d.pos[1], d.pos[2] + 2];
    this.world.addPart(c); this.select(c.id); this.changed();
  }
  remove() {
    if (this.folder) return this.removeFolder(this.folder, true);
    if (!this.selected) return; this.snapshot(); this.world.removePart(this.selected); this.select(null); this.changed();
  }
  // undo / redo keep whole copies of the part list (simple and reliable)
  state() { return JSON.stringify({ parts: this.world.serialize().parts, folders: this.folders, terrain: this.world.terrain ? this.world.terrain.edits() : null }); }
  snapshot() { this.undoStack.push(this.state()); if (this.undoStack.length > 60) this.undoStack.shift(); this.redoStack.length = 0; }
  restore(json) {
    const st = JSON.parse(json), parts = Array.isArray(st) ? st : st.parts, sel = this.selected;
    if (!Array.isArray(st)) this.world.def.folders = st.folders || [];
    // terrain sculpt / paint (only redrawn when it actually changed)
    const T = this.world.terrain;
    if (T && st.terrain !== undefined && JSON.stringify(st.terrain) !== JSON.stringify(T.edits())) {
      T.setEdits(st.terrain?.sculpt, st.terrain?.paint);
      Object.assign(this.world.def.env, { sculpt: st.terrain?.sculpt || null, paint: st.terrain?.paint || null });
    }
    for (const id of [...this.world.parts.keys()]) if (!this.world.parts.get(id).data.locked) this.world.removePart(id);
    parts.forEach(p => this.world.addPart(p));
    this.select(this.world.parts.has(sel) ? sel : null); this.changed();
  }
  undo() { if (!this.undoStack.length) return; this.redoStack.push(this.state()); this.restore(this.undoStack.pop()); }
  redo() { if (!this.redoStack.length) return; this.undoStack.push(this.state()); this.restore(this.redoStack.pop()); }
  changed() { this.dirty = true; this.dispatchEvent(new Event('change')); }
  focusSelected() {
    if (this.folder) { const p = this.pivot.position, d = 24; this.orbit.target.copy(p); this.world.camera.position.copy(p).add(new THREE.Vector3(d, d * 0.7, d)); return; }
    const e = this.world.parts.get(this.selected); if (!e) return; const p = e.mesh.position, d = Math.max(8, Math.max(...e.data.size) * 2); this.orbit.target.copy(p); this.world.camera.position.copy(p).add(new THREE.Vector3(d, d * 0.7, d)); }
  // change the world's base (terrain type) or environment: rebuilds the whole world
  async rebuild(def, progress) {
    const keep = this.world.serialize().parts, folders = this.folders;
    this.world.renderer.r.dispose();
    const canvas = this.canvas.cloneNode(); this.canvas.replaceWith(canvas); this.canvas = canvas;
    this.world = new World(canvas, { ...def, parts: def.parts || keep, folders: def.folders || folders }, { mode: 'studio' });
    await this.init(progress);
  }
}
