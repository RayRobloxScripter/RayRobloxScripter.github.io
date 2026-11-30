// Neon Harbor — a rain-soaked city at night: wet reflective streets, glass towers, neon signs.
import { Builder } from './builder.js';

export default {
  id: 'neon', name: 'Neon Harbor', tags: ['City', 'Night', 'Rain'], players: 30,
  desc: 'A rain-soaked city at night. Skyscrapers glow, neon signs reflect in the wet streets, and the harbour opens onto a dark sea.',
  gradient: 'linear-gradient(135deg,#120a2e,#5b1fa6 50%,#ff3d8b)',
  build() {
    const b = new Builder(21), R = b.R, block = 44, road = 14, n = 5;
    const neon = ['#ff2d95', '#00e5ff', '#ffb000', '#7c4dff', '#39ff88', '#ff4b2b'];
    const words = ['OPEN', 'HOTEL', 'RAMEN', 'CAFE', 'ARCADE', 'BAR', 'CINEMA', 'SUSHI'];
    for (let gx = -n; gx < n; gx++) for (let gz = -n; gz < n; gz++) {
      const cx = gx * (block + road) + (block + road) / 2, cz = gz * (block + road) + (block + road) / 2;
      if (gx === 2 && gz === 3) { b.gasStation(cx, 0.05, cz, 0); continue; }   // a gas station instead of towers
      if (Math.abs(gx + 0.5) < 1 && Math.abs(gz + 0.5) < 1) {          // the central plaza
        b.box('PlazaFloor', [cx, 0.15, cz], [block, 0.3, block], '#2b2d33', 'marble', { reflectance: 0.6 });
        b.cyl('PlazaMonument', [cx, 6, cz], [3, 12, 3], '#c9cdd4', 'chrome');
        b.part('torus', 'PlazaRing', [cx, 13, cz], [10, 0.8, 10], '#00e5ff', 'neon', { light: { color: '#00e5ff', intensity: 60, range: 30 } });
        for (const [dx, dz] of [[-14, -14], [14, -14], [-14, 14], [14, 14]]) b.lamp(cx + dx, cz + dz, { color: '#bfe8ff', y: 0.3 });
        continue;
      }
      b.box('Sidewalk', [cx, 0.12, cz], [block, 0.24, block], '#4a4c52', 'concrete', { reflectance: 0.3, wet: true });
      const towers = 1 + Math.floor(R() * 3);
      for (let t = 0; t < towers; t++) {
        const w = 12 + R() * 12, d = 12 + R() * 12, h = 22 + R() ** 2 * 140 * (1 - Math.hypot(gx, gz) / 9);
        const x = cx + (R() - 0.5) * (block - w - 4), z = cz + (R() - 0.5) * (block - d - 4);
        b.box('Tower', [x, h / 2 + 0.24, z], [w, h, d], b.pick(['#9aa4b2', '#b8c0c8', '#7d8794', '#c9b8a6']), 'facade');
        b.box('TowerRoof', [x, h + 0.6, z], [w * 0.7, 1.2, d * 0.7], '#30333a', 'metal');
        if (R() < 0.6) b.box('RoofLight', [x, h + 1.4, z], [0.4, 0.4, 0.4], '#ff2020', 'neon', { collide: false });
        if (R() < 0.75) {
          const c = b.pick(neon), side = R() < 0.5 ? 1 : -1;
          b.box(b.pick(words), [x + side * (w / 2 + 0.3), 4 + R() * 10, z], [0.3, 2.2, 5 + R() * 4], c, 'neon', { light: { color: c, intensity: 45, range: 20 }, collide: false });
        }
        b.box('Awning', [x, 3.4, z - d / 2 - 1], [w * 0.8, 0.15, 2], b.pick(neon), 'fabric');
      }
      for (const [dx, dz] of [[-block / 2 + 1, -block / 2 + 1], [block / 2 - 1, block / 2 - 1]]) b.lamp(cx + dx, cz + dz, { color: '#ffd9a0', y: 0.24 });
    }
    // cars parked along the streets
    const colors = ['#b01e2a', '#1d3f8f', '#e8e8e8', '#151515', '#c4a000', '#2e7d4f'];
    for (let i = 0; i < 26; i++) {
      const along = (R() - 0.5) * (block + road) * n * 1.8, line = (Math.floor(R() * n * 2) - n) * (block + road) + (R() < 0.5 ? -4 : 4);
      const vertical = R() < 0.5;
      b.car(vertical ? line : along, 0, vertical ? along : line, vertical ? 0 : 90, b.pick(colors));
    }
    // drivable cars on the main avenue (x = 0) and a ramp further up it
    b.drivable('neon_red', 3.5, 0.05, 70, 0, '#c8102e');
    b.drivable('neon_purple', -3.5, 0.05, 90, 180, '#5b2a86');
    b.drivable('neon_silver', 3.5, 0.05, -80, 0, '#b8bcc4');
    b.ramp(0, 0, 170, 0, { h: 2.6, l: 12, color: '#ff2d95' });
    // harbour edge
    const edge = n * (block + road);
    b.box('Seawall', [0, -1, edge + 3], [edge * 2.2, 3, 6], '#3a3c40', 'concrete');
    b.pier(-20, edge + 6, 40, 0, 0.4); b.pier(30, edge + 6, 30, 0, 0.4);
    b.part('spawn', 'SpawnLocation', [-(block + road) / 2 + 0.1, 0.5, -(block + road) / 2 - block / 2 - road / 2], [6, 0.4, 6], '#7c4dff', 'smooth');
    return {
      base: 'city', spawn: [0, 1, 0],
      env: { time: 22.5, weather: 'rain', fog: 2.2, water: -1.2, turbidity: 10 },
      parts: b.parts, cars: b.cars,
      script: `// Neon Harbor: the plaza ring changes colour
const ring = game.part('PlazaRing');
const colors = ['#00e5ff', '#ff2d95', '#7c4dff', '#39ff88'];
let i = 0;
game.every(3, () => { i = (i + 1) % colors.length; ring.set({ color: colors[i] }); });
game.every(0.05, () => { if (ring) ring.set({ rotation: [0, (Date.now() / 40) % 360, 0] }); });`,
    };
  },
};
