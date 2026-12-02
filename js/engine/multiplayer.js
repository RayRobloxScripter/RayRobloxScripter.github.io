// Real-time multiplayer over Firebase RTDB: everyone in a server writes a small state ~10× a second to
// presence/<server>/<player>; other players are drawn with smooth interpolation. The player who joined
// first is the server's host (room scripts use it to run rounds).
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { r, set, update, remove, onChildAdded, onChildChanged, onChildRemoved, onDisconnect, serverTimestamp, off, get, onValue } from '../core/firebase.js';
import { Character } from './character.js';
import { HeldItem } from './tools.js';
import { Pet, PETS } from './pets.js';
import { el, esc } from '../core/ui.js';
import * as S from '../core/settings-store.js';

export class Multiplayer {
  constructor(world, roomId, me, { onJoin, onLeave, onChange, onKicked } = {}) {
    this.world = world; this.roomId = roomId; this.me = me; this.cb = { onJoin, onLeave, onChange, onKicked }; this.joined = Date.now();
    this.remotes = new Map(); this.lastSent = 0; this.lastState = '';
  }
  async start(avatar, maxPlayers = 20) {
    this.path = `presence/${this.roomId}`;
    const now = (await get(r(this.path))).val() || {};
    const fresh = Object.entries(now).filter(([pid, v]) => pid !== this.me.pid && Date.now() - (v.t || 0) < 60000);
    if (fresh.length >= maxPlayers) throw Object.assign(new Error('This server is full.'), { full: true });
    this.ref = r(`${this.path}/${this.me.pid}`);
    try { await set(this.ref, { n: this.me.profile.username, av: avatar, p: [0, 0, 0], y: 0, s: 0, g: 1, j: Date.now(), t: serverTimestamp() }); }
    catch (e) { throw Object.assign(new Error(/permission/i.test(e.message) ? 'You can’t join this server — the game may have started, it may be private, or you were removed.' : e.message), { denied: true }); }
    onDisconnect(this.ref).remove();
    update(r(''), { [`servers/${this.roomId}/members/${this.me.pid}`]: true }).catch(() => {});
    // removed by the owner: leave right away
    this.kickUnsub = onValue(r(`servers/${this.roomId}/kicked/${this.me.pid}`), s => { if (s.val()) this.cb.onKicked?.(); }, () => {});
    const room = r(this.path);
    this.unsubs = [
      onChildAdded(room, s => this.upsert(s.key, s.val(), true)),
      onChildChanged(room, s => this.upsert(s.key, s.val())),
      onChildRemoved(room, s => this.drop(s.key)),
    ];
    this.heartbeat = setInterval(() => {
      update(this.ref, { t: serverTimestamp() }).catch(() => {});
      if (this.isHost()) update(r(''), { [`servers/${this.roomId}/t`]: Date.now() }).catch(() => {});
    }, 15000);
  }
  upsert(pid, v, added) {
    if (pid === this.me.pid || !v) return;
    let rp = this.remotes.get(pid);
    if (!rp) {
      rp = { pid, j: v.j || 0, name: v.n, av: v.av || {}, ch: new Character(v.av || {}), pos: new THREE.Vector3().fromArray(v.p || [0, 0, 0]), target: new THREE.Vector3().fromArray(v.p || [0, 0, 0]), yaw: v.y || 0, tyaw: v.y || 0, s: 0 };
      const label = el('div', { class: 'nameplate' }, el('div', { class: 'np-bubble hide' }), el('div', { class: 'np-name', text: v.n || 'Player' }));
      rp.label = new CSS2DObject(label); rp.label.position.set(0, 2.25, 0); rp.labelEl = label;
      rp.ch.root.add(rp.label);
      this.world.scene.add(rp.ch.root);
      rp.ch.root.position.copy(rp.pos);
      this.remotes.set(pid, rp);
      if (added) this.cb.onJoin?.(pid, v.n);
      this.cb.onChange?.();
    }
    if (v.p) rp.target.fromArray(v.p);
    rp.si = v.si || null; rp.on = v.on || null; rp.lp = v.lp || null; rp.ly = v.ly || 0; rp.cy = typeof v.cy === 'string' ? v.cy.slice(0, 40) : null;                  // standing on a yacht: where, in the yacht's own space
    rp.tyaw = v.y ?? rp.tyaw; rp.s = v.s || 0; rp.g = v.g;
    if (v.w === 1 && rp.w !== 1 && this.world.water && !added) { this.world.splashes?.splash(rp.target.x, this.world.water.level, rp.target.z, 9); }
    rp.w = v.w;
    // the tool in their hand (and each time they use it)
    rp.tk = v.tk || null; rp.tc = v.tc; rp.tl = v.tl === 1;
    // their pet (and its tricks)
    const pt = v.pt && PETS[v.pt] ? v.pt : null;
    // (v is their whole presence entry, so no pt means they have no pet out)
    { if (pt !== (rp.pet?.id || null)) { rp.pet?.dispose(); rp.pet = pt ? new Pet(this.world.scene, pt, { physics: this.world.physics, terrain: this.world.terrain }) : null; } rp.pt = pt; }
    if (v.pk !== undefined && v.pk !== rp.pk) { if (rp.pk !== undefined) rp.pet?.trick(); rp.pk = v.pk; }
    if (v.ts !== undefined && v.ts !== rp.ts) { if (rp.ts !== undefined && rp.held) rp.held.swing = 1; rp.ts = v.ts; }
    const want = v.e === 1 ? 'dance' : v.e || null;                  // which emote they're doing (1 = old clients' dance)
    if (want !== rp.wantEmote) { rp.wantEmote = want; if (want) rp.ch.emote(want); else rp.ch.stopEmote(); }
  }
  drop(pid) {
    const rp = this.remotes.get(pid); if (!rp) return;
    rp.label.element.remove(); rp.ch.dispose(); rp.held?.dispose(); rp.pet?.dispose(); this.remotes.delete(pid);
    this.cb.onLeave?.(pid, rp.name); this.cb.onChange?.();
  }
  // send my state (throttled; only when something changed)
  send(state) {
    const now = performance.now();
    if (!this.ref || now - this.lastSent < 100) return;
    const json = JSON.stringify(state);
    if (json === this.lastState && now - this.lastSent < 2000) return;
    this.lastSent = now; this.lastState = json;
    update(this.ref, state).catch(() => {});
  }
  bubble(pid, text) {
    const rp = this.remotes.get(pid); if (!rp || !S.get('bubbles')) return;
    const b = rp.labelEl.querySelector('.np-bubble'); b.textContent = text; b.classList.remove('hide');
    clearTimeout(rp.bt); rp.bt = setTimeout(() => b.classList.add('hide'), 6000);
  }
  update(dt) {
    const showNames = S.get('names') && !this.hideNames;
    for (const rp of this.remotes.values()) {
      const k = 1 - Math.exp(-dt * 12);
      if (rp.pos.distanceTo(rp.target) > 25) rp.pos.copy(rp.target); else rp.pos.lerp(rp.target, k);
      let d = rp.tyaw - rp.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); rp.yaw += d * k;
      rp.ch.root.position.copy(rp.pos); rp.ch.root.rotation.y = rp.yaw;
      rp.ch.animate(dt, rp.s, rp.g !== 0, rp.w === 1);
      if (rp.w === 1 && this.world.water && rp.s > 0.3 && (rp.fxT = (rp.fxT || 0) - dt) <= 0) { rp.fxT = 0.25; this.world.splashes?.wake(rp.pos.x, this.world.water.level, rp.pos.z, rp.s); }
      rp.labelEl.querySelector('.np-name').style.display = showNames ? '' : 'none';
      rp.pet?.update(dt, { pos: rp.pos, yaw: rp.yaw, speed: rp.s, emote: rp.wantEmote, hidden: !rp.ch.root.visible });
      if (rp.tk || rp.held) { rp.held ??= new HeldItem(this.world.scene); rp.held.set(rp.tk, rp.tc); rp.held.update(dt, rp.ch, rp.yaw, 0, rp.tl); }
    }
  }
  players() { return [...this.remotes.values()].map(rp => ({ pid: rp.pid, name: rp.name })); }
  // everyone in the server (me included), in join order, with positions — for room scripts
  roster(myPos) {
    const list = [{ id: this.me.pid, name: this.me.profile.username, j: this.joined, pos: myPos || [0, 0, 0], me: true },
      ...[...this.remotes.values()].map(rp => ({ id: rp.pid, name: rp.name, j: rp.j || 0, pos: rp.target.toArray() }))];
    return list.sort((a, b) => (a.j - b.j) || (a.id < b.id ? -1 : 1));
  }
  isHost() { const r0 = this.roster()[0]; return !r0 || r0.id === this.me.pid; }
  async stop() {
    clearInterval(this.heartbeat);
    this.unsubs?.forEach(u => u()); this.kickUnsub?.();
    if (this.ref) await remove(this.ref).catch(() => {});
    for (const pid of [...this.remotes.keys()]) this.drop(pid);
  }
}
