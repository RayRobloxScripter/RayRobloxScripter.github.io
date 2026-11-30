// Real-time multiplayer over Firebase RTDB: everyone in a room writes a small state ~10× a second to
// presence/<room>/<player>; other players are drawn with smooth interpolation.
import * as THREE from 'three';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { r, set, update, remove, onChildAdded, onChildChanged, onChildRemoved, onDisconnect, serverTimestamp, off, get } from '../core/firebase.js';
import { Character } from './character.js';
import { el, esc } from '../core/ui.js';
import * as S from '../core/settings-store.js';

export class Multiplayer {
  constructor(world, roomId, me, { onJoin, onLeave, onChange } = {}) {
    this.world = world; this.roomId = roomId; this.me = me; this.cb = { onJoin, onLeave, onChange };
    this.remotes = new Map(); this.lastSent = 0; this.lastState = '';
  }
  async start(avatar, maxPlayers = 20) {
    this.path = `presence/${this.roomId}`;
    const now = (await get(r(this.path))).val() || {};
    const fresh = Object.entries(now).filter(([pid, v]) => pid !== this.me.pid && Date.now() - (v.t || 0) < 60000);
    if (fresh.length >= maxPlayers) throw new Error('This room is full.');
    this.ref = r(`${this.path}/${this.me.pid}`);
    await set(this.ref, { n: this.me.profile.username, av: avatar, p: [0, 0, 0], y: 0, s: 0, g: 1, t: serverTimestamp() });
    onDisconnect(this.ref).remove();
    const room = r(this.path);
    this.unsubs = [
      onChildAdded(room, s => this.upsert(s.key, s.val(), true)),
      onChildChanged(room, s => this.upsert(s.key, s.val())),
      onChildRemoved(room, s => this.drop(s.key)),
    ];
    this.heartbeat = setInterval(() => update(this.ref, { t: serverTimestamp() }).catch(() => {}), 15000);
  }
  upsert(pid, v, added) {
    if (pid === this.me.pid || !v) return;
    let rp = this.remotes.get(pid);
    if (!rp) {
      rp = { pid, name: v.n, ch: new Character(v.av || {}), pos: new THREE.Vector3().fromArray(v.p || [0, 0, 0]), target: new THREE.Vector3().fromArray(v.p || [0, 0, 0]), yaw: v.y || 0, tyaw: v.y || 0, s: 0 };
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
    rp.tyaw = v.y ?? rp.tyaw; rp.s = v.s || 0; rp.g = v.g;
    if (v.w === 1 && rp.w !== 1 && this.world.water && !added) { this.world.splashes?.splash(rp.target.x, this.world.water.level, rp.target.z, 9); }
    rp.w = v.w;
    const want = v.e === 1 ? 'dance' : v.e || null;                  // which emote they're doing (1 = old clients' dance)
    if (want !== rp.wantEmote) { rp.wantEmote = want; if (want) rp.ch.emote(want); else rp.ch.stopEmote(); }
  }
  drop(pid) {
    const rp = this.remotes.get(pid); if (!rp) return;
    rp.label.element.remove(); rp.ch.dispose(); this.remotes.delete(pid);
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
    const showNames = S.get('names');
    for (const rp of this.remotes.values()) {
      const k = 1 - Math.exp(-dt * 12);
      if (rp.pos.distanceTo(rp.target) > 25) rp.pos.copy(rp.target); else rp.pos.lerp(rp.target, k);
      let d = rp.tyaw - rp.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); rp.yaw += d * k;
      rp.ch.root.position.copy(rp.pos); rp.ch.root.rotation.y = rp.yaw;
      rp.ch.animate(dt, rp.s, rp.g !== 0, rp.w === 1);
      if (rp.w === 1 && this.world.water && rp.s > 0.3 && (rp.fxT = (rp.fxT || 0) - dt) <= 0) { rp.fxT = 0.25; this.world.splashes?.wake(rp.pos.x, this.world.water.level, rp.pos.z, rp.s); }
      rp.labelEl.querySelector('.np-name').style.display = showNames ? '' : 'none';
    }
  }
  players() { return [...this.remotes.values()].map(rp => ({ pid: rp.pid, name: rp.name })); }
  async stop() {
    clearInterval(this.heartbeat);
    this.unsubs?.forEach(u => u());
    if (this.ref) await remove(this.ref).catch(() => {});
    for (const pid of [...this.remotes.keys()]) this.drop(pid);
  }
}
