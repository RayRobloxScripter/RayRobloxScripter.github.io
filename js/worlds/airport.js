// Sync International: a big airport with 30 gates and planes you can fly to Sunset Island.
// The land is the 'airfield' terrain; the buildings, runways and lights come from engine/airport.js.
import { Builder } from './builder.js';
import { Y, FLY, gate } from './airport-layout.js';

export default {
  id: 'airport', name: 'Sync International Airport', tags: ['Fly planes', 'Roleplay', 'New'], players: 30,
  desc: 'A huge airport with 30 gates. Check in your suitcase, go through security, find your seat and fly a Sync Air jet to Sunset Island. Somebody has to be the captain!',
  gradient: 'linear-gradient(135deg,#0b1f4b,#19a9f5 55%,#ffd59a)',
  build() {
    const b = new Builder(41);
    [['#c8262c', -3196, -94], ['#f1f3f5', -3196, -82], ['#1d4f9c', -3180, -88], ['#f0b21c', -3164, -76], ['#2b2f35', -3164, -91]].forEach(([c, x, z], i) => b.drivable('air_car' + i, x, Y + 0.1, z, 90, c));
    b.part('spawn', 'SpawnLocation', [-3028, Y + 0.2, -51], [6, 0.2, 8], '#19a9f5', 'smooth', { rot: [0, 90, 0] });
    return {
      base: 'airfield', airport: true,
      env: { time: 15.4, weather: 'clear', seed: 7, fog: 0.16, far: true, blue: 0.8, bloom: 0.2, turbidity: 1.2, veg: { trees: 900, rocks: 40 } },
      parts: b.parts, cars: b.cars, crafts: FLY.map(([id, n]) => { const g = gate(n); return { kind: 'plane', id, pos: [g.x, Y, g.z], yaw: g.yaw * 180 / Math.PI }; }),
      script: `game.notify('Welcome to Sync International! Take a suitcase inside, check it in, go through security and walk to any gate with a plane. The closest are A1, A3, B1 and B3.', 9);`,
    };
  },
};
