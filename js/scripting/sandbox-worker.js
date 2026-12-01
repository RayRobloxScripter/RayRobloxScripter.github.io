// Runs a room's script in a locked-down Web Worker. Scripts can't reach the page, the network,
// storage or your account — only the `game` API below, which sends requests to the game.
'use strict';
const send = self.postMessage.bind(self);
const AsyncFunction = (async () => {}).constructor;
(() => {
  const block = ['fetch', 'XMLHttpRequest', 'WebSocket', 'WebSocketStream', 'EventSource', 'importScripts', 'indexedDB', 'caches',
    'Worker', 'SharedWorker', 'BroadcastChannel', 'navigator', 'location', 'Request', 'Response', 'Headers', 'WebTransport', 'FileReaderSync', 'createImageBitmap', 'OffscreenCanvas'];
  for (let o = self; o; o = Object.getPrototypeOf(o)) for (const k of block) {
    try { Object.defineProperty(o, k, { value: undefined, writable: false, configurable: false }); } catch {}
  }
})();

const parts = new Map();               // id → state
let player = { pos: [0, 0, 0], health: 100, name: 'Player' };
const touchHandlers = new Map(), keyHandlers = new Map(), startHandlers = [], joinHandlers = [], chatHandlers = [];
// multiplayer: everyone in this server, the host, shared state and events
let roster = [], me = { id: '', name: 'Player' }, host = true, server = { id: '', maxPlayers: 1, locked: false, access: 'public' };
const shared = new Map(), sharedHandlers = new Map(), eventHandlers = new Map(), leaveHandlers = [], hostHandlers = [];
const fire = (list, ...a) => (list || []).forEach(h => run(h, ...a));
// NPCs (the engine reports where they are and who they can see)
const npcState = new Map(); let npcSeq = 0; const npcWaits = new Map();
class Npc {
  constructor(id) { this.id = id; }
  get name() { return this.id; }
  get position() { return asVec(npcState.get(this.id)?.p || [0, 0, 0]); }
  get sees() { return [...(npcState.get(this.id)?.sees || [])]; }               // ids of players it can see
  canSee(player) { return this.sees.includes(typeof player === 'string' ? player : player?.id); }
  distanceTo(p) { const a = this.position, b = p.position || asVec(toArr(p)); return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }
  emote(id) { send({ t: 'npc', op: 'emote', id: this.id, v: id == null ? null : String(id) }); }
  moveTo(x, y, z) { const seq = ++npcSeq; send({ t: 'npc', op: 'move', id: this.id, v: typeof x === 'object' ? toArr(x.position || x) : [x, y, z], seq }); return seq; }
  // walk somewhere and wait until it gets there (true) or gets stuck (false)
  walkTo(x, y, z) { const seq = this.moveTo(x, y, z); return new Promise(res => npcWaits.set(seq, res)); }
  stop() { send({ t: 'npc', op: 'stop', id: this.id }); }
  setSpeed(n) { send({ t: 'npc', op: 'speed', id: this.id, v: Number(n) }); }
  teleport(x, y, z) { const v = typeof x === 'object' ? toArr(x.position || x) : [x, y, z]; npcState.set(this.id, { ...(npcState.get(this.id) || {}), p: v }); send({ t: 'npc', op: 'teleport', id: this.id, v }); }
  destroy() { send({ t: 'npc', op: 'remove', id: this.id }); }
}
// saved data: requests go to the game, which answers later
const dataWaits = new Map(); let dataSeq = 0;
const ask = (op, args) => new Promise((res, rej) => { const req = ++dataSeq; dataWaits.set(req, { res, rej }); send({ t: 'data', op, req, ...args }); });
const board = name => Object.freeze({
  set: v => ask('boardSet', { board: String(name), value: Number(v) || 0 }),           // your score on this leaderboard
  add: v => ask('boardAdd', { board: String(name), value: Number(v) || 0 }),           // add to your score → new score
  best: v => ask('boardBest', { board: String(name), value: Number(v) || 0 }),         // keep only if it beats your score
  lowest: v => ask('boardLow', { board: String(name), value: Number(v) || 0 }),        // keep only if lower (best times)
  mine: () => ask('boardMine', { board: String(name) }),
  top: (n = 10, lowFirst = false) => ask('boardTop', { board: String(name), n: Math.min(100, Math.max(1, n)), low: !!lowFirst }),
});
// the room's UI (Studio → UI): name → element; clicks come back from the game
const gui = new Map(), guiClicks = new Map();
const GUI_PROPS = ['text', 'x', 'y', 'w', 'h', 'bg', 'color', 'fill', 'size', 'radius', 'value', 'visible', 'z'];
const guiProps = p => { const o = {}; for (const k of GUI_PROPS) if (p && p[k] !== undefined) o[k] = k === 'visible' ? !!p[k] : typeof p[k] === 'number' ? p[k] : String(p[k]); return o; };
class UiEl {
  constructor(name) { this.name = name; }
  get _s() { return gui.get(this.name) || {}; }
  get type() { return this._s.type; } get text() { return this._s.text; } get visible() { return this._s.visible !== false; } get value() { return this._s.value; }
  get exists() { return gui.has(this.name); }
  set(props) { const c = guiProps(props); Object.assign(this._s, c); send({ t: 'gui', op: 'set', name: this.name, props: c }); return this; }
  setText(t) { return this.set({ text: String(t) }); }
  setValue(v) { return this.set({ value: Math.max(0, Math.min(1, Number(v) || 0)) }); }    // bars: 0 – 1
  show() { return this.set({ visible: true }); } hide() { return this.set({ visible: false }); }
  onClick(fn) { if (!guiClicks.has(this.name)) guiClicks.set(this.name, []); guiClicks.get(this.name).push(fn); return this; }
  destroy() { gui.delete(this.name); send({ t: 'gui', op: 'remove', name: this.name }); }
}
// tools (the hotbar): what I have and what's in my hand
let toolList = [], toolEquipped = null; const toolUseHandlers = [], hitHandlers = [], emoteHandlers = [];
let spectating = null;
// game passes in this room (the game tells us which ones this player owns)
let passList = []; const passHandlers = [];
const findPass = k => passList.find(p => p.id === k || p.name === k);
const pub = p => ({ id: p.id, name: p.name, position: asVec(p.pos || [0, 0, 0]), isHost: roster[0]?.id === p.id, isMe: p.id === me.id });
let tweenSeq = 0; const tweenDone = new Map();
const toArr = v => Array.isArray(v) ? v.slice(0, 3).map(Number) : v && typeof v === 'object' ? [Number(v.x) || 0, Number(v.y) || 0, Number(v.z) || 0] : null;
const vec = (x = 0, y = 0, z = 0) => ({ x, y, z });
const asVec = a => ({ x: a[0], y: a[1], z: a[2] });
function clean(props) {
  const out = {};
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'position' || k === 'pos') out.pos = toArr(v);
    else if (k === 'rotation' || k === 'rot') out.rot = toArr(v);
    else if (k === 'size') out.size = toArr(v).map(n => Math.max(0.05, Math.min(2048, n)));
    else if (['color', 'material', 'name', 'shape'].includes(k)) out[k] = String(v);
    else if (['anchored', 'collide', 'kill', 'shadow'].includes(k)) out[k] = !!v;
    else if (k === 'transparency' || k === 'reflectance') out[k] = Math.min(1, Math.max(0, Number(v) || 0));
    else if (k === 'light') out.light = v ? { color: String(v.color || '#ffd9a0'), intensity: Number(v.intensity ?? 25), range: Number(v.range ?? 18) } : null;
    else if (k === 'joint') out.joint = v && typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : null;   // checked by the game (engine/joints.js)
  }
  return out;
}

class Part {
  constructor(id) { this.id = id; }
  get _s() { return parts.get(this.id) || {}; }
  get name() { return this._s.name; }
  get position() { return asVec(this._s.pos || [0, 0, 0]); }
  get rotation() { return asVec(this._s.rot || [0, 0, 0]); }
  get size() { return asVec(this._s.size || [1, 1, 1]); }
  get color() { return this._s.color; }
  get exists() { return parts.has(this.id); }
  set(props) { const c = clean(props); Object.assign(this._s, c); send({ t: 'set', id: this.id, props: c }); return this; }
  moveTo(x, y, z) { return this.set({ pos: typeof x === 'object' ? x : [x, y, z] }); }
  moveBy(x, y, z) { const p = this._s.pos; return this.set({ pos: [p[0] + x, p[1] + y, p[2] + z] }); }
  rotateTo(x, y, z) { return this.set({ rot: typeof x === 'object' ? x : [x, y, z] }); }
  tween(props, seconds = 1, ease = 'inOut') {
    const c = clean(props), id = ++tweenSeq;
    send({ t: 'tween', id: this.id, props: c, ms: Math.max(0, seconds * 1000), ease, seq: id });
    return new Promise(res => tweenDone.set(id, () => { Object.assign(this._s, c); res(this); }));
  }
  onTouch(fn) { game.onTouch(this, fn); return this; }
  clone(props = {}) { return game.spawn({ ...this._s, ...props, id: undefined }); }
  destroy() { parts.delete(this.id); send({ t: 'destroy', id: this.id }); }
}

const game = {
  vec,
  part(name) { for (const [id, s] of parts) if (s.name === name) return new Part(id); return null; },
  parts(name) { return [...parts].filter(([, s]) => name == null || s.name === name).map(([id]) => new Part(id)); },
  spawn(props = {}) {
    const id = 's' + Math.random().toString(36).slice(2, 10);
    const s = { shape: 'box', name: 'Part', pos: [0, 5, 0], rot: [0, 0, 0], size: [2, 2, 2], color: '#a3a2a5', material: 'plastic', anchored: true, collide: true, ...clean(props) };
    s.shape = String(props.shape || s.shape); parts.set(id, s); send({ t: 'spawn', id, part: s }); return new Part(id);
  },
  onTouch(target, fn) {
    const ids = typeof target === 'string' ? game.parts(target).map(p => p.id) : [target.id];
    if (typeof target === 'string') { const k = 'name:' + target; if (!touchHandlers.has(k)) touchHandlers.set(k, []); touchHandlers.get(k).push(fn); return; }
    ids.forEach(id => { if (!touchHandlers.has(id)) touchHandlers.set(id, []); touchHandlers.get(id).push(fn); });
  },
  onKey(key, fn) { const k = String(key).toLowerCase(); if (!keyHandlers.has(k)) keyHandlers.set(k, []); keyHandlers.get(k).push(fn); },
  onStart(fn) { startHandlers.push(fn); },
  onPlayerJoin(fn) { joinHandlers.push(fn); },
  onChat(fn) { chatHandlers.push(fn); },
  wait: seconds => new Promise(r => setTimeout(r, Math.max(0, seconds * 1000))),
  after: (seconds, fn) => setTimeout(() => run(fn), seconds * 1000),
  every: (seconds, fn) => setInterval(() => run(fn), Math.max(16, seconds * 1000)),
  random: (a = 0, b = 1) => a + Math.random() * (b - a),
  randomInt: (a, b) => Math.floor(a + Math.random() * (b - a + 1)),
  player: {
    get position() { return asVec(player.pos); },
    get health() { return player.health; },
    get name() { return player.name; },
    teleport(x, y, z) { send({ t: 'player', op: 'teleport', v: typeof x === 'object' ? toArr(x) : [x, y, z] }); },
    setSpeed(n) { send({ t: 'player', op: 'speed', v: Number(n) }); },
    setJump(n) { send({ t: 'player', op: 'jump', v: Number(n) }); },
    respawn() { send({ t: 'player', op: 'respawn' }); },
    kill() { send({ t: 'player', op: 'kill' }); },
    damage(n) { send({ t: 'player', op: 'damage', v: Number(n) }); },
    heal(n) { send({ t: 'player', op: 'heal', v: Number(n) }); },
    setCheckpoint(p) { send({ t: 'player', op: 'checkpoint', v: p instanceof Part ? p._s.pos : toArr(p) }); },
    emote(id) { send({ t: 'player', op: 'emote', v: String(id) }); },             // any emote, even ones the player hasn't bought
    stopEmote() { send({ t: 'player', op: 'emote', v: null }); },
    get spectating() { return spectating; },                                     // id of the player I'm watching, or null
  },
  // ---- screen UI made in Studio → UI (or here with game.ui.create) ----
  ui: Object.freeze({
    get(name) { return gui.has(String(name)) ? new UiEl(String(name)) : null; },
    all() { return [...gui.keys()].map(n => new UiEl(n)); },
    create(props = {}) {
      const name = String(props.name || 'UI' + (gui.size + 1)).slice(0, 30), type = String(props.type || 'label');
      const s = { name, type, visible: true, ...guiProps(props) }; gui.set(name, s);
      send({ t: 'gui', op: 'create', name, props: { ...guiProps(props), type } }); return new UiEl(name);
    },
  }),
  // ---- tools in the hotbar ----
  tools: Object.freeze({
    give(t, opts = {}) { const spec = typeof t === 'string' ? { kind: t, ...opts } : { ...t }; send({ t: 'tools', op: 'give', v: JSON.parse(JSON.stringify(spec)) }); },
    take(name) { send({ t: 'tools', op: 'take', v: String(name) }); },
    clear() { send({ t: 'tools', op: 'clear' }); },
    equip(name) { send({ t: 'tools', op: 'equip', v: name == null ? null : String(name) }); },
    list() { return toolList.map(x => ({ ...x })); },
    get equipped() { return toolEquipped; },
    has(name) { return toolList.some(x => x.name === name || x.kind === name); },
    pvp(on = true) { send({ t: 'tools', op: 'pvp', v: !!on }); },                  // can tools hurt other players?
  }),
  onToolUse(fn) { toolUseHandlers.push(fn); },          // (tool, hit) — hit: { player | npc | part, position } or null
  onHit(fn) { hitHandlers.push(fn); },                  // another player hit me: ({ by, tool, damage })
  onEmote(fn) { emoteHandlers.push(fn); },              // I started an emote: (id)
  // ---- spectating (watch other players, e.g. after you're caught) ----
  spectate(target) { const id = target == null ? '' : typeof target === 'string' ? target : String(target.id || ''); send({ t: 'spectate', op: 'start', v: id }); },
  stopSpectating() { send({ t: 'spectate', op: 'stop' }); },
  allowSpectate(on = true) { send({ t: 'spectate', op: 'allow', v: !!on }); },     // the 👁 button (on by default)
  notify(text, seconds = 3) { send({ t: 'ui', op: 'notify', text: String(text).slice(0, 200), s: seconds }); },
  showText(text, seconds = 3) { send({ t: 'ui', op: 'big', text: String(text).slice(0, 80), s: seconds }); },
  chat(text) { send({ t: 'ui', op: 'chat', text: String(text).slice(0, 200) }); },
  stat(name, value) { send({ t: 'ui', op: 'stat', name: String(name).slice(0, 24), value: typeof value === 'number' ? value : String(value).slice(0, 24) }); },
  sound(kind) { send({ t: 'sound', kind: String(kind) }); },
  setTime(h) { send({ t: 'env', time: Number(h) }); },
  setGravity(g) { send({ t: 'env', gravity: Number(g) }); },
  // weather events (on each player's screen; everyone runs the script, so they all see it)
  weather(kind) { send({ t: 'wx', op: 'weather', v: String(kind || 'clear') }); },
  storm(seconds = 30, lightning = true) { send({ t: 'wx', op: 'storm', v: seconds === false ? false : Number(seconds), lightning: lightning !== false }); },
  lightning() { send({ t: 'wx', op: 'lightning' }); },
  earthquake(seconds = 4, strength = 1) { send({ t: 'wx', op: 'quake', v: Number(seconds), s: Number(strength) }); },
  blackout(on = true) { send({ t: 'wx', op: 'blackout', v: !!on }); },
  fog(amount = 1) { send({ t: 'wx', op: 'fog', v: Number(amount) }); },
  wind(strength = 1) { send({ t: 'wx', op: 'wind', v: Number(strength) }); },
  log: (...a) => send({ t: 'log', text: a.map(x => typeof x === 'object' ? JSON.stringify(x) : String(x)).join(' ') }),

  // an NPC character: game.npc('Monster', { model: 'clown', color: '#7a0000', scale: 1.15, position: [0, 0, 0], speed: 6 })
  npc(name, opts = {}) {
    const id = String(name).slice(0, 30);
    send({ t: 'npc', op: 'spawn', id, opts: { model: String(opts.model || 'soldier'), color: String(opts.color || '#ffffff'), scale: Number(opts.scale) || 1, position: toArr(opts.position) || [0, 0, 0], speed: Number(opts.speed) || 6 } });
    if (!npcState.has(id)) npcState.set(id, { p: toArr(opts.position) || [0, 0, 0], sees: [] });
    return new Npc(id);
  },
  // show or hide other players' name tags on your screen (e.g. hide them from the seeker)
  showNametags(on = true) { send({ t: 'ui', op: 'names', v: !!on }); },
  // ---- game passes (bought with coins; your script gives the perks) ----
  passes: Object.freeze({
    list: () => passList.map(p => ({ ...p, perks: [...(p.perks || [])] })),
    owns: k => !!findPass(String(k))?.owned,                 // game.passes.owns('VIP')
    prompt: k => ask('passPrompt', { key: String(k) }),       // opens the buy dialog → true if they bought it
  }),
  onPassBought(fn) { passHandlers.push(fn); },
  // ---- saved data: kept for each player in this game, even after they leave ----
  data: Object.freeze({
    load: (key, fallback = null) => ask('load', { key: String(key) }).then(v => (v === null || v === undefined ? fallback : v)),
    save: (key, value) => ask('save', { key: String(key), value: value === undefined ? null : JSON.parse(JSON.stringify(value)) }),
    remove: key => ask('save', { key: String(key), value: null }),
    increment: (key, by = 1) => ask('inc', { key: String(key), by: Number(by) || 0 }),
    leaderboard: board,
  }),
  // ---- multiplayer ----
  get me() { return { id: me.id, name: me.name }; },
  players() { return roster.map(pub); },
  player_(nameOrId) { const p = roster.find(x => x.id === nameOrId || x.name === nameOrId); return p ? pub(p) : null; },
  get playerCount() { return roster.length; },
  get isHost() { return host; },
  onBecomeHost(fn) { hostHandlers.push(fn); if (host) run(fn); },
  onPlayerLeave(fn) { leaveHandlers.push(fn); },
  // shared state: the same for everyone in the server (numbers, text, lists, objects)
  shared: Object.freeze({
    get(key) { const v = shared.get(String(key)); return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); },
    set(key, value) {
      key = String(key); value = value === undefined ? null : JSON.parse(JSON.stringify(value));
      const changed = JSON.stringify(shared.get(key)) !== JSON.stringify(value);
      shared.set(key, value); send({ t: 'shared', k: key, v: value });
      if (changed) { fire(sharedHandlers.get(key), value); fire(sharedHandlers.get('*'), key, value); }
    },
    onChange(key, fn) { key = String(key); if (!sharedHandlers.has(key)) sharedHandlers.set(key, []); sharedHandlers.get(key).push(fn); if (shared.has(key)) run(fn, shared.get(key)); },
    all() { return Object.fromEntries(shared); },
  }),
  // events: sent to every player in the server (you too)
  broadcast(name, data) { send({ t: 'broadcast', name: String(name), data: data ?? null }); },
  on(name, fn) { name = String(name); if (!eventHandlers.has(name)) eventHandlers.set(name, []); eventHandlers.get(name).push(fn); },
  // the server itself: who can join
  server: Object.freeze({
    get id() { return server.id; }, get maxPlayers() { return server.maxPlayers; }, get locked() { return !!server.locked; }, get access() { return server.access || 'public'; },
    lock() { send({ t: 'server', op: 'lock' }); server.locked = true; },          // no one new can join (players who drop can reconnect)
    unlock() { send({ t: 'server', op: 'unlock' }); server.locked = false; },
    allowReconnect(on = true) { send({ t: 'server', op: 'reconnect', v: !!on }); },
    friendsOnly() { send({ t: 'server', op: 'access', v: 'friends' }); server.access = 'friends'; },   // only the host's friends
    inviteOnly() { send({ t: 'server', op: 'access', v: 'invite' }); server.access = 'invite'; },
    makePublic() { send({ t: 'server', op: 'access', v: 'public' }); server.access = 'public'; },
    closed() { this.lock(); this.allowReconnect(false); },                           // no one else at all, not even reconnects
  }),
};
game.playerNamed = game.player_; delete game.player_;
Object.freeze(game.player); Object.freeze(game);

function report(e) {
  const m = /<anonymous>:(\d+):(\d+)/.exec(e && e.stack || '');
  send({ t: 'error', text: String(e && e.message || e), line: m ? Number(m[1]) - 2 : null });
}
function run(fn, ...a) { try { const r = fn(...a); if (r && r.catch) r.catch(report); } catch (e) { report(e); } }
self.addEventListener('error', e => { report(e.error || e.message); e.preventDefault(); });
self.addEventListener('unhandledrejection', e => { report(e.reason); e.preventDefault(); });

self.onmessage = e => {
  const m = e.data;
  if (m.t === 'init') {
    for (const p of m.parts) parts.set(p.id, p);
    player = { ...player, ...m.player };
    if (m.me) me = m.me; if (m.roster) roster = m.roster; if (m.server) server = { ...server, ...m.server }; host = m.host !== false;
    for (const [k, v] of Object.entries(m.shared || {})) shared.set(k, v);
    for (const g of m.gui || []) gui.set(g.name, { ...g });
    let fn;
    try { fn = new AsyncFunction('game', 'print', 'vec', m.code); }
    catch (err) { report(err); return; }
    fn(game, game.log, vec).then(() => startHandlers.forEach(h => run(h)), report);
  } else if (m.t === 'tick') {
    player.pos = m.pos; player.health = m.health;
    if (m.roster) {
      const before = new Map(roster.map(p => [p.id, p.name]));
      roster = m.roster;
      for (const [id, name] of before) if (!roster.some(p => p.id === id)) fire(leaveHandlers, { id, name });
    }
    if (m.host != null && m.host !== host) { host = m.host; if (host) fire(hostHandlers); }
    if (m.server) server = { ...server, ...m.server };
    if (m.npcs) for (const [id, v] of Object.entries(m.npcs)) npcState.set(id, v);
    if (m.tools) { toolList = m.tools.list; toolEquipped = m.tools.equipped; }
    if ('spec' in m) spectating = m.spec || null;
    send({ t: 'pong' });
  } else if (m.t === 'touch') {
    const who = { name: player.name, position: asVec(player.pos) }, s = parts.get(m.id);
    (touchHandlers.get(m.id) || []).forEach(h => run(h, who, new Part(m.id)));
    if (s) (touchHandlers.get('name:' + s.name) || []).forEach(h => run(h, who, new Part(m.id)));
  } else if (m.t === 'key') {
    (keyHandlers.get(m.key.toLowerCase()) || []).forEach(h => run(h));
  } else if (m.t === 'tweenDone') {
    tweenDone.get(m.seq)?.(); tweenDone.delete(m.seq);
  } else if (m.t === 'join') joinHandlers.forEach(h => run(h, { name: m.name, id: m.id }));
  else if (m.t === 'chat') chatHandlers.forEach(h => run(h, { name: m.name, text: m.text }));
  else if (m.t === 'shared') {
    const old = JSON.stringify(shared.get(m.k)), now = JSON.stringify(m.v);
    shared.set(m.k, m.v);
    if (old !== now) { fire(sharedHandlers.get(m.k), m.v); fire(sharedHandlers.get('*'), m.k, m.v); }
  }
  else if (m.t === 'passes') { passList = m.list || []; if (m.bought) { const p = findPass(m.bought); if (p) fire(passHandlers, { ...p }); } }
  else if (m.t === 'dataRes') { const w = dataWaits.get(m.req); dataWaits.delete(m.req); if (w) m.ok ? w.res(m.value) : w.rej(new Error(m.error || 'Saving failed')); }
  else if (m.t === 'npcArrived') { npcWaits.get(m.seq)?.(m.ok); npcWaits.delete(m.seq); }
  else if (m.t === 'event') fire(eventHandlers.get(m.name), m.data, m.from || {});
  else if (m.t === 'guiClick') fire(guiClicks.get(m.name), new UiEl(m.name));
  else if (m.t === 'toolUse') { toolList = m.list || toolList; toolEquipped = m.tool?.name ?? toolEquipped; fire(toolUseHandlers, m.tool, m.hit ? { ...m.hit, position: m.hit.position, part: m.hit.part && parts.has(m.hit.part) ? new Part(m.hit.part) : null, npc: m.hit.npc ? new Npc(m.hit.npc) : null } : null); }
  else if (m.t === 'hit') fire(hitHandlers, m.info);
  else if (m.t === 'emoted') fire(emoteHandlers, m.id);
  else if (m.t === 'moved') { const s = parts.get(m.id); if (s) s.pos = m.pos; }
};
