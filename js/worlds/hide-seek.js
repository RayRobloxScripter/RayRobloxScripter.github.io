// Hideout Hollow — hide and seek in a fenced village full of hiding spots: houses, a barn, sheds, hay,
// crates, hedges, a playground and a pond. The script runs whole rounds: a lobby, a random seeker who
// waits in a dark cage while everyone hides, then the hunt (found hiders become seekers too).
import { Builder } from './builder.js';

export const HIDE_SEEK_SCRIPT = `// ===== Hide and Seek =====
// Everyone in the server runs this script. Seekers can't see name tags, so hiders can't be spotted through walls. The host (whoever joined first) runs the rounds; every
// player reacts to the shared "round" object, so everybody always agrees on who is seeking.
const MIN_PLAYERS = 2, HIDE_TIME = 30, SEEK_TIME = 180, TAG_RANGE = 3;
const lobby = game.part('LobbySpawn'), cage = game.part('SeekerCage'), release = game.part('SeekerStart');
const starts = game.parts('HiderStart');
const at = (p, up = 2) => [p.position.x, p.position.y + up, p.position.z];
let role = 'lobby', lastPhase = null;

// ---------- every player ----------
game.stat('Role', 'Waiting');
game.shared.onChange('status', s => game.stat('Status', s || ''));
game.shared.onChange('timer', t => game.stat('Time', t == null ? '–' : t + 's'));
game.shared.onChange('round', r => {
  if (!r) return;
  const playing = (r.inRound || []).includes(game.me.id), seeker = (r.seekers || []).includes(game.me.id);
  if (r.phase !== lastPhase) {
    lastPhase = r.phase;
    if (r.phase === 'lobby' || r.phase === 'end' || !playing) {
      if (role !== 'lobby' && r.phase === 'lobby') game.player.teleport(...at(lobby));
      role = 'lobby'; game.showNametags(true); game.player.setSpeed(16); game.player.setJump(12); game.stat('Role', r.phase === 'lobby' || r.phase === 'end' ? 'Waiting' : 'Next round');
      if (!playing && r.phase !== 'lobby' && r.phase !== 'end') game.notify('A round is in progress — you’ll join the next one.');
      return;
    }
    if (r.phase === 'hide') {
      if (seeker) {
        role = 'seeker'; game.showNametags(false); game.player.teleport(...at(cage, 1)); game.player.setSpeed(0); game.player.setJump(0);
        game.stat('Role', 'Seeker 👀'); game.showText('You are the SEEKER 👀', 4); game.notify('Wait in the cage while everyone hides…');
      } else {
        role = 'hider'; game.player.teleport(...at(starts[game.randomInt(0, starts.length - 1)]));
        game.stat('Role', 'Hider 🙈'); game.showText('HIDE! 🙈', 3); game.notify('You have ' + HIDE_TIME + ' seconds to find a hiding spot.');
      }
    }
    if (r.phase === 'seek') {
      if (seeker) { game.player.teleport(...at(release)); game.player.setSpeed(19); game.player.setJump(12); game.showText('GO FIND THEM!', 3); game.sound('win'); }
      else game.notify('The seeker is out… stay hidden!');
    }
    return;
  }
  // same phase: maybe I just got found
  if (r.phase === 'seek' && seeker && role === 'hider') {
    role = 'seeker'; game.showNametags(false); game.stat('Role', 'Seeker 👀'); game.player.setSpeed(19); game.sound('hit');
    game.showText('FOUND! Now help find the others 👀', 4);
  }
});
game.on('result', r => { game.showText(r.text, 6); game.sound(r.hidersWin ? 'win' : 'coin'); });
game.on('found', d => game.chat(d.by + ' found ' + d.name + '!'));

// seekers tag hiders just by getting close
game.every(0.2, () => {
  const r = game.shared.get('round');
  if (role !== 'seeker' || !r || r.phase !== 'seek') return;
  const me = game.player.position;
  for (const p of game.players()) {
    if (p.isMe || (r.seekers || []).includes(p.id) || !(r.inRound || []).includes(p.id)) continue;
    if (Math.hypot(p.position.x - me.x, p.position.y - me.y, p.position.z - me.z) < TAG_RANGE) game.broadcast('tag', { id: p.id, by: game.me.id });
  }
});

// ---------- the host runs the rounds ----------
game.on('tag', d => {
  const r = game.shared.get('round');
  if (!game.isHost || !r || r.phase !== 'seek' || r.seekers.includes(d.id)) return;
  r.seekers.push(d.id); game.shared.set('round', r);
  const who = game.playerNamed(d.id), by = game.playerNamed(d.by);
  game.broadcast('found', { name: who ? who.name : 'someone', by: by ? by.name : 'The seeker' });
});
let running = false;
async function rounds() {
  if (running) return; running = true;
  while (game.isHost) {
    game.shared.set('round', { phase: 'lobby', seekers: [], inRound: [] }); game.shared.set('timer', null);
    game.server.unlock();
    while (game.playerCount < MIN_PLAYERS) { game.shared.set('status', 'Waiting for players (' + game.playerCount + '/' + MIN_PLAYERS + ')'); await game.wait(1); }
    let ready = true;
    for (let t = 10; t > 0; t--) { game.shared.set('status', 'Next round in ' + t + '…'); await game.wait(1); if (game.playerCount < MIN_PLAYERS) { ready = false; break; } }
    if (!ready) continue;
    const players = game.players(), seeker = players[game.randomInt(0, players.length - 1)];
    const round = { phase: 'hide', seekers: [seeker.id], inRound: players.map(p => p.id) };
    game.shared.set('round', round); game.shared.set('status', seeker.name + ' is the seeker!');
    for (let t = HIDE_TIME; t > 0; t--) { game.shared.set('timer', t); await game.wait(1); }
    round.phase = 'seek'; game.shared.set('round', round); game.shared.set('status', 'The hunt is on!');
    for (let t = SEEK_TIME; t > 0; t--) {
      game.shared.set('timer', t); await game.wait(1);
      const r = game.shared.get('round'), here = game.players().map(p => p.id);
      const hiders = r.inRound.filter(id => here.includes(id) && !r.seekers.includes(id));
      if (!hiders.length || !r.seekers.some(id => here.includes(id))) break;
    }
    const r = game.shared.get('round'), here = game.players();
    const left = here.filter(p => r.inRound.includes(p.id) && !r.seekers.includes(p.id));
    game.broadcast('result', left.length
      ? { hidersWin: true, text: 'Hiders win! 🎉 ' + left.map(p => p.name).join(', ') + ' stayed hidden' }
      : { hidersWin: false, text: 'Seekers win! Everyone was found 👀' });
    r.phase = 'end'; game.shared.set('round', r); game.shared.set('timer', null); game.shared.set('status', 'Round over');
    await game.wait(7);
  }
  running = false;
}
game.onBecomeHost(() => rounds());
`;

export default {
  id: 'hideseek', name: 'Hideout Hollow', tags: ['Hide and Seek', 'Multiplayer'], players: 12, minPlayers: 2,
  desc: 'Hide and seek in a sleepy village full of hiding spots. One player seeks while everyone hides — anyone found joins the hunt. Needs 2 players.',
  gradient: 'linear-gradient(135deg,#2f5d32,#8fbf5a 50%,#f2c14e)',
  build() {
    const b = new Builder(44);
    // --- lobby (a fenced garden with a gazebo) ---
    b.at(0, 0, -78, 0, l => {
      l.box('LobbyFloor', [0, 0.15, 0], [26, 0.3, 20], '#d9d3c4', 'concrete');
      for (const [x, z, w, d] of [[0, -10, 26, 0.5], [0, 10, 26, 0.5], [-13, 0, 0.5, 20], [13, 0, 0.5, 20]]) l.box('LobbyFence', [x, 1.2, z], [w, 2.4, d], '#f4f1ea', 'wood');
      l.cyl('Gazebo', [0, 0.4, 0], [8, 0.5, 8], '#b98b5e', 'planks');
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; l.cyl('GazeboPost', [Math.cos(a) * 3.6, 2, Math.sin(a) * 3.6], [0.25, 3.2, 0.25], '#f4f1ea', 'wood'); }
      l.part('cone', 'GazeboRoof', [0, 4.4, 0], [9, 1.8, 9], '#8c3b2e', 'tiles');
      l.box('LobbySpawn', [0, 0.35, 5], [6, 0.2, 6], '#4f8cff', 'smooth', { collide: false, transparency: 1 });
      l.part('spawn', 'SpawnLocation', [0, 0.5, 5], [6, 0.4, 6], '#4f8cff', 'smooth');
      l.box('Bench', [-8, 0.6, -6], [4, 0.3, 1.2], '#8b5a2b', 'wood'); l.box('Bench', [8, 0.6, -6], [4, 0.3, 1.2], '#8b5a2b', 'wood');
      l.box('Sign', [0, 2.2, -9.5], [8, 2, 0.3], '#2f5d32', 'wood');
    });
    // --- the seeker's cage: a dark closed room off to the side ---
    b.at(-40, 0, -78, 0, c => {
      c.box('CageFloor', [0, 0.2, 0], [5, 0.4, 5], '#222428', 'concrete');
      c.box('CageWall', [0, 2.2, -2.6], [5.4, 4, 0.3], '#1a1b1e', 'metal'); c.box('CageWall', [0, 2.2, 2.6], [5.4, 4, 0.3], '#1a1b1e', 'metal');
      c.box('CageWall', [-2.6, 2.2, 0], [0.3, 4, 5], '#1a1b1e', 'metal'); c.box('CageWall', [2.6, 2.2, 0], [0.3, 4, 5], '#1a1b1e', 'metal');
      c.box('CageRoof', [0, 4.3, 0], [5.4, 0.3, 5.4], '#1a1b1e', 'metal');
      c.box('SeekerCage', [0, 0.45, 0], [1, 0.1, 1], '#ff3b3b', 'neon', { collide: false, light: { color: '#ff3b3b', intensity: 4, range: 4 } });
    });
    // --- the village, inside a tall fence ---
    const R = 62;
    for (const [x, z, w, d] of [[0, -R, R * 2, 0.6], [0, R, R * 2, 0.6], [-R, 0, 0.6, R * 2], [R, 0, 0.6, R * 2]]) b.box('BoundaryFence', [x, 2.5, z], [w, 5, d], '#7a5a3c', 'wood');
    b.box('VillageGate', [0, 2.5, -R - 0.1], [8, 5, 0.4], '#5b3b26', 'wood');
    b.box('SeekerStart', [0, 0.1, -R + 6], [4, 0.1, 4], '#ff3b3b', 'neon', { collide: false, transparency: 0.6 });
    // paths
    b.box('Path', [0, 0.06, 0], [6, 0.12, R * 2 - 4], '#b8a98c', 'sand');
    b.box('Path', [0, 0.06, 0], [R * 2 - 4, 0.12, 6], '#b8a98c', 'sand');
    // houses (you can go inside) and sheds
    const houses = [[-30, -32, 0], [-30, 22, 180], [30, -30, 0], [30, 30, 180], [-12, 44, 90], [16, -48, 0]];
    houses.forEach(([x, z, yaw], i) => b.at(x, 0, z, yaw, h => {
      h.house(10, 8, 3.4, { wall: ['#e9e2d3', '#d8c3a5', '#c9d6df', '#e8d5c4'][i % 4], roof: ['#7b3a2c', '#3f5e8c', '#5d4037'][i % 3] });
      h.box('Bed', [-2.5, 0.7, 2], [2, 0.6, 3], '#c94f4f', 'fabric'); h.box('Wardrobe', [3.8, 1.6, 2.6], [1.6, 2.6, 1], '#6b4a32', 'wood');
      h.box('Table', [1, 0.9, -1], [2, 0.15, 1.2], '#8b6a4a', 'wood'); h.box('Sofa', [-3, 0.7, -2], [3, 0.8, 1.2], '#4a6b8a', 'fabric');
      h.box('HiderStart', [0, 0.45, 0], [1, 0.1, 1], '#ffffff', 'smooth', { collide: false, transparency: 1 });
    }));
    // a big barn with hay bales and a loft
    b.at(40, 0, 0, 90, br => {
      br.box('BarnFloor', [0, 0.2, 0], [16, 0.4, 12], '#7a5a3c', 'planks');
      br.box('BarnWall', [0, 3.2, -6], [16, 6, 0.4], '#a13a2b', 'planks'); br.box('BarnWall', [-8, 3.2, 0], [0.4, 6, 12], '#a13a2b', 'planks'); br.box('BarnWall', [8, 3.2, 0], [0.4, 6, 12], '#a13a2b', 'planks');
      br.box('BarnWall', [-5, 3.2, 6], [6, 6, 0.4], '#a13a2b', 'planks'); br.box('BarnWall', [5, 3.2, 6], [6, 6, 0.4], '#a13a2b', 'planks');
      br.wedge('BarnRoof', [0, 7.4, -3], [17, 2.6, 6.4], '#4a4a4a', 'metal'); br.at(0, 0, 0, 180, q => q.wedge('BarnRoof', [0, 7.4, -3], [17, 2.6, 6.4], '#4a4a4a', 'metal'));
      br.box('Loft', [0, 3.6, -3.5], [15, 0.3, 4.6], '#8b6a4a', 'planks');
      br.wedge('LoftRamp', [-5, 1.9, 1.2], [2, 3.4, 5], '#8b6a4a', 'planks', { rot: [0, 180, 0] });
      for (let i = 0; i < 9; i++) br.cyl('HayBale', [-6 + (i % 3) * 2.2, 0.9 + Math.floor(i / 3) * 0.01, 2 + Math.floor(i / 3) * 1.4], [1.6, 1.2, 1.6], '#d8b85a', 'fabric', { rot: [90, 0, 0] });
      for (let i = 0; i < 4; i++) br.box('HayBale', [3 + (i % 2) * 2.2, 4.4 + Math.floor(i / 2) * 1.1, -4], [2, 1, 1.2], '#d8b85a', 'fabric');
      br.box('HiderStart', [3, 0.45, 2], [1, 0.1, 1], '#ffffff', 'smooth', { collide: false, transparency: 1 });
    });
    // sheds
    for (const [x, z] of [[-48, -6], [-48, 10], [48, 40], [0, 54]]) b.at(x, 0, z, 0, s => {
      s.box('ShedFloor', [0, 0.15, 0], [4, 0.3, 4], '#6b4a32', 'planks');
      s.box('ShedWall', [0, 1.4, -2], [4, 2.6, 0.2], '#8a7a5a', 'planks'); s.box('ShedWall', [-2, 1.4, 0], [0.2, 2.6, 4], '#8a7a5a', 'planks'); s.box('ShedWall', [2, 1.4, 0], [0.2, 2.6, 4], '#8a7a5a', 'planks');
      s.box('ShedRoof', [0, 2.9, 0], [4.6, 0.25, 4.6], '#4a4a4a', 'metal', { rot: [8, 0, 0] });
      s.box('Crate', [1, 0.7, -1], [1.1, 1.1, 1.1], '#9a7246', 'wood');
    });
    // hedges, bushes, trees, crates, hay — lots of places to hide behind
    for (let i = 0; i < 22; i++) { const x = (b.R() - 0.5) * 110, z = (b.R() - 0.5) * 110; if (Math.abs(x) < 5 || Math.abs(z) < 5) continue; b.sphere('Bush', [x, 0.9, z], [2.6 + b.R() * 1.5, 2, 2.6 + b.R() * 1.5], '#3f6b2e', 'grass'); }
    for (let i = 0; i < 16; i++) { const x = (b.R() - 0.5) * 112, z = (b.R() - 0.5) * 112; if (Math.abs(x) < 6 || Math.abs(z) < 6) continue; b.tree(x, 0, z); }
    for (const [x, z, l, yaw] of [[-18, -10, 14, 0], [18, 10, 14, 0], [-10, 18, 12, 90], [12, -18, 12, 90], [-44, 34, 16, 0], [44, -40, 16, 90]]) b.at(x, 0, z, yaw, h => h.box('Hedge', [0, 1.1, 0], [l, 2.2, 1.4], '#2f5a26', 'grass'));
    for (let i = 0; i < 14; i++) { const x = (b.R() - 0.5) * 100, z = (b.R() - 0.5) * 100; if (Math.abs(x) < 5 || Math.abs(z) < 5) continue; b.box('Crate', [x, 0.6, z], [1.2, 1.2, 1.2], '#9a7246', 'wood', { rot: [0, b.R() * 90, 0] }); if (b.R() < 0.5) b.box('Crate', [x + 0.2, 1.8, z], [1.1, 1.1, 1.1], '#a8804e', 'wood'); }
    // playground: slide, climbing tower, tunnel
    b.at(-22, 0, 4, 0, p => {
      p.box('Tower', [0, 1.6, 0], [3, 0.3, 3], '#e2552d', 'smooth'); for (const [x, z] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]]) p.cyl('TowerPost', [x, 1.6, z], [0.2, 3.2, 0.2], '#1982c4', 'metal');
      p.wedge('Slide', [0, 0.85, 3.6], [1.4, 1.6, 4.2], '#ffca3a', 'smooth', { rot: [0, 180, 0] });
      p.cyl('Tunnel', [5, 0.8, 0], [1.8, 5, 1.8], '#8ac926', 'smooth', { rot: [0, 0, 90], collide: false });
      p.box('HiderStart', [0, 0.2, -3], [1, 0.1, 1], '#ffffff', 'smooth', { collide: false, transparency: 1 });
    });
    // a pond with a little bridge and reeds
    b.cyl('Pond', [24, 0.05, 46], [16, 0.1, 12], '#2b6f8f', 'water', { collide: false });
    b.box('Bridge', [24, 0.5, 46], [2.4, 0.2, 14], '#8b6a4a', 'planks');
    for (let i = 0; i < 12; i++) b.cyl('Reeds', [16 + b.R() * 16, 0.8, 40 + b.R() * 12], [0.3, 1.6, 0.3], '#6b8a3a', 'grass', { collide: false });
    // a water tower to climb and a tractor and parked cars to crouch behind
    for (const [x, z] of [[-1.2, -1.2], [1.2, -1.2], [-1.2, 1.2], [1.2, 1.2]]) b.cyl('TowerLeg', [-50 + x, 4, -48 + z], [0.3, 8, 0.3], '#5d5852', 'metal');
    b.cyl('WaterTank', [-50, 9.5, -48], [4.4, 3.4, 4.4], '#8f877b', 'metal');
    b.car(10, 0, -30, 90, '#2e7d4f'); b.car(-8, 0, 30, 0, '#c4a000'); b.car(50, 0, 20, 0, '#b01e2a');
    for (const [x, z] of [[-36, 0], [36, -14], [0, -36], [-6, 30]]) b.lamp(x, z);
    return {
      base: 'baseplate', spawn: [0, 1, -73],
      env: { time: 16.5, weather: 'clear', fog: 0.8 },
      parts: b.parts,
      script: HIDE_SEEK_SCRIPT,
    };
  },
};
