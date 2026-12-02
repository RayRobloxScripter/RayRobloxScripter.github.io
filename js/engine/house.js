// Your house: loads the furniture and wall finishes, lets the owner decorate (B), and makes things usable — sit on
// sofas, sleep in beds, play the piano, watch TV. Saved in houses/<player>; visitors see changes as they happen.
import * as THREE from 'three';
import { el, esc, $, toast, modal, confirmBox } from '../core/ui.js';
import { OFFLINE } from '../core/config.js';
import { isMobile } from '../core/device.js';
import { ITEMS, CATS, WALLS, FLOORS, item, homeItem } from '../core/home-catalog.js';
import { HOUSE } from '../worlds/villa.js';
import { HOMES, ENVS, homeKey, envKey } from '../worlds/homes.js';
import { buildItem } from './home-items.js';
import { seatPose } from './seat-pose.js';
import { balance, buyAvatar, ownedAvatars, fmtCoins } from '../core/wallet.js';
import { confirmPurchase } from '../core/purchase.js';
import { isAdmin } from '../core/moderation.js';
import { giveHome, givePanel } from '../core/gift-home.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z), MAX = 260, SLOTS = 3, UP = V(0, 1, 0), ORIGIN = V(HOUSE.x, HOUSE.y, HOUSE.z), r2 = n => Math.round(n * 100) / 100;
export class House {
  // o = { world, player, cam, input, hud, audio, me, fx, owner, mine, design, env, save(json), onEvent }
  // saved as { v, design, env, items, paint, saved: [{ design, env, items, paint }] }: the house you're in, and up to two more
  // you can switch to. Each one keeps its own furniture, colours and surroundings.
  constructor(o) {
    Object.assign(this, o); this.items = []; this.paint = {}; this.owned = {}; this.mode = false; this.held = null; this.sel = null; this.sit = null; this.mouse = new THREE.Vector2(0, 0); this.ray = new THREE.Raycaster(); this.ray.layers.enableAll(); this.cat = 'living'; this.gen = 0;
    this.painted = new Map(); for (const e of this.world.parts.values()) if (e.data.paint) { if (!this.painted.has(e.data.paint)) this.painted.set(e.data.paint, []); this.painted.get(e.data.paint).push(e.data.id); }
    if (o.mine) { this.world.canvas.addEventListener('pointermove', e => this.point(e)); this.world.canvas.addEventListener('pointerdown', e => { this.point(e); this.tap = e.pointerType === 'touch' ? { x: e.clientX, y: e.clientY, t: performance.now() } : null; });
      // phones: a quick tap (not a drag to look around) places, selects or paints
      this.world.canvas.addEventListener('pointerup', e => { const t = this.tap; this.tap = null; if (this.mode && t && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 10 && performance.now() - t.t < 400) { this.point(e); this.click(); } }); }
  }
  point(e) { const r = this.world.canvas.getBoundingClientRect(); this.mouse.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); this.moved = true; }
  async load(json) {
    let d = null; try { d = json ? JSON.parse(json) : null; } catch {} d ??= {}; const start = HOMES[this.design].start; this.saved = (Array.isArray(d.saved) ? d.saved : []).filter(x => x && Object.hasOwn(HOMES, x.design)).slice(0, SLOTS - 1); if (!Array.isArray(d.items) || (d.design || 'villa') !== this.design) d = { items: start, paint: {} };
    if (!OFFLINE) this.owned = await ownedFor(this.owner) || {}; else this.owned = Object.fromEntries([...ITEMS.map(i => homeItem(i.id)), ...Object.keys(HOMES).map(homeKey), ...Object.keys(ENVS).map(envKey)].map(k => [k, true]));
    const gen = ++this.gen; this.applyPaint(d.paint || {});
    const want = d.items.slice(0, MAX).filter(x => { const it = item(x?.i); return it && Array.isArray(x.p) && x.p.every(Number.isFinite) && (!it.price || this.owned[homeItem(it.id)]); });
    const key = x => JSON.stringify([x.i, x.p, x.r || 0, x.c || 0]), have = new Map(this.items.map(x => [key(x.d), x])), keep = new Set();
    await Promise.all(want.map(async x => { const k = key(x); if (have.has(k) && !keep.has(have.get(k))) { keep.add(have.get(k)); return; } const n = await this.spawn(x, gen).catch(e => console.warn('[Playerr] furniture', x.i, e)); if (n) keep.add(n); }));
    if (gen === this.gen) for (const x of [...this.items]) if (!keep.has(x)) this.drop(x);
  }
  applyPaint(p) { for (const [k, v] of Object.entries(p)) { const f = (k[0] === 'f' ? FLOORS : WALLS)[v]; if (!f || !this.painted.has(k) || this.paint[k] === v) continue; this.paint[k] = v; for (const id of this.painted.get(k)) this.world.updatePart(id, { material: f[1], color: f[2] }); } }
  async spawn(d, gen = this.gen) {
    const g = await buildItem(d.i, d.c); if (gen !== this.gen) return null; const it = item(d.i), x = { d: { i: d.i, p: [...d.p], r: d.r || 0, ...(d.c ? { c: d.c } : {}) }, g, it }; g.traverse(o => { o.userData.item = x; });
    this.world.scene.add(g); this.items.push(x);
    const s = g.userData.size; if (it.on !== 'wall' && it.on !== 'ceil' && !it.flat && !it.pass && s.y > 0.28 && Math.max(s.x, s.z) > 0.25) { x.cm = new THREE.Object3D(); const c = g.userData.box.getCenter(V(0, 0, 0)); x.cm.position.copy(c); g.add(x.cm); }
    if (it.light) x.light = this.world.lights.add(V(0, 0, 0), d.c && it.make === 'strip' ? d.c : it.fire ? '#ff9a4a' : '#ffdcae', it.light[1], 9);
    if (it.tv) { const c = document.createElement('canvas'); c.width = 512; c.height = 290; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const m = new THREE.Mesh(new THREE.PlaneGeometry(1.67 * +it.tv, 0.93 * +it.tv), new THREE.MeshStandardMaterial({ color: '#000', emissive: '#fff', emissiveMap: t, roughness: 0.15 })); m.position.z = 0.06; m.userData.item = x; g.add(m); x.tv = { g: c.getContext('2d'), t, on: true }; }
    this.pose(x); return x;
  }
  pose(x) {
    x.g.position.set(...x.d.p).add(ORIGIN); x.g.rotation.y = x.d.r * Math.PI / 180; x.g.updateMatrixWorld(true);
    if (x.cm) { const s = x.g.userData.size; if (x.col) this.world.physics.refresh(x.col); else x.col = this.world.physics.add(x.cm, { id: 'home' + Math.random(), name: 'Furniture', shape: 'box', size: [s.x * 0.92, s.y * (x.it.seat || x.it.bed ? 0.62 : 1), s.z * 0.92], material: 'wood', collide: true }); if (x.it.seat || x.it.bed) { x.cm.position.y = s.y * 0.31; this.world.physics.refresh(x.col); } }
    if (x.light) x.g.localToWorld(x.light.pos.set(0, x.it.light[0] * (x.it.on === 'ceil' ? -1 : 1) - (x.it.on === 'ceil' ? 0.5 : 0), x.it.on === 'wall' ? 0.3 : x.it.make === 'fireplace' ? 0.5 : 0));
  }
  drop(x) { x.g.removeFromParent(); if (x.col) this.world.physics.remove(x.col); if (x.light) this.world.lights.remove(x.light); this.items = this.items.filter(y => y !== x); if (this.sel === x) this.sel = null; }
  json() { return JSON.stringify({ v: 2, design: this.design, env: this.env, saved: this.saved || [], items: this.items.filter(x => !x.ghost).map(x => ({ ...x.d, p: x.d.p.map(r2) })), paint: this.paint }); }
  changed() { clearTimeout(this.saveT); this.saveT = setTimeout(() => this.flush(), 1200); this.bar?.querySelector('.hs-save')?.replaceChildren('Saving…'); }
  async flush() { clearTimeout(this.saveT); this.saveT = 0; try { await this.save(this.json()); this.bar?.querySelector('.hs-save')?.replaceChildren('Saved ✓'); } catch (e) { toast('Couldn’t save your house: ' + e.message, { kind: 'bad' }); } }

  /* ---------- your saved houses (up to 3), new ones, and the surroundings ---------- */
  async homes() {
    if (!this.mine || !this.saved) return; if (this.mode) this.toggle(false); if (this.input.locked) document.exitPointerLock(); this.input.enabled = false;
    if (!OFFLINE) this.owned = { ...this.owned, ...await ownedFor(this.owner) };      // they may just have been given a house
    const body = el('div', { class: 'homes' }), grid = (title, note) => { const g = el('div', { class: 'homes-grid' }); body.append(el('div', { class: 'homes-head', html: `<h3>${title}</h3><span class="dim small">${note}</span>` }), g); return g; };
    const card = (g, pic, o, text, cls, on, fn) => { const b = el('button', { class: 'home-card' + (on ? ' on' : ''), html: `<i style="background-image:url('/img/homes/${pic}.jpg')"></i><b>${esc(o.name)}</b><span class="dim small">${esc(o.blurb)}</span><em class="${cls}">${text}</em>` }); b.disabled = on; b.onclick = fn; g.append(b); return b; };
    const paint = () => {
      body.replaceChildren(); const now = { design: this.design, env: this.env, items: this.items }, mine = grid(`My houses (${this.saved.length + 1} of ${SLOTS})`, 'Switching back brings back the furniture you had there.');
      [now, ...this.saved].forEach((h, i) => {
        const w = el('div', { class: 'home-slot' }); mine.append(w); card(w, 'home_' + h.design, { name: HOMES[h.design].name, blurb: `${(ENVS[h.env] || ENVS.coast).name} · ${h.items?.length ?? 0} things` }, i ? 'Switch to this house' : '✓ You’re here', '', !i, () => this.switchTo(i - 1));
        if (i) { const x = el('button', { class: 'btn sm ghost' }, 'Remove'); x.onclick = async () => { if (!(await confirmBox('Remove this saved house?', `Its furniture layout is deleted. You still own the ${HOMES[h.design].name} and everything you bought.`, 'Remove', true))) return; const old = this.saved; this.saved = old.filter(q => q !== h); try { await this.save(this.json()); } catch (e) { this.saved = old; toast('Couldn’t remove it: ' + e.message, { kind: 'bad' }); } paint(); }; w.append(x); }
      });
      const add = grid('New house', 'Starts with its own furniture. You choose which saved houses to keep.'), envs = grid('Surroundings', 'For the house you’re in. The yacht, the pier and the helicopter are always there.'), price = (o, k) => !o.price ? 'Free' : this.owned[k] ? 'Owned' : '🪙 ' + fmtCoins(o.price), cls = (o, k) => !o.price || this.owned[k] ? '' : 'pay';
      for (const [id, o] of Object.entries(HOMES)) { const k = homeKey(id); if (o.gift && !this.owned[k] && !isAdmin()) continue; card(add, 'home_' + id, o, price(o, k), cls(o, k), false, async () => { if (await this.own(o, k, '🏠', 'A house')) await this.add(id); paint(); }); }
      for (const [id, o] of Object.entries(ENVS)) { const k = envKey(id), on = id === this.env; card(envs, 'env_' + id, o, on ? '✓ You’re here' : price(o, k), cls(o, k), on, async () => { if (await this.own(o, k, '🌲', 'Surroundings for your house')) await this.go({ env: id }); else paint(); }); }
      if (isAdmin() && !OFFLINE) { body.append(el('div', { class: 'homes-head', html: '<h3>Give the Mansion</h3>' }), givePanel('mansion')); }
    }; paint();
    await modal({ title: '🏠 Your houses', body, wide: true, actions: [{ label: 'Close' }] }); this.input.enabled = true;
  }
  // buy it if it isn't theirs yet
  async own(o, key, icon, subtitle) {
    if (o.gift && !this.owned[key]) { if (!isAdmin()) return false; try { await giveHome(key.slice(6), this.owner, this.me.profile.username); this.owned[key] = true; } catch (e) { toast('Couldn’t get it: ' + e.message, { kind: 'bad' }); return false; } }
    if (!o.price || this.owned[key]) return true;
    if (!(await confirmPurchase({ title: o.name, subtitle, icon, price: o.price, perks: [...(o.perks || [o.blurb]), 'Yours forever, use it whenever you like'], note: 'You can’t undo this purchase.' }))) return false;
    try { await buyAvatar(key, o.price); this.owned[key] = true; return true; } catch (e) { toast(/permission/i.test(e.message) ? 'Couldn’t buy it. Try again in a moment.' : e.message, { kind: 'bad' }); return false; }
  }
  here() { const { design, env, items, paint } = JSON.parse(this.json()); return { design, env, items, paint }; }
  switchTo(i) { const to = this.saved[i]; if (HOMES[to.design].gift && !this.owned[homeKey(to.design)]) return toast('You don’t have this house any more.'); const saved = [...this.saved]; saved[i] = this.here(); return this.go({ ...to, env: to.env || 'coast', saved }); }
  // a new house: tick which of the houses you have now to keep (two at most, the new one is the third)
  async add(design) {
    const have = [this.here(), ...this.saved], full = have.length >= SLOTS, body = el('div', { html: `<p class="dim small" style="margin-top:0">${full ? `You have ${SLOTS} saved houses, which is the most you can keep. Untick at least one to make room.` : 'Ticked houses stay saved with their furniture, so you can switch back.'}</p>` });
    have.forEach((h, i) => body.append(el('label', { class: 'access-row', html: `<input type="checkbox" value="${i}" ${full && i === have.length - 1 ? '' : 'checked'}><span><b>${esc(HOMES[h.design].name)}${i ? '' : ' (you’re here)'}</b><br><span class="dim small">${esc((ENVS[h.env] || ENVS.coast).name)} · ${h.items.length} things</span></span>` })));
    body.append(el('p', { class: 'dim small', text: 'Unticked houses lose their furniture layout. You keep everything you bought.' }));
    const keep = await modal({ title: `Keep which houses with the new ${HOMES[design].name}?`, body, actions: [{ label: 'Cancel', value: null }, { label: 'Move in', primary: true, onClick: () => { const k = [...body.querySelectorAll('input:checked')].map(x => have[x.value]); if (k.length >= SLOTS) { toast('Untick at least one house first.'); return false; } return { k }; } }] });
    if (keep) await this.go({ design, env: this.env, items: HOMES[design].start, paint: {}, saved: keep.k });
  }
  async go(to) {
    clearTimeout(this.saveT); this.saveT = 0; const d = { ...JSON.parse(this.json()), ...to }, f = el('div', { class: 'sleep-fade in' }); document.body.append(f);
    try { await this.save(JSON.stringify(d)); location.reload(); } catch (e) { f.remove(); toast('Couldn’t move: ' + e.message, { kind: 'bad' }); }
  }
  /* ---------- decorating ---------- */
  toggle(on = !this.mode) {
    if (!this.mine || on === this.mode) return; this.mode = on; this.cancel(); this.select(null); document.documentElement.classList.toggle('decorating', on); if (this.input.locked) document.exitPointerLock();
    if (!on) { this.ui?.remove(); this.ui = null; if (this.saveT) this.flush(); return; }
    this.stand(); this.ui = el('div', { class: 'deco' }); this.ui.innerHTML = `<div class="deco-head"><b>Decorate</b><span class="hs-save dim small"></span><span class="grow"></span><button class="btn sm ghost" data-a="homes">🏠 House</button><button class="btn sm primary" data-a="done">Done</button></div><div class="deco-cats"></div><div class="deco-grid"></div><div class="deco-tip dim small">${isMobile() ? 'Pick something, then tap where it goes. Tap something you placed to change it.' : 'Pick something, then click where it goes · R turns it (Shift+R the other way) · click something you placed to change it · Esc to stop'}</div>`;
    this.bar = this.ui; $('#hud').append(this.ui); this.ui.querySelector('[data-a=done]').onclick = () => this.toggle(false); this.ui.querySelector('[data-a=homes]').onclick = () => this.homes(); for (const ev of ['keydown']) this.ui.addEventListener(ev, e => e.stopPropagation()); this.catUI();
  }
  catUI() {
    const c = this.ui.querySelector('.deco-cats'); c.innerHTML = ''; for (const [id, icon, name] of [...CATS, ['paint', '🎨', 'Walls & floors']]) { const b = el('button', { class: id === this.cat ? 'on' : '', title: name, 'aria-label': name }, icon); b.onclick = () => { this.cat = id; this.cancel(); this.catUI(); }; c.append(b); }
    const g = this.ui.querySelector('.deco-grid'); g.innerHTML = ''; g.classList.toggle('paint', this.cat === 'paint');
    if (this.cat === 'paint') { for (const [title, list, k] of [['Walls', WALLS, 'w'], ['Floors', FLOORS, 'f']]) { g.append(el('h4', { text: title })); list.forEach(([n, m, col], i) => { const b = el('button', { class: 'deco-item sw' + (this.brush?.k === k && this.brush.i === i ? ' on' : ''), html: `<i style="background:${col} url('/assets/textures/scan/${m}/color.jpg') center/90px;background-blend-mode:multiply"></i><span>${esc(n)}</span><em>Free</em>` }); b.onclick = () => { this.brush = { k, i }; this.hud.notify(`Click a ${k === 'w' ? 'wall' : 'floor'} to use ${n}`, 2.5); this.catUI(); }; g.append(b); }); } return; }
    this.brush = null;
    for (const it of ITEMS.filter(i => i.cat === this.cat)) { const own = !it.price || this.owned[homeItem(it.id)], b = el('button', { class: 'deco-item' + (this.held?.it === it ? ' on' : ''), html: `<i><img loading="lazy" alt="" src="/assets/models/home/thumbs/${it.model || 'make_' + it.id}.png"></i><span>${esc(it.name)}</span><em class="${own ? '' : 'pay'}">${it.price ? (own ? 'Owned' : '🪙 ' + fmtCoins(it.price)) : 'Free'}</em>` }); b.onclick = () => this.pick(it); g.append(b); }
  }
  async pick(it) {
    if (it.price && !this.owned[homeItem(it.id)]) {
      this.input.enabled = false; const ok = await confirmPurchase({ title: it.name, subtitle: 'For your house', icon: '🛋️', price: it.price, perks: ['Yours forever', 'Place as many as you like'], note: 'You can’t undo this purchase.' }); this.input.enabled = true; if (!ok) return;
      try { await buyAvatar(homeItem(it.id), it.price); this.owned[homeItem(it.id)] = true; toast(`You bought the ${it.name}!`, { kind: 'good' }); this.catUI(); } catch (e) { return toast(/permission/i.test(e.message) ? 'Couldn’t buy it. Try again in a moment.' : e.message, { kind: 'bad' }); }
    }
    this.hold(it);
  }
  async hold(it, from = null) {
    this.cancel(); this.select(null); if (this.items.length >= MAX && !from) return toast(`A house can hold ${MAX} things. Remove something first.`);
    const tok = this.tok = {}, d = from ? { ...from.d } : { i: it.id, p: [0, -50, 0], r: this.lastR || 0, c: it.colors?.[0] }, g = await buildItem(it.id, d.c).catch(() => null); if (!g || this.tok !== tok) return g || toast('Couldn’t load that. Try again.');
    this.held = { it, d, g, from, ok: false }; if (from) { from.g.visible = false; if (from.col) from.col.part.collide = false; } this.box = new THREE.Box3Helper(g.userData.box, 0x35d07f); g.add(this.box); this.world.scene.add(g); this.moved = true; if (this.ui) this.catUI();
  }
  cancel() { this.tok = null; const h = this.held; if (!h) return; h.g.removeFromParent(); if (h.from) { h.from.g.visible = true; if (h.from.col) h.from.col.part.collide = true; } this.held = null; }
  hit(filter) {
    this.ray.setFromCamera(this.mouse, this.world.camera); this.ray.far = 40; const list = []; for (const e of this.world.parts.values()) if (e.mesh.visible && e.mesh.position.distanceToSquared(this.player.body.pos) < 3600) list.push(e.mesh); for (const x of this.items) if (x.g.visible) list.push(x.g);
    for (const h of this.ray.intersectObjects(list, true)) if (h.object.isMesh && h.face && (!filter || filter(h))) { h.n = h.face.normal.clone().transformDirection(h.object.matrixWorld); return h; } return null;
  }
  aim() {
    const H = this.held, on = H.it.on || 'floor', h = this.hit(x => !x.object.userData.item || on === 'floor'); if (!h) { H.ok = false; H.g.visible = false; return; } H.g.visible = true;
    const p = h.point.clone().sub(ORIGIN), snap = v => Math.round(v * 20) / 20; H.ok = on === 'floor' ? h.n.y > 0.7 : on === 'ceil' ? h.n.y < -0.7 : Math.abs(h.n.y) < 0.3;
    if (on === 'wall') { if (H.ok) { H.d.r = Math.round(Math.atan2(h.n.x, h.n.z) * 180 / Math.PI); p.addScaledVector(h.n, 0.005); } H.d.p = [r2(p.x), snap(p.y), r2(p.z)]; } else { H.d.p = [snap(p.x), r2(p.y + (on === 'floor' ? 0.002 : 0)), snap(p.z)]; }
    const q = h.point; if (Math.hypot(q.x - HOUSE.x, q.z - HOUSE.z - 4) > 34) H.ok = false; H.g.position.copy(ORIGIN).add(V(...H.d.p)); H.g.rotation.y = H.d.r * Math.PI / 180; this.box.material.color.set(H.ok ? 0x35d07f : 0xff4d4d);
  }
  turn(dir) { const h = this.held || this.sel; if (!h || h.it.on === 'wall') return; h.d.r = ((h.d.r + dir * 15) % 360 + 360) % 360; this.lastR = h.d.r; if (h === this.sel) { this.pose(h); this.changed(); } this.moved = true; }
  async click() {
    if (this.brush) { const h = this.hit(x => !x.object.userData.item), k = h?.object.userData.part?.paint; if (!k || (k[0] === 'f') !== (this.brush.k === 'f')) return this.hud.notify(this.brush.k === 'f' ? 'Click one of your floors' : 'Click one of your walls', 2); this.applyPaint({ [k]: this.brush.i }); this.audio?.play('click'); return this.changed(); }
    const H = this.held; if (H) {
      if (isMobile() || this.moved) this.aim(); if (!H.ok) return this.hud.notify({ wall: 'That goes on a wall', ceil: 'That hangs from a ceiling' }[H.it.on] || 'It needs a flat place to stand, near your house', 2);
      this.held = null; H.g.removeFromParent(); if (H.from) { H.from.g.visible = true; if (H.from.col) H.from.col.part.collide = true; H.from.d = H.d; this.pose(H.from); this.select(H.from); } else { const x = await this.spawn(H.d); this.onEvent?.('placed', {}); if (x) this.hold(H.it); } this.audio?.burst?.(220, 0.8, 0.12, 0.5, 'lowpass'); return this.changed();
    }
    const h = this.hit(); this.select(h?.object.userData.item || null);
  }
  select(x) {
    this.selBox?.removeFromParent(); this.selUI?.remove(); this.selBox = this.selUI = null; this.sel = x; if (!x || !this.ui) return; this.selBox = new THREE.Box3Helper(x.g.userData.box, 0x4f8cff); x.g.add(this.selBox);
    const b = this.selUI = el('div', { class: 'deco-sel', html: `<b>${esc(x.it.name)}</b>${(x.it.colors || []).map(c => `<button class="dot" data-c="${c}" style="background:${c}" aria-label="Colour"></button>`).join('')}<button data-a="move">Move</button><button data-a="l">⟲</button><button data-a="r">⟳</button><button data-a="dup">Copy</button><button data-a="del" class="bad">Remove</button>` });
    b.onclick = async e => { const a = e.target.dataset.a, c = e.target.dataset.c; if (c) { const d = { ...x.d, c }; this.drop(x); this.select(await this.spawn(d)); this.changed(); } else if (a === 'move') this.hold(x.it, x); else if (a === 'l' || a === 'r') this.turn(a === 'l' ? 1 : -1); else if (a === 'dup') { this.lastR = x.d.r; await this.hold(x.it); } else if (a === 'del') { this.drop(x); this.select(null); this.changed(); } }; $('#hud').append(b);
  }
  key(k) { if (k === 'KeyB') return this.toggle(), true; if (!this.mode) return false; if (k === 'KeyR') this.turn(this.input.down('ShiftLeft', 'ShiftRight') ? -1 : 1); else if ((k === 'Delete' || k === 'Backspace') && this.sel) { this.drop(this.sel); this.select(null); this.changed(); } else return false; return true; }
  escape() { if (!this.mode) return false; if (this.held) { this.cancel(); this.catUI(); } else if (this.sel) this.select(null); else this.toggle(false); return true; }

  /* ---------- using things ---------- */
  near() {
    if (this.mode || this.sit || this.player.dead) return null; const p = this.player.body.pos; let best = null, bd = 1.35;
    for (const x of this.items) { if (x.g.position.distanceToSquared(p) > 16) continue; if (x.it.seat) x.it.seat.forEach((s, i) => { if (this.takenBy?.(x.g.localToWorld(V(...s)))) return; const a = x.g.localToWorld(V(s[0], 0, s[2])), d = Math.hypot(a.x - p.x, a.z - p.z) + Math.abs(a.y - p.y) * 0.4; if (d < bd) { bd = d; best = { x, seat: s, text: 'sit down', icon: '🪑 Sit' }; } }); else if (x.it.bed || x.it.music || x.it.tv) { const s = x.g.userData.size, d = Math.hypot(x.g.position.x - p.x, x.g.position.z - p.z) - Math.max(s.x, s.z) / 2 + 0.3; if (d < bd && Math.abs(x.g.position.y - p.y) < 2.2) { bd = d; best = { x, text: x.it.bed ? 'sleep' : x.it.tv ? (x.tv.on ? 'turn the TV off' : 'turn the TV on') : x.it.make === 'piano' ? 'play the piano' : x.on ? 'stop the music' : 'play music', icon: x.it.bed ? '😴 Sleep' : x.it.tv ? '📺 TV' : '🎵 Play' }; } } }
    return best;
  }
  use() {
    if (this.sit) { this.stand(); return true; } const n = this.near(); if (!n) return false; const P = this.player, x = n.x;
    if (n.seat) { const at = x.g.localToWorld(V(...n.seat)), yaw = x.g.rotation.y, f = x.g.userData.size.z / 2 + 0.45; this.sit = { at, yaw, out: x.g.localToWorld(V(n.seat[0], 0.05, f)) }; P.inCar = true; P.body.vel.set(0, 0, 0); P.character.stopEmote?.(); this.onEvent?.('sit', { id: x.it.id + x.d.p.join() }); }
    else if (x.it.bed) { const f = el('div', { class: 'sleep-fade' }); document.body.append(f); requestAnimationFrame(() => f.classList.add('in')); setTimeout(() => { const E = this.world.env, night = E.elev > 5; E.setTime(night ? 22.5 : 8); this.hud.notify(night ? 'It’s night now. Sweet dreams 🌙' : 'Good morning! ☀️', 3); f.classList.remove('in'); setTimeout(() => f.remove(), 900); }, 1000); }
    else if (x.it.tv) { x.tv.on = !x.tv.on; this.audio?.play('click'); } else if (x.it.make === 'piano') { const s = [[0, 4, 7, 12, 16, 12, 7, 4], [9, 12, 16, 21, 24, 21, 16, 12], [5, 9, 12, 17, 21, 17, 12, 9], [7, 11, 14, 19, 23, 19, 14, 11]]; s.flat().forEach((q, i) => { const fr = 130.8 * 2 ** (q / 12); this.audio?.tone(fr * 2, 1.1, 0.09, 'triangle', 0, i * 0.2); if (i % 8 === 0) this.audio?.tone(fr, 2, 0.1, 'triangle', 0, i * 0.2); }); } else { x.on = !x.on; x.beat = 0; } return true;
  }
  stand() { if (!this.sit) return; const P = this.player; P.body.pos.copy(this.sit.out); P.body.vel.set(0, 0, 0); P.inCar = false; P.yaw = this.sit.yaw; P.character.root.visible = true; P.character.root.rotation.set(0, P.yaw, 0); this.sit = null; }
  update(dt) {
    const t = performance.now() / 1000, P = this.player;
    if (this.mode && this.held && (this.moved || (this.aimT = (this.aimT || 0) - dt) < 0)) { this.aimT = 0.1; this.moved = false; this.aim(); }
    if (this.sit) { const ch = P.character; ch.animate(dt, 0, true); sitAt(ch, this.sit.at, this.sit.yaw); P.body.pos.copy(this.sit.at).y -= 0.45; P.yaw = this.sit.yaw; ch.root.visible = !this.cam.firstPerson; const m = this.input.move(); if (m.mag > 0.5 || this.input.jumping()) this.stand(); }
    for (const x of this.items) {
      const far = x.g.position.distanceToSquared(P.body.pos) > 900; x.g.visible = !far && x !== this.held?.from; if (far) continue;
      if (x.it.spin) x.g.rotation.y += dt * 4; if (x.it.fire && this.fx && Math.random() < dt * 14) { const F = x.it.fire, p = x.g.localToWorld(F.length ? V((Math.random() - 0.5) * F[2], F[0], F[1]) : V((Math.random() - 0.5) * 0.4, x.it.make ? 0.3 : 0.35, x.it.make ? 0.05 : (Math.random() - 0.5) * 0.4)); this.fx.puff(p, V(0, 0.7, 0), { life: 0.6, from: 0.16, to: 0.36, color: Math.random() < 0.5 ? 0xff7a1a : 0xffc04a, alpha: 0.8, add: true }); x.light.intensity = x.it.light[1] * (0.8 + Math.random() * 0.4); }
      if (x.tv && (x.tvT = (x.tvT || 0) - dt) < 0) { x.tvT = 0.1; const g = x.tv.g; g.fillStyle = '#000'; g.fillRect(0, 0, 512, 290); if (x.tv.on) { const q = g.createLinearGradient(0, 0, 0, 290), k = (Math.sin(t * 0.07) + 1) / 2; q.addColorStop(0, `hsl(${215 + k * 40},55%,${22 + k * 25}%)`); q.addColorStop(0.6, `hsl(${25 + k * 15},85%,62%)`); q.addColorStop(0.61, '#0e2a22'); q.addColorStop(1, '#07140f'); g.fillStyle = q; g.fillRect(0, 0, 512, 290); for (let l = 0; l < 3; l++) { g.fillStyle = `hsl(205,28%,${30 - l * 9}%)`; g.beginPath(); g.moveTo(0, 290); for (let i = 0; i <= 512; i += 8) g.lineTo(i, 190 + l * 22 - Math.abs(Math.sin((i + t * (8 + l * 16)) * 0.011 + l * 2)) * (70 - l * 18)); g.lineTo(512, 290); g.fill(); } } x.tv.t.needsUpdate = true; }
      if (x.on && this.audio?.ctx) { const b = Math.floor(t / 0.3); if (b !== x.beat) { x.beat = b; const v = Math.min(1, 4 / (2 + x.g.position.distanceTo(P.body.pos))); if (b % 2 === 0) this.audio.tone(70, 0.16, 0.3 * v, 'sine', 0.5); this.audio.burst(6500, 1, 0.05, 0.08 * v, 'highpass'); const c = [[220, 262, 330], [175, 220, 262], [131, 165, 196], [196, 247, 294]][Math.floor(b / 8) % 4]; this.audio.tone(c[b * 5 % 3] * 2, 0.22, 0.035 * v, 'square'); } }
    }
  }
  netState() { return { si: this.sit ? [...this.sit.at.toArray().map(r2), r2(this.sit.yaw)] : null }; }
  poseRemotes(mp) { const taken = []; for (const rp of mp?.remotes.values() || []) { if (!rp.si) { if (rp.sat) { rp.sat = false; rp.ch.root.rotation.set(0, rp.yaw, 0); } continue; } rp.sat = true; rp.s = 0; rp.g = 1; const at = V(rp.si[0], rp.si[1], rp.si[2]); taken.push(at); sitAt(rp.ch, at, rp.si[3]); rp.pos.copy(rp.ch.root.position); } this.takenBy = p => taken.some(a => a.distanceToSquared(p) < 0.1); }
}
export function sitAt(ch, at, yaw) { if (!ch?.model) return; ch.root.rotation.set(0, yaw, 0); const off = seatPose(ch, yaw, 1, false); ch.root.position.copy(at).sub(off); ch.root.position.y += 0.08; ch.root.updateMatrixWorld(true); }
async function ownedFor(pid) { const { val } = await import('../core/firebase.js'); return (await val(`ownedAvatars/${pid}`).catch(() => null)) || {}; }
