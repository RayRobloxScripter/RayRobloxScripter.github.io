// Streams: go live from a game and anyone can watch. This isn't video: the streamer's game records what
// happens (their camera, every player's position / pose / emote / tool, parts that moved, chat) eight times a
// second, and once a second writes that second to the database. The database only ever holds two seconds:
//   streams/<pid>        = { by, n, rk, sid, sk, title, room, at, t }   (the listing; t = heartbeat)
//   streamFrames/<pid>   = { c: this second (JSON), p: the second before (JSON), n: sequence }
//   streamViewers/<pid>/<viewer pid> = true
// Viewers load the same world and replay those two seconds about a second behind, smoothly.
// Streaming isn't allowed from Studio tests, private rooms or private servers (the database rules check too).
import * as THREE from 'three';
import { r, set, update, remove, onValue, onDisconnect, query, orderByChild, limitToLast, val } from '../core/firebase.js';

const SAMPLE_MS = 125, FRESH = 20000;
const round = (a, d = 2) => a.map(n => +n.toFixed(d));
// a part's current transform as text: [[x,y,z],[rx,ry,rz] in degrees]
const pose = m => JSON.stringify([round(m.position.toArray()), round([m.rotation.x, m.rotation.y, m.rotation.z].map(THREE.MathUtils.radToDeg), 1)]);

export function streamBlocked(src, meta) {
  if (src.test) return 'You can’t stream a Studio test.';
  if (src.house) return 'You can’t stream from a house.';
  if (src.room && src.room.public === false) return 'You can’t stream from a private room.';
  if (meta?.private) return 'You can’t stream from a private server.';
  return null;
}

/* ---------------- the streamer ---------------- */
export class StreamCaster {
  // g = { world, player, mp, tools, me, src, sk, sid, cars }
  constructor(g) { this.g = g; this.live = false; this.samples = []; this.chat = []; this.prev = '{}'; this.seq = 0; this.viewers = 0; }
  async start(title) {
    const { me, src, sk, sid } = this.g;
    this.id = me.pid;
    this.base = new Map([...this.g.world.parts.values()].map(e => [e.data.id, pose(e.mesh)]));
    const listing = { by: me.pid, n: me.profile.username, rk: src.room ? src.room.id : src.key, room: src.name.slice(0, 60), sid, sk, title: String(title || src.name).slice(0, 60), at: Date.now(), t: Date.now() };
    await set(r(`streams/${this.id}`), listing);
    onDisconnect(r(`streamFrames/${this.id}`)).remove();
    onDisconnect(r(`streams/${this.id}`)).remove();
    this.live = true; this.t0 = performance.now(); this.lastSample = 0; this.lastFlush = performance.now(); this.chunkAt = Date.now();
    this.unsub = onValue(r(`streamViewers/${this.id}`), s => { this.viewers = Object.keys(s.val() || {}).length; this.onViewers?.(this.viewers); }, () => {});
  }
  async stop() {
    if (!this.live) return;
    this.live = false; this.unsub?.();
    await remove(r(`streamFrames/${this.id}`)).catch(() => {});
    await remove(r(`streams/${this.id}`)).catch(() => {});
    remove(r(`streamViewers/${this.id}`)).catch(() => {});
  }
  chatLine(n, text) { if (this.live) this.chat.push([String(n).slice(0, 20), String(text).slice(0, 200)]); }
  // every frame from the game loop
  tick() {
    if (!this.live) return;
    const now = performance.now();
    if (now - this.lastSample >= SAMPLE_MS) { this.lastSample = now; this.sample(); }
    if (now - this.lastFlush >= 1000) { this.lastFlush = now; this.flush(); }
  }
  sample() {
    const { world, player, mp, tools } = this.g, cam = world.camera;
    const o = {};
    for (const rp of mp?.remotes.values() || []) o[rp.pid] = { p: round(rp.target.toArray()), y: +rp.tyaw.toFixed(2), s: rp.s || 0, g: rp.g, w: rp.w, e: rp.wantEmote || 0, tk: rp.tk || undefined, tc: rp.tc, tl: rp.tl ? 1 : undefined, ts: rp.ts, pt: rp.pt || undefined, pk: rp.pk, on: rp.on || undefined, lp: rp.lp || undefined, ly: rp.ly || undefined };
    o[this.id] = { ...player.netState(), ...(tools?.netState() || {}), ...(this.g.pet?.() || {}), ...(this.g.crafts?.netState() || {}) };
    this.samples.push({ t: Date.now() - this.chunkAt, c: [...round(cam.position.toArray()), ...round(cam.quaternion.toArray(), 4)], f: Math.round(cam.fov), o });
  }
  flush() {
    const { world, mp, cars } = this.g;
    // who's who (names + avatars) for the players in this second
    const who = { [this.id]: { n: this.g.me.profile.username, av: this.g.avatar } };
    for (const rp of mp?.remotes.values() || []) who[rp.pid] = { n: rp.name, av: rp.av };
    // parts that moved / changed since the world loaded (so someone who starts watching now sees them right)
    const moved = {}; let n = 0;
    for (const e of world.parts.values()) {
      if (e.data.locked || n > 300 || e.data.joint) continue;       // joints move on the viewer's side too
      const m = e.mesh, now = pose(m), base = this.base.get(e.data.id);
      if (base == null) { moved[e.data.id] = { spawn: { ...e.data, ...{ pos: JSON.parse(now)[0], rot: JSON.parse(now)[1] } } }; n++; }
      else if (!m.visible && !e.data.car && !e.data.heli && !e.data.yacht) { moved[e.data.id] = 0; n++; }
      else if (now !== base) { moved[e.data.id] = JSON.parse(now); n++; }
    }
    const gone = [...this.base.keys()].filter(id => !world.parts.has(id)).slice(0, 200);
    const carList = cars ? [...cars.cars.values()].map(c => [c.id, ...round(c.pos.toArray()), +c.yaw.toFixed(2), +c.pitch.toFixed(2), +c.roll.toFixed(2), c.seats.driver || 0, c.seats.passenger || 0]) : [];
    const chunk = JSON.stringify({ at: this.chunkAt, s: this.samples, who, moved, gone, cars: carList, crafts: this.g.crafts?.snapshot(), chat: this.chat.slice(-10) });
    this.samples = []; this.chat = []; this.chunkAt = Date.now();
    if (chunk.length > 90000) return;                         // never write a huge second (skip it)
    update(r(`streamFrames/${this.id}`), { c: chunk, p: this.prev, n: ++this.seq }).catch(e => console.warn('[Playerr] stream', e));
    this.prev = chunk;
    if (this.seq % 5 === 0) update(r(`streams/${this.id}`), { t: Date.now() }).catch(() => {});
  }
}

/* ---------------- listing ---------------- */
export async function liveStreams(rk = null) {
  const v = (await val('streams').catch(() => null)) || {};
  return Object.entries(v).map(([id, s]) => ({ id, ...s })).filter(s => Date.now() - (s.t || 0) < FRESH && (!rk || s.rk === rk)).sort((a, b) => b.at - a.at);
}
export const watchLink = id => '/play.html?watch=' + encodeURIComponent(id);

/* ---------------- the viewer ---------------- */
// Plays the stream into a world: camera, players (through a Multiplayer instance that's never joined), parts, cars
export class StreamViewer {
  constructor({ id, world, mp, cars, crafts, onChat, onEnd, onViewers, me }) {
    Object.assign(this, { id, world, mp, cars, crafts, onChat, onEnd, onViewers, me });
    this.buf = []; this.seen = new Set(); this.playT = null; this.delay = 1300;
    this.q = new THREE.Quaternion(); this.q2 = new THREE.Quaternion();
  }
  start() {
    this.unsubs = [
      onValue(r(`streamFrames/${this.id}`), s => this.receive(s.val()), () => {}),
      onValue(r(`streams/${this.id}`), s => { if (!s.val()) this.onEnd?.(); }, () => {}),
      onValue(r(`streamViewers/${this.id}`), s => this.onViewers?.(Object.keys(s.val() || {}).length), () => {}),
    ];
    if (this.me?.pid) { const ref = r(`streamViewers/${this.id}/${this.me.pid}`); set(ref, true).catch(() => {}); onDisconnect(ref).remove(); this.myRef = ref; }
  }
  stop() { this.unsubs?.forEach(u => u()); if (this.myRef) remove(this.myRef).catch(() => {}); }
  receive(v) {
    if (!v) return;
    for (const raw of [v.p, v.c]) {                            // the second before, then this second
      if (!raw || this.seen.has(raw.length + ':' + raw.slice(0, 40) + raw.slice(-40))) continue;
      this.seen.add(raw.length + ':' + raw.slice(0, 40) + raw.slice(-40));
      let ch; try { ch = JSON.parse(raw); } catch { continue; }
      if (!ch.at) continue;
      for (const s of ch.s || []) { s.abs = ch.at + s.t; this.buf.push(s); }
      this.buf.sort((a, b) => a.abs - b.abs);
      this.who = { ...(this.who || {}), ...ch.who };
      this.applyParts(ch);
      for (const [n, text] of ch.chat || []) this.onChat?.(n, text);
    }
    if (this.seen.size > 40) this.seen = new Set([...this.seen].slice(-10));
    const last = this.buf[this.buf.length - 1];
    if (last && (this.playT == null || last.abs - this.playT > 4000)) this.playT = last.abs - this.delay;   // (re)start a little behind
    while (this.buf.length > 2 && this.buf[1].abs < (this.playT ?? 0) - 200) this.buf.shift();
  }
  applyParts(ch) {
    const W = this.world;
    for (const [id, m] of Object.entries(ch.moved || {})) {
      const e = W.parts.get(id);
      if (m && m.spawn) { if (!e) W.addPart(m.spawn); continue; }
      if (!e) continue;
      if (m === 0) { e.mesh.visible = false; continue; }
      e.mesh.visible = true; e.mesh.position.fromArray(m[0]); e.mesh.rotation.set(...m[1].map(THREE.MathUtils.degToRad));
    }
    for (const id of ch.gone || []) if (W.parts.has(id)) W.removePart(id);
    this.crafts?.applySnapshot(ch.crafts);
    for (const [id, x, y, z, yaw, pitch, roll, d, ps] of ch.cars || []) {
      const c = this.cars?.cars.get(id); if (!c) continue;
      c.target = { pos: new THREE.Vector3(x, y, z), yaw, pitch, roll };
      c.seats.driver = d || null; c.seats.passenger = ps || null;
    }
  }
  // every frame: move the playback clock and pose everything
  update(dt) {
    if (this.playT == null || this.buf.length < 1) return false;
    this.playT += dt * 1000;
    const last = this.buf[this.buf.length - 1];
    if (this.playT > last.abs) this.playT = last.abs;             // waiting for the next second
    let i = 0; while (i < this.buf.length - 2 && this.buf[i + 1].abs <= this.playT) i++;
    const a = this.buf[i], b = this.buf[Math.min(i + 1, this.buf.length - 1)];
    const k = b.abs > a.abs ? THREE.MathUtils.clamp((this.playT - a.abs) / (b.abs - a.abs), 0, 1) : 0;
    const cam = this.world.camera;
    cam.position.set(a.c[0] + (b.c[0] - a.c[0]) * k, a.c[1] + (b.c[1] - a.c[1]) * k, a.c[2] + (b.c[2] - a.c[2]) * k);
    this.q.fromArray(a.c, 3); this.q2.fromArray(b.c, 3); cam.quaternion.slerpQuaternions(this.q, this.q2, k);
    if (a.f && Math.abs(cam.fov - a.f) > 0.5) { cam.fov = a.f; cam.updateProjectionMatrix(); }
    // players: the Multiplayer instance interpolates them, exactly like normal remote players
    const now = k < 0.5 ? a : b;
    for (const [pid, st] of Object.entries(now.o || {})) {
      const w = this.who?.[pid] || {};
      if (!this.mp.remotes.has(pid)) this.mp.upsert(pid, { n: w.n || 'Player', av: w.av || {}, ...st }, true);
      else this.mp.upsert(pid, st);
    }
    for (const pid of [...this.mp.remotes.keys()]) if (!now.o?.[pid]) this.mp.drop(pid);
    // cars glide to where they were; people in them sit in their seats
    for (const c of this.cars?.cars.values() || []) {
      const t = c.target; if (!t) continue;
      const kk = 1 - Math.exp(-dt * 8);
      if (c.pos.distanceTo(t.pos) > 15) c.pos.copy(t.pos); else c.pos.lerp(t.pos, kk);
      c.yaw += Math.atan2(Math.sin(t.yaw - c.yaw), Math.cos(t.yaw - c.yaw)) * kk; c.pitch += (t.pitch - c.pitch) * kk; c.roll += (t.roll - c.roll) * kk;
      c.updateVisual(dt, 0);
    }
    this.cars?.poseRemotes(this.mp);
    if (this.crafts) { for (const c of this.crafts.list) c.follow(dt); this.crafts.fx.update(dt); this.crafts.poseRemotes(this.mp, dt); }
    return true;
  }
}
