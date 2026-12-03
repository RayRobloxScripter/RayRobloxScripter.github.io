// Where everything is in the airport world (shared by the land, the buildings and the planes).
export const Y = 6, RAMP = 4.2;                                            // ground height, and how much higher the gate floor is
export const RUNWAYS = [{ x: -2600, z: 260, yaw: Math.PI / 2, len: 2200, w: 45, y: Y, name: 'Sync International' }, { x: 2600, z: -150, yaw: Math.PI / 2, len: 2200, w: 45, y: Y, name: 'Sunset Island' }];
export const HALL = { x0: -3020, x1: -2900, z0: -105, z1: -15, h: 13 }, PIER = { x0: -2900, x1: -2280, z0: -75, z1: -45, h: 5.2 };
// 30 gates: A1-A15 on the runway side, B1-B15 on the other. x, z = middle of the parked plane, yaw = where its nose points, tx = its jet bridge's door
export const GATES = [];
for (let i = 0; i < 15; i++) { const x = PIER.x0 + 32 + i * 40; GATES.push({ n: 'A' + (i + 1), side: 1, x, z: PIER.z1 + 25, yaw: Math.PI, tx: x - 10 }, { n: 'B' + (i + 1), side: -1, x, z: PIER.z0 - 25, yaw: 0, tx: x + 10 }); }
export const STANDS = [...GATES, ...[0, 1, 2, 3].map(i => ({ n: 'S' + (i + 1), x: 2480 + i * 46, z: 52, yaw: 0, remote: true }))];
export const gate = n => GATES.find(g => g.n === n);
export const FLY = [['sync1', 'A1'], ['sync2', 'B1'], ['sync3', 'A3'], ['sync4', 'B3'], ['sync5', 'A6'], ['sync6', 'A9'], ['sync7', 'A13'], ['sync8', 'B6'], ['sync9', 'B10'], ['sync10', 'B14']];   // every plane can be boarded and flown
// hard ground: [x0, z0, x1, z1, kind]
export const PAVED = [
  [-3700, 237.5, -1500, 282.5, 'runway'], [-3700, 118, -1500, 142, 'taxi'], [-3060, -175, -2190, 100, 'apron'], [-2230, 60, -2190, 118, 'taxi'],
  [1500, -172.5, 3700, -127.5, 'runway'], [1500, -42, 3700, -18, 'taxi'], [2430, 0, 2680, 88, 'apron'],
];
for (const x of [-3688, -3300, -2850, -2400, -1950, -1524]) PAVED.push([x, 142, x + 24, 237.5, 'taxi']);
for (const x of [-2990, -2740, -2500, -2260]) PAVED.push([x, 100, x + 24, 118, 'taxi']);
for (const x of [1512, 2100, 2560, 3100, 3664]) PAVED.push([x, -127.5, x + 24, -42, 'taxi']); for (const x of [2450, 2636]) PAVED.push([x, -18, x + 24, 0, 'taxi']);
export const ISLANDS = [{ x: -2600, z: 30, a: 1230, b: 330 }, { x: 2600, z: -40, a: 1230, b: 250 }];
// anything people built here (no trees, no grass)
export const BUILT = [...PAVED.map(p => [p[0] - 6, p[1] - 6, p[2] + 6, p[3] + 6]), [-3260, -190, -3010, 60], [-3060, -330, -2800, -170], [2380, 80, 2740, 170]];
export const built = (x, z) => BUILT.some(b => x > b[0] && x < b[2] && z > b[1] && z < b[3]);
