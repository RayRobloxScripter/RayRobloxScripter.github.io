// House parties. The owner picks what's going on (DJ, pool, chill, yacht…) and can change it at any time; nobody gets moved.
// Moving people is its own button, only for the owner: "Teleport everyone to you".
// The database: houses/<owner>/party = what's on, houses/<owner>/tp = the last "come here". Only the owner can write them, and
// only people who may enter the house can read them. Public houses are also listed in houseParties/ for the home page.
import * as THREE from 'three';
import { el, esc, toast } from '../core/ui.js';
import { PartyMusic, SONGS, musicOff } from './party-music.js';
import { ACTS } from '../core/party-acts.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), HUES = [0.92, 0.55, 0.13, 0.76, 0.38, 0.02];
const r2 = n => Math.round(n * 100) / 100, frac = x => x - Math.floor(x), rnd = n => frac(Math.sin(n * 127.1 + 11.7) * 43758.5453);
const glow = (color, o = {}) => new THREE.MeshBasicMaterial({ color, toneMapped: false, ...o });

// a soft round dot, so points aren't squares
const dot = () => { const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'), q = x.createRadialGradient(16, 16, 0, 16, 16, 16); q.addColorStop(0, '#fff'); q.addColorStop(0.35, 'rgba(255,255,255,.85)'); q.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = q; x.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c); };

export class HouseParty {
  // o: { world, player, cam, house, crafts, cars, hud, audio, mp(), me, pid, mine, owner (name), design, access(), sid(), fb (null offline), btn }
  constructor(o) {
    Object.assign(this, o); this.P = null; this.skew = 0; this.tpSeen = null; this.off = [];
    this.now = () => Date.now() + this.skew; this.music = new PartyMusic(this.audio, this.now);
    this.chip = el('div', { class: 'hp-chip hide' }); this.hud.root().append(this.chip);
    if (this.mine) { this.btn.classList.remove('hide'); this.btn.onclick = () => this.toggle(); }
    if (this.fb) this.connect();
  }
  ref(k) { return this.fb.r(`houses/${this.pid}/${k}`); }
  connect() {
    const fb = this.fb, gone = () => {};
    this.off.push(fb.onValue(fb.r('.info/serverTimeOffset'), s => { this.skew = s.val() || 0; }, gone));
    if (this.mine) {
      // a party left over from last time (a crash); then end it by itself whenever the owner's game goes away
      fb.remove(this.ref('party')).catch(() => {}); fb.remove(fb.r('houseParties/' + this.pid)).catch(() => {});
      let first = true; this.off.push(fb.onValue(fb.r('.info/connected'), s => { if (!s.val()) return; if (!first && this.P) this.send().catch(() => {}); first = false; }, gone));
      addEventListener('pagehide', () => this.P && this.end(true));
    } else {
      this.off.push(fb.onValue(this.ref('party'), s => this.apply(s.val()), () => this.apply(null)));
      // only obey a teleport that's newer than when we walked in
      this.off.push(fb.onValue(this.ref('tp'), s => { const t = s.val(), old = this.tpSeen; this.tpSeen = t?.at || 0; if (old != null && t && t.at > old && t.s === this.sid()) this.pending = { ...t, until: performance.now() + 9000 }; }, gone));
    }
  }

  /* ---------- the owner ---------- */
  // where the owner is, or on which yacht (then it moves along with the yacht)
  spot(ahead = 0) {
    const P = this.player, m = this.crafts.mine, c = m?.craft.kind === 'yacht' ? m.craft : this.crafts.deck || this.crafts.craftAt(P.body.pos), yaw = P.yaw || 0;
    const p = this.house.sit ? this.house.sit.out.clone() : m?.craft.kind === 'yacht' ? m.craft.local(m.seat.door) : P.body.pos.clone();
    if (ahead) p.add(V(Math.sin(yaw) * ahead, 0, Math.cos(yaw) * ahead));
    if (!c) return { x: r2(p.x), y: r2(p.y), z: r2(p.z), yaw: r2(yaw), on: '' };
    const l = c.toLocal(p); return { x: r2(l.x), y: r2(l.y), z: r2(l.z), yaw: r2(yaw - c.yaw), on: c.id };
  }
  async choose(act) {
    if (act === 'yacht' && !this.yacht()) return this.hud.notify('The yacht isn’t here.');
    if (act === 'movie' && !this.house.items.some(x => x.tv)) this.hud.notify('Tip: you don’t have a TV yet. Add one with 🛋️.', 4);
    const a = ACTS[act], t = Math.round(this.now()), was = this.P, song = a.song, keep = was && was.song === song;
    await this.set({ act, at: t, song, songAt: keep ? was.songAt : t, night: a.night ?? was?.night ?? false, ...this.spot(act === 'dj' ? 1 : 0) });
  }
  async set(patch) {
    const before = this.P, next = { ...before, h: this.design, n: this.me.profile.username, s: this.sid() || '', ...patch };
    this.apply(next); this.paint();
    try { await this.send(); } catch (e) { console.warn('[Playerr] party', e.message); if (this.P === next) { this.apply(before); this.paint(); } toast('Couldn’t update the party. Try again in a moment.', { kind: 'bad' }); }
  }
  async send() {
    if (!this.fb) return; const fb = this.fb; await fb.onDisconnect(this.ref('party')).remove(); if (!this.P) return; await fb.set(this.ref('party'), this.P); await this.list().catch(e => console.warn('[Playerr] party list', e.message));
  }
  // public houses show up on everyone's home page. (Friends find friends-only parties by themselves; link and private ones are never shown.)
  async list() {
    if (!this.fb || !this.mine) return; const fb = this.fb, r = fb.r('houseParties/' + this.pid);
    if (!this.P || this.access() !== 'public') return fb.remove(r);
    await fb.onDisconnect(r).remove(); await fb.set(r, { n: this.P.n, h: this.P.h, act: this.P.act, at: this.P.at, s: this.P.s });
  }
  async end(quiet = false) {
    this.apply(null, quiet); this.paint(); if (!this.fb) return;
    await Promise.all([this.fb.remove(this.ref('party')), this.fb.remove(this.fb.r('houseParties/' + this.pid))]).catch(e => { if (!quiet) toast('Couldn’t end the party: ' + e.message, { kind: 'bad' }); });
  }
  // the one thing that does move people
  async callAll() {
    const P = this.player, b = P.body, say = t => this.hud.notify(t, 3), n = this.mp()?.remotes.size || 0, m = this.crafts.mine;
    if (P.dead) return; if (!n) return say('Nobody else is here yet.');
    if (m?.craft.kind === 'heli' && !m.craft.settled) return say('Land the helicopter first, or they’d all fall out of the sky.');
    if (performance.now() - (this.tpAt || -1e9) < 3000) return say('Give them a second…'); this.tpAt = performance.now();
    const t = { at: Math.round(this.now()), s: this.sid() || '', ...this.spot(), r: this.cars.mine || m?.craft.kind === 'heli' ? 4 : 1.7, w: !!b.swimming && !this.house.sit };
    try { await this.fb.set(this.ref('tp'), t); say(`✨ Everyone’s on their way to you (${n})`); this.audio.play('win'); } catch (e) { console.warn('[Playerr] tp', e.message); toast('That didn’t work. Try again in a moment.', { kind: 'bad' }); }
  }

  /* ---------- a guest gets called over ---------- */
  arrive(t) {
    const P = this.player, W = this.world, yacht = t.on ? this.crafts.get(t.on) : null; if (t.on && !yacht) return;
    // off the sofa, out of the car, the helicopter or the yacht's chair first
    if (this.house.sit) this.house.stand(); if (this.cars.mine) this.cars.exit(true); if (this.crafts.mine) this.crafts.leave(true);
    const mid = yacht ? yacht.local(V(t.x, t.y, t.z)) : V(t.x, t.y, t.z), ids = [this.me.pid, ...(this.mp()?.remotes.keys() || [])].filter(i => i !== this.pid).sort(), i = ids.indexOf(this.me.pid);
    const chest = mid.clone(); chest.y += 1.1; let at = null;
    // everyone gets their own place in a ring around the owner, never through a wall or over an edge
    for (let k = 0; k < 10 && !at; k++) {
      const a = (i / Math.max(1, ids.length) + k / 10) * Math.PI * 2, d = V(Math.sin(a), 0, Math.cos(a));
      for (const r of [t.r || 1.7, (t.r || 1.7) * 0.6]) {
        if (W.physics.raycast(chest, d, r + 0.5) < r + 0.45) continue; const p = chest.clone().addScaledVector(d, r);
        if (t.w) { p.y = mid.y; at = p; break; }
        const drop = W.physics.raycast(p, V(0, -1, 0), 3); if (drop > 2.2 || drop < 0.3) continue; p.y += 0.06 - drop; at = p; break;
      }
    }
    at ||= mid.clone().add(V(0, 0.1, 0));
    P.body.pos.copy(at); P.body.vel.set(0, 0, 0); if (yacht) { P.body.vel.copy(yacht.vel); this.crafts.deck = yacht; } P.lastGround = null; P.yaw = Math.atan2(mid.x - at.x, mid.z - at.z); P.character.stopEmote?.(); P.character.root.position.copy(at); P.character.root.rotation.set(0, P.yaw, 0);
    this.cam.inited = false; this.cam.yaw = P.yaw + Math.PI; this.hud.notify(`✨ ${this.owner} brought everyone together`, 3); this.audio.play('win');
    const f = el('div', { class: 'hp-flash' }); document.body.append(f); setTimeout(() => f.remove(), 700);
  }

  /* ---------- everyone: what's going on ---------- */
  yacht() { return this.crafts.list.find(c => c.kind === 'yacht'); }
  apply(p, quiet = false) {
    if (p && !ACTS[p.act]) p = null; const was = this.P; this.P = p; const a = p && ACTS[p.act];
    this.music.play(p?.song || '', p?.songAt);
    if (!p !== !was || p?.at !== was?.at) {
      this.clear(); if (p) { this.build(p); this.beenAt = false; }
      if (!quiet) { if (!p) this.hud.notify(this.mine ? 'Party over. Thanks for hosting!' : 'The party’s over.', 4); else this.hud.notify(`${a.icon} ${this.mine ? (was ? 'Now: ' : 'Party started: ') : was ? 'Now: ' : this.owner + ' started a party: '}${a.name}. ${this.mine ? a.host : a.guest}`, 5); }
    }
    const E = this.world.env, night = !!p?.night; if (night !== !!this.dark) { if (night) { this.day = E.time; E.setTime(22); } else if (E.elev < 0) E.setTime(this.day ?? 15); this.dark = night; }
    this.chip.classList.toggle('hide', !p); if (p) { const s = SONGS[p.song]; this.chip.innerHTML = `<b>${a.icon} ${esc(a.name)}</b><span>${esc(this.mine ? 'Your party' : this.owner + '’s party')}${s ? ` · ${s.icon} ${esc(s.name)}` : ''}</span>`; }
    this.btn.classList.toggle('on', !!p);
  }
  light(pos, color, i, range) { const s = this.world.lights.add(pos, color, i, range); this.lights.push(s); return s; }
  clear() {
    this.root?.traverse(o => { o.geometry?.dispose(); (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m?.map?.dispose(); m?.dispose(); }); }); this.root?.removeFromParent(); this.root = null; this.anim = null; this.carry = null; this.mark = null;
    (this.cols || []).forEach(c => this.world.physics.remove(c)); this.cols = []; (this.lights || []).forEach(l => this.world.lights.remove(l)); this.lights = []; this.tvs = null;
  }
  build(p) {
    const g = this.root = new THREE.Group(); this.world.scene.add(g); g.position.set(p.x, p.y, p.z); g.rotation.y = p.yaw || 0; this.carry = p.on ? { id: p.on, p: V(p.x, p.y, p.z), yaw: p.yaw || 0 } : null; this.spotY = 3.4;
    this['make_' + p.act]?.(g, p); if (this.spotY) this.marker(g, ACTS[p.act].icon); this.follow();
  }
  follow() { const k = this.carry, c = k && this.crafts.get(k.id); if (!c) return; c.local(k.p, this.root.position); this.root.quaternion.copy(c.q).multiply(this.kq ||= new THREE.Quaternion()).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), k.yaw)); }
  // a floating sign over the place, so people can walk there themselves
  marker(g, icon) {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); x.fillStyle = 'rgba(12,14,22,.82)'; x.beginPath(); x.arc(64, 64, 60, 0, 7); x.fill(); x.lineWidth = 6; x.strokeStyle = '#ff5fb0'; x.stroke(); x.font = '64px system-ui, "Apple Color Emoji"'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(icon, 64, 70);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const s = this.mark = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, sizeAttenuation: false, fog: false })); s.scale.setScalar(0.055); s.position.y = this.spotY; s.renderOrder = 20; s.layers.set(2); g.add(s);
  }
  make_dj(g, p) {
    const black = new THREE.MeshStandardMaterial({ color: '#15171d', roughness: 0.45, metalness: 0.3 }), grey = new THREE.MeshStandardMaterial({ color: '#3a3f4b', roughness: 0.35, metalness: 0.7 }), box = (w, h, d, x, y, z, m = black) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = true; b.receiveShadow = true; g.add(b); return b; }, spin = [], cones = [], tiles = [], beams = [];
    // how high the ceiling is here
    g.updateMatrixWorld(true); const up = this.world.physics.raycast(g.localToWorld(V(0, 1.2, 1.5)), V(0, 1, 0), 3) + 1.2, H = Math.min(3.7, Math.max(2.35, up - 0.12)); this.spotY = H + 0.7;
    // the booth: the DJ stands behind it (at z = -1) and looks over the dance floor
    box(2.5, 0.98, 0.75, 0, 0.49, 0); box(2.64, 0.06, 0.87, 0, 1, 0, grey); const front = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 0.8), glow('#fff')); front.position.set(0, 0.5, 0.381); g.add(front);
    const fc = document.createElement('canvas'); fc.width = 512; fc.height = 178; const fx = fc.getContext('2d'), ft = new THREE.CanvasTexture(fc); ft.colorSpace = THREE.SRGBColorSpace; front.material.map = ft;
    for (const s of [-1, 1]) {
      const d = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.04, 32), black); d.position.set(s * 0.76, 1.06, 0); const l = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.045, 20), glow('#ff5fb0')); l.position.y = 0.002; const n = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.046, 0.02), glow('#9fd4ff')); n.position.x = 0.16; d.add(l, n); g.add(d); spin.push(d);
      box(0.78, 1.75, 0.66, s * 2.15, 0.875, 0); for (const [y, r] of [[0.5, 0.29], [1.16, 0.21], [1.53, 0.09]]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.55, 0.07, 28), grey); c.rotation.x = Math.PI / 2; c.position.set(s * 2.15, y, 0.34); g.add(c); cones.push(c); }
      box(0.07, H, 0.07, s * 2.7, H / 2, 0.1, grey);
    }
    box(0.5, 0.07, 0.5, 0, 1.06, 0, grey); for (let i = 0; i < 8; i++) { const k = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.06), glow(i % 2 ? '#48e0ff' : '#ffb84a')); k.position.set(-0.17 + (i % 4) * 0.11, 1.11, i < 4 ? -0.08 : 0.1); g.add(k); }
    box(5.47, 0.09, 0.09, 0, H, 0.1, grey);
    // the dance floor: 30 lit tiles, one mesh
    const floor = new THREE.InstancedMesh(new THREE.BoxGeometry(0.96, 0.03, 0.96), glow('#fff'), 30), m4 = new THREE.Matrix4(); for (let i = 0; i < 30; i++) { floor.setMatrixAt(i, m4.setPosition((i % 6) - 2.5, 0.035, 1.5 + Math.floor(i / 6))); floor.setColorAt(i, new THREE.Color()); tiles.push([i % 6, Math.floor(i / 6)]); } g.add(floor);
    // light beams and a mirror ball
    const cone = new THREE.ConeGeometry(0.55, 1, 20, 1, true); cone.translate(0, -0.5, 0);
    for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.13, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })); b.position.set(-2.1 + i * 1.4, H - 0.08, 0.1); b.scale.set(1, H + 1.6, 1); b.layers.set(2); g.add(b); beams.push(b); const lamp = box(0.16, 0.2, 0.16, -2.1 + i * 1.4, H - 0.12, 0.1); lamp.castShadow = false; }
    const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.26, 2), new THREE.MeshStandardMaterial({ color: '#fff', metalness: 1, roughness: 0.12, flatShading: true, emissive: '#99a6c8', emissiveIntensity: 0.35 })); ball.position.set(0, H - 0.42, 0.1); g.add(ball);
    const L = [-1.8, 1.8].map(x => [V(x, Math.min(2.6, H - 0.3), 2.8), this.light(V(0, 0, 0), '#fff', 20, 11)]), col = new THREE.Color(), spots = L.map(l => l[0]);
    // the booth and speakers are solid (on land; the yacht moves, so there you can walk through them)
    if (!p.on) for (const [w, h, d, x] of [[2.5, 1.02, 0.75, 0], [0.78, 1.75, 0.66, -2.15], [0.78, 1.75, 0.66, 2.15]]) { const o = new THREE.Object3D(); o.position.set(x, h / 2, 0); g.add(o); this.cols.push(this.world.physics.add(o, { id: 'party' + x, name: 'DJ booth', shape: 'box', size: [w, h, d], material: 'wood', collide: true })); }
    let drawn = -1;
    this.anim = (dt, b, t) => {
      const beat = this.music.song ? b : t * 1.4, n = Math.floor(beat), k = Math.max(0, 1 - (beat - n) * 2.2), on = this.music.song ? 1 : 0.5;
      spin.forEach(d => { d.rotation.y -= dt * 3.5 * on; }); cones.forEach((c, i) => c.scale.set(1 + k * 0.1 * on, 1 + k * 0.5 * on, 1 + k * 0.1 * on)); ball.rotation.y += dt * 0.7;
      tiles.forEach(([x, z], i) => { const q = n % 16 < 8 ? (x + z + n) % 3 : Math.floor(rnd(i + n * 31) * 3); floor.setColorAt(i, col.setHSL(HUES[(q * 2 + (n >> 2)) % 6], 0.95, q === 0 ? 0.28 + k * 0.3 * on : 0.13 + k * 0.06)); }); floor.instanceColor.needsUpdate = true;
      beams.forEach((m, i) => { m.rotation.set(-0.55 + Math.sin(beat * 0.5 + i * 1.3) * 0.35, 0, Math.sin(beat * 0.37 + i * 2.1) * 0.55); m.material.color.setHSL(HUES[(i + (n >> 1)) % 6], 1, 0.6); m.material.opacity = 0.05 + k * 0.14 * on; });
      L.forEach(([, s], i) => { g.localToWorld(s.pos.copy(spots[i])); s.color.setHSL(HUES[(i * 3 + (n >> 1)) % 6], 1, 0.55); s.intensity = 5 + 6 * on; });
      const f = Math.floor(beat * 8); if (f !== drawn) { drawn = f; fx.fillStyle = '#07080d'; fx.fillRect(0, 0, 512, 178); for (let i = 0; i < 24; i++) { const h = 14 + 130 * Math.abs(Math.sin(i * 1.9 + f * 0.31) * Math.sin(i * 0.7 - f * 0.17)) * (0.45 + k * 0.55) * on; fx.fillStyle = `hsl(${(i * 12 + n * 20) % 360},95%,60%)`; fx.fillRect(8 + i * 21, 170 - h, 15, h); } ft.needsUpdate = true; }
    };
  }
  make_swim(g) {
    // the biggest pool of this house (a house without one swims in the sea)
    const pool = [...this.world.parts.values()].filter(e => e.data.name === 'PoolWater').sort((a, b) => b.data.size[0] * b.data.size[2] - a.data.size[0] * a.data.size[2])[0]; this.carry = null; g.rotation.y = 0;
    let w = 14, d = 8; if (pool) { pool.mesh.getWorldPosition(g.position); const s = new THREE.Box3().setFromObject(pool.mesh), z = s.getSize(V(0, 0, 0)); w = z.x; d = z.z; g.position.y = s.max.y; } else g.position.set(0, this.world.water?.level ?? 0, 496);
    this.spotY = 3; const toys = [], S = Math.min(1, Math.min(w, d) / 4.5), ring = new THREE.TorusGeometry(0.42 * S, 0.15 * S, 14, 30); ring.rotateX(Math.PI / 2);
    ['#ff5f8a', '#ffd23f', '#35c9f0', '#7be07b'].forEach((c, i) => { const m = new THREE.Mesh(ring, new THREE.MeshStandardMaterial({ color: c, roughness: 0.35 })); m.castShadow = true; g.add(m); toys.push([m, 0.04, i]); });
    const ball = new THREE.Group(); for (let i = 0; i < 6; i++) ball.add(new THREE.Mesh(new THREE.SphereGeometry(0.28 * S, 6, 16, i * Math.PI / 3, Math.PI / 3), new THREE.MeshStandardMaterial({ color: i % 2 ? '#ffffff' : ['#ff5f5f', '#3fa0ff', '#ffc83f'][i / 2], roughness: 0.4 }))); g.add(ball); toys.push([ball, 0.2 * S, 5]);
    const L = [-0.3, 0.3].map(k => this.light(g.position.clone().add(V(w * k, 0.7, 0)), '#35c9f0', 22, 12)), rx = Math.max(0, w / 2 - 0.75 * S), rz = Math.max(0, d / 2 - 0.75 * S);
    this.anim = (dt, b, t) => {
      for (const [m, y, i] of toys) { m.position.set(Math.sin(t * 0.11 * (1 + i * 0.13) + i * 2.1) * rx, y + Math.sin(t * 1.5 + i) * 0.025, Math.sin(t * 0.09 * (1 + i * 0.17) + i * 3.7) * rz); m.rotation.y = t * 0.2 + i; if (i === 5) m.rotation.z = t * 0.3; }
      L.forEach((l, i) => l.color.setHSL(frac(t * 0.04 + i * 0.4), 0.9, 0.55));
      if (this.fx && Math.random() < dt * 7) this.fx.puff(g.localToWorld(V((Math.random() - 0.5) * w * 0.85, 0.05, (Math.random() - 0.5) * d * 0.85)), V(0, 0.25, 0), { life: 1.1, from: 0.05, to: 0.14, color: 0xd9f6ff, alpha: 0.55 });
    };
  }
  make_chill(g) {
    this.flies(g, 46, 6.5, '#ffd58a'); const L = [V(-1.6, 1.7, 0.8), V(1.6, 1.7, -0.8)].map(p => [p, this.light(p, '#ffab5e', 12, 10)]), fly = this.anim;
    this.anim = (dt, b, t) => { fly(dt, b, t); L.forEach(([p, s], i) => { g.localToWorld(s.pos.copy(p)); s.intensity = 11 + Math.sin(t * 1.3 + i * 2) * 2; }); };
  }
  // little lights drifting around
  flies(g, n, R, color) {
    const a = new Float32Array(n * 3), q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.BufferAttribute(a, 3)); const m = new THREE.Points(q, new THREE.PointsMaterial({ map: dot(), color, size: 0.11, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); m.frustumCulled = false; m.layers.set(2); g.add(m);
    this.anim = (dt, b, t) => { for (let i = 0; i < n; i++) { const r = R * Math.sqrt(rnd(i)), w = rnd(i + 99) * 6.28 + t * 0.05 * (rnd(i + 7) - 0.5); a[i * 3] = Math.cos(w) * r + Math.sin(t * 0.4 + i) * 0.4; a[i * 3 + 1] = 0.5 + rnd(i + 50) * 2 + Math.sin(t * 0.6 + i * 1.7) * 0.25; a[i * 3 + 2] = Math.sin(w) * r + Math.cos(t * 0.35 + i * 2) * 0.4; } q.attributes.position.needsUpdate = true; };
  }
  make_yacht(g) {
    const c = this.yacht(); if (!c) return; this.carry = { id: c.id, p: V(0, 0, 0), yaw: 0 }; this.spotY = 13;
    // strings of coloured bulbs: from the stern over the roof to the bow
    const pts = [], run = (a, b, n, sag) => { for (let i = 0; i <= n; i++) { const k = i / n, p = a.clone().lerp(b, k); p.y -= Math.sin(k * Math.PI) * sag; pts.push(p); } };
    for (const s of [-1, 1]) { run(V(s * 3.2, 4.6, -16.8), V(s * 0.4, 11, -3), 22, 1.2); run(V(s * 0.4, 11, -3), V(s * 0.3, 4.4, 20), 30, 1.6); }
    const b = new THREE.InstancedMesh(new THREE.SphereGeometry(0.15, 8, 6), glow('#fff'), pts.length), m = new THREE.Matrix4(), col = new THREE.Color(); pts.forEach((p, i) => { b.setMatrixAt(i, m.setPosition(p.x, p.y, p.z)); b.setColorAt(i, col); }); b.frustumCulled = false; g.add(b);
    const L = [V(0, 4, -14), V(0, 7, -7), V(0, 4, 10)].map(p => [p, this.light(p, '#fff', 20, 13)]);
    this.anim = (dt, bt, t) => { const n = Math.floor(this.music.song ? bt : t); pts.forEach((p, i) => b.setColorAt(i, col.setHSL(HUES[(i + n) % 6], 1, (i + n) % 2 ? 0.35 : 0.65))); b.instanceColor.needsUpdate = true; L.forEach(([p, s], i) => { g.localToWorld(s.pos.copy(p)); s.color.setHSL(HUES[(i * 2 + (n >> 2)) % 6], 0.9, 0.6); }); };
  }
  make_movie(g) {
    // every TV comes on (once: people can still switch one off); the sign hangs by the closest one
    this.tvs = new Set(); const near = () => this.house.items.filter(x => x.tv).sort((a, b) => a.g.position.distanceToSquared(g.position) - b.g.position.distanceToSquared(g.position))[0], at = g.position.clone(); let placed = false;
    this.anim = () => { for (const x of this.house.items) if (x.tv && !this.tvs.has(x)) { this.tvs.add(x); x.tv.on = true; } if (!placed && !this.carry) { const x = near(); if (x) { placed = true; g.position.set(x.g.position.x, at.y + Math.max(0, x.g.position.y - at.y > 2.5 ? x.g.position.y - at.y - 1 : 0), x.g.position.z); } } };
  }
  make_fireworks(g) {
    this.spotY = 0; g.position.set(0, 0, 0); g.rotation.y = 0; this.carry = null; const N = 130, pool = [], WAIT = 1150;
    for (let i = 0; i < 6; i++) { const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3)); const m = new THREE.Points(q, new THREE.PointsMaterial({ map: dot(), size: 1.7, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false })); m.frustumCulled = false; m.visible = false; m.layers.set(2); g.add(m); pool.push({ m, n: -1 }); }
    const L = this.light(V(0, 40, 500), '#fff', 0, 170);
    // rocket number n is the same for everyone: same moment, same place, same colour
    this.anim = () => {
      const T = this.now() - this.P.at, n = Math.floor(T / WAIT);
      for (let j = Math.max(0, n - 4); j <= n; j++) {
        const s = pool[j % 6], t = (T - j * WAIT) / 1000 - 0.9, x = -60 + rnd(j) * 120, z = 500 + rnd(j + 40) * 55, y = 48 + rnd(j + 80) * 26, a = s.m.geometry.attributes.position;
        if (s.n !== j) { s.n = j; s.boom = false; s.m.material.color.setHSL(rnd(j + 120), 1, 0.65); s.m.visible = true; }
        if (t > 3) { s.m.visible = false; continue; }
        if (t < 0) { for (let i = 0; i < N; i++) { const k = Math.max(0, 1 + t / 0.9 - rnd(i) * 0.12); a.setXYZ(i, x + (rnd(i + 5) - 0.5) * 0.5, 4 + (y - 4) * (1 - (1 - k) ** 2), z); } s.m.material.opacity = 0.35; }
        else {
          const k = 1 - Math.exp(-t * 1.7), R = 17 + rnd(j + 160) * 9, ringy = rnd(j + 200) < 0.25;
          for (let i = 0; i < N; i++) { const u = ringy ? (rnd(i) - 0.5) * 0.15 : rnd(i) * 2 - 1, w = rnd(i + 300) * 6.283, q = Math.sqrt(1 - u * u), r = R * k * (ringy ? 1 : 0.8 + rnd(i + 600) * 0.25); a.setXYZ(i, x + q * Math.cos(w) * r, y + u * r - t * t * 2.2, z + q * Math.sin(w) * r); }
          s.m.material.opacity = Math.max(0, 1 - t / 2.8) * (t > 1.2 ? 0.6 + Math.random() * 0.4 : 1);
          if (!s.boom) { s.boom = true; if (t < 0.6) { L.pos.set(x, y, z); L.color.copy(s.m.material.color); this.flashT = 1; const far = this.world.camera.position.distanceTo(L.pos), vol = Math.min(0.5, 26 / far); setTimeout(() => { if (!this.P || document.hidden) return; this.audio.burst(120, 0.6, 0.9, vol, 'lowpass'); this.audio.burst(3200, 0.7, 0.6, vol * 0.18); }, far / 343 * 1000); } }
        }
        a.needsUpdate = true;
      }
      this.flashT = Math.max(0, (this.flashT || 0) - 0.02); L.intensity = this.flashT * 2200;
    };
  }
  update(dt) {
    const g = this.root, me = this.player.body.pos;
    if (this.pending) { if (performance.now() > this.pending.until) this.pending = null; else if (!this.player.dead) { const t = this.pending; this.pending = null; this.arrive(t); } }
    if (!g) return; this.follow(); const t = (this.now() % 1e7) / 1000, d = this.P.act === 'fireworks' ? 0 : this.world.camera.position.distanceTo(g.position);
    if (d < 160 || this.P.act === 'movie') this.anim?.(dt, this.music.beat(), t);
    // within 12 m of the party the music is full; from the far end of the beach you still hear it thumping
    this.music.near(this.P.act === 'yacht' && this.crafts.craftAt(me) ? 1 : THREE.MathUtils.clamp(1 - (d - 12) / 75, 0.12, 1));
    if (this.mark) { this.mark.material.opacity = THREE.MathUtils.clamp((d - 7) / 6, 0, 0.95); this.mark.position.y = this.spotY + Math.sin(t * 2) * 0.12; }
    if (this.panel && (this.cntT = (this.cntT || 0) - dt) < 0) { this.cntT = 1; this.count(); }
  }

  /* ---------- the owner's panel: stays open while you walk around ---------- */
  toggle() { if (this.panel) return this.close(); if (this.house.mode) this.house.toggle(); if (this.input.locked) document.exitPointerLock(); this.panel = el('div', { class: 'hp-panel', role: 'dialog', 'aria-label': 'House party' }); this.hud.root().append(this.panel); this.paint(); }
  close() { this.panel?.remove(); this.panel = null; }
  count() { const n = this.mp()?.remotes.size || 0, c = this.panel?.querySelector('.hpp-n'); if (c) c.textContent = n ? `${n} guest${n > 1 ? 's' : ''} here` : 'No guests yet'; }
  paint() {
    if (!this.panel) return; const p = this.P, who = { public: '🌍 Everyone can come, and it’s on the home page', link: '🔗 People with your link can come', friends: '👥 Your friends can come, and see it on their home page', private: '🔒 Your house is private, so nobody can come in' }[this.access()] || '';
    this.panel.innerHTML = `<div class="hpp-head"><b>🎉 House party</b><span class="hpp-n dim small"></span><button class="hbtn" data-a="x" aria-label="Close">✕</button></div>
      <p class="dim small">${p ? 'Change it whenever you like. Nobody gets moved.' : 'Pick something to start the party.'}</p>
      <div class="hpp-acts">${Object.entries(ACTS).map(([k, a]) => `<button data-act="${k}" class="${p?.act === k ? 'on' : ''}" aria-pressed="${p?.act === k}"><i>${a.icon}</i><span>${esc(a.name)}</span></button>`).join('')}</div>
      ${p?.act === 'dj' || p?.act === 'chill' ? `<button class="btn sm ghost" data-a="here">📍 Move it to where I’m standing</button>` : ''}
      ${p ? `<h4>Music</h4><div class="hpp-songs">${Object.entries(SONGS).map(([k, s]) => `<button data-song="${k}" class="${p.song === k ? 'on' : ''}">${s.icon} ${esc(s.name)}</button>`).join('')}<button data-song="" class="${p.song ? '' : 'on'}">🔇 Off</button></div>${p.song && musicOff() ? '<p class="dim small">Your own music volume is off in Settings, so you won’t hear it.</p>' : ''}
      <label class="hpp-night"><input type="checkbox" ${p.night ? 'checked' : ''}> 🌙 Make it night</label>` : ''}
      <button class="btn primary hpp-tp" data-a="tp">✨ Teleport everyone to you</button>
      ${p ? '<button class="btn ghost sm" data-a="end">End party</button>' : ''}<p class="dim small">${who}. Change it with 🚪.</p>`;
    this.count(); const on = (s, f) => this.panel.querySelectorAll(s).forEach(b => { b.onclick = () => { f(b); b.blur?.(); }; });
    on('[data-act]', b => b.dataset.act !== this.P?.act && this.choose(b.dataset.act)); on('[data-a=here]', () => this.choose(this.P.act)); on('[data-song]', b => this.set({ song: b.dataset.song, songAt: Math.round(this.now()) })); on('[data-a=x]', () => this.close()); on('[data-a=end]', () => this.end()); on('[data-a=tp]', () => this.callAll());
    const n = this.panel.querySelector('.hpp-night input'); if (n) n.onchange = () => { this.set({ night: n.checked }); };
  }
}
