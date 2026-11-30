// Sky Obby — an obstacle course in the clouds with checkpoints, lava, moving platforms and a timer.
import { Builder } from './builder.js';

export default {
  id: 'obby', name: 'Sky Obby', tags: ['Obby', 'Challenge'], players: 20,
  desc: 'Jump across floating platforms high above the clouds. Dodge lava, ride moving platforms, hit the checkpoints and race the clock.',
  gradient: 'linear-gradient(135deg,#3a8dde,#89d4ff 55%,#ffe27a)',
  build() {
    const b = new Builder(9);
    const colors = ['#ff595e', '#ffca3a', '#8ac926', '#1982c4', '#6a4c93', '#ff924c'];
    b.box('StartPlatform', [0, 40, 0], [16, 1.5, 16], '#e8e8ec', 'smooth');
    b.part('spawn', 'SpawnLocation', [0, 40.95, 0], [6, 0.4, 6], '#4f8cff', 'smooth');
    let x = 0, y = 40, z = 6.5, cp = 0;          // first jump starts 2 m from the start platform
    const stage = (fn) => { fn(); };
    // stage 1: simple jumps
    for (let i = 0; i < 8; i++) { z += 6 + i * 0.3; y += 0.6; b.box('Jump', [x + Math.sin(i) * 3, y, z], [4, 1, 4], colors[i % 6], 'smooth'); }
    const checkpoint = () => { cp++; z += 8; b.box('CheckpointPad', [x, y, z], [10, 1, 10], '#e8e8ec', 'smooth'); b.box('Checkpoint' + cp, [x, y + 0.6, z], [4, 0.2, 4], '#39ff88', 'neon', { collide: false }); };
    checkpoint();
    // stage 2: lava floor with stepping stones
    z += 8; b.box('LavaFloor', [x, y - 1.5, z + 14], [14, 1, 30], '#ff5a12', 'lava', { kill: true });
    for (let i = 0; i < 7; i++) b.cyl('Stone', [x + (i % 2 ? 3.2 : -3.2), y, z + i * 4.4], [2.4, 1, 2.4], '#7d7a76', 'rock');
    z += 28; checkpoint();
    // stage 3: moving platforms (moved by the script)
    for (let i = 0; i < 3; i++) { z += 11; b.box('Mover' + (i + 1), [x, y, z], [5, 1, 5], '#1982c4', 'metal'); }
    z += 4; checkpoint();
    // stage 4: thin beams and a ramp
    z += 7; b.box('Beam', [x, y, z + 7], [1, 1, 14], '#ffca3a', 'wood');
    z += 16; b.wedge('Ramp', [x, y + 2.5, z + 4], [6, 6, 10], '#8ac926', 'smooth');
    z += 10; y += 5;
    b.box('TopPlatform', [x, y, z + 4], [8, 1, 8], '#e8e8ec', 'smooth');
    // stage 5: disappearing tiles
    for (let i = 0; i < 6; i++) { z += 5; b.box('Vanish', [x + (i % 3 - 1) * 4, y, z + 6], [3.5, 0.8, 3.5], '#ff595e', 'neon'); }
    z += 14; y += 1;
    b.box('FinishPlatform', [x, y, z], [18, 1.5, 18], '#ffd34d', 'gold');
    b.box('Finish', [x, y + 1, z], [8, 0.3, 8], '#ffffff', 'neon', { collide: false });
    b.part('torus', 'FinishRing', [x, y + 6, z], [9, 0.8, 9], '#ffd34d', 'gold', { rot: [90, 0, 0], collide: false });
    // little islands far below, for scale
    for (let i = 0; i < 7; i++) { const x = (b.R() - 0.5) * 260, z = b.R() * 300 - 40, r = 10 + b.R() * 18; b.cyl('Islet', [x, 0.5, z], [r, 3, r], '#d9c48c', 'sand'); b.sphere('IsletHill', [x, 2, z], [r * 0.7, r * 0.35, r * 0.7], '#5d8a3a', 'grass'); }
    return {
      base: 'void', spawn: [0, 42, 0],
      env: { time: 13, weather: 'clear', voidY: 3, water: 0, fog: 0.5 },
      parts: b.parts,
      script: `// Sky Obby: checkpoints, moving platforms, vanishing tiles and a timer
let start = Date.now(), best = null, done = false, stage = 0;
game.stat('Stage', 0);
game.every(0.1, () => { if (!done) game.stat('Time', ((Date.now() - start) / 1000).toFixed(1) + 's'); });
for (let i = 1; i <= 3; i++) {
  game.onTouch('Checkpoint' + i, (p, part) => {
    if (stage >= i) return;
    stage = i; game.stat('Stage', i); game.player.setCheckpoint(part); game.sound('coin'); game.notify('Checkpoint ' + i + '!');
  });
}
// movers slide left and right forever
game.parts().filter(p => /^Mover/.test(p.name)).forEach(async (m, i) => {
  const base = m.position;
  await game.wait(i * 0.6);
  while (true) {
    await m.tween({ position: [base.x + 7, base.y, base.z] }, 1.6);
    await m.tween({ position: [base.x - 7, base.y, base.z] }, 1.6);
  }
});
// tiles vanish a moment after you step on them
game.onTouch('Vanish', async (p, tile) => {
  await game.wait(0.45);
  tile.set({ transparency: 0.85, collide: false });
  await game.wait(2.5);
  tile.set({ transparency: 0, collide: true });
});
game.onTouch('Finish', () => {
  if (done) return; done = true;
  const t = (Date.now() - start) / 1000;
  best = best ? Math.min(best, t) : t;
  game.sound('win'); game.showText('FINISHED in ' + t.toFixed(1) + 's!', 4); game.stat('Best', best.toFixed(1) + 's');
  game.after(5, () => { done = false; stage = 0; start = Date.now(); game.stat('Stage', 0); game.player.setCheckpoint([0, 40.5, 0]); game.player.respawn(); });
});`,
    };
  },
};
