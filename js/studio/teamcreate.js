// Team Create: build a room together. The owner adds collaborators; everyone who has the room open in
// Studio sees each other's changes live, plus where everyone's camera is and what they've selected.
//   roomCollab/<room>/<pid> = name     collaborators (the owner manages them)
//   collabIndex/<pid>/<room> = true    "shared with me" list
//   teamCreate/<room>/who/<pid>        who's editing right now (name, colour, camera, selection)
//   teamCreate/<room>/ops/<id>         changes: { by, sid, at, kind: diff | hello | full, parts (JSON), folders (JSON) }
import * as THREE from 'three';
import { r, val, set, update, remove, push, onValue, onChildAdded, onDisconnect, query, orderByChild, startAt } from '../core/firebase.js';
import { ME } from '../core/auth.js';
import { avatarColor, randomId } from '../core/ui.js';

export const listCollaborators = async rid => (await val(`roomCollab/${rid}`).catch(() => null)) || {};
export const addCollaborator = (rid, pid, name) => update(r(''), { [`roomCollab/${rid}/${pid}`]: String(name).slice(0, 20), [`collabIndex/${pid}/${rid}`]: true });
export const removeCollaborator = (rid, pid) => update(r(''), { [`roomCollab/${rid}/${pid}`]: null, [`collabIndex/${pid}/${rid}`]: null });
export const sharedWithMe = async () => Object.keys((await val(`collabIndex/${ME.pid}`).catch(() => null)) || {});
export const isCollaborator = async rid => !!(await val(`roomCollab/${rid}/${ME.pid}`).catch(() => null));

export class TeamCreate {
  constructor(ed, rid, { onPeople } = {}) {
    this.ed = ed; this.rid = rid; this.onPeople = onPeople; this.sid = randomId(8); this.joined = Date.now();
    this.snap = new Map(); this.folders = '[]'; this.people = new Map(); this.marks = new Map(); this.unsubs = [];
  }
  get world() { return this.ed.world; }
  start() {
    const base = `teamCreate/${this.rid}`;
    this.me = r(`${base}/who/${ME.pid}`);
    set(this.me, { n: ME.profile.username, c: avatarColor(ME.pid), t: Date.now(), j: this.joined }).catch(e => console.warn('[TeamCreate]', e.message));
    onDisconnect(this.me).remove();
    this.takeSnapshot();
    this.unsubs.push(onValue(r(`${base}/who`), s => this.gotPeople(s.val() || {}), () => {}));
    this.unsubs.push(onChildAdded(query(r(`${base}/ops`), orderByChild('at'), startAt(this.joined - 2000)), s => this.gotOp(s.val()), () => {}));
    // my edits go out a moment after I make them
    this.onChange = () => { clearTimeout(this.sendT); this.sendT = setTimeout(() => this.sendDiff(), 200); };
    this.ed.addEventListener('change', this.onChange);
    // where my camera is and what I've selected
    this.beat = setInterval(() => {
      const c = this.world.camera.position, sel = this.ed.selected || (this.ed.folder ? 'folder:' + this.ed.folder : null);
      update(this.me, { cam: c.toArray().map(v => Math.round(v * 10) / 10), sel, t: Date.now() }).catch(() => {});
      this.drawMarks();
    }, 700);
    this.prune = setInterval(() => this.cleanup(), 30000);
    this.send({ kind: 'hello' });                      // ask whoever's already here for the latest version
  }
  stop() {
    clearInterval(this.beat); clearInterval(this.prune); this.unsubs.forEach(u => u());
    this.ed.removeEventListener('change', this.onChange); remove(this.me).catch(() => {});
    for (const m of this.marks.values()) m.group.removeFromParent();
  }
  // ---- changes ----
  takeSnapshot() {
    this.snap = new Map(this.world.serialize().parts.map(p => [p.id, JSON.stringify(p)]));
    this.folders = JSON.stringify(this.ed.folders || []);
  }
  send(o) { return set(push(r(`teamCreate/${this.rid}/ops`)), { by: ME.pid, sid: this.sid, at: Date.now(), ...o }).catch(e => console.warn('[TeamCreate] send', e.message)); }
  sendDiff() {
    const now = new Map(this.world.serialize().parts.map(p => [p.id, JSON.stringify(p)])), parts = {};
    for (const [id, j] of now) if (this.snap.get(id) !== j) parts[id] = j;
    for (const id of this.snap.keys()) if (!now.has(id)) parts[id] = null;
    const folders = JSON.stringify(this.ed.folders || []), fChanged = folders !== this.folders;
    this.snap = now; this.folders = folders;
    if (!Object.keys(parts).length && !fChanged) return;
    this.send({ kind: 'diff', parts: JSON.stringify(parts), folders: fChanged ? folders : null });
  }
  gotOp(op) {
    if (!op || op.sid === this.sid) return;
    if (op.kind === 'hello') {                          // a newcomer: the longest-here editor sends everything
      const others = [...this.people.values()].filter(p => p.pid !== op.by);
      if (others.length && others.sort((a, b) => a.j - b.j)[0].pid !== ME.pid) return;
      const all = Object.fromEntries(this.world.serialize().parts.map(p => [p.id, JSON.stringify(p)]));
      return this.send({ kind: 'full', to: op.sid, parts: JSON.stringify(all), folders: JSON.stringify(this.ed.folders || []) });
    }
    if (op.kind === 'full' && op.to !== this.sid) return;
    let parts = {}; try { parts = JSON.parse(op.parts || '{}'); } catch {}
    const W = this.world, sel = this.ed.selected;
    if (op.kind === 'full') for (const id of [...W.parts.keys()]) if (!W.parts.get(id).data.locked && !(id in parts)) { W.removePart(id); this.snap.delete(id); }
    for (const [id, j] of Object.entries(parts)) {
      if (j === null) { W.removePart(id); this.snap.delete(id); continue; }
      const data = JSON.parse(j);
      if (W.parts.has(id)) W.updatePart(id, data); else W.addPart(data);
      this.snap.set(id, j);
    }
    if (op.folders) { try { W.def.folders = JSON.parse(op.folders); this.folders = op.folders; } catch {} }
    if (sel && !W.parts.has(sel)) this.ed.select(null); else if (sel) this.ed.select(sel);
    this.ed.dispatchEvent(new Event('change'));         // refresh the panels (the diff will find nothing new)
  }
  async cleanup() {
    const ops = (await val(`teamCreate/${this.rid}/ops`).catch(() => null)) || {};
    const old = Object.entries(ops).filter(([, o]) => Date.now() - (o.at || 0) > 60000 && o.by === ME.pid).map(([k]) => [`teamCreate/${this.rid}/ops/${k}`, null]);
    if (old.length) update(r(''), Object.fromEntries(old)).catch(() => {});
  }
  // ---- people ----
  gotPeople(who) {
    this.people = new Map(Object.entries(who).filter(([, v]) => Date.now() - (v.t || 0) < 20000).map(([pid, v]) => [pid, { pid, ...v }]));
    this.onPeople?.([...this.people.values()]);
    this.drawMarks();
  }
  // other people's cameras (a coloured dot with their name) and selections (a coloured box)
  drawMarks() {
    const scene = this.world.scene;
    for (const [pid, m] of this.marks) if (!this.people.has(pid)) { m.group.removeFromParent(); this.marks.delete(pid); }
    for (const p of this.people.values()) {
      if (p.pid === ME.pid) continue;
      let m = this.marks.get(p.pid);
      if (!m) {
        const g = new THREE.Group(), col = new THREE.Color(p.c || '#4f8cff');
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.6, 16, 12), new THREE.MeshBasicMaterial({ color: col }));
        const label = makeLabel(p.n || 'Player', p.c); label.position.y = 1.4;
        g.add(dot, label); scene.add(g);
        m = { group: g, box: new THREE.Box3Helper(new THREE.Box3(), col) };
        scene.add(m.box); this.marks.set(p.pid, m);
      }
      if (p.cam) m.group.position.set(...p.cam);
      const e = p.sel && !String(p.sel).startsWith('folder:') ? this.world.parts.get(p.sel) : null;
      m.box.visible = !!e;
      if (e) m.box.box.setFromObject(e.mesh).expandByScalar(0.08);
    }
  }
}
function makeLabel(text, color) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const x = c.getContext('2d'); x.fillStyle = color || '#4f8cff'; x.beginPath(); x.roundRect(4, 8, 248, 48, 24); x.fill();
  x.fillStyle = '#fff'; x.font = 'bold 28px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(String(text).slice(0, 14), 128, 33);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true }));
  s.scale.set(4, 1, 1); s.renderOrder = 10; return s;
}
