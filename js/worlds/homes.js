// The houses people can live in (a villa for free, the others 500 coins each) and the surroundings they can stand in
// (50 coins each). Every combination shares the same plot: house, helipad with the helicopter, and the pier with the yacht.
// The prices are also in tools/build_rules.py (house_<id>, henv_<id>): change both and publish the rules again.
// House space: x east, z towards the sea, y up from the lawn. The plot is flat for about 40 m around (0, 4).
import { Builder } from './builder.js';
import { rng } from '../engine/noise.js';
import { HOUSE, STARTER, villa, wall, floor, spot, d } from './villa.js';

const WHITE = '#ffffff', FRAME = '#22262a', GLASS = { transparency: 0.8, shadow: false }, OAK = '#c99a74';
const span = (b, name, x0, x1, y0, y1, z0, z1, col, mat, ex) => b.box(name, [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], [x1 - x0, y1 - y0, z1 - z0], col, mat, ex);
// glass rails with a thin handrail, along x or z
const railX = (b, x0, x1, y, z) => { span(b, 'GlassRail', x0, x1, y, y + 1, z - 0.02, z + 0.02, '#cfe6ee', 'smooth', GLASS); span(b, 'Handrail', x0, x1, y + 1, y + 1.05, z - 0.03, z + 0.03, FRAME, 'metal', { collide: false }); };
const railZ = (b, z0, z1, y, x) => { span(b, 'GlassRail', x - 0.02, x + 0.02, y, y + 1, z0, z1, '#cfe6ee', 'smooth', GLASS); span(b, 'Handrail', x - 0.03, x + 0.03, y + 1, y + 1.05, z0, z1, FRAME, 'metal', { collide: false }); };
// a ramp that rises towards: 0 = +z, 90 = +x, 180 = -z, -90 = -x. (x, z) = its middle
const ramp = (b, x, z, y, w, rise, run, dir, col = '#cfcac2', mat = 'plaster', ex = {}) => b.at(x, 0, z, dir, c => c.wedge('Steps', [0, y + rise / 2, 0], [w, rise, run], col, mat, ex));
// stairs: the ramp you really walk on, with treads on top
const stairs = (b, x, z, y, w, rise, run, dir, { paint, tread = '#e3b98f', mat = 'teak', body = '#e9e5dc' } = {}) => b.at(x, 0, z, dir, c => {
  c.wedge('StairRamp', [0, y + rise / 2, 0], [w, rise, run], body, 'plaster', paint ? { paint } : {}); const n = Math.round(rise / 0.195);
  for (let i = 0; i < n; i++) c.box('Tread', [0, y + (i + 1) * rise / n - 0.045, -run / 2 + (i + 0.5) * run / n], [w + 0.02, 0.05, run / n + 0.04], tread, mat, { collide: false });
});
// a terrace with a sunken plunge pool. T = outside, P = the pool (both [x0, x1, z0, z1])
function terrace(b, T, P, y, mat = 'deck') {
  const deck = (x0, x1, z0, z1) => { span(b, 'Terrace', x0, x1, y - 0.12, y, z0, z1, WHITE, mat); span(b, 'TerraceBase', x0 + 0.02, x1 - 0.02, 0, y - 0.12, z0 + 0.02, z1 - 0.02, '#d9d4ca', 'plaster'); };
  deck(T[0], T[1], T[2], P[2]); deck(T[0], T[1], P[3], T[3]); deck(T[0], P[0], P[2], P[3]); deck(P[1], T[1], P[2], P[3]); pool(b, P, 0, y);
}
function pool(b, [x0, x1, z0, z1], y0, y1) {
  span(b, 'PoolFloor', x0, x1, y0, y0 + 0.12, z0, z1, '#9fd4df', 'marble', { reflectance: 0 });
  for (const x of [x0, x1]) span(b, 'PoolEdge', x - 0.04, x + 0.04, y0 + 0.02, y1 + 0.02, z0, z1, '#f2f0ec', 'marble', { reflectance: 0 }); for (const z of [z0, z1]) span(b, 'PoolEdge', x0, x1, y0 + 0.02, y1 + 0.02, z - 0.04, z + 0.04, '#f2f0ec', 'marble', { reflectance: 0 });
  span(b, 'PoolWater', x0 + 0.05, x1 - 0.05, y0 + 0.08, y1 - 0.12, z0 + 0.05, z1 - 0.05, '#2fa6c4', 'water', { collide: false });
  for (const k of [0.2, 0.8]) b.sphere('PoolLight', [x0 + (x1 - x0) * k, y0 + 0.4, z1 - 0.1], [0.2, 0.2, 0.1], '#9fe8ff', 'neon', { collide: false, light: { color: '#58d0ff', intensity: 14, range: 9 } });
}
// a pool that stands on the floor (a roof, a yard), with a wide edge to sit on and steps up on its -x side
function raisedPool(b, [x0, x1, z0, z1], y, h = 1.0, col = '#e9e5dc', mat = 'plaster') {
  const e = 0.6; span(b, 'PoolWall', x0 - e, x0, y, y + h, z0 - e, z1 + e, col, mat); span(b, 'PoolWall', x1, x1 + e, y, y + h, z0 - e, z1 + e, col, mat); span(b, 'PoolWall', x0, x1, y, y + h, z0 - e, z0, col, mat); span(b, 'PoolWall', x0, x1, y, y + h, z1, z1 + e, col, mat);
  pool(b, [x0, x1, z0, z1], y, y + h); const n = 5, run = 1.7; ramp(b, x0 - e - run / 2, (z0 + z1) / 2, y, 1.6, h, run, 90, col, mat); for (let i = 0; i < n; i++) b.box('Tread', [x0 - e - run + (i + 0.5) * run / n, y + (i + 1) * h / n - 0.02, (z0 + z1) / 2], [run / n + 0.03, 0.05, 1.62], '#c99a74', 'teak', { collide: false });
}
// parking bays: white lines, numbers of EV chargers along the closed end. Bays run along z; nose = the closed end's side (-1 / +1)
function bays(b, x0, z0, z1, n, nose, y, { w = 2.9, chargers = true } = {}) {
  for (let i = 0; i <= n; i++) span(b, 'BayLine', x0 + i * w - 0.06, x0 + i * w + 0.06, y, y + 0.012, z0, z1, '#f2f2ee', 'smooth', { collide: false, shadow: false, reflectance: 0 });
  const end = nose < 0 ? z0 : z1; span(b, 'BayLine', x0, x0 + n * w, y, y + 0.012, end - 0.06, end + 0.06, '#f2f2ee', 'smooth', { collide: false, shadow: false, reflectance: 0 });
  for (let i = 0; i < n; i++) { const x = x0 + (i + 0.5) * w; span(b, 'WheelStop', x - 0.9, x + 0.9, y, y + 0.12, end - nose * 0.75 - 0.08, end - nose * 0.75 + 0.08, '#d9b23a', 'plaster');
    if (chargers && i % 2 === 0) { const z = end + nose * 0.3; b.box('Charger', [x + w / 2, y + 0.75, z], [0.34, 1.5, 0.22], '#1d2126', 'smooth'); b.box('ChargerLight', [x + w / 2, y + 1.3, z - nose * 0.115], [0.22, 0.05, 0.01], '#4dffb0', 'neon', { collide: false, light: { color: '#4dffb0', intensity: 3, range: 4 } }); b.box('ChargerScreen', [x + w / 2, y + 1.08, z - nose * 0.115], [0.2, 0.26, 0.01], '#0b2a33', 'smooth', { collide: false, reflectance: 0.2 }); } }
}
const bollards = (b, pts, y = 0) => pts.forEach(([x, z]) => { b.cyl('Bollard', [x, y + 0.4, z], [0.16, 0.8, 0.16], FRAME, 'metal'); b.cyl('BollardLight', [x, y + 0.84, z], [0.17, 0.08, 0.17], '#ffd9a0', 'neon', { collide: false, light: { color: '#ffd9a0', intensity: 7, range: 7 } }); });
const path = (b, x, z0, z1) => { for (let z = z0, i = 0; z < z1; z += 1.5, i++) b.box('PathStone', [x + ((i % 2) - 0.5) * 0.4, 0.05, z], [1.5, 0.1, 1.1], WHITE, 'plaster', { rot: [0, i * 13, 0] }); };
const hedge = (b, x, z, w, t) => b.box('Hedge', [x, 0.65, z], [w, 1.3, t], '#6c8f45', 'grass');
// a garage door, rolled up under the ceiling
const rolled = (b, x0, x1, y, z, dir) => { for (let i = 0; i < 4; i++) span(b, 'GarageDoor', x0, x1, y, y + 0.05, z + dir * (i * 0.62 + 0.3) - 0.29, z + dir * (i * 0.62 + 0.3) + 0.29, '#3a3f45', 'metal', { collide: false }); for (const x of [x0 - 0.06, x1 + 0.06]) span(b, 'DoorRail', x - 0.03, x + 0.03, y, y + 0.08, Math.min(z, z + dir * 2.9), Math.max(z, z + dir * 2.9), '#c9ced2', 'metal', { collide: false }); };
const strip = (b, x, y, z, w, dd = 0.1, i = 16) => b.box('StripLight', [x, y, z], [w, 0.05, dd], '#fff6ea', 'neon', { collide: false, light: { color: '#fff1dc', intensity: i, range: 12 } });

/* ---------- Glass Pavilion: one long glass floor, an infinity pool, a double garage and a car park ---------- */
function pavilion(b) {
  const f = 1, H = 3.3, top = f + H, W = (...a) => wall(b, ...a); b.skin = { ext: ['plaster', '#f1efea'], w_garage: ['plaster', '#d8dadc'] };
  span(b, 'Base', -14.3, 12.2, 0, f - 0.04, -6.3, 6.3, '#d9d4ca', 'plaster');
  floor(b, -14, 2, -6, 6, f + 0.02, 0.06, 'marble', 'f_living', '#f4f1ec'); floor(b, 2, 12, 0.5, 6, f + 0.02, 0.06, 'parquet', 'f_master'); floor(b, 2, 12, -6, 0.5, f + 0.02, 0.06, 'laminate', 'f_study');
  // outside, then inside walls
  W('x', 6, -14, 2, f, H, [[-13.6, -9, 0, 3, 'fix'], [-9, -6, 0, 3, 'door'], [-6, 1.6, 0, 3, 'fix']], 'w_living', 'ext'); W('x', 6, 2, 12, f, H, [[2.5, 8, 0, 3, 'fix'], [8, 9.7, 0, 3, 'door']], 'w_master', 'ext');
  W('x', -6, -14, 2, f, H, [[-12.5, -8.5, 1.1, 2.6, 'win'], [-2.6, -1.1, 0, 2.5, 'door'], [-0.6, 0.4, 0, 2.5, 'fix']], 'ext', 'w_living'); W('x', -6, 2, 12, f, H, [[4, 9, 1, 2.6, 'win']], 'ext', 'w_study');
  W('z', -14, -6, 6, f, H, [[-2, 5.4, 0, 3, 'fix']], 'ext', 'w_living'); W('z', 12, -6, 0.5, f, H, [[-3.3, -2, 0, 2.35, 'door']], 'w_study', 'w_garage'); W('z', 12, 0.5, 6, f, H, [[3.7, 5.5, 1, 2.6, 'win']], 'w_master', 'ext');
  W('z', 2, -6, 0.5, f, H, [[-3.4, -2.1, 0, 2.35, 'door']], 'w_living', 'w_study', 0.2); W('z', 2, 0.5, 6, f, H, [[1.1, 2.3, 0, 2.35, 'door']], 'w_living', 'w_master', 0.2); W('x', 0.5, 2, 12, f, H, [], 'w_study', 'w_master', 0.2);
  // roof: a thin slab that floats past the glass, timber underneath
  span(b, 'HouseCeiling', -13.9, 11.9, top, top + 0.06, -5.9, 5.9, WHITE, 'plaster', { paint: 'c_down' }); span(b, 'Soffit', -16, 12.6, top + 0.06, top + 0.1, -7.6, 9.2, WHITE, 'teak'); span(b, 'Roof', -16.1, 12.7, top + 0.1, top + 0.42, -7.7, 9.3, '#f4f3f0', 'plaster'); span(b, 'SolarPanels', -12, -3, top + 0.5, top + 0.56, -5, 0, '#12233f', 'smooth', { reflectance: 0.2 }); span(b, 'SolarPanels', -1, 8, top + 0.5, top + 0.56, -5, 0, '#12233f', 'smooth', { reflectance: 0.2 });
  for (const x of [-15.5, -7.5, 0.5, 8.5]) span(b, 'Pillar', x - 0.07, x + 0.07, f, top + 0.06, 8.6, 8.74, FRAME, 'metal');
  for (const [x, z, i] of [[-10.5, -2.5, 34], [-10.5, 2.5, 34], [-3.5, -2.5, 34], [-3.5, 2.5, 34], [7, 3.2, 30], [7, -2.8, 30]]) spot(b, x, top - 0.02, z, i); for (const x of [-11, -3, 5]) strip(b, x, top + 0.04, 7.4, 4, 0.08, 9);
  // garage
  floor(b, 12, 20.4, -6, 3, 0.1, 0.1, 'plaster', 'f_garage', '#b6b9bb'); const G = 3.5; W('x', -6, 12, 20.4, 0.1, G, [[13, 19.4, 0, 2.75, 'door']], 'ext', 'w_garage'); W('x', 3, 12, 20.4, 0.1, G, [[14.5, 18, 1.5, 2.6, 'win']], 'w_garage', 'ext'); W('z', 20.4, -6, 3, 0.1, G, [], 'w_garage', 'ext');
  span(b, 'GarageCeiling', 12.2, 20.3, 0.1 + G, 0.16 + G, -5.9, 2.9, WHITE, 'plaster'); span(b, 'GarageRoof', 12.13, 20.9, 0.16 + G, 0.46 + G, -6.6, 3.5, '#33373b', 'metal'); rolled(b, 13.1, 19.3, 2.95, -5.8, 1); for (const x of [14.6, 17.8]) strip(b, x, G + 0.07, -1.2, 0.12, 5, 18);
  ramp(b, 13.1, -2.65, 0.1, 1.25, 0.9, 1.8, -90, '#b9bcbe', 'plaster'); span(b, 'WallPanel', 20.2, 20.27, 0.9, 2.5, -4.5, 1.5, '#2b2f33', 'metal');
  // the pool runs along the whole front
  terrace(b, [-15.5, 12.2, 6.3, 17], [-13, 4, 10.5, 14.8], f); railX(b, -15.5, -4.6, f, 16.9); railX(b, 4.6, 12.1, f, 16.9); railZ(b, 6.3, 16.9, f, -15.4); railZ(b, 6.3, 16.9, f, 12.1);
  ramp(b, 0, 18.5, 0, 9.2, f, 3, 180); for (let i = 0; i < 5; i++) b.box('Tread', [0, (i + 1) * 0.2 - 0.02, 19.7 - i * 0.6], [9.2, 0.05, 0.62], WHITE, 'deck', { collide: false });
  // the way in from the car park
  span(b, 'Porch', -4.2, 1.6, f - 0.2, f, -8.6, -6.1, '#e9e5dc', 'plaster'); span(b, 'PorchBase', -4.1, 1.5, 0, f - 0.2, -8.5, -6.1, '#cfcac2', 'plaster'); ramp(b, -1.3, -10.1, 0, 5, f, 3, 0); b.box('HouseDoor', [-2.55, f + 1.25, -6.75], [0.06, 2.45, 1.4], '#9a6a4a', 'teak', { collide: false });
  span(b, 'CarPark', 3, 24.5, 0, 0.08, -21, -6.1, '#8b8a88', 'asphalt'); bays(b, 4, -20.6, -15.4, 6, -1, 0.08); bollards(b, [[-4.6, -11.5], [2.2, -11.5], [2.2, -20.6], [24.9, -15], [24.9, -7]]);
  span(b, 'Path', -3.2, 3.1, 0, 0.07, -13.4, -11.5, '#cfcac2', 'plaster'); hedge(b, -9, -13, 10, 0.9); hedge(b, -17.5, 3, 0.9, 26); path(b, 0, 20.8, 34);
}
/* ---------- Skyline House: everything upstairs, a car park underneath and a pool on the roof ---------- */
function skyline(b) {
  const g = 0.12, f = 3.95, H = 3.2, top = f + H, r = top + 0.5, W = (...a) => wall(b, ...a); b.skin = { ext: ['plaster', '#e7e5e0'], w_lobby: ['plaster', '#ffffff'] };
  span(b, 'ParkingFloor', -13.6, 13.6, 0, g, -7.6, 7.6, '#b7b9ba', 'plaster'); bays(b, -13, -6.9, -1.6, 5, 1, g, { w: 2.8, chargers: false });
  for (const x of [-13, -7.4, -1.8]) for (const z of [-6.9, 0, 6.9]) { span(b, 'Pillar', x - 0.2, x + 0.2, g, f - 0.5, z - 0.2, z + 0.2, '#d4d2cc', 'plaster'); span(b, 'PillarStripe', x - 0.21, x + 0.21, g + 0.5, g + 0.9, z - 0.21, z + 0.21, '#e0b52c', 'smooth', { collide: false, reflectance: 0 }); } for (const x of [5, 13]) span(b, 'Pillar', x - 0.2, x + 0.2, g, f - 0.5, 6.7, 7.1, '#d4d2cc', 'plaster');
  for (const x of [-10.2, -4.6, 1]) for (const z of [-4.2, 3]) strip(b, x, f - 0.54, z, 0.14, 4, 20);
  // lobby with the stairs
  const Z = -3.4, L = f - 0.5 - g; W('x', Z, 2, 13, g, L, [[2.4, 9.2, 0, 2.9, 'fix'], [9.8, 11.5, 0, 2.6, 'door']], 'w_lobby', 'ext'); W('x', -7, 2, 13, g, L, [], 'ext', 'w_lobby'); W('z', 2, -7, Z, g, L, [], 'ext', 'w_lobby'); W('z', 13, -7, Z, g, L, [[-6.2, -4.2, 0, 2.9, 'fix']], 'w_lobby', 'ext'); floor(b, 2.1, 12.9, -6.9, Z - 0.1, g + 0.03, 0.04, 'marble', 'f_lobby', '#f4f1ec'); spot(b, 11, f - 0.54, -5, 24); strip(b, 4.5, f - 0.54, -4.2, 3, 0.08, 10);
  const S = [3.2, 9.0, -6.75, -5.25]; stairs(b, 6.15, -6, g, 1.35, f - g, 5.7, 90, { paint: 'w_lobby' });
  // the main floor
  const up = (x0, x1, z0, z1, mat, key, col) => { floor(b, x0, x1, z0, z1, f, 0.1, mat, key, col); span(b, 'FloorSlab', x0, x1, f - 0.5, f - 0.1, z0, z1, '#e7e5e0', 'plaster'); };
  up(-13.1, 2, -2, 7.1, 'parquet', 'f_living'); up(-13.1, -5, -7.1, -2, 'carpet', 'f_bed'); up(-5, 2, -7.1, -2, 'laminate', 'f_office'); up(2, 13.1, -0.5, 7.1, 'parquet', 'f_master'); up(2, 13.1, S[3], -0.5, 'parquet', 'f_hall'); up(2, S[0], -7.1, S[3], 'parquet', 'f_hall'); up(S[1], 13.1, -7.1, S[3], 'parquet', 'f_hall'); up(S[0], S[1], -7.1, S[2], 'parquet', 'f_hall');
  railX(b, S[0], S[1], f, S[3] + 0.03); railZ(b, S[2], S[3], f, S[0] - 0.03);
  W('x', 7, -13, 2, f, H, [[-12.6, -6, 0, 3, 'fix'], [-6, -3.6, 0, 3, 'door'], [-3.6, 1.6, 0, 3, 'fix']], 'w_living', 'ext'); W('x', 7, 2, 13, f, H, [[2.5, 9, 0, 3, 'fix'], [9, 10.5, 0, 3, 'door']], 'w_master', 'ext'); W('x', -7, -13, -5, f, H, [[-11, -7, 0.9, 2.6, 'win']], 'ext', 'w_bed'); W('x', -7, -5, 2, f, H, [[-3.6, 0.6, 0.9, 2.6, 'win']], 'ext', 'w_office'); W('x', -7, 2, 13, f, H, [[3.4, 8.8, 0.5, 2.8, 'win']], 'ext', 'w_hall');
  W('z', -13, -7, -2, f, H, [], 'ext', 'w_bed'); W('z', -13, -2, 7, f, H, [[-0.5, 6.5, 0, 3, 'fix']], 'ext', 'w_living'); W('z', 13, -7, -0.5, f, H, [[-5.6, -2, 0.5, 2.8, 'win']], 'w_hall', 'ext'); W('z', 13, -0.5, 7, f, H, [[1.6, 5.2, 0.9, 2.6, 'win']], 'w_master', 'ext');
  W('x', -2, -13, -5, f, H, [[-7.3, -6, 0, 2.35, 'door']], 'w_bed', 'w_living', 0.2); W('x', -2, -5, 2, f, H, [[-2.2, -0.9, 0, 2.35, 'door']], 'w_office', 'w_living', 0.2); W('z', 2, -7, -2, f, H, [], 'w_office', 'w_hall', 0.2); W('z', 2, -2, -0.5, f, H, [[-1.85, -0.65, 0, 2.4, 'door']], 'w_living', 'w_hall', 0.2); W('z', 2, -0.5, 7, f, H, [], 'w_living', 'w_master', 0.2); W('x', -0.5, 2, 13, f, H, [[10.6, 11.9, 0, 2.35, 'door']], 'w_hall', 'w_master', 0.2);
  for (const [x, z, i] of [[-9.5, 4.5, 34], [-9.5, 0.5, 34], [-2.5, 4.5, 34], [-2.5, 0.5, 34], [-9, -4.5, 26], [-1.5, -4.5, 26], [7.5, 3.2, 30], [10.5, -3, 24], [5, -3, 24]]) spot(b, x, top - 0.02, z, i);
  // balcony along the front, and stairs from it to the roof
  span(b, 'Balcony', -13.6, 13.6, f - 0.5, f - 0.04, 7.1, 10.4, '#e7e5e0', 'plaster'); span(b, 'BalconyDeck', -13.55, 13.55, f - 0.04, f, 7.12, 10.35, WHITE, 'deck'); railX(b, -13.5, 13.5, f, 10.3); railZ(b, 7.15, 10.3, f, 13.5); railZ(b, 7.15, 10.3, f, -13.5); for (const x of [-13, -4.4, 4.4, 13]) span(b, 'Pillar', x - 0.12, x + 0.12, 0, f - 0.5, 9.9, 10.14, FRAME, 'metal');
  stairs(b, -9, 9.55, f, 1.25, r - f, 5.8, -90, { tread: WHITE, mat: 'deck', body: '#e7e5e0' }); span(b, 'RoofLanding', -13.6, -11.9, r - 0.3, r, 8.85, 10.2, '#e7e5e0', 'plaster'); railZ(b, 8.9, 10.2, r, -13.55); railX(b, -13.55, -11.9, r, 10.15);
  // the roof terrace
  span(b, 'HouseCeiling', -12.9, 12.9, top, top + 0.06, -6.9, 6.9, WHITE, 'plaster', { paint: 'c_down' }); span(b, 'Roof', -13.6, 13.6, top + 0.06, r - 0.04, -7.6, 8.85, '#f4f3f0', 'plaster'); span(b, 'RoofDeck', -13.55, 13.55, r - 0.04, r, -7.55, 8.83, WHITE, 'deck');
  railX(b, -11.8, 13.5, r, 8.8); railX(b, -13.5, 13.5, r, -7.5); railZ(b, -7.5, 8.8, r, 13.5); railZ(b, -7.5, 8.8, r, -13.5); raisedPool(b, [3.6, 12, 1.2, 6.4], r);
  for (const x of [-11.8, -5.8]) for (const z of [-6.2, -1.8]) span(b, 'PergolaPost', x - 0.08, x + 0.08, r, r + 2.6, z - 0.08, z + 0.08, FRAME, 'metal'); for (let i = 0; i < 13; i++) span(b, 'PergolaSlat', -12 + i * 0.52, -11.88 + i * 0.52, r + 2.6, r + 2.78, -6.6, -1.4, OAK, 'teak', { collide: false }); strip(b, -8.8, r + 2.56, -4, 5.6, 0.06, 14); span(b, 'SolarPanels', 2, 12, r + 0.35, r + 0.42, -6.9, -2.6, '#12233f', 'smooth', { reflectance: 0.2 }); for (const x of [2.5, 11.5]) span(b, 'SolarStand', x - 0.05, x + 0.05, r, r + 0.36, -6, -3.4, FRAME, 'metal');
  // the drive and the lawn
  span(b, 'CarPark', -14, 24.5, 0, 0.08, -20.5, -7.6, '#8b8a88', 'asphalt'); bays(b, 13.4, -20.1, -15, 3, -1, 0.08, { w: 3 }); bollards(b, [[-14.4, -8.4], [-14.4, -14], [-14.4, -20], [14.6, -7], [24.9, -12]]); hedge(b, -4, -21.6, 20, 0.9); hedge(b, -17, 2, 0.9, 18); path(b, 0, 11.5, 34);
}
/* ---------- Timber Lodge: a steep roof, a glass gable, a sleeping loft, a stone chimney and a carport ---------- */
function lodge(b) {
  const f = 0.55, E = 4.35, half = 8, rise = 5.8, peak = E + rise, f1 = 3.85, T = rise / half, deg = Math.atan(T) * 180 / Math.PI, cs = Math.cos(Math.atan(T)), W = (...a) => wall(b, ...a), LOG = '#fff4e2';
  b.skin = { ext: ['planks', '#d9c8b2'], w_living: ['planks', LOG], w_bed: ['plaster', '#f0e2cb'], w_loft: ['planks', LOG] };
  span(b, 'Base', -8.3, 8.3, 0, f - 0.04, -7.3, 7.3, '#9b958b', 'rock'); floor(b, -8, 1, -7, 7, f + 0.02, 0.06, 'planks', 'f_living'); floor(b, 1, 8, 0, 7, f + 0.02, 0.06, 'planks', 'f_living'); floor(b, 1, 8, -7, 0, f + 0.02, 0.06, 'carpet', 'f_bed');
  const HH = E - f, HL = f1 - 0.28 - f;
  W('x', 7, -8, 8, f, HH, [[-6.4, -1.7, 0, 3.5, 'fix'], [-1.7, 0.5, 0, 3.5, 'door'], [0.5, 6.4, 0, 3.5, 'fix']], 'w_living', 'ext'); W('x', -7, -8, 1, f, HH, [[-6, -2.5, 1, 2.4, 'win']], 'ext', 'w_living'); W('x', -7, 1, 8, f, HH, [[2.6, 6, 1, 2.4, 'win']], 'ext', 'w_bed');
  W('z', -8, -7, 7, f, HH, [[-5.6, -3.2, 1, 2.4, 'win']], 'ext', 'w_living'); W('z', 8, -7, 0, f, HH, [[-5, -2.4, 1, 2.4, 'win']], 'w_bed', 'ext'); W('z', 8, 0, 7, f, HH, [[0.7, 2, 0, 2.35, 'door'], [3.2, 6, 0.9, 2.7, 'win']], 'w_living', 'ext');
  W('z', 1, -7, 0, f, HL, [[-1.7, -0.45, 0, 2.3, 'door']], 'w_living', 'w_bed', 0.2); W('x', 0, 1, 8, f, HL, [], 'w_bed', 'w_living', 0.2);
  // gables: timber behind, glass in front
  for (const [s, dir] of [[-1, 90], [1, -90]]) {
    b.at(s * half / 2, 0, -7, dir, c => { c.wedge('Gable', [0, E + rise / 2, 0], [0.24, rise, half], LOG, 'planks', { paint: 'w_loft' }); }); b.at(s * half / 2, 0, 7, dir, c => c.wedge('GableGlass', [0, E + rise / 2, 0], [0.05, rise, half], '#9fc3d6', 'smooth', { transparency: 0.84, reflectance: 0.3, shadow: false }));
    for (const x of [1.9, 3.8, 5.7]) span(b, 'Mullion', s * x - 0.05, s * x + 0.05, E, E + rise - x * T, 6.93, 7.07, '#5b3b26', 'wood', { collide: false });
    const a = s * -deg, px = (h, y, t, L, z0, z1, n, col, mat, ex) => b.box(n, [s * h, peak - h * T + y, (z0 + z1) / 2], [L, t, z1 - z0], col, mat, { rot: [0, 0, a], ...ex });
    px(4.65, 0.2, 0.22, 9.3 / cs, -8.4, 8.9, 'Roof', '#8f8b88', 'tiles'); px(4.0, 0.02, 0.07, 8.05 / cs, -6.88, 6.95, 'RoofLining', LOG, 'planks', { paint: 'c_up' }); for (const z of [-4.6, -1.6, 1.6, 4.4]) px(4.0, -0.16, 0.3, 7.9 / cs, z - 0.1, z + 0.1, 'Rafter', '#7a5232', 'wood', { collide: false });
    for (const z of [-8.3, 8.8]) px(4.65, 0.2, 0.34, 9.3 / cs, z - 0.06, z + 0.06, 'BargeBoard', '#5b3b26', 'wood', { collide: false });
  }
  span(b, 'Mullion', -0.07, 0.07, E, peak - 0.1, 6.92, 7.08, '#5b3b26', 'wood', { collide: false }); span(b, 'Ridge', -0.14, 0.14, peak - 0.42, peak - 0.12, -6.9, 6.9, '#7a5232', 'wood', { collide: false }); span(b, 'TieBeam', -8, 8, E - 0.05, E + 0.25, 6.86, 7.16, '#7a5232', 'wood'); for (const z of [1.6, 4.4]) span(b, 'TieBeam', -7.8, 7.8, E + 0.9, E + 1.15, z - 0.12, z + 0.12, '#7a5232', 'wood', { collide: false });
  // the loft (the stairs arrive where there's room to stand under the roof)
  floor(b, -8, 8, -7, 0.1, f1, 0.1, 'planks', 'f_loft'); span(b, 'HouseCeiling', -7.9, 7.9, f1 - 0.28, f1 - 0.1, -6.9, 0.1, LOG, 'planks', { paint: 'c_down' }); railX(b, -4.45, 7.9, f1, 0.05); railX(b, -7.9, -5.95, f1, 0.05); stairs(b, -5.2, 2.95, f, 1.4, f1 - f, 5.7, 180, { body: LOG, tread: '#c99a74' });
  for (const [x, z, y, i] of [[-4, -3.5, f1 - 0.3, 26], [4.5, -3.5, f1 - 0.3, 26]]) spot(b, x, y, z, i); for (const x of [-3.6, 3.6]) { b.cyl('LampCord', [x, 6.6, 3], [0.02, 2.4, 0.02], FRAME, 'smooth', { collide: false }); b.sphere('Globe', [x, 5.3, 3], [0.42, 0.42, 0.42], '#ffe2b0', 'neon', { collide: false, light: { color: '#ffd9a0', intensity: 34, range: 14 } }); } b.sphere('Globe', [0, 7.6, -3.5], [0.36, 0.36, 0.36], '#ffe2b0', 'neon', { collide: false, light: { color: '#ffd9a0', intensity: 26, range: 12 } });
  // stone chimney, decks, carport
  span(b, 'Chimney', -1, 0.8, 0, peak + 1.1, -8.6, -7.15, '#a39d94', 'rock'); span(b, 'ChimneyCap', -1.15, 0.95, peak + 1.1, peak + 1.3, -8.75, -7, '#6f6a63', 'plaster');
  span(b, 'Deck', -10, 10, 0, f, 7.3, 14, '#b98a5e', 'planks'); for (const [x0, x1] of [[-10, -2.4], [2.4, 10]]) { span(b, 'DeckRail', x0, x1, f + 0.95, f + 1.03, 13.85, 13.97, '#7a5232', 'wood'); for (let x = x0 + 0.1; x <= x1; x += 1.06) span(b, 'DeckPost', x - 0.05, x + 0.05, f, f + 0.95, 13.86, 13.96, '#7a5232', 'wood'); for (const y of [0.3, 0.62]) span(b, 'DeckRail', x0, x1, f + y, f + y + 0.04, 13.89, 13.93, '#7a5232', 'wood', { collide: false }); } ramp(b, 0, 14.9, 0, 4.8, f, 1.8, 180, '#b98a5e', 'planks');
  span(b, 'CarPark', 8.4, 23.5, 0, 0.08, -19, 4, '#a79d8e', 'plaster'); ramp(b, 9, 1.35, 0.08, 1.4, f - 0.08, 1.4, -90, '#b98a5e', 'planks'); for (const x of [10.2, 17.4]) for (const z of [-6.4, 2.6]) { span(b, 'CarportPost', x - 0.13, x + 0.13, 0.08, 3.1, z - 0.13, z + 0.13, '#7a5232', 'wood'); } for (const z of [-6.4, 2.6]) span(b, 'CarportBeam', 9.8, 17.8, 3.1, 3.36, z - 0.13, z + 0.13, '#7a5232', 'wood'); for (let i = 0; i < 7; i++) span(b, 'CarportRafter', 10 + i * 1.23, 10.1 + i * 1.23, 3.36, 3.52, -6.9, 3.1, '#7a5232', 'wood', { collide: false }); span(b, 'CarportRoof', 9.6, 18, 3.52, 3.64, -7.1, 3.3, '#8f8b88', 'tiles'); strip(b, 13.8, 3.3, -1.9, 0.1, 3, 14);
  bays(b, 10.9, -18.5, -13.4, 4, -1, 0.08, { w: 3 }); for (let i = 0; i < 21; i++) { const row = i < 8 ? 0 : i < 15 ? 1 : 2, k = i - [0, 8, 15][row]; b.cyl('Log', [8.75, 0.24 + row * 0.27, -5.6 + k * 0.31 + row * 0.155], [0.3, 0.75, 0.3], '#b98a5e', 'wood', { rot: [0, 0, 90], collide: row === 0 }); }
  bollards(b, [[8, -10], [24, -12], [24, -3], [3, 17], [-3, 17]]); path(b, 0, 16.6, 34); for (const x of [-9, 9]) b.box('BoulderWall', [x, 0.35, 18.5], [5, 0.7, 0.7], '#a39d94', 'rock', { rot: [0, x * 2, 0] });
}
/* ---------- Brick Loft: an old warehouse with huge windows, a mezzanine, an indoor garage and a yard ---------- */
function loft(b) {
  const f = 0.15, H = 7, top = f + H, f1 = 3.9, low = f1 - 0.3 - f, W = (...a) => wall(b, ...a), STEEL = '#25282c';
  b.skin = { ext: ['brick', '#ffffff'], w_living: ['brick', '#ffffff'], w_mezz: ['brick', '#ffffff'], w_garage: ['plaster', '#ffffff'] };
  span(b, 'Base', -11.3, 11.3, 0, f - 0.02, -7.3, 7.3, '#8f8a83', 'plaster'); floor(b, -11, 11, -1, 7, f + 0.02, 0.06, 'plaster', 'f_living', '#b6b9bb'); floor(b, -11, 3, -7, -1, f + 0.02, 0.06, 'plaster', 'f_kitchen', '#b6b9bb'); floor(b, 3, 11, -7, -1, f + 0.02, 0.06, 'plaster', 'f_garage', '#b6b9bb');
  W('x', 7, -11, 11, f, H, [[-10, -3.9, 0.5, 6, 'win'], [-2.9, -0.5, 0, 2.9, 'door'], [0.5, 10, 0.5, 6, 'win']], 'w_living', 'ext'); W('x', -7, 3, 11, f, f1 - f, [[3.9, 10.2, 0, 2.75, 'door']], 'ext', 'w_garage'); W('x', -7, -11, 3, f, f1 - f, [[-9.4, -5, 1.1, 2.7, 'win'], [0.4, 1.7, 0, 2.4, 'door']], 'ext', 'w_kitchen'); W('x', -7, -11, 2, f1, top - f1, [[-9.5, -5.5, 0.9, 2.7, 'win'], [-4, 0, 0.9, 2.7, 'win']], 'ext', 'w_mezz'); W('x', -7, 2, 11, f1, top - f1, [[4, 9, 0.9, 2.7, 'win']], 'ext', 'w_bed');
  W('z', -11, -7, -1, f, H, [], 'ext', 'w_living'); W('z', -11, -1, 7, f, H, [[0.6, 5.8, 0.5, 6, 'win']], 'ext', 'w_living'); W('z', 11, -7, -1, f, f1 - f, [], 'w_garage', 'ext'); W('z', 11, -7, -1, f1, top - f1, [], 'w_bed', 'ext'); W('z', 11, -1, 7, f, H, [[0.6, 5.8, 0.5, 6, 'win']], 'w_living', 'ext');
  // the old steel window bars, across
  for (const y of [2.2, 3.5, 4.8]) { for (const [x0, x1] of [[-10, -3.9], [0.5, 10]]) span(b, 'WindowBar', x0, x1, f + y, f + y + 0.05, 6.96, 7.04, STEEL, 'smooth', { collide: false }); for (const x of [-11, 11]) span(b, 'WindowBar', x - 0.04, x + 0.04, f + y, f + y + 0.05, 0.6, 5.8, STEEL, 'smooth', { collide: false }); }
  span(b, 'DoorCanopy', -3.4, 0, 3.2, 3.32, 7.1, 8.6, STEEL, 'metal', { light: { color: '#ffd9a0', intensity: 12, range: 8 } });
  // mezzanine: floor, steel edge, stairs, glass bedroom
  W('z', 3, -7, -1, f, low, [[-3.1, -1.8, 0, 2.35, 'door']], 'w_kitchen', 'w_garage', 0.2); W('x', -1, 3, 11, f, low, [], 'w_garage', 'w_living', 0.2); floor(b, -11, 2, -7, -1, f1, 0.1, 'planks', 'f_mezz'); floor(b, 2, 11, -7, -1, f1, 0.1, 'planks', 'f_bed'); span(b, 'HouseCeiling', -10.9, 10.9, f1 - 0.3, f1 - 0.1, -6.9, -1.05, WHITE, 'plaster', { paint: 'c_down' }); span(b, 'SteelEdge', -11, 11, f1 - 0.36, f1 + 0.02, -1.05, -0.88, STEEL, 'metal', { collide: false });
  W('z', 2, -7, -1, f1, top - f1, [[-2.9, -1.6, 0, 2.3, 'door']], 'w_mezz', 'w_bed', 0.16); W('x', -1, 2, 11, f1, top - f1, [[2.4, 10.6, 0, 2.6, 'fix']], 'w_bed', 'w_living', 0.16); railX(b, -9.5, 2, f1, -1); stairs(b, -10.2, 2.15, f, 1.3, f1 - f, 6.1, 180, { body: '#3a3e43', tread: OAK });
  // roof structure and lights
  span(b, 'HouseCeiling', -10.9, 10.9, top, top + 0.08, -6.9, 6.9, WHITE, 'plaster', { paint: 'c_up' }); span(b, 'Roof', -11.3, 11.3, top + 0.08, top + 0.4, -7.3, 7.3, '#5d6064', 'plaster'); for (const [x0, x1, z0, z1] of [[-11.35, 11.35, 7.02, 7.35], [-11.35, 11.35, -7.35, -7.02], [-11.35, -11.02, -7.1, 7.1], [11.02, 11.35, -7.1, 7.1]]) span(b, 'Parapet', x0, x1, top, top + 1.05, z0, z1, WHITE, 'brick');
  for (const x of [-7.3, -2.4, 2.4, 7.3]) { span(b, 'SteelBeam', x - 0.1, x + 0.1, top - 0.3, top, -0.85, 6.88, STEEL, 'metal', { collide: false }); } b.cyl('Duct', [0.5, top - 0.62, 2.2], [0.5, 20.5, 0.5], '#c3c8cb', 'metal', { rot: [0, 0, 90], collide: false }); for (const x of [-7, 0, 7]) { b.cyl('LampCord', [x, top - 0.9, 4], [0.02, 1.8, 0.02], STEEL, 'smooth', { collide: false }); b.part('cone', 'LampShade', [x, top - 1.95, 4], [0.9, 0.4, 0.9], STEEL, 'metal', { collide: false }); b.sphere('Bulb', [x, top - 2.15, 4], [0.2, 0.2, 0.2], '#ffe2b0', 'neon', { collide: false, light: { color: '#ffd9a0', intensity: 40, range: 14 } }); }
  for (const [x, z, y, i] of [[-8, -4, f1 - 0.32, 26], [-2, -4, f1 - 0.32, 26], [-7, -4, top - 0.02, 26], [-1, -4, top - 0.02, 26], [6.5, -4, top - 0.02, 28]]) spot(b, x, y, z, i); for (const x of [5.4, 8.6]) strip(b, x, f1 - 0.34, -4, 0.12, 4, 18); rolled(b, 4, 10.1, 3.05, -6.8, 1);
  // on the roof: the water tower and the air conditioning
  for (const [x, z] of [[-8.4, -5.4], [-5.6, -5.4], [-8.4, -2.6], [-5.6, -2.6]]) span(b, 'TowerLeg', x - 0.08, x + 0.08, top + 0.4, top + 2.6, z - 0.08, z + 0.08, STEEL, 'metal'); b.cyl('WaterTower', [-7, top + 4, -4], [3.4, 2.8, 3.4], '#8a6242', 'planks'); b.part('cone', 'TowerRoof', [-7, top + 5.95, -4], [3.9, 1.1, 3.9], '#4a4d50', 'metal'); for (const y of [3, 4, 5]) b.cyl('TowerBand', [-7, top + y, -4], [3.46, 0.06, 3.46], STEEL, 'metal', { collide: false }); for (const x of [4, 7]) { span(b, 'AirCon', x - 0.9, x + 0.9, top + 0.4, top + 1.5, -4.9, -3.5, '#b9bec2', 'metal'); b.cyl('Fan', [x, top + 1.52, -4.2], [1, 0.04, 1], STEEL, 'metal', { collide: false }); }
  // the yard (cars) and the garden (a steel plunge pool)
  span(b, 'CarPark', -11.5, 24.5, 0, 0.08, -21, -7.3, '#8b8a88', 'asphalt'); bays(b, -10.8, -20.6, -15.4, 9, -1, 0.08); bollards(b, [[24.9, -8], [24.9, -14], [-12, -8], [-4.5, 13.6], [2.5, 13.6]]);
  span(b, 'Yard', -11.3, 11.3, 0, 0.12, 7.3, 15.5, '#cfcac2', 'plaster'); raisedPool(b, [4.6, 10, 9.6, 13.4], 0.12, 1.05, '#4b5157', 'metal'); hedge(b, -13.4, 3, 0.9, 24); path(b, -1.7, 16.4, 34); span(b, 'ShopSign', -8.9, -5.1, 6.55, 7.05, 7.16, 7.22, STEEL, 'metal', { collide: false });
}

/* ---------- furniture each one starts with (free things only) ---------- */
const set = (f, list) => list.map(([i, x, z, r = 0, y = 0, c]) => d(i, x, z, r, Math.round((f + y) * 100) / 100, c)), DARK = '#2e3237', CREAM = '#e6e0d4';
const kitchen = (x, z, dx, dz, r, c) => [['fridge', x, z, r], ['ovens', x + dx * 0.9, z + dz * 0.9, r, 0, c], ['counter', x + dx * 1.85, z + dz * 1.85, r, 0, c], ['sink', x + dx * 3.05, z + dz * 3.05, r, 0, c], ['hob', x + dx * 4.25, z + dz * 4.25, r, 0, c], ['counter', x + dx * 5.45, z + dz * 5.45, r, 0, c]];
const dine = (x, z, side = 'x') => [['dining_table', x, z, side === 'x' ? 0 : 90], ...[-0.8, 0, 0.8].flatMap(k => side === 'x' ? [['shell', x + k, z - 0.95, 0], ['shell', x + k, z + 0.95, 180]] : [['shell', x - 0.95, z + k, 90], ['shell', x + 0.95, z + k, -90]])];
const bedroom = (x, z, c) => [['bed2', x, z, 0, 0, c], ['ClassicNightstand_01', x - 1.4, z - 0.8], ['ClassicNightstand_01', x + 1.4, z - 0.8], ['rug', x, z + 2.1, 0, 0, CREAM]];
const START = {
  pavilion: [...set(1, [['rug', -10, 2.6, 0, 0, '#8d8f94'], ['cloudsofa', -10, 0.6, 0], ['modern_coffee_table_01', -10, 2.6, 0], ['ArmChair_01', -12.6, 2.8, 70], ['mediaunit', -10, 5.3, 180, 0.4, DARK], ['calathea_orbifolia_01', -13.2, -0.8], ['snakeplant', -13.3, -5.4], ['floorlamp', -12.2, 0.4], ['counter', -11.9, -5.6, 0, 0, DARK], ['sink', -10.7, -5.6, 0, 0, DARK], ['hob', -9.5, -5.6, 0, 0, DARK], ['counter', -8.3, -5.6, 0, 0, DARK], ['ovens', -7.35, -5.6, 0, 0, DARK], ['fridge', -6.55, -5.5], ...dine(-5.2, -2.8), ['modern_ceiling_lamp_01', -5.2, -2.8, 0, 3.3], ['painting', 1.88, 4, -90, 1.65, '#b4552d'], ['ClassicConsole_01', 1.55, 4, -90],
    ...bedroom(5.6, 1.8, '#39465c'), ['wardrobe', 10.6, 0.95, 0, 0, '#f1efea'], ['snakeplant', 11.4, 5.4], ['metal_office_desk', 6.5, -5.1, 0], ['shell', 6.5, -4.1, 180], ['wallshelf', 9.5, 0.38, 180, 1.6], ['wooden_bookshelf_worn', 2.6, -5, 90], ['lounger', -9.5, 8.5, 0], ['lounger', -8.2, 8.5, 0], ['gardensofa', 8.2, 12.5, -90], ['outdoor_table_chair_set_01', 8, 8.6], ['planter_box_01', 11.4, 16.2], ['planter_box_01', -14.8, 16.2]])],
  skyline: [...set(3.95, [['rug', -9.5, 3.2, 0, 0, '#39465c'], ['cloudsofa', -9.5, 1.2, 0], ['ArmChair_01', -11.9, 3.2, 80], ['modern_coffee_table_01', -9.5, 3.2, 0], ['mediaunit', -9.5, -1.88, 0, 0.4, '#6d4b34'], ['floorlamp', -12.4, 1], ['calathea_orbifolia_01', -12.4, 6.2], ...kitchen(1.5, 6.3, 0, -1, -90, '#f1efea').slice(0, 5), ...dine(-3, 2.8, 'z'), ['modern_ceiling_lamp_01', -3, 2.8, 0, 3.2], ['painting', -3.8, -1.88, 0, 1.65, '#5d4b8a'],
    ...bedroom(6, 0.75, '#8d8f94'), ['wardrobe', 12.4, 2, -90, 0, '#6d4b34'], ['snakeplant', 12.3, 6.3], ...bedroom(-10, -5.75, '#3f5a48').slice(0, 3), ['wardrobe', -6.8, -6.5, 0], ['metal_office_desk', -1.5, -6.1, 0], ['shell', -1.5, -5.1, 180], ['wallshelf', 1.87, -4.4, -90, 1.6], ['anthurium_botany_01', 1.4, -6.3], ['ClassicConsole_01', 6, -0.95, 180], ['ceramic_vase_03', 5.6, -0.95, 0, 0.95], ['lounger', 4, 9.2, 180], ['lounger', 5.4, 9.2, 180], ['planter_box_01', 12.4, 9.8]]), ...set(7.65, [['gardensofa', -8.8, -5.6, 0], ['outdoor_table_chair_set_01', -8.8, 2.6], ['planter_box_01', -12.6, -7], ['planter_box_01', 12.6, -7]]), ...set(0.15, [['snakeplant', 12.3, -6.3], ['ClassicConsole_01', 3.4, -3.8, 180]])],
  lodge: [...set(0.57, [['rug', 2.6, 3.6, 0, 0, '#7a3434'], ['Sofa_01', 2.6, 1.6, 0], ['ArmChair_01', 0, 3.4, 80], ['ArmChair_01', 5.2, 3.4, -80], ['CoffeeTable_01', 2.6, 3.6], ['floorlamp', 6.4, 1.2], ['calathea_orbifolia_01', 7.2, 6.2], ['fridge', -7.2, -6.5], ['ovens', -6.3, -6.5, 0, 0, '#3d4a44'], ['sink', -4.4, -6.6, 0, 0, '#3d4a44'], ['hob', -3.2, -6.6, 0, 0, '#3d4a44'], ['counter', -2, -6.6, 0, 0, '#3d4a44'], ...dine(-3.6, -2.6), ['modern_ceiling_lamp_01', -3.6, -2.6, 0, 3], ['wooden_bookshelf_worn', 0.5, -4.6, -90], ...bedroom(4.6, -5.7, '#7a3434'), ['wooden_display_shelves_01', 7.4, -0.6, -90]]), ...set(3.85, [['bed2', 0, -5.7, 0, 0, '#3f5a48'], ['painted_wooden_nightstand', -1.4, -6.4], ['painted_wooden_nightstand', 1.4, -6.4], ['rug', 0, -2.6, 0, 0, CREAM], ['beanbag', 3.4, -2.4, -40], ['beanbag', -3.4, -2.4, 40], ['wooden_bookshelf_worn', 4.6, -6.4]]), ...set(0.55, [['outdoor_table_chair_set_01', -6, 10.6], ['lounger', 5.6, 11.4, 0], ['lounger', 7, 11.4, 0], ['planter_box_01', -9, 13.3], ['garden_gnome', 9.4, 13.4, 200]])],
  loft: [...set(0.17, [['rug', 5, 3.4, 0, 0, '#8d8f94'], ['sofa_02', 5, 1, 0], ['ArmChair_01', 2.4, 3.2, 80], ['ArmChair_01', 7.6, 3.2, -80], ['modern_coffee_table_01', 5, 3.2], ['floorlamp', 7.4, 0.6], ['snakeplant', 10.2, 6.3], ['calathea_orbifolia_01', 10.2, 0.2], ['painting', 6.8, -0.88, 0, 1.9, '#2f6f8f'], ...kitchen(-10.2, -6.4, 1, 0, 0, DARK), ...dine(-4.6, 2.8), ['bar', -6.6, -3.4, 0, 0, DARK], ['barstool', -7.4, -2.5, 180], ['barstool', -6.6, -2.5, 180], ['barstool', -5.8, -2.5, 180], ['wooden_bookshelf_worn', 2.4, -5.8, -90], ['gardensofa', -8, 12, 90], ['planter_box_01', -10.4, 14.8], ['planter_box_01', 1.4, 14.8], ['outdoor_table_chair_set_01', -4.4, 11.6]]), ...set(3.9, [...bedroom(6.6, -5.7, '#39465c'), ['wardrobe', 10.5, -3.6, -90, 0, DARK], ['metal_office_desk', -6, -6.1, 0], ['shell', -6, -5.1, 180], ['beanbag', -2, -3.4, 30], ['beanbag', -0.4, -3.8, -30], ['rug', -1.2, -3.2, 0, 0, '#b9a283'], ['wallshelf', 1.9, -5, -90, 1.6]])],
};
// spawn and cars are in house space. keep = places without trees [x0, x1, z0, z1]
export const HOMES = {
  villa: { name: 'Sea Villa', price: 0, blurb: 'Two floors, a sunken pool and a balcony over the sea', build: villa, start: STARTER, spawn: [17.5, 6], cars: [['home_car', 17.5, -6, 0, '#14181d']], keep: [-14, 22, -14, 24], perks: ['2 bedrooms and an office', 'Plunge pool and balcony', 'Driveway with a car'] },
  pavilion: { name: 'Glass Pavilion', price: 500, blurb: 'One long glass floor, an infinity pool, a double garage and a car park', build: pavilion, start: START.pavilion, spawn: [-1, -13], cars: [['home_pav1', 17.6, -1.6, 180, '#e9e9e6'], ['home_pav2', 8.35, -18, 0, '#8a1a22']], keep: [-18, 26, -23, 24], perks: ['Glass walls and a 17 m pool', 'Double garage', 'Car park for 6 with chargers, 2 cars'] },
  skyline: { name: 'Skyline House', price: 500, blurb: 'Lives above its own car park, with a pool on the roof', build: skyline, start: START.skyline, spawn: [9, -10], cars: [['home_sky1', -11.6, -4.2, 180, '#1b4f9c'], ['home_sky2', -6, -4.2, 180, '#14181d'], ['home_sky3', 17.9, -17.6, 0, '#d9a21b']], keep: [-18, 26, -23, 18], perks: ['Rooftop pool and terrace', 'Covered car park for 5, and 3 bays outside', '3 cars'] },
  lodge: { name: 'Timber Lodge', price: 500, blurb: 'A steep roof, a wall of glass, a sleeping loft and a carport', build: lodge, start: START.lodge, spawn: [14, -10], cars: [['home_lodge1', 13.8, -2.4, 180, '#2f5a3c']], keep: [-13, 25, -21, 20], perks: ['Double-height living room', 'Loft under the roof', 'Carport, 4 bays and a car'] },
  loft: { name: 'Brick Loft', price: 500, blurb: 'An old warehouse: huge windows, a mezzanine and the car indoors', build: loft, start: START.loft, spawn: [-1, -11], cars: [['home_loft1', 7, -3.8, 180, '#c4521b'], ['home_loft2', -3.55, -18, 0, '#e9e9e6']], keep: [-15, 26, -23, 18], perks: ['7 m ceilings and a mezzanine', 'Indoor garage', 'Car yard for 9, 2 cars'] },
};
// near = how many trees stand around the plot itself
export const ENVS = {
  coast: { name: 'Sunny Coast', price: 0, blurb: 'Green hills and a warm afternoon', env: { time: 16.6, weather: 'clear', fog: 0.9 } },
  forest: { name: 'Pine Forest', price: 50, blurb: 'Tall pines right up to the garden, and a little mist', env: { time: 16.1, weather: 'clear', fog: 1.5, tint: { grass: '#a9bb92', blade: '#b7c9a0' }, veg: { pine: 2100, broad: 260, rocks: 260 } }, near: { pine: 92, broad: 10 } },
  autumn: { name: 'Autumn Woods', price: 50, blurb: 'Red, orange and gold trees in low evening sun', env: { time: 17.4, weather: 'clear', fog: 1.5, tint: { grass: '#e8cf8e', blade: '#f0c878' }, veg: { broad: 1500, pine: 160, leaf: [[14, 74, 40], [30, 82, 46], [46, 84, 48]] } }, near: { broad: 70 } },
  blossom: { name: 'Cherry Blossom', price: 50, blurb: 'Spring, with pink blossom everywhere', env: { time: 16.3, weather: 'clear', fog: 1, tint: { grass: '#d6f0b4', blade: '#d8f0b0' }, veg: { broad: 1300, pine: 60, leaf: [[342, 78, 80], [334, 66, 74], [350, 60, 87]] } }, near: { broad: 64 } },
  tropic: { name: 'Tropical Island', price: 50, blurb: 'Coconut palms, white sun and turquoise water', env: { time: 15.8, weather: 'clear', fog: 0.25, turbidity: 1.6, sea: '#0f7f8c', tint: { grass: '#dcf0a0', blade: '#cfe88c' }, veg: { palm: 900, broad: 220, pine: 0 } }, near: { palm: 58 } },
  winter: { name: 'Winter Shore', price: 50, blurb: 'Deep snow, frosted pines and falling snowflakes', env: { time: 15.4, weather: 'snow', fog: 1.3, snow: 4, tint: { rock: '#9aa3ad', all: '#b4bfce' }, veg: { pine: 1700, broad: 0, frost: true } }, near: { pine: 60 } },
  night: { name: 'Starlight Bay', price: 50, blurb: 'Always night: stars, warm windows and fireflies', env: { time: 22.4, weather: 'fireflies', fog: 0.7, veg: { broad: 800, pine: 500 } }, near: { broad: 26, pine: 18 } },
};
export const homeKey = id => 'house_' + id, envKey = id => 'henv_' + id;
// which house and surroundings a saved house uses; paid ones only count if the owner has bought them
export function pickHome(saved, owned) {
  let s = saved; try { if (typeof s === 'string') s = JSON.parse(s); } catch { s = null; }
  const own = (o, k) => o && (!o.price || owned?.[k]);
  return { design: Object.hasOwn(HOMES, s?.design) && own(HOMES[s.design], homeKey(s.design)) ? s.design : 'villa', env: Object.hasOwn(ENVS, s?.env) && own(ENVS[s.env], envKey(s.env)) ? s.env : 'coast' };
}
export function buildHome({ design = 'villa', env = 'coast' } = {}) {
  const D = HOMES[design], E = ENVS[env], b = new Builder(11), at = (x, z) => [HOUSE.x + x, HOUSE.z + z];
  b.at(HOUSE.x, HOUSE.y, HOUSE.z, 0, () => { D.build(b); if (design !== 'villa') b.part('spawn', 'SpawnLocation', [D.spawn[0], 0.12, D.spawn[1]], [3, 0.12, 3], '#8b8a88', 'smooth', { transparency: 0.9 }); });
  b.box('HeliPad', [32, 5.1, 452], [11, 0.3, 11], '#474c50', 'plaster', { pad: true }); for (const [id, x, z, yaw, c] of D.cars) b.drivable(id, HOUSE.x + x, HOUSE.y + 0.2, HOUSE.z + z, yaw, c); b.pier(-8, 494, 46, 0, 1.4);
  // trees on the plot: clear of the house, the drive, the helicopter, the view to the sea and the way to the pier
  const R = rng(21), spots = {}, all = [], [x0, x1, z0, z1] = D.keep;
  for (const [kind, n] of Object.entries(E.near || {})) { const l = spots[kind] = []; for (let t = 0; l.length < n && t < n * 60; t++) { const a = R() * Math.PI * 2, r = 20 + R() * 34, x = Math.cos(a) * r, z = 4 + Math.sin(a) * r; if ((x > x0 - 2.5 && x < x1 + 2.5 && z > z0 - 2.5 && z < z1 + 2.5) || Math.hypot(x - 32, z - 16) < 15 || (z > 10 && Math.abs(x + 3) < 15) || (x > 15 && x < 26 && z < 0) || z > 44) continue; if (all.some(q => Math.hypot(q[0] - x, q[1] - z) < 2.6)) continue; all.push([x, z]); l.push(at(x, z).map(v => Math.round(v * 10) / 10)); } }
  return {
    base: 'island', env: { seed: 7, flats: [{ x: 0, z: 440, r: 40, h: 5, fall: 48 }], ...E.env, veg: { ...(E.env.veg || {}), ...(all.length ? { spots } : {}) } }, parts: b.parts, cars: b.cars,
    crafts: [{ kind: 'heli', id: 'home_heli', pos: [32, 5.4, 452], yaw: 90, color: '#1d3a5f' }, { kind: 'yacht', id: 'home_yacht', pos: [-8, 0, 562], yaw: 0, color: '#12253f', name: 'HOME AGAIN' }], script: '',
  };
}
