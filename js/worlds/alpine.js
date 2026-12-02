// Alpine Lake — snowy peaks around a mirror-calm lake, pine forests and a log cabin with a campfire.
import { Builder } from './builder.js';

export default {
  id: 'alpine', name: 'Alpine Lake', tags: ['Open world', 'Nature', 'Calm'], players: 20,
  desc: 'Snow-capped mountains around a calm glacial lake. Thousands of pines, a cosy log cabin, a pier and a crackling campfire.',
  gradient: 'linear-gradient(135deg,#1f3b4d,#5f8fa8 50%,#e9eef2)',
  build() {
    const b = new Builder(5), C = { x: 0, z: 300, h: 28 };
    b.at(C.x, C.h, C.z, 180, bb => {
      bb.box('CabinFloor', [0, 0.3, 0], [10, 0.6, 8], '#6d5038', 'planks');
      for (let y = 0; y < 8; y++) {         // log walls
        const yy = 0.8 + y * 0.42;
        bb.cyl('Log', [0, yy, -3.8], [0.45, 10.4, 0.45], '#7a5638', 'wood', { rot: [0, 0, 90] });
        bb.cyl('Log', [0, yy, 3.8], [0.45, 10.4, 0.45], '#7a5638', 'wood', { rot: [0, 0, 90] });
        bb.cyl('Log', [-4.8, yy, 0], [0.45, 8, 0.45], '#6f4e33', 'wood', { rot: [90, 0, 0] });
        if (y < 2 || y > 5) bb.cyl('Log', [4.8, yy, 0], [0.45, 8, 0.45], '#6f4e33', 'wood', { rot: [90, 0, 0] });
      }
      bb.box('CabinWindow', [4.85, 2.3, 0], [0.08, 1.2, 2.4], '#ffcf8a', 'glass', { collide: false, light: { color: '#ffb35c', intensity: 18, range: 10 } });
      bb.wedge('Roof', [0, 5.3, -2.3], [11.4, 2.4, 4.8], '#3b3f45', 'metal');
      bb.at(0, 0, 0, 180, r => r.wedge('Roof', [0, 5.3, -2.3], [11.4, 2.4, 4.8], '#3b3f45', 'metal'));
      bb.box('Chimney', [-3, 6, 1.5], [1, 3, 1], '#77706a', 'rock');
      bb.box('Porch', [0, 0.25, -5.2], [10, 0.4, 2.4], '#7b5c40', 'planks');
    });
    // campfire
    const F = { x: C.x + 8, z: C.z - 10 };
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; b.sphere('FireStone', [F.x + Math.cos(a) * 1.1, C.h + 0.15, F.z + Math.sin(a) * 1.1], [0.55, 0.4, 0.55], '#6f6a64', 'rock', { collide: false }); }
    b.box('Firewood', [F.x, C.h + 0.25, F.z], [1.2, 0.25, 0.25], '#4a3322', 'wood', { rot: [0, 40, 0] });
    b.box('Firewood', [F.x, C.h + 0.3, F.z], [1.2, 0.25, 0.25], '#4a3322', 'wood', { rot: [0, -40, 0] });
    b.part('cone', 'Fire', [F.x, C.h + 0.8, F.z], [0.9, 1.3, 0.9], '#ff7a1a', 'lava', { collide: false, kill: true, light: { color: '#ff8a3a', intensity: 45, range: 14 } });
    // the hot embers: stepping into the fire pit kills you too
    b.cyl('Embers', [F.x, C.h + 0.12, F.z], [1.6, 0.2, 1.6], '#ff5a12', 'lava', { collide: false, kill: true, shadow: false });
    for (const a of [0, 120, 240]) b.at(F.x, C.h, F.z, a, bb => bb.cyl('LogSeat', [0, 0.3, 2.8], [0.6, 2.4, 0.6], '#6b4a30', 'wood', { rot: [0, 0, 90] }));
    b.pier(C.x - 12, C.z - 32, 36, 200, 25.2);
    // a helicopter by the cabin, and a landing pad on the peak above the lake
    b.helipad(C.x + 17, C.h + 0.1, C.z + 10); b.helicopter('alpine_heli', C.x + 17, C.h + 0.3, C.z + 10, 200, '#e0641a');
    b.helipad(120, 174.1, 260); for (const s of [-1, 1]) b.cyl('SummitPole', [120 + s * 7, 176.5, 266], [0.12, 5, 0.12], '#c9ccd0', 'metal'); b.box('SummitFlag', [127.75, 178.4, 266], [1.4, 0.85, 0.04], '#d81e2a', 'fabric', { collide: false });
    b.part('spawn', 'SpawnLocation', [C.x + 2, C.h + 0.2, C.z - 16], [6, 0.4, 6], '#4f8cff', 'smooth');
    return {
      base: 'alpine',
      env: { time: 8.4, weather: 'clear', seed: 12, fog: 1.6, turbidity: 3, flats: [{ x: C.x, z: C.z, r: 26, h: C.h, fall: 40 }, { x: 120, z: 260, r: 9, h: 174, fall: 14 }], veg: { pine: 1600, rocks: 260, grass: 0.8 } },
      parts: b.parts, crafts: b.crafts,
      script: `// Alpine Lake: the campfire flickers
const fire = game.part('Fire');
game.every(0.12, () => fire && fire.set({ size: [0.8 + Math.random() * 0.3, 1.1 + Math.random() * 0.5, 0.8 + Math.random() * 0.3] }));
game.notify('Breathe in the mountain air. Try swimming in the lake — and stay out of the campfire!', 5);`,
    };
  },
};
