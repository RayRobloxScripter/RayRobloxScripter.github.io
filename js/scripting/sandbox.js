// Game side of room scripts: starts the sandbox worker, carries out what the script asks for, smooth
// tweens, and a watchdog that stops scripts stuck in an endless loop.
import * as THREE from 'three';
import { cleanJoint } from '../engine/joints.js';

const EASE = {
  linear: t => t, in: t => t * t * t, out: t => 1 - (1 - t) ** 3,
  inOut: t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  bounce: t => { const n = 7.5625, d = 2.75; if (t < 1 / d) return n * t * t; if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75; if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375; return n * (t -= 2.625 / d) * t + 0.984375; },
};

export class ScriptHost {
  // hooks: { player, hud: {notify, big, chat, stat}, audio, env, log(kind, text, line) }
  constructor(world, hooks) { this.world = world; this.h = hooks; this.tweens = []; this.idMap = new Map(); }
  start(code) {
    this.stop();
    if (!code || !code.trim()) return;
    this.worker = new Worker(new URL('./sandbox-worker.js', import.meta.url));
    this.worker.onmessage = e => this.handle(e.data);
    this.worker.onerror = e => { this.h.log?.('error', e.message || 'Script error'); e.preventDefault(); };
    const parts = [...this.world.parts.values()].filter(p => !p.data.locked).map(({ data: d }) => ({ id: d.id, name: d.name, shape: d.shape, pos: d.pos, rot: d.rot, size: d.size, color: d.color, material: d.material, anchored: d.anchored, collide: d.collide, transparency: d.transparency }));
    const net = this.h.net;
    this.worker.postMessage({ t: 'init', code, parts, player: { name: this.h.playerName || 'Player' },
      me: net?.me, roster: net?.roster(this.myPos()), host: net ? net.isHost() : true, server: net?.server(), shared: net?.sharedNow?.() || {}, gui: this.h.gui ? [...this.h.gui.items.values()] : [] });
    this.pong = performance.now();
    this.tickTimer = setInterval(() => this.tick(), 100);
    this.h.log?.('info', 'Script started');
  }
  stop() {
    clearInterval(this.tickTimer); this.h.npcs?.clear?.();
    this.worker?.terminate(); this.worker = null; this.tweens = [];
  }
  post(m) { this.worker?.postMessage(m); }
  tick() {
    if (!this.worker) return;
    // the browser slows or pauses this tab while it's in the background: that's not the script's fault, so
    // don't count the time our own ticks were held up
    const now = performance.now();
    if (this.lastTick && now - this.lastTick > 1500) this.pong = now;
    this.lastTick = now;
    if (now - this.pong > 4000) {
      this.stop(); this.h.log?.('error', 'Script stopped: it stopped responding (probably an endless loop without game.wait).');
      return;
    }
    const net = this.h.net;
    const roster = net?.roster(this.myPos());
    this.post({ t: 'tick', pos: this.myPos(), health: this.h.player?.health ?? 100, roster, host: net ? net.isHost() : true, server: net?.server(), npcs: this.h.npcs?.report(roster), tools: this.h.tools ? { list: this.h.tools.list.map(x => ({ ...x })), equipped: this.h.tools.current?.name || null } : null, spec: this.h.spectate?.target || null });
  }
  myPos() { const p = this.h.player?.body.pos; return p ? [p.x, p.y, p.z] : [0, 0, 0]; }
  // from the server (other players)
  sharedChanged(k, v) { this.post({ t: 'shared', k, v }); }
  eventReceived(name, data, from) { this.post({ t: 'event', name, data, from }); }
  npcArrived(id, ok, seq) { this.post({ t: 'npcArrived', id, ok, seq }); }
  touched(part) { if (part && !part.locked) this.post({ t: 'touch', id: part.id }); }
  key(code) { const k = code.replace(/^Key/, '').replace(/^Digit/, ''); this.post({ t: 'key', key: k }); }
  playerJoined(name, id) { this.post({ t: 'join', name, id }); }
  chatted(name, text) { this.post({ t: 'chat', name, text }); }
  guiClicked(name) { this.post({ t: 'guiClick', name }); }
  toolUsed(tool, hit, list) { this.post({ t: 'toolUse', tool: { ...tool }, hit, list }); }
  wasHit(info) { this.post({ t: 'hit', info }); }
  emoted(id) { this.post({ t: 'emoted', id }); }
  handle(m) {
    const W = this.world, P = this.h.player;
    switch (m.t) {
      case 'pong': this.pong = performance.now(); break;
      case 'set': if ('joint' in m.props) m.props.joint = cleanJoint(m.props.joint); W.updatePart(m.id, m.props); break;
      case 'spawn': W.addPart({ ...m.part, id: m.id }); break;
      case 'destroy': W.removePart(m.id); break;
      case 'tween': this.addTween(m); break;
      case 'sound': this.h.audio?.play(m.kind); break;
      case 'env':
        if (m.time != null && isFinite(m.time)) W.env.setTime(m.time);
        if (m.gravity != null && isFinite(m.gravity)) W.physics.gravity = Math.max(0, Math.min(200, m.gravity));
        break;
      case 'wx': this.h.wx?.run(m); break;
      case 'ui':
        if (m.op === 'notify') this.h.hud?.notify(m.text, m.s);
        else if (m.op === 'big') this.h.hud?.big(m.text, m.s);
        else if (m.op === 'chat') this.h.hud?.chat(m.text);
        else if (m.op === 'stat') this.h.hud?.stat(m.name, m.value);
        else if (m.op === 'names') this.h.setNames?.(m.v);
        break;
      case 'player':
        if (!P) break;
        if (m.op === 'teleport' && m.v) { P.body.pos.fromArray(m.v); P.body.vel.set(0, 0, 0); }
        else if (m.op === 'speed') { P.walk = Math.max(0, Math.min(60, m.v)); P.run = P.walk * 1.8; }
        else if (m.op === 'jump') P.jumpV = Math.max(0, Math.min(60, m.v));
        else if (m.op === 'respawn') P.respawn();
        else if (m.op === 'kill') P.kill();
        else if (m.op === 'damage') P.damage(m.v);
        else if (m.op === 'heal') P.health = Math.min(100, P.health + (m.v || 0));
        else if (m.op === 'checkpoint' && m.v) P.checkpoint = new THREE.Vector3(m.v[0], m.v[1] + 1.5, m.v[2]);
        else if (m.op === 'emote') { if (m.v) P.character.emote(m.v); else P.character.stopEmote(); }
        break;
      case 'gui': {
        const G = this.h.gui; if (!G) break;
        if (m.op === 'set') G.set(m.name, m.props || {});
        else if (m.op === 'create') G.add({ ...(m.props || {}), name: m.name });
        else if (m.op === 'remove') G.remove(m.name);
        break;
      }
      case 'tools': {
        const T = this.h.tools; if (!T) break;
        if (m.op === 'give') T.give(m.v); else if (m.op === 'take') T.take(m.v); else if (m.op === 'clear') T.clear();
        else if (m.op === 'equip') T.equipNamed(m.v); else if (m.op === 'pvp') T.pvp = !!m.v;
        break;
      }
      case 'spectate': this.h.spectate?.[m.op]?.(m.v); break;
      case 'shared': this.h.net?.setState(m.k, m.v); break;
      case 'npc': this.h.npcs?.handle(m); break;
      case 'data':
        Promise.resolve().then(() => this.h.data ? this.h.data(m) : null)
          .then(value => this.post({ t: 'dataRes', req: m.req, ok: true, value: value ?? null }), e => this.post({ t: 'dataRes', req: m.req, ok: false, error: e.message }));
        break;
      case 'broadcast': this.h.net?.emit(m.name, m.data); break;
      case 'server': this.h.net?.serverOp(m.op, m.v); break;
      case 'log': this.h.log?.('log', m.text); break;
      case 'error': this.h.log?.('error', m.text, m.line); break;
    }
  }
  addTween(m) {
    const e = this.world.parts.get(m.id); if (!e) return;
    const from = { pos: [...e.data.pos], rot: [...e.data.rot] };
    this.tweens = this.tweens.filter(t => !(t.id === m.id && Object.keys(m.props).some(k => k in t.props)));
    this.tweens.push({ id: m.id, seq: m.seq, from, props: m.props, t0: performance.now(), ms: m.ms, ease: EASE[m.ease] || EASE.inOut });
  }
  // called every frame by the game
  update() {
    if (!this.tweens.length) return;
    const now = performance.now();
    this.tweens = this.tweens.filter(tw => {
      const k = tw.ms ? Math.min(1, (now - tw.t0) / tw.ms) : 1, e = tw.ease(k), props = {};
      if (tw.props.pos) props.pos = tw.from.pos.map((v, i) => v + (tw.props.pos[i] - v) * e);
      if (tw.props.rot) props.rot = tw.from.rot.map((v, i) => v + (tw.props.rot[i] - v) * e);
      if (k >= 1) Object.assign(props, tw.props);    // colour, size… apply at the end
      if (Object.keys(props).length) this.world.updatePart(tw.id, props);
      if (k >= 1) { this.post({ t: 'tweenDone', seq: tw.seq }); return false; }
      return true;
    });
  }
}

// The scripting reference shown in Studio (and given to Dash Lite for Script Help)
export const API_DOC = `Playerr room scripts are JavaScript. They run once when the room starts. Use await game.wait(seconds) inside loops.
Parts (found by their Name in the Explorer):
  const door = game.part('Door')            // first part with that name, or null
  game.parts('Coin')                         // every part with that name
  door.position / rotation / size            // {x, y, z}  (rotation in degrees)
  door.set({ color: '#ff0000', material: 'neon', transparency: 0.5, collide: false, kill: true })
  fan.set({ joint: { type: 'motor', axis: 'y', speed: 180 } })   // joints: motor (spins), hinge (door/gate), rope (hangs & swings), spring (bounce pad) · joint: null removes it
  door.moveTo(x, y, z); door.moveBy(0, 5, 0); door.rotateTo(0, 90, 0)
  await door.tween({ position: [0, 10, 0], rotation: [0, 180, 0] }, 2, 'inOut')   // eases: linear in out inOut bounce
  door.onTouch((player, part) => { ... })    // or game.onTouch('Coin', fn) for every part named Coin
  door.clone({ position: [5, 2, 0] }); door.destroy()
  game.spawn({ shape: 'sphere', position: [0, 20, 0], size: [2, 2, 2], color: '#ffd700', material: 'gold', anchored: false })
  shapes: box sphere cylinder wedge cone torus · materials: plastic smooth concrete brick wood planks metal gold chrome glass marble neon grass sand rock snow asphalt ice water mirror fabric lava facade
Player:
  game.player.position · game.player.health · game.player.name
  game.player.teleport(x, y, z) · setSpeed(16) · setJump(12) · respawn() · kill() · damage(10) · heal(10) · setCheckpoint(part)
Events and timing:
  game.onStart(fn) · game.onKey('E', fn) · game.onPlayerJoin(p => …) · game.onChat(m => …)
  await game.wait(1) · game.after(2, fn) · game.every(0.5, fn) · game.random(a, b) · game.randomInt(a, b)
Screen and sound:
  game.notify('Hello!') · game.showText('YOU WIN', 3) · game.chat('System message') · game.stat('Coins', 5)
  game.sound('coin' | 'win' | 'hit' | 'jump' | 'click' | 'splash' | 'error')
World: game.setTime(18.5) · game.setGravity(24)
Weather: game.weather('rain' | 'snow' | 'fireflies' | 'clear') · game.storm(30) (rain, wind, lightning; game.storm(false) ends it)
  game.lightning() · game.earthquake(5, 1.5) (seconds, strength 0.1–5) · game.blackout(true | false) · game.fog(3) (0–10) · game.wind(4) (0–8)
Multiplayer (everyone in this server runs the same script; let the host run the game):
  game.me → {id, name} · game.players() → [{id, name, position, isHost, isMe}] · game.playerCount · game.playerNamed('Ann')
  game.isHost · game.onBecomeHost(fn) · game.onPlayerJoin(p => …) · game.onPlayerLeave(p => …)
  game.shared.set('phase', 'seek') · game.shared.get('phase') · game.shared.onChange('phase', v => …)   // same for everyone
  game.broadcast('found', { id }) · game.on('found', (data, from) => …)                                  // events to everyone
Game passes (made in Studio → Passes; players buy them with coins and you get 90%):
  if (game.passes.owns('VIP')) game.player.setSpeed(24)      // give the perks
  game.passes.list() → [{ id, name, price, perks, owned }] · await game.passes.prompt('VIP') → true if they bought it
  game.onPassBought(pass => { … })                            // right after someone buys one in the game
Saved data (kept for each player in this game, even after they leave — use await):
  const coins = await game.data.load('coins', 0) · await game.data.save('coins', coins + 1) · await game.data.increment('wins') · game.data.remove('key')
  values can be numbers, text, lists or objects (up to about 4 KB each)
  const lb = game.data.leaderboard('Wins'); await lb.add(1) · await lb.best(score) · await lb.lowest(seconds) · await lb.set(n) · await lb.mine()
  await lb.top(10) → [{ name, value }] (biggest first) · await lb.top(10, true) (smallest first, e.g. fastest times)
NPCs (the host moves them; everyone sees them):
  const m = game.npc('Monster', { model: 'clown', color: '#7a0000', scale: 1.15, position: [0, 0, 0], speed: 6 })   // models: soldier michelle avatar vegas clown goblin xbot
  m.moveTo(x, y, z) · await m.walkTo(x, y, z) (→ true when it arrives, false if stuck) · m.stop() · m.setSpeed(10) · m.teleport(x, y, z)
  m.position · m.sees (ids of players it can see) · m.canSee(player) · m.distanceTo(player)
  game.showNametags(false)   // hide other players' name tags on your screen (e.g. for the seeker)
Screen UI (lay it out in Studio → UI, then find it here by its Name):
  const shop = game.ui.get('ShopButton'); shop.onClick(() => { … }) · shop.setText('Shop (3)') · shop.hide() · shop.show()
  game.ui.get('HealthBar').setValue(0.5)        // bars go from 0 to 1
  el.set({ text, x, y, w, h, bg: '#ff0000', color: '#ffffff', size: 24, radius: 12, visible: true })   // x y w h are % of the screen
  game.ui.create({ name: 'Timer', type: 'label', text: '3:00', x: 45, y: 2, w: 10, h: 6 })   // types: button label panel bar icon
Tools (the hotbar: 1–9 to equip, click / Use to use). Starter tools can also be set in Studio → UI:
  game.tools.give('sword') · give('flashlight') · give('blaster', { damage: 10 }) · give({ name: 'Wand', icon: '🪄', color: '#a020f0', damage: 5, range: 4 })
  game.tools.take('Sword') · game.tools.clear() · game.tools.equip('Sword') · game.tools.has('Sword') · game.tools.list() · game.tools.equipped
  game.onToolUse((tool, hit) => { if (hit?.npc) hit.npc.teleport(0, -50, 0); if (hit?.part) hit.part.destroy() })   // hit: { player, npc, part, position } or null
  game.onHit(({ by, tool, damage }) => …)   // another player's tool hit you (you lose the damage automatically)
  game.tools.pvp(false)                      // tools can't hurt other players (still calls onToolUse)
Emotes:
  game.player.emote('wave') · game.player.stopEmote() · game.onEmote(id => …) · npc.emote('dance')
  emotes: dance nod shake sad sneak wave point clap cheer salute shrug flex dab (scripts can use every one, even the paid ones)
Spectating:
  game.spectate(player)        // watch someone (or game.spectate() for anyone); arrows / ◀ ▶ switch, Stop to return
  game.stopSpectating() · game.player.spectating (id or null) · game.allowSpectate(false) hides the 👁 button
Server (who can join):
  game.server.lock() / unlock()        // lock when a round starts: no one new can join (people who drop can reconnect)
  game.server.allowReconnect(false)   // …and nobody can reconnect either · game.server.closed() does both
  game.server.friendsOnly() · inviteOnly() · makePublic() · game.server.locked · game.server.maxPlayers · game.server.id
Debug: print('text') shows in the Output panel.`;
