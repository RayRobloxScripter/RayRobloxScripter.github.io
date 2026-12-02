// Everyone's house: a two-storey villa above the sea with a plunge pool, a pier with a yacht, a helipad and a car.
// Walls and floors have a `paint` key, so the owner can change their finish (see engine/house.js).
import { Builder } from './builder.js';

export const HOUSE = { x: 0, y: 5, z: 436, f0: 1.0, f1: 4.5 };
const { f0, f1 } = HOUSE, WHITE = '#ffffff', FRAME = '#22262a';

// a wall with openings, plastered separately on each side. axis 'x': runs along x at z = at. open: [from, to, y0, y1, kind]
// kind: win (glass), fix (floor-to-ceiling glass), door (just a hole with a frame)
function wall(b, axis, at, from, to, y, h, open, left, right, t = 0.24) {
  const put = (name, a0, a1, y0, y1, key, off, th, mat = 'plaster', col = WHITE, ex = {}) => {
    const c = (a0 + a1) / 2, L = a1 - a0, H = y1 - y0; if (L < 0.01 || H < 0.01) return;
    b.box(name, axis === 'x' ? [c, y + (y0 + y1) / 2, at + off] : [at + off, y + (y0 + y1) / 2, c], axis === 'x' ? [L, H, th] : [th, H, L], col, mat, { ...(key ? { paint: key } : {}), ...ex });
  };
  const both = (a0, a1, y0, y1) => { const q = t / 2; for (const [k, s] of [[left, -1], [right, 1]]) put('HouseWall', a0, a1, y0, y1, k, s * q / 2, q, k === 'ext' ? 'plaster' : 'plaster'); };
  let p = from;
  for (const [a, z, y0, y1, kind] of [...open].sort((m, n) => m[0] - n[0])) {
    both(p, a, 0, h); both(a, z, 0, y0); both(a, z, y1, h);
    const fr = 0.07; for (const q of [a, z]) put('Frame', q - fr / 2, q + fr / 2, y0, y1, null, 0, t + 0.04, 'smooth', FRAME, { collide: false }); put('Frame', a, z, y1 - fr, y1, null, 0, t + 0.04, 'smooth', FRAME, { collide: false }); if (y0 > 0.05) put('Sill', a - 0.08, z + 0.08, y0 - 0.03, y0 + 0.02, null, 0, t + 0.12, 'marble', WHITE, { collide: false, reflectance: 0 });
    if (kind !== 'door') { put('HouseGlass', a, z, y0, y1, null, 0, 0.03, 'smooth', '#9fc3d6', { transparency: 0.84, reflectance: 0.3, shadow: false }); const n = Math.max(1, Math.round((z - a) / 1.9)); for (let i = 1; i < n; i++) put('Frame', a + (z - a) * i / n - 0.025, a + (z - a) * i / n + 0.025, y0, y1, null, 0, 0.07, 'smooth', FRAME, { collide: false }); }
    p = z;
  }
  both(p, to, 0, h);
}
const floor = (b, x0, x1, z0, z1, top, th, mat, key, col = WHITE) => b.box('HouseFloor', [(x0 + x1) / 2, top - th / 2, (z0 + z1) / 2], [x1 - x0, th, z1 - z0], col, mat, key ? { paint: key } : {});
// a flush light with the glow a little below it, so the ceiling is lit too
const spot = (b, x, y, z, i = 34) => { b.cyl('Downlight', [x, y, z], [0.5, 0.04, 0.5], '#fff0d8', 'neon', { collide: false }); b.sphere('RoomLight', [x, y - 0.95, z], [0.05, 0.05, 0.05], '#fff0d8', 'smooth', { collide: false, shadow: false, transparency: 0.97, light: { color: '#ffe9cd', intensity: i, range: 13 } }); };

export function buildVilla() {
  const b = new Builder(11);
  b.at(HOUSE.x, HOUSE.y, HOUSE.z, 0, () => {
    // the raised base and the terrace around the pool
    b.box('Base', [0, f0 / 2 - 0.02, 0], [20.6, f0 - 0.04, 13.6], '#d9d4ca', 'plaster');
    const P = { x0: -5, x1: 4, z0: 11, z1: 16 }, T = [-11, 11, 6.8, 19]; const deck = (x0, x1, z0, z1) => { b.box('Terrace', [(x0 + x1) / 2, f0 - 0.06, (z0 + z1) / 2], [x1 - x0, 0.12, z1 - z0], WHITE, 'deck'); b.box('TerraceBase', [(x0 + x1) / 2, (f0 - 0.12) / 2, (z0 + z1) / 2], [x1 - x0 - 0.05, f0 - 0.12, z1 - z0 - 0.05], '#d9d4ca', 'plaster'); };
    deck(T[0], T[1], T[2], P.z0); deck(T[0], T[1], P.z1, T[3]); deck(T[0], P.x0, P.z0, P.z1); deck(P.x1, T[1], P.z0, P.z1);
    b.box('PoolFloor', [-0.5, 0.06, 13.5], [9, 0.12, 5], '#9fd4df', 'marble', { reflectance: 0 }); for (const [x, z, w, d] of [[-5, 13.5, 0.08, 5], [4, 13.5, 0.08, 5], [-0.5, 11, 9, 0.08], [-0.5, 16, 9, 0.08]]) b.box('PoolEdge', [x, f0 / 2 + 0.02, z], [w, f0, d], '#f2f0ec', 'marble', { reflectance: 0 });
    b.box('PoolWater', [-0.5, 0.48, 13.5], [8.9, 0.8, 4.9], '#2fa6c4', 'water', { collide: false }); for (const x of [-3.5, 2.5]) b.sphere('PoolLight', [x, 0.4, 15.9], [0.2, 0.2, 0.1], '#9fe8ff', 'neon', { collide: false, light: { color: '#58d0ff', intensity: 14, range: 9 } });
    for (const [x, w, z] of [[-9.5, 3, 19.02], [0, 8, 19.02], [9.5, 3, 19.02]]) b.box('GlassRail', [x, f0 + 0.5, z - 0.1], [w, 1.0, 0.04], '#cfe6ee', 'smooth', { transparency: 0.8, shadow: false });
    for (const s of [1, -1]) { b.at(s * 6, 0, 20.5, 180, c => c.wedge('Steps', [0, f0 / 2, 0], [3.6, f0, 3], '#cfcac2', 'plaster')); b.box('GlassRail', [s * 10.95, f0 + 0.5, 12.9], [0.04, 1.0, 12], '#cfe6ee', 'smooth', { transparency: 0.8, shadow: false }); }
    // floors and ceilings
    floor(b, -10, 2, -6.5, 6.5, f0 + 0.02, 0.06, 'parquet', 'f_living'); floor(b, 2, 10, -1, 6.5, f0 + 0.02, 0.06, 'marble', 'f_kitchen', '#f4f1ec'); floor(b, 2, 10, -6.5, -1, f0 + 0.02, 0.06, 'parquet', 'f_hall');
    const S = [3.2, 8.7, -6.38, -5.0]; const up = (x0, x1, z0, z1, mat, key) => { floor(b, x0, x1, z0, z1, f1, 0.1, mat, key); b.box('HouseCeiling', [(x0 + x1) / 2, f1 - 0.24, (z0 + z1) / 2], [x1 - x0, 0.28, z1 - z0], WHITE, 'plaster', { paint: 'c_down' }); };
    up(-10, 2, -3, 6.5, 'parquet', 'f_master'); up(-10, 2, -6.5, -3, 'laminate', 'f_office'); up(2, 10, -1, 6.5, 'carpet', 'f_guest'); up(2, 10, S[3], -1, 'parquet', 'f_hall2'); up(2, S[0], -6.5, S[3], 'parquet', 'f_hall2'); up(S[1], 10, -6.5, S[3], 'parquet', 'f_hall2');
    b.box('HouseCeiling', [0, 7.56, 0], [20, 0.12, 13], WHITE, 'plaster', { paint: 'c_up' }); b.box('Roof', [0, 7.82, 0.2], [22, 0.4, 15], '#f4f3f0', 'concrete'); b.box('RoofEdge', [0, 7.8, 7.75], [22.1, 0.46, 0.1], '#c99a74', 'teak'); b.box('RoofEdge', [0, 7.8, -7.35], [22.1, 0.46, 0.1], '#c99a74', 'teak'); b.box('SolarPanels', [-4, 8.12, 0], [8, 0.08, 5], '#12233f', 'smooth', { rot: [6, 0, 0], reflectance: 0.2 });
    // outside walls
    const H0 = f1 - 0.38 - f0, H1 = 7.5 - f1, W = (...a) => wall(b, ...a);
    W('x', 6.5, -10, 10, f0, H0, [[-9.3, -4.1, 0, 2.75, 'fix'], [-4.1, -1.4, 0, 2.75, 'door'], [3.2, 5.2, 0.95, 2.6, 'win'], [6.2, 7.6, 0, 2.5, 'door']], 'w_front', 'ext');
    W('x', -6.5, -10, 2, f0, H0, [[-8.2, -4.2, 1, 2.6, 'win']], 'ext', 'w_living'); W('x', -6.5, 2, 10, f0, H0, [], 'ext', 'w_hall');
    W('z', -10, -6.5, 6.5, f0, H0, [[-4.2, -1.2, 0.9, 2.6, 'win'], [1.5, 5.2, 0.9, 2.6, 'win']], 'ext', 'w_living'); W('z', 10, -6.5, -1, f0, H0, [[-4.4, -3.1, 0, 2.4, 'door']], 'w_hall', 'ext'); W('z', 10, -1, 6.5, f0, H0, [[1, 4.6, 1.15, 2.5, 'win']], 'w_kitchen', 'ext');
    W('x', 6.5, -10, 2, f1, H1, [[-9.2, -4, 0, 2.65, 'fix'], [-4, -2, 0, 2.65, 'door']], 'w_master', 'ext'); W('x', 6.5, 2, 10, f1, H1, [[3.4, 8.6, 0.7, 2.5, 'win']], 'w_guest', 'ext'); W('x', -6.5, -10, 2, f1, H1, [[-8, -4.5, 0.9, 2.4, 'win']], 'ext', 'w_office'); W('x', -6.5, 2, 10, f1, H1, [[3.6, 8.4, 0.8, 2.4, 'win']], 'ext', 'w_hall');
    W('z', -10, -3, 6.5, f1, H1, [[0, 4, 0.9, 2.5, 'win']], 'ext', 'w_master'); W('z', -10, -6.5, -3, f1, H1, [], 'ext', 'w_office'); W('z', 10, -6.5, -1, f1, H1, [[-5, -2.4, 0.9, 2.4, 'win']], 'w_hall', 'ext'); W('z', 10, -1, 6.5, f1, H1, [[1.5, 4.5, 0.9, 2.4, 'win']], 'w_guest', 'ext');
    // inside walls
    W('z', 2, -6.5, -1, f0, H0, [[-3.7, -2.2, 0, 2.5, 'door']], 'w_living', 'w_hall', 0.2); W('z', 2, -1, 6.5, f0, H0, [[0.4, 4.6, 0, 2.6, 'door']], 'w_living', 'w_kitchen', 0.2); W('x', -1, 2, 10, f0, H0, [[7.4, 8.9, 0, 2.4, 'door']], 'w_hall', 'w_kitchen', 0.2);
    W('z', 2, -6.5, -3, f1, H1, [[-4.7, -3.6, 0, 2.25, 'door']], 'w_office', 'w_hall', 0.2); W('z', 2, -3, 6.5, f1, H1, [[-2.5, -1.4, 0, 2.25, 'door']], 'w_master', 'w_guest', 0.2); W('x', -3, -10, 2, f1, H1, [], 'w_office', 'w_master', 0.2); W('x', -1, 2, 10, f1, H1, [[4.2, 5.4, 0, 2.25, 'door']], 'w_hall', 'w_guest', 0.2);
    // stairs: a hidden ramp you walk on, with wooden treads and a glass rail
    const run = 5.2, rise = f1 - f0, n = 18; b.at(3.4 + run / 2, 0, -5.7, 90, c => c.wedge('StairRamp', [0, f0 + rise / 2, 0], [1.25, rise, run], '#e9e5dc', 'plaster', { paint: 'w_hall' })); for (let i = 0; i < n; i++) b.box('Tread', [3.4 + (i + 0.5) * run / n, f0 + (i + 1) * rise / n - 0.045, -5.7], [run / n + 0.04, 0.05, 1.25], '#e3b98f', 'teak', { collide: false });
    b.box('StairRail', [6, f1 + 0.5, S[3] + 0.03], [5.4, 1.0, 0.04], '#cfe6ee', 'smooth', { transparency: 0.8, shadow: false }); b.box('StairRail', [S[0] - 0.02, f1 + 0.5, -5.7], [0.04, 1.0, 1.35], '#cfe6ee', 'smooth', { transparency: 0.8, shadow: false }); b.box('Handrail', [6, f1 + 1.02, S[3] + 0.03], [5.5, 0.05, 0.07], '#c99a74', 'teak');
    // balcony, entrance
    b.box('Balcony', [-4, f1 - 0.17, 7.75], [12, 0.3, 2.3], '#f4f3f0', 'concrete'); b.box('BalconyDeck', [-4, f1 - 0.01, 7.75], [11.9, 0.03, 2.2], WHITE, 'deck'); b.box('GlassRail', [-4, f1 + 0.5, 8.82], [12, 1.0, 0.04], '#cfe6ee', 'smooth', { transparency: 0.8, shadow: false }); for (const x of [-9.95, 1.95]) b.box('GlassRail', [x, f1 + 0.5, 7.75], [0.04, 1.0, 2.2], '#cfe6ee', 'smooth', { transparency: 0.8, shadow: false }); for (const x of [-9.7, 1.7]) b.box('Pillar', [x, (f0 + f1 - 0.3) / 2, 8.6], [0.22, f1 - 0.3 - f0, 0.22], FRAME, 'metal');
    b.box('Porch', [11.2, f0 - 0.1, -3.75], [2.2, 0.2, 2.6], '#e9e5dc', 'concrete'); b.at(14.1, 0, -3.75, -90, c => c.wedge('Steps', [0, f0 / 2, 0], [2.6, f0, 3.6], '#cfcac2', 'plaster')); b.box('PorchRoof', [11.3, f0 + 2.75, -3.75], [2.6, 0.14, 3], '#c99a74', 'teak', { light: { color: '#ffd9a0', intensity: 12, range: 8 } }); b.box('HouseDoor', [10.7, f0 + 1.2, -4.45], [1.25, 2.36, 0.06], '#9a6a4a', 'teak', { collide: false });
    // lights in every room
    for (const [x, z] of [[-7, -3], [-3, 2], [-7, 3.5], [6, 2.5], [6, -3]]) spot(b, x, f1 - 0.4, z); for (const [x, z] of [[-6, 2], [-4, -4.8], [6, 3], [5, -3]]) spot(b, x, 7.48, z, 26);
    // garden
    b.box('Driveway', [17.5, 0.04, 0], [6, 0.08, 26], '#8b8a88', 'asphalt'); for (const [x, z, w, d] of [[0, -12, 24, 0.9], [-13.2, -2, 0.9, 20], [21.5, 0, 0.9, 24]]) b.box('Hedge', [x, 0.65, z], [w, 1.3, d], '#6c8f45', 'grass'); for (const z of [23, 27, 31]) b.lamp(-1.2, z, { h: 3 });
    for (let i = 0; i < 9; i++) b.box('PathStone', [((i % 2) - 0.5) * 0.5, 0.05, 23 + i * 1.6], [1.5, 0.1, 1.1], '#ffffff', 'concrete', { rot: [0, i * 13, 0] });
    b.part('spawn', 'SpawnLocation', [17.5, 0.12, 6], [3, 0.12, 3], '#8b8a88', 'smooth', { transparency: 0.9 });
  });
  b.box('HeliPad', [32, 5.1, 452], [11, 0.3, 11], '#474c50', 'concrete', { pad: true }); b.drivable('home_car', 17.5, 5.15, 430, 0, '#14181d');
  b.pier(-8, 494, 46, 0, 1.4);
  return {
    base: 'island', env: { time: 16.6, weather: 'clear', seed: 7, fog: 0.9, flats: [{ x: 0, z: 440, r: 40, h: 5, fall: 48 }] }, parts: b.parts, cars: b.cars,
    crafts: [{ kind: 'heli', id: 'home_heli', pos: [32, 5.4, 452], yaw: 90, color: '#1d3a5f' }, { kind: 'yacht', id: 'home_yacht', pos: [-8, 0, 562], yaw: 0, color: '#12253f', name: 'HOME AGAIN' }], script: '',
  };
}
// how a brand-new house is furnished (all free things). y is the floor it stands on (house space)
const d = (i, x, z, r = 0, y = f0, c) => ({ i, p: [x, y, z], r, ...(c ? { c } : {}) });
export const STARTER = [
  d('rug', -6, 0.4, 0, f0, '#b9a283'), d('sofa_02', -6, 2.2, 180), d('ArmChair_01', -8.4, 0.2, 70), d('Ottoman_01', -3.9, -0.6, -60), d('modern_coffee_table_01', -6, 0.5, 90), d('television_02', -6, -2.1, 0, f0 + 0.95), d('ClassicConsole_01', -6, -2.1, 0), d('wooden_bookshelf_worn', -9.5, -5.2, 90), d('calathea_orbifolia_01', -9.2, 5.6), d('floorlamp', -8.9, 2.3), d('ceramic_vase_01', -5.9, 0.3, 0, f0 + 0.39),
  d('modern_wooden_cabinet', -3.2, -6, 0), d('marble_bust_01', -3.9, -6, 0, f0 + 0.68), d('mantel_clock_01', -2.6, -6, 0, f0 + 0.69), d('rug', -0.6, -3, 90, f0, '#39465c'), d('Sofa_01', 1.3, -0.6, -90), d('calathea_orbifolia_01', 1.2, 5.7), d('fancy_picture_frame_02', 1.87, -5.2, -90, f0 + 1.7), d('WoodenChair_01', -8.8, 4.2, 120),
  d('anthurium_botany_01', 9.1, -5.6), d('ClassicConsole_01', 6, -1.45, 180), d('ornate_mirror_01', 6, -1.13, 180, f0 + 1.7), d('ceramic_vase_03', 5.5, -1.45, 0, f0 + 0.95),
  d('painting', -9.86, -0.1, 90, f0 + 1.7, '#2f6f8f'), d('curtains', -7.6, 6.35, 180, f0 + 1.4),
  d('counter', 9.5, 0.2, -90, f0, '#3d4a44'), d('sink', 9.5, 1.4, -90, f0, '#3d4a44'), d('electric_stove', 9.5, 2.4, -90), d('counter', 9.5, 3.4, -90, f0, '#3d4a44'), d('fridge', 9.5, 4.6, -90), d('vintage_microwave', 9.55, 3.4, -90, f0 + 0.91), d('vintage_electric_kettle', 9.5, 0.3, -70, f0 + 0.91),
  d('dining_table', 5, 3.2, 90), ...[2.4, 3.2, 4].flatMap(z => [d('dining_chair_02', 4.05, z, 90), d('dining_chair_02', 5.95, z, -90)]), d('modern_ceiling_lamp_01', 5, 3.2, 0, f1 - 0.38), d('ceramic_vase_03', 5, 3.2, 0, f0 + 0.88),
  d('bed2', -6, -1.6, 0, f1, '#39465c'), d('ClassicNightstand_01', -7.5, -2.5, 0, f1), d('ClassicNightstand_01', -4.5, -2.5, 0, f1), d('rug', -6, 1.6, 0, f1, '#e6e0d4'), d('wardrobe', -1.2, -2.55, 0, f1, '#f1efea'), d('desk_lamp_arm_01', -7.5, -2.45, 20, f1 + 0.7), d('anthurium_botany_01', -9, 5.4, 0, f1),
  d('metal_office_desk', -6, -5.5, 180, f1), d('dining_chair_02', -6, -4.5, 180, f1), d('wooden_display_shelves_01', -9.6, -4.6, 0, f1), d('bed2', 7.9, 5.1, 180, f1, '#3f5a48'), d('painted_wooden_nightstand', 6.5, 6, 180, f1), d('ornate_mirror_01', 2.14, 3, 90, f1 + 1.6),
  d('lounger', -8, 14, 90, f0), d('lounger', -8, 12.4, 90, f0), d('outdoor_table_chair_set_01', 8, 9.4, 0, f0), d('planter_box_01', -10, 18.4, 0, f0), d('planter_box_01', 10, 18.4, 0, f0), d('garden_gnome', 11.6, -6.4, 100, 0),
];
