// Red Rock Canyon — desert mesas at sunset, a lonely outpost, a water tower and cacti.
import { Builder } from './builder.js';

export default {
  id: 'desert', name: 'Red Rock Canyon', tags: ['Open world', 'Sunset'], players: 20,
  desc: 'Towering red mesas glowing at sunset, rolling dunes and a lonely desert outpost with a water tower and cacti.',
  gradient: 'linear-gradient(135deg,#5a1f12,#c2542c 45%,#ffb15e)',
  build() {
    const b = new Builder(13), O = { x: 0, z: 0, h: 9 };
    b.at(O.x, O.h, O.z, 20, bb => {
      bb.box('ShackFloor', [0, 0.3, 0], [8, 0.6, 6], '#7a5a3c', 'planks');
      bb.box('ShackWall', [0, 2.2, -3], [8, 3.2, 0.3], '#a07c56', 'planks');
      bb.box('ShackWall', [-4, 2.2, 0], [0.3, 3.2, 6], '#a07c56', 'planks');
      bb.box('ShackWall', [4, 2.2, 0], [0.3, 3.2, 6], '#a07c56', 'planks');
      bb.box('ShackRoof', [0, 4, 0.4], [9, 0.25, 7.4], '#6d6a66', 'metal', { rot: [6, 0, 0] });
      bb.box('Crate', [2.5, 1.1, 1.5], [1.2, 1.2, 1.2], '#9a7246', 'wood');
      bb.box('Crate', [2.8, 2.3, 1.6], [0.9, 0.9, 0.9], '#9a7246', 'wood', { rot: [0, 25, 0] });
      // water tower
      for (const [x, z] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) bb.cyl('TowerLeg', [10 + x, 5, 6 + z], [0.3, 10, 0.3], '#4a4642', 'metal');
      bb.cyl('WaterTank', [10, 12, 6], [5, 4, 5], '#7d756c', 'metal');
      bb.part('cone', 'TankRoof', [10, 14.8, 6], [5.4, 1.6, 5.4], '#5d5852', 'metal');
      bb.box('Porch', [0, 0.25, 4.2], [8, 0.3, 2.4], '#7a5a3c', 'planks');
      bb.box('Lantern', [3.4, 3, 3.2], [0.25, 0.35, 0.25], '#ffb35c', 'neon', { light: { color: '#ffb35c', intensity: 20, range: 12 }, collide: false });
    });
    // cacti
    for (let i = 0; i < 26; i++) {
      const a = b.R() * Math.PI * 2, d = 12 + b.R() * 50, x = O.x + Math.cos(a) * d, z = O.z + Math.sin(a) * d, h = 2 + b.R() * 3;
      b.cyl('Cactus', [x, O.h - 0.3 + h / 2, z], [0.6, h, 0.6], '#4f7a3a', 'grass');
      if (b.R() < 0.7) b.cyl('CactusArm', [x + 0.55, O.h + h * 0.55, z], [0.35, 1.2, 0.35], '#4f7a3a', 'grass');
    }
    // cars, a gas station by the outpost, and a stunt field out in the dunes
    b.drivable('desert_orange', 8, O.h + 0.1, -20, 90, '#e2741d');
    b.drivable('desert_white', 13, O.h + 0.1, -16, 90, '#e8e8e8');
    b.drivable('desert_green', 18, O.h + 0.1, -12, 90, '#1e5a3a');
    b.gasStation(-18, O.h, 14, 90);
    b.ramp(60, O.h, -10, 90, { h: 3, l: 13 });
    b.ramp(95, O.h, -10, 270, { h: 3, l: 13, color: '#e2552d' });
    b.ramp(78, O.h, 22, 90, { h: 5, l: 20, color: '#2d8be2' });
    b.part('spawn', 'SpawnLocation', [O.x - 6, O.h + 0.2, O.z + 10], [6, 0.4, 6], '#ff7a3d', 'smooth');
    return {
      base: 'desert',
      env: { time: 18.35, weather: 'clear', seed: 31, fog: 1.4, turbidity: 9, flats: [{ x: O.x, z: O.z, r: 30, h: O.h, fall: 50 }, { x: 78, z: 5, r: 40, h: O.h, fall: 50 }], veg: { rocks: 320 } },
      parts: b.parts, cars: b.cars,
      script: `game.notify('The sun is setting over Red Rock Canyon. Climb a mesa to watch it.', 6);`,
    };
  },
};
