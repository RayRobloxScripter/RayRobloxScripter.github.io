// Ready-made game templates for Studio: each one is a small world plus a complete multiplayer script
// you can read, copy and change.
import { Builder } from './builder.js';
import hideseek from './hide-seek.js';
import horror from './horror.js';
import obby from './obby.js';

const COIN_RUSH = `// ===== Coin Rush =====
// 60-second rounds: grab as many coins as you can. Scores are shared, so everyone sees the same leaderboard.
const ROUND = 60, MIN_PLAYERS = 1;
const spots = game.parts('CoinSpot');
let coins = [];

function spawnCoins() {
  coins.forEach(c => c.exists && c.destroy());
  coins = spots.map((s, i) => game.spawn({ name: 'Coin', shape: 'cylinder', size: [1.4, 0.25, 1.4], rotation: [90, 0, 0], color: '#ffd34d', material: 'gold', collide: false, position: [s.position.x, s.position.y + 1.4, s.position.z] }));
  coins.forEach((c, i) => c.idx = i);
}
// coins spin
game.every(0.05, () => coins.forEach(c => c.exists && c.rotateTo(90, (Date.now() / 6 + c.idx * 40) % 360, 0)));
// taken coins disappear for everyone
game.shared.onChange('taken', list => coins.forEach((c, i) => c.exists && c.set({ transparency: (list || []).includes(i) ? 1 : 0 })));
game.onTouch('Coin', (p, coin) => {
  const i = coins.findIndex(c => c.id === coin.id), taken = game.shared.get('taken') || [];
  if (i < 0 || taken.includes(i) || game.shared.get('phase') !== 'play') return;
  game.sound('coin'); game.broadcast('grab', { i, id: game.me.id, name: game.me.name });
});
game.shared.onChange('scores', s => { const mine = (s || {})[game.me.id]; game.stat('Coins', mine ? mine.n : 0); });
game.shared.onChange('timer', t => game.stat('Time', t == null ? '–' : t + 's'));
game.shared.onChange('phase', p => { if (p === 'play') { spawnCoins(); game.showText('GO! Grab the coins!', 2); } });
game.on('winner', w => { game.showText(w.text, 5); game.sound('win'); });

// host: rounds and scoring
game.on('grab', d => {
  if (!game.isHost) return;
  const taken = game.shared.get('taken') || [];
  if (taken.includes(d.i)) return;
  taken.push(d.i); game.shared.set('taken', taken);
  const s = game.shared.get('scores') || {}; s[d.id] = { name: d.name, n: ((s[d.id] || {}).n || 0) + 1 }; game.shared.set('scores', s);
});
let running = false;
game.onBecomeHost(async () => {
  if (running) return; running = true;
  while (game.isHost) {
    game.shared.set('phase', 'wait'); game.shared.set('taken', []); game.shared.set('scores', {});
    while (game.playerCount < MIN_PLAYERS) await game.wait(1);
    for (let t = 5; t > 0; t--) { game.shared.set('timer', t); await game.wait(1); }
    game.shared.set('phase', 'play');
    for (let t = ROUND; t > 0; t--) { game.shared.set('timer', t); await game.wait(1); }
    const best = Object.values(game.shared.get('scores') || {}).sort((a, b) => b.n - a.n)[0];
    game.broadcast('winner', { text: best ? best.name + ' wins with ' + best.n + ' coins! 🏆' : 'No coins collected!' });
    game.shared.set('phase', 'end'); game.shared.set('timer', null);
    await game.wait(6);
  }
  running = false;
});
`;

const KING_OF_THE_HILL = `// ===== King of the Hill =====
// Stand on the glowing hilltop to score a point every second. The first to 60 wins.
// Shoving is up to you — whoever is alone on the top scores.
const WIN = 60;
const top = game.part('HillTop');
const onTop = p => { const t = top.position; return Math.hypot(p.position.x - t.x, p.position.z - t.z) < 4 && p.position.y > t.y - 1; };
game.shared.onChange('scores', s => { const mine = (s || {})[game.me.id]; game.stat('Points', mine ? mine.n : 0); });
game.shared.onChange('king', k => { game.stat('King', k || 'Nobody'); top.set({ color: k ? '#ffd34d' : '#39ff88' }); });
game.on('winner', w => { game.showText(w.text, 5); game.sound('win'); });
let running = false;
game.onBecomeHost(async () => {
  if (running) return; running = true;
  game.shared.set('scores', {});
  while (game.isHost) {
    await game.wait(1);
    const there = game.players().filter(onTop);
    if (there.length !== 1) { game.shared.set('king', there.length ? 'Contested!' : null); continue; }
    const k = there[0], s = game.shared.get('scores') || {};
    s[k.id] = { name: k.name, n: ((s[k.id] || {}).n || 0) + 1 };
    game.shared.set('scores', s); game.shared.set('king', k.name);
    if (s[k.id].n >= WIN) { game.broadcast('winner', { text: k.name + ' is the King of the Hill! 👑' }); await game.wait(5); game.shared.set('scores', {}); }
  }
  running = false;
});
`;

function coinRush() {
  const b = new Builder(5);
  b.box('Arena', [0, 0.25, 0], [70, 0.5, 70], '#3c4a63', 'concrete');
  for (const [x, z, w, d] of [[0, -35, 70, 1], [0, 35, 70, 1], [-35, 0, 1, 70], [35, 0, 1, 70]]) b.box('ArenaWall', [x, 1.5, z], [w, 3, d], '#2a3346', 'metal');
  for (let i = 0; i < 8; i++) b.box('Block', [(b.R() - 0.5) * 50, 1.5 + b.R() * 2, (b.R() - 0.5) * 50], [4 + b.R() * 4, 2 + b.R() * 3, 4 + b.R() * 4], b.pick(['#ff595e', '#ffca3a', '#8ac926', '#1982c4']), 'smooth');
  for (let i = 0; i < 24; i++) b.box('CoinSpot', [(b.R() - 0.5) * 60, 0.5, (b.R() - 0.5) * 60], [0.5, 0.1, 0.5], '#ffffff', 'smooth', { collide: false, transparency: 1 });
  b.part('spawn', 'SpawnLocation', [0, 0.7, 0], [6, 0.4, 6], '#4f8cff', 'smooth');
  return { base: 'baseplate', env: { time: 14 }, parts: b.parts, script: COIN_RUSH };
}
function kingOfTheHill() {
  const b = new Builder(8);
  for (let i = 0; i < 6; i++) b.cyl('HillStep', [0, 0.6 + i * 1.2, 0], [40 - i * 6, 1.2, 40 - i * 6], ['#5d8a3a', '#6b9a45', '#7aa84f', '#8ab65a', '#9ac466', '#aad272'][i], 'grass');
  b.cyl('HillTop', [0, 7.5, 0], [8, 0.4, 8], '#39ff88', 'neon');
  for (let i = 0; i < 4; i++) b.part('spawn', 'SpawnLocation', [Math.cos(i * Math.PI / 2) * 30, 0.4, Math.sin(i * Math.PI / 2) * 30], [5, 0.4, 5], '#4f8cff', 'smooth');
  return { base: 'baseplate', env: { time: 17.5 }, parts: b.parts, script: KING_OF_THE_HILL };
}

export const GAME_TEMPLATES = [
  { id: 'hideseekT', name: 'Hide and Seek', desc: 'Rounds, a random seeker, hiding time, tagging and winners — all scripted.', gradient: hideseek.gradient, maxPlayers: 12, def: () => hideseek.build() },
  { id: 'horrorT', name: 'Horror game', desc: 'An AI monster hunts the survivors: fuses, an exit gate, and a locked server once it starts. 2–5 players.', gradient: horror.gradient, maxPlayers: 5, def: () => horror.build() },
  { id: 'obbyT', name: 'Obby', desc: 'Checkpoints, moving platforms, vanishing tiles and a timer.', gradient: obby.gradient, maxPlayers: 20, def: () => obby.build() },
  { id: 'coinsT', name: 'Coin Rush', desc: '60-second rounds with a shared coin leaderboard.', gradient: 'linear-gradient(135deg,#2a3346,#ffd34d)', maxPlayers: 12, def: coinRush },
  { id: 'kothT', name: 'King of the Hill', desc: 'Hold the hilltop alone to score. First to 60 wins.', gradient: 'linear-gradient(135deg,#2f5d32,#39ff88)', maxPlayers: 12, def: kingOfTheHill },
];
