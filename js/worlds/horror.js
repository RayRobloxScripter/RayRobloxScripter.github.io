// Blackwood Manor — a horror game for 2–5 players. An AI Monster roams the dark manor; every player is a
// survivor who must find 5 fuses, power the gate and escape before it catches them.
// The server locks when a round starts, so no one can join a game in progress.
import { Builder } from './builder.js';

export const HORROR_SCRIPT = `// ===== Blackwood Manor =====
// Everyone is a survivor. The Monster is an AI that roams the manor: it patrols from room to room,
// chases anyone it can see (or hear close by), and searches where it last saw you.
// The host (first player in the server) runs the rounds and the Monster's brain.
const MIN_PLAYERS = 2, ROUND_TIME = 300, CATCH_RANGE = 1.9, FUSES = 5;
const PATROL_SPEED = 4.2, SEARCH_SPEED = 6, CHASE_SPEED = 11.5, HEAR_RANGE = 6;
const lobby = game.part('LobbySpawn'), monsterSpawn = game.part('MonsterSpawn'), gate = game.part('ExitGate');
const starts = game.parts('SurvivorStart'), fuses = [1, 2, 3, 4, 5].map(i => game.part('Fuse' + i));
const at = (p, up = 2) => [p.position.x, p.position.y + up, p.position.z];
const gateHome = gate ? gate.position : null;
let role = 'lobby', lastPhase = null, gateOpen = false;

// ---- the Monster ----
const monster = game.npc('Monster', { model: 'clown', color: '#6a0000', scale: 1.18, position: [0, -40, -60], speed: PATROL_SPEED });
const hide = () => monster.teleport(0, -40, -60);
// the manor's walkable route: corridor, doorways and rooms (relative to the manor floor)
const F = game.part('ManorFloor').position, Y = F.y + 0.4;
const N = {
  C1: [-18, 0], C2: [-12.5, 0], C3: [-1, 0], C4: [10.5, 0], C5: [18, 0],
  N1: [-12.5, 6.5], N2: [-1.6, 6.6], N3: [0.9, 6.6], N3e: [10, 6.6], N4: [12, 6.6],
  RN1: [-15, 10], RN2: [-7.5, 12.5], RN3: [4, 9], RN4: [15, 9],
  S1: [-12.5, -6.5], S2: [-1.6, -6.6], S3: [0.9, -6.6], S3e: [10, -6.6], S4: [12, -6.6],
  RS1: [-15, -9], RS2: [-7.5, -9], RS3: [4, -12], RS4: [13.5, -12.5],
};
const LINKS = [['C1','C2'],['C2','C3'],['C3','C4'],['C4','C5'],['C2','N1'],['N1','RN1'],['C3','N2'],['N2','RN2'],['C3','N3'],['N3','RN3'],['C4','N3e'],['N3e','RN3'],['C4','N4'],['N4','RN4'],
  ['C2','S1'],['S1','RS1'],['C3','S2'],['S2','RS2'],['C3','S3'],['S3','RS3'],['C4','S3e'],['S3e','RS3'],['C4','S4'],['S4','RS4']];
const nb = {}; for (const [a, b] of LINKS) { (nb[a] ||= []).push(b); (nb[b] ||= []).push(a); }
const P = k => [F.x + N[k][0], Y, F.z + N[k][1]];
const near = (pos) => Object.keys(N).sort((a, b) => Math.hypot(P(a)[0] - pos.x, P(a)[2] - pos.z) - Math.hypot(P(b)[0] - pos.x, P(b)[2] - pos.z))[0];
function route(from, to) {                       // shortest path between two route points
  const prev = { [from]: null }, q = [from];
  while (q.length) { const k = q.shift(); if (k === to) break; for (const n of nb[k] || []) if (!(n in prev)) { prev[n] = k; q.push(n); } }
  const out = []; for (let k = to; k; k = prev[k]) out.unshift(k); return out;
}
const ROOMS = Object.keys(N).filter(k => /^R/.test(k));

// ---------- every player ----------
game.setTime(0.5);
game.stat('Role', 'Waiting');
game.shared.onChange('status', s => game.stat('Status', s || ''));
game.shared.onChange('timer', t => game.stat('Time', t == null ? '–' : Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0')));
function showFuses(r) {
  fuses.forEach((f, i) => f && f.set((r.fuses || []).includes(i + 1) ? { transparency: 1, collide: false } : { transparency: 0, collide: false }));
  game.stat('Fuses', (r.fuses || []).length + '/' + FUSES);
  const open = (r.fuses || []).length >= FUSES;
  if (open && !gateOpen && gate) { gateOpen = true; gate.tween({ position: [gateHome.x, gateHome.y + 7, gateHome.z] }, 2.5, 'out'); game.sound('win'); game.showText('THE GATE IS OPEN — RUN! 🚪', 4); }
  if (!open && gateOpen && gate) { gateOpen = false; gate.moveTo(gateHome.x, gateHome.y, gateHome.z); }
}
// out of the round (caught or escaped): watch someone who's still in it
function watchSurvivors(r) {
  if (r.phase !== 'play' || role === 'survivor' || role === 'lobby') { if (game.player.spectating) game.stopSpectating(); return; }
  const left = alive(r).filter(p => !p.isMe);
  if (!left.length) { if (game.player.spectating) game.stopSpectating(); return; }
  if (!left.some(p => p.id === game.player.spectating)) game.spectate(left[0]);
}
game.shared.onChange('round', r => {
  if (!r) return;
  showFuses(r);
  game.after(2, () => watchSurvivors(game.shared.get('round') || r));
  const playing = (r.inRound || []).includes(game.me.id);
  if (r.phase !== lastPhase) {
    lastPhase = r.phase;
    if (r.phase !== 'play' || !playing) {
      if (role !== 'lobby') game.player.teleport(...at(lobby));
      role = 'lobby'; game.player.setSpeed(14); game.player.setJump(12); game.stat('Role', 'Waiting');
      return;
    }
    role = 'survivor'; game.player.teleport(...at(starts[game.randomInt(0, starts.length - 1)])); game.player.setSpeed(8); game.player.setJump(9);
    game.stat('Role', 'Survivor 🔦'); game.showText('Find 5 fuses. Escape. Don’t let it catch you.', 5);
    return;
  }
  if (role === 'survivor' && (r.caught || []).includes(game.me.id)) {
    role = 'dead'; game.sound('hit'); game.showText('IT GOT YOU 💀', 4); game.stat('Role', 'Caught 💀'); game.notify('You can watch the others: ◀ ▶ to switch, Stop to look around', 5);
    game.after(1.5, () => game.player.teleport(...at(lobby)));
  }
  if (role === 'survivor' && (r.escaped || []).includes(game.me.id)) {
    role = 'escaped'; game.showText('YOU ESCAPED! 🏃', 4); game.stat('Role', 'Escaped ✔'); game.sound('win');
    game.after(1.5, () => game.player.teleport(...at(lobby)));
  }
});
game.on('result', r => { game.showText(r.text, 7); game.sound(r.monsterWins ? 'hit' : 'win'); });
game.on('news', t => game.chat(t));
game.on('spotted', d => { if (d.id === game.me.id && role === 'survivor') { game.notify('It sees you… RUN! 👁', 2); game.sound('error'); } });

// survivors pick up fuses and leave through the gate
fuses.forEach((f, i) => f && f.onTouch(() => {
  const r = game.shared.get('round');
  if (role === 'survivor' && r && r.phase === 'play' && !(r.fuses || []).includes(i + 1)) { game.sound('coin'); game.broadcast('fuse', { n: i + 1, by: game.me.name }); }
}));
game.onTouch('Exit', () => {
  const r = game.shared.get('round');
  if (role === 'survivor' && r && (r.fuses || []).length >= FUSES) game.broadcast('escape', { id: game.me.id, name: game.me.name });
});

// a red glow follows the Monster (so you can spot it in the dark), and a heartbeat speeds up as it gets close
const eyes = game.spawn({ name: 'MonsterGlow', shape: 'sphere', size: [0.2, 0.2, 0.2], color: '#ff1a1a', material: 'neon', collide: false, transparency: 1, position: [0, -50, 0], light: { color: '#ff2020', intensity: 20, range: 10 } });
let heart = 0;
game.every(0.1, () => {
  const r = game.shared.get('round'), m = monster.position;
  if (!r || r.phase !== 'play') { eyes.moveTo(0, -50, 0); return; }
  eyes.moveTo(m.x, m.y + 1.9, m.z);
  if (role === 'survivor') {
    const me = game.player.position, d = Math.hypot(m.x - me.x, m.z - me.z);
    heart -= 0.1;
    if (d < 24 && heart <= 0) { game.sound('click'); heart = Math.max(0.22, d / 18); }
  }
});

// flickering lights
const lamp = { color: '#ffcf8a', intensity: 45, range: 12 };
game.parts('FlickerLight').forEach(async (l, i) => {
  await game.wait(i * 0.37);
  while (true) {
    await game.wait(game.random(0.6, 4));
    for (let k = 0; k < game.randomInt(2, 5); k++) { l.set({ transparency: 0.85, light: null }); await game.wait(game.random(0.05, 0.18)); l.set({ transparency: 0, light: lamp }); await game.wait(game.random(0.05, 0.22)); }
  }
});

// ---------- the host: rounds and the Monster's brain ----------
game.on('fuse', d => {
  const r = game.shared.get('round');
  if (!game.isHost || !r || r.phase !== 'play' || r.fuses.includes(d.n)) return;
  r.fuses.push(d.n); game.shared.set('round', r);
  game.broadcast('news', d.by + ' found a fuse (' + r.fuses.length + '/' + FUSES + ')');
});
game.on('escape', d => {
  const r = game.shared.get('round');
  if (!game.isHost || !r || r.phase !== 'play' || r.escaped.includes(d.id) || r.caught.includes(d.id)) return;
  r.escaped.push(d.id); game.shared.set('round', r); game.broadcast('news', d.name + ' escaped! 🏃');
});
const alive = r => game.players().filter(p => r.inRound.includes(p.id) && !r.caught.includes(p.id) && !r.escaped.includes(p.id));
let brainOn = false;
async function brain() {                       // runs on the host while a round is on
  if (brainOn) return; brainOn = true;
  let path = [], lastSeen = null, lastSeenAt = 0, chasing = null, warned = new Set();
  while (game.isHost) {
    await game.wait(0.2);
    const r = game.shared.get('round');
    if (!r || r.phase !== 'play') { path = []; chasing = null; continue; }
    const me = monster.position, targets = alive(r);
    // grab anyone within reach
    for (const p of targets) if (Math.hypot(p.position.x - me.x, p.position.y - me.y, p.position.z - me.z) < CATCH_RANGE) {
      r.caught.push(p.id); game.shared.set('round', r); game.broadcast('news', p.name + ' was caught! 💀'); game.sound('hit');
    }
    // can it see or hear someone?
    const sensed = targets.filter(p => monster.canSee(p) || monster.distanceTo(p) < HEAR_RANGE)
      .sort((a, b) => monster.distanceTo(a) - monster.distanceTo(b))[0];
    if (sensed) {
      if (chasing !== sensed.id && !warned.has(sensed.id)) { game.broadcast('spotted', { id: sensed.id }); warned.add(sensed.id); game.after(6, () => warned.delete(sensed.id)); }
      chasing = sensed.id; lastSeen = sensed.position; lastSeenAt = Date.now(); path = [];
      monster.setSpeed(CHASE_SPEED); monster.moveTo(sensed.position);
      continue;
    }
    chasing = null;
    // lost them: search where they were last seen for a few seconds, then go back to patrolling
    if (lastSeen && Date.now() - lastSeenAt < 5000 && !path.length) {
      monster.setSpeed(SEARCH_SPEED); path = route(near(me), near(lastSeen)).map(P); path.push([lastSeen.x, lastSeen.y, lastSeen.z]); lastSeen = null;
    }
    if (!path.length) { monster.setSpeed(PATROL_SPEED); path = route(near(me), ROOMS[game.randomInt(0, ROOMS.length - 1)]).map(P); }
    const next = path[0];
    if (Math.hypot(next[0] - me.x, next[2] - me.z) < 1.1) path.shift();
    else monster.moveTo(next[0], next[1], next[2]);
  }
  brainOn = false;
}
let running = false;
async function rounds() {
  if (running) return; running = true;
  brain();
  while (game.isHost) {
    hide();
    game.shared.set('round', { phase: 'lobby', inRound: [], fuses: [], caught: [], escaped: [] }); game.shared.set('timer', null);
    game.server.unlock();
    while (game.playerCount < MIN_PLAYERS) { game.shared.set('status', 'Waiting for players (' + game.playerCount + '/' + MIN_PLAYERS + ')'); await game.wait(1); }
    let ready = true;
    for (let t = 15; t > 0; t--) { game.shared.set('status', 'The hunt begins in ' + t + '…'); await game.wait(1); if (game.playerCount < MIN_PLAYERS) { ready = false; break; } }
    if (!ready) continue;
    game.server.lock();                           // nobody new can join a game in progress
    monster.teleport(monsterSpawn.position);
    const players = game.players();
    game.shared.set('round', { phase: 'play', inRound: players.map(p => p.id), fuses: [], caught: [], escaped: [] });
    game.shared.set('status', 'Find the fuses… something is hunting you');
    let t = ROUND_TIME;
    for (; t > 0; t--) {
      game.shared.set('timer', t); await game.wait(1);
      if (!alive(game.shared.get('round')).length) break;
    }
    const r = game.shared.get('round');
    game.broadcast('result', r.escaped.length
      ? { monsterWins: false, text: 'Survivors win! ' + r.escaped.length + ' escaped 🏃' }
      : { monsterWins: true, text: 'The Monster wins 👹' + (t <= 0 ? ' — time ran out' : '') });
    r.phase = 'end'; game.shared.set('round', r); game.shared.set('timer', null); game.shared.set('status', 'Round over');
    hide();
    await game.wait(8);
  }
  running = false;
}
game.onBecomeHost(() => rounds());
`;

export default {
  id: 'horror', name: 'Blackwood Manor', tags: ['Horror', '2–5 players'], players: 5, minPlayers: 2,
  desc: 'A horror game for 2–5 players. Something roams the pitch-dark manor. Work together to find 5 fuses and escape through the gate before it catches you. No one can join once the hunt begins.',
  gradient: 'linear-gradient(135deg,#050507,#2a0b0b 55%,#7a1212)',
  build() {
    const b = new Builder(66);
    const W = 44, D = 34, H = 4.2;                       // manor footprint
    const wall = '#3a3530', trim = '#1d1a18', floorC = '#6a5442';
    // --- the lobby: a lit hunting cabin across the clearing ---
    b.at(0, 0, -52, 0, l => {
      l.box('CabinFloor', [0, 0.2, 0], [12, 0.4, 10], '#6b4a32', 'planks');
      l.box('CabinWall', [0, 2, -5], [12, 3.6, 0.3], '#5b3b26', 'wood'); l.box('CabinWall', [-6, 2, 0], [0.3, 3.6, 10], '#5b3b26', 'wood'); l.box('CabinWall', [6, 2, 0], [0.3, 3.6, 10], '#5b3b26', 'wood');
      l.box('CabinWall', [-3.8, 2, 5], [4.4, 3.6, 0.3], '#5b3b26', 'wood'); l.box('CabinWall', [3.8, 2, 5], [4.4, 3.6, 0.3], '#5b3b26', 'wood');
      l.box('CabinRoof', [0, 4, 0], [12.6, 0.3, 10.6], '#2b2420', 'planks');
      l.box('Fireplace', [0, 1.2, -4.4], [3, 2, 1], '#5a5450', 'brick');
      l.box('Fire', [0, 0.7, -3.9], [1.4, 0.5, 0.4], '#ff7a1a', 'neon', { collide: false, light: { color: '#ff8a3a', intensity: 30, range: 12 } });
      l.box('Lantern', [4, 2.6, 3.8], [0.3, 0.4, 0.3], '#ffcf7a', 'neon', { collide: false, light: { color: '#ffcf7a', intensity: 14, range: 8 } });
      l.box('LobbySpawn', [0, 0.45, 1], [4, 0.1, 4], '#ffffff', 'smooth', { collide: false, transparency: 1 });
      l.part('spawn', 'SpawnLocation', [0, 0.6, 1], [4, 0.4, 4], '#7a1212', 'smooth');
      l.box('Bench', [-4, 0.6, 0], [1.2, 0.3, 4], '#4a3020', 'wood'); l.box('Bench', [4, 0.6, 0], [1.2, 0.3, 4], '#4a3020', 'wood');
    });
    // --- dark forest all around ---
    for (let i = 0; i < 70; i++) {
      const a = b.R() * Math.PI * 2, d = 40 + b.R() * 60, x = Math.cos(a) * d, z = Math.sin(a) * d;
      if (Math.abs(x) < 9 && z < -30 && z > -64) continue;
      b.cyl('DeadTree', [x, 4, z], [0.6, 8 + b.R() * 4, 0.6], '#1f1a16', 'wood');
      if (b.R() < 0.6) b.cyl('Branch', [x + 0.8, 6, z], [0.2, 3, 0.2], '#1f1a16', 'wood', { rot: [0, 0, 40] });
    }
    for (const [x, z, w, d] of [[0, -110, 220, 1], [0, 110, 220, 1], [-110, 0, 1, 220], [110, 0, 1, 220]]) b.box('ForestEdge', [x, 6, z], [w, 12, d], '#0a0a0c', 'rock');
    for (let i = 0; i < 10; i++) b.box('Gravestone', [-30 + (i % 5) * 3, 0.7, -24 + Math.floor(i / 5) * 3], [1, 1.4, 0.3], '#6a6a6a', 'rock', { rot: [0, 0, (b.R() - 0.5) * 12] });
    // --- the manor ---
    b.at(0, 0, 10, 0, m => {
      m.box('ManorFloor', [0, 0.2, 0], [W, 0.4, D], floorC, 'planks');
      m.box('ManorCeiling', [0, H + 0.5, 0], [W, 0.3, D], '#1c1816', 'planks');
      // outer walls (front has the gate opening)
      m.box('ManorWall', [0, H / 2 + 0.4, D / 2], [W, H, 0.4], wall, 'brick');
      m.box('ManorWall', [-W / 2, H / 2 + 0.4, 0], [0.4, H, D], wall, 'brick'); m.box('ManorWall', [W / 2, H / 2 + 0.4, 0], [0.4, H, D], wall, 'brick');
      m.box('ManorWall', [-(W / 4 + 1.5), H / 2 + 0.4, -D / 2], [W / 2 - 3, H, 0.4], wall, 'brick'); m.box('ManorWall', [W / 4 + 1.5, H / 2 + 0.4, -D / 2], [W / 2 - 3, H, 0.4], wall, 'brick');
      m.box('ExitGate', [0, H / 2 + 0.4, -D / 2], [6, H, 0.5], '#2a2a2e', 'metal');
      m.box('FuseBox', [4, 2, -D / 2 + 0.4], [1.2, 1.6, 0.4], '#555a60', 'metal');
      // inner walls: a grid of rooms joined by doorways (gaps)
      const iw = (x, z, w, d) => m.box('InnerWall', [x, H / 2 + 0.4, z], [w, H, d], '#6b5f52', 'plaster');
      // long corridor walls (z = ±5) with doorways
      for (const z of [-5, 5]) for (const [x, w] of [[-18, 8], [-7, 8], [5, 8], [17, 10]]) iw(x, z, w, 0.3);
      // room dividers
      for (const x of [-11, 0, 11]) { iw(x, 11, 0.3, 11); iw(x, -11, 0.3, 11); }
      // furniture: beds, tables, bookshelves, wardrobes, crates, a piano
      const furn = [['Bed', -17, 12, [2.2, 0.8, 3.2], '#5a1f1f', 'fabric'], ['Wardrobe', -20, 8, [1.4, 3, 1], '#2a1c14', 'wood'], ['Bookshelf', -6, 15.5, [4, 3.2, 0.8], '#3a2618', 'wood'],
        ['Table', -5, 10, [3, 0.9, 1.6], '#3a2618', 'wood'], ['Piano', 6, 12, [3, 1.4, 1.6], '#0e0e10', 'smooth'], ['Bed', 17, 12, [2.2, 0.8, 3.2], '#1f2f5a', 'fabric'],
        ['Wardrobe', 20.5, 8, [1.4, 3, 1], '#2a1c14', 'wood'], ['Crate', -18, -12, [1.4, 1.4, 1.4], '#5a4632', 'wood'], ['Crate', -16.4, -13.5, [1.2, 1.2, 1.2], '#5a4632', 'wood'],
        ['Table', -5, -12, [3, 0.9, 1.6], '#3a2618', 'wood'], ['Bookshelf', 6, -15.5, [4, 3.2, 0.8], '#3a2618', 'wood'], ['Crate', 17, -12, [1.4, 1.4, 1.4], '#5a4632', 'wood'],
        ['Sofa', 6, -9, [3, 0.9, 1.2], '#3a1a2a', 'fabric'], ['Coffin', 16, -9, [1, 0.8, 2.4], '#1a1210', 'wood']];
      for (const [n, x, z, s, c, mat] of furn) m.box(n, [x, s[1] / 2 + 0.4, z], s, c, mat);
      // fuses hidden around the house
      [[-20, 14], [5, 15.2], [19, -14], [-8, -15], [0, 0]].forEach(([x, z], i) => m.box('Fuse' + (i + 1), [x, 0.9, z], [0.35, 0.6, 0.35], '#ffd21a', 'neon', { collide: false, light: { color: '#ffd21a', intensity: 4, range: 3.5 } }));
      // flickering ceiling lamps (very dim)
      for (const [x, z] of [[-16, 0], [-5, 0], [6, 0], [16, 0], [-16, 11], [-5, 11], [6, 11], [16, 11], [-16, -11], [-5, -11], [6, -11], [16, -11]]) m.box('FlickerLight', [x, H + 0.15, z], [0.5, 0.2, 0.5], '#ffe0a0', 'neon', { collide: false, light: { color: '#ffcf8a', intensity: 45, range: 12 } });
      // outside: lanterns by the gate and dimly lit windows
      for (const x of [-4.5, 4.5]) m.box('GateLantern', [x, 3, -D / 2 - 0.5], [0.4, 0.6, 0.4], '#ffb35c', 'neon', { collide: false, light: { color: '#ffb35c', intensity: 22, range: 13 } });
      for (const x of [-17, -11, 11, 17]) m.box('LitWindow', [x, 2.6, -D / 2 - 0.22], [2, 1.6, 0.06], '#6a4a1a', 'neon', { collide: false });
      for (const x of [-17, -6, 6, 17]) m.box('LitWindow', [x, 2.6, D / 2 + 0.22], [2, 1.6, 0.06], '#4a2a10', 'neon', { collide: false });
      // starts
      for (const [x, z] of [[-16, -11], [-5, 11], [6, -11], [16, 11]]) m.box('SurvivorStart', [x, 0.45, z], [1, 0.1, 1], '#ffffff', 'smooth', { collide: false, transparency: 1 });
      m.box('MonsterSpawn', [16, 0.45, 1], [1, 0.1, 1], '#ff0000', 'smooth', { collide: false, transparency: 1 });
      // the exit just beyond the gate
      m.box('Exit', [0, 1.5, -D / 2 - 3], [8, 3, 2], '#3aff7a', 'neon', { collide: false, transparency: 1 });
      m.box('ExitSign', [0, H + 0.2, -D / 2 - 0.35], [2.4, 0.6, 0.1], '#ff2a2a', 'neon', { collide: false, light: { color: '#ff3030', intensity: 6, range: 5 } });
      // roof and porch
      m.wedge('ManorRoof', [0, H + 2.4, -D / 4], [W + 2, 3.6, D / 2], '#141214', 'tiles'); m.at(0, 0, 0, 180, q => q.wedge('ManorRoof', [0, H + 2.4, -D / 4], [W + 2, 3.6, D / 2], '#141214', 'tiles'));
      m.box('Porch', [0, 0.15, -D / 2 - 3], [12, 0.3, 6], '#3a3530', 'concrete');
    });
    return {
      base: 'baseplate', spawn: [0, 1, -51],
      env: { time: 0.5, weather: 'clear', fog: 2.6 },
      parts: b.parts,
      script: HORROR_SCRIPT,
    };
  },
};
