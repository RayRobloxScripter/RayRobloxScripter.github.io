// Coral Isle — an open-world tropical island: harbour village, lighthouse, glass villa with an infinity pool.
import { Builder } from './builder.js';

export default {
  id: 'island', name: 'Coral Isle', tags: ['Open world', 'Explore'], players: 30,
  desc: 'A huge tropical island to explore: a harbour village, a working lighthouse, a cliffside glass villa, forests and mountains — and an ocean you can swim in.',
  gradient: 'linear-gradient(135deg,#0f6f8f,#3fb8a9 45%,#f2c46b)',
  build() {
    const b = new Builder(7), T = { x: 0, z: 428 };
    // harbour village
    const houses = [[-36, -10, 8], [-20, -16, -6], [-4, -22, 4], [14, -18, -10], [30, -10, 12], [-30, 14, 180], [-10, 12, 172], [12, 14, 186], [32, 16, 176]];
    const styles = [
      { wall: '#efe6d2', roof: '#7d3b2b' }, { wall: '#cfe3e8', roof: '#3d4a5c' }, { wall: '#f3d7b5', roof: '#8b4a2f' },
      { wall: '#e7eef0', roof: '#2f5d6b', wallMat: 'smooth' }, { wall: '#d8c3a5', roof: '#5a3a2a', wallMat: 'brick' },
    ];
    houses.forEach(([x, z, yaw], i) => b.at(T.x + x, 5, T.z + z, yaw, bb => bb.house(8 + (i % 3), 7, 3.3, styles[i % styles.length])));
    // village square & road to the harbour
    b.box('Plaza', [T.x, 5.05, T.z], [26, 0.1, 18], '#b9b1a2', 'concrete');
    b.cyl('Fountain', [T.x, 5.4, T.z], [6, 0.8, 6], '#d8d3c8', 'marble');
    b.cyl('FountainWater', [T.x, 5.75, T.z], [5.2, 0.12, 5.2], '#3a8fb0', 'water', { collide: false });
    b.cyl('FountainPillar', [T.x, 6.6, T.z], [0.6, 2.4, 0.6], '#d8d3c8', 'marble');
    b.box('Road', [T.x, 5.05, T.z + 40], [7, 0.1, 64], '#b9b4ac', 'asphalt');
    for (let i = -40; i <= 40; i += 16) { b.lamp(T.x + i, T.z + 3, { y: 5 }); }
    for (let i = 0; i < 4; i++) b.lamp(T.x - 4.5, T.z + 18 + i * 14, { y: 5 });
    // harbour: piers and a boat
    b.pier(T.x - 8, T.z + 66, 46, 0, 1.4);
    b.pier(T.x + 14, T.z + 70, 30, 20, 1.4);
    b.at(T.x + 2, 0.2, T.z + 100, 90, bb => {
      bb.box('Hull', [0, 0.6, 0], [3.4, 1.4, 9], '#f1efe9', 'smooth');
      bb.wedge('Bow', [0, 0.6, 5.6], [3.4, 1.4, 2.2], '#f1efe9', 'smooth', { rot: [0, 0, 0] });
      bb.box('Deck', [0, 1.35, -0.5], [3.1, 0.12, 8], '#a8825c', 'planks');
      bb.box('Cabin', [0, 2.2, -1.5], [2.4, 1.6, 3], '#e6e3dc', 'smooth');
      bb.box('CabinGlass', [0, 2.4, 0.02], [2.2, 0.8, 0.05], '#203040', 'glass');
    });
    // lighthouse on the point
    const L = { x: T.x + 120, z: T.z + 60 };
    b.cyl('LighthouseBase', [L.x, 4, L.z], [9, 6, 9], '#8e8a83', 'rock');
    for (let i = 0; i < 6; i++) b.cyl('LighthouseTower', [L.x, 9 + i * 3.2, L.z], [5.2 - i * 0.3, 3.2, 5.2 - i * 0.3], i % 2 ? '#c8352b' : '#f5f2ec', 'smooth');
    b.cyl('LighthouseDeck', [L.x, 28.6, L.z], [5.6, 0.4, 5.6], '#2a2c2f', 'metal');
    b.cyl('Lantern', [L.x, 30.3, L.z], [2.8, 3, 2.8], '#e8f4ff', 'glass', { collide: false });
    b.sphere('LighthouseLamp', [L.x, 30.2, L.z], [1.2, 1.2, 1.2], '#fff1c4', 'neon', { light: { color: '#fff1c4', intensity: 140, range: 60 }, collide: false });
    b.part('cone', 'LighthouseRoof', [L.x, 32.8, L.z], [3.4, 2, 3.4], '#2a2c2f', 'metal');
    // glass villa with infinity pool
    const V = { x: T.x - 120, z: T.z + 20 };
    b.at(V.x, 5, V.z, 25, bb => {
      bb.box('VillaDeck', [0, 0.3, 0], [30, 0.6, 22], '#e9e6df', 'marble', { reflectance: 0.35 });
      bb.box('VillaFloor', [-6, 0.75, -3], [14, 0.3, 12], '#d9d4ca', 'concrete');
      bb.box('VillaRoof', [-6, 4.6, -3], [16, 0.45, 14], '#f4f2ee', 'smooth');
      for (const [x, z, w, d] of [[-6, -9, 14, 0.12], [-6, 3, 14, 0.12], [-13, -3, 0.12, 12], [1, -3, 0.12, 12]]) bb.box('VillaGlass', [x, 2.7, z], [w, 3.6, d], '#9fb8c6', 'glass');
      bb.box('VillaWall', [-12.6, 2.7, -3], [0.6, 3.6, 12], '#2b2b2b', 'concrete');
      bb.box('Pool', [8, 0.35, 2], [10, 0.5, 14], '#2a9fc0', 'water', { collide: false });
      bb.box('PoolEdge', [13.2, 0.35, 2], [0.4, 0.7, 14.4], '#e9e6df', 'marble');
      bb.box('Sofa', [-8, 1.3, -1], [4, 0.7, 1.4], '#c9c2b6', 'fabric');
      bb.box('Table', [-5, 1.2, -4], [2.4, 0.1, 1.2], '#3a2a20', 'wood');
      bb.box('VillaLight', [-6, 4.3, -3], [10, 0.08, 0.3], '#fff4dd', 'neon', { light: { color: '#ffe8c4', intensity: 35, range: 14 }, collide: false });
    });
    // cars along the village road, a gas station out of town and a stunt field with ramps
    b.drivable('island_red', T.x + 1.5, 5.1, T.z + 22, 180, '#b0161e');
    b.drivable('island_blue', T.x + 1.5, 5.1, T.z + 32, 180, '#1f4fbf');
    b.drivable('island_black', T.x - 1.5, 5.1, T.z + 40, 0, '#111316');
    const G = { x: 70, z: 372 }, R = { x: 92, z: 440 };
    b.gasStation(G.x, 6, G.z, 35);
    b.box('StationRoad', [ (T.x + G.x) / 2, 5.06, (T.z + G.z) / 2 + 10 ], [6, 0.1, Math.hypot(G.x - T.x, G.z - T.z)], '#b9b4ac', 'asphalt', { rot: [0, Math.atan2(G.x - T.x, G.z - T.z - 20) * 180 / Math.PI, 0] });
    b.ramp(R.x, 5, R.z - 14, 0, { h: 2.4, l: 11 });
    b.ramp(R.x + 18, 5, R.z - 10, 0, { h: 4, l: 16, color: '#e2552d' });
    b.ramp(R.x - 2, 5, R.z + 22, 180, { h: 2.4, l: 11, color: '#2d8be2' });
    // a helicopter by the village, an empty pad at the villa, and a yacht moored at the end of the long pier
    b.helipad(T.x - 24, 5.1, T.z + 38); b.helicopter('island_heli', T.x - 24, 5.3, T.z + 38, 60, '#c8102e'); b.helipad(V.x + 13, 5.1, V.z + 14, 10);
    b.yacht('island_yacht', T.x - 8, T.z + 134, 0, 'CORAL QUEEN');
    b.part('spawn', 'SpawnLocation', [T.x, 5.2, T.z - 16], [5, 0.4, 5], '#3d6fd6', 'smooth');
    return {
      base: 'island',
      env: { time: 16.2, weather: 'clear', seed: 7, fog: 1, flats: [{ x: T.x, z: T.z, r: 46, h: 5, fall: 42 }, { x: 70, z: 372, r: 16, h: 6, fall: 30 }, { x: 92, z: 440, r: 30, h: 5, fall: 30 }, { x: V.x, z: V.z, r: 22, h: 5, fall: 30 }, { x: L.x, z: L.z, r: 8, h: 4, fall: 25 }] },
      parts: b.parts, cars: b.cars, crafts: b.crafts,
      script: `// Coral Isle: the lighthouse lamp pulses, and day slowly turns to sunset
const lamp = game.part('LighthouseLamp');
game.notify('Welcome to Coral Isle! Explore the island, swim, or climb the mountains.', 6);
let t = 16.2;
game.every(2, () => { t += 0.02; if (t > 19.2) t = 16.2; game.setTime(t); });
game.onTouch('FountainWater', () => game.sound('splash'));`,
    };
  },
};
