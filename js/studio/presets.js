// Ready-made objects for Studio's "More" menu. Each builds its parts around (0, 0, 0) with the bottom at
// y = 0; objects made of several parts are inserted into their own folder.
import { Builder } from '../worlds/builder.js';

const P = (id, icon, label, build) => ({ id, icon, label, build });
export const PRESETS = [
  P('tree', '🌳', 'Tree', b => b.tree(0, 0, 0)),
  P('pine', '🌲', 'Pine tree', b => { b.cyl('Trunk', [0, 1.5, 0], [0.5, 3, 0.5], '#4a3424', 'wood'); [0, 1, 2].forEach(i => b.part('cone', 'PineLeaves', [0, 3.4 + i * 1.6, 0], [4.6 - i * 1.2, 3, 4.6 - i * 1.2], '#2f5a2e', 'grass')); }),
  P('bush', '🌿', 'Bush', b => b.sphere('Bush', [0, 0.9, 0], [3, 1.9, 3], '#3f6b2e', 'grass')),
  P('rock', '🪨', 'Rock', b => b.sphere('Rock', [0, 0.8, 0], [3, 1.8, 2.4], '#7d7a76', 'rock', { rot: [0, 30, 8] })),
  P('flowers', '🌼', 'Flower bed', b => { b.box('Soil', [0, 0.15, 0], [3, 0.3, 1.4], '#5b3b26', 'sand'); for (let i = 0; i < 7; i++) b.sphere('Flower', [-1.2 + i * 0.4, 0.55, (i % 2 - 0.5) * 0.5], [0.35, 0.35, 0.35], ['#ff595e', '#ffca3a', '#ff8fd8', '#ffffff'][i % 4], 'smooth', { collide: false }); }),
  P('house', '🏠', 'House', b => b.house()),
  P('shed', '🛖', 'Shed', b => { b.box('ShedFloor', [0, 0.15, 0], [4, 0.3, 4], '#6b4a32', 'planks'); b.box('ShedWall', [0, 1.4, -2], [4, 2.6, 0.2], '#8a7a5a', 'planks'); b.box('ShedWall', [-2, 1.4, 0], [0.2, 2.6, 4], '#8a7a5a', 'planks'); b.box('ShedWall', [2, 1.4, 0], [0.2, 2.6, 4], '#8a7a5a', 'planks'); b.box('ShedRoof', [0, 2.9, 0], [4.6, 0.25, 4.6], '#4a4a4a', 'metal', { rot: [8, 0, 0] }); }),
  P('lamp', '💡', 'Lamp post', b => b.lamp(0, 0)),
  P('fence', '🚧', 'Fence', b => { for (let i = 0; i < 4; i++) b.box('FencePost', [-3 + i * 2, 0.6, 0], [0.2, 1.2, 0.2], '#f4f1ea', 'wood'); b.box('FenceRail', [0, 0.85, 0], [6.2, 0.12, 0.08], '#f4f1ea', 'wood'); b.box('FenceRail', [0, 0.45, 0], [6.2, 0.12, 0.08], '#f4f1ea', 'wood'); }),
  P('wall', '🧱', 'Brick wall', b => b.box('Wall', [0, 1.5, 0], [8, 3, 0.4], '#8a5a48', 'brick')),
  P('bench', '🪑', 'Bench', b => { b.box('BenchSeat', [0, 0.5, 0], [2, 0.12, 0.6], '#8b5a2b', 'wood'); b.box('BenchBack', [0, 0.85, -0.27], [2, 0.5, 0.08], '#8b5a2b', 'wood'); for (const x of [-0.85, 0.85]) b.box('BenchLeg', [x, 0.25, 0], [0.1, 0.5, 0.5], '#2b2d30', 'metal'); }),
  P('table', '🍽️', 'Table & chairs', b => { b.box('Table', [0, 0.8, 0], [1.6, 0.1, 1], '#8b6a4a', 'wood'); for (const [x, z] of [[-0.7, -0.4], [0.7, -0.4], [-0.7, 0.4], [0.7, 0.4]]) b.cyl('TableLeg', [x, 0.4, z], [0.08, 0.8, 0.08], '#5b3b26', 'wood'); for (const z of [-1, 1]) { b.box('Chair', [0, 0.45, z], [0.5, 0.08, 0.5], '#5b3b26', 'wood'); b.box('ChairBack', [0, 0.75, z * 1.22], [0.5, 0.55, 0.06], '#5b3b26', 'wood'); } }),
  P('crate', '📦', 'Crate', b => b.box('Crate', [0, 0.6, 0], [1.2, 1.2, 1.2], '#9a7246', 'wood')),
  P('barrel', '🛢️', 'Barrel', b => b.cyl('Barrel', [0, 0.6, 0], [0.9, 1.2, 0.9], '#a13a2b', 'metal')),
  P('stairs', '🪜', 'Stairs', b => { for (let i = 0; i < 8; i++) b.box('Step', [0, 0.25 + i * 0.5, i * 0.7], [3, 0.5, 0.7], '#9a958c', 'concrete'); }),
  P('ramp', '📐', 'Car ramp', b => b.ramp(0, 0, 0, 0)),
  P('platform', '⬜', 'Floating platform', b => b.box('Platform', [0, 0.5, 0], [6, 1, 6], '#e8e8ec', 'smooth')),
  P('coin', '🪙', 'Coin', b => b.cyl('Coin', [0, 1.5, 0], [1.4, 0.25, 1.4], '#ffd34d', 'gold', { rot: [90, 0, 0], collide: false })),
  P('checkpoint', '🚩', 'Checkpoint', b => b.box('Checkpoint', [0, 0.1, 0], [4, 0.2, 4], '#39ff88', 'neon', { collide: false })),
  P('lava', '🔥', 'Lava block', b => b.box('Lava', [0, 0.5, 0], [6, 1, 6], '#ff5a12', 'lava', { kill: true })),
  P('water', '💧', 'Water pool', b => { b.box('Pool', [0, 0.5, 0], [8, 1, 6], '#2b6f8f', 'water', { collide: false, transparency: 0.2 }); b.box('PoolEdge', [0, 0.5, 3.2], [8.8, 1, 0.4], '#d9d3c4', 'concrete'); b.box('PoolEdge', [0, 0.5, -3.2], [8.8, 1, 0.4], '#d9d3c4', 'concrete'); b.box('PoolEdge', [4.2, 0.5, 0], [0.4, 1, 6], '#d9d3c4', 'concrete'); b.box('PoolEdge', [-4.2, 0.5, 0], [0.4, 1, 6], '#d9d3c4', 'concrete'); }),
  P('door', '🚪', 'Door', b => b.box('Door', [0, 1.05, 0], [1.2, 2.1, 0.15], '#5b3b26', 'wood')),
  P('campfire', '🔥', 'Campfire', b => { for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; b.sphere('FireStone', [Math.cos(a) * 0.9, 0.2, Math.sin(a) * 0.9], [0.5, 0.4, 0.5], '#6a6a6a', 'rock'); } b.cyl('Log', [0, 0.25, 0], [0.25, 1.4, 0.25], '#4a3424', 'wood', { rot: [0, 0, 90] }); b.box('Fire', [0, 0.6, 0], [0.6, 0.7, 0.6], '#ff7a1a', 'neon', { collide: false, kill: true, light: { color: '#ff8a3a', intensity: 25, range: 10 } }); }),
  P('gas', '⛽', 'Gas station', b => b.gasStation(0, 0, 0, 0)),
  P('npc', '🧍', 'Sign post', b => { b.cyl('SignPost', [0, 1.2, 0], [0.15, 2.4, 0.15], '#5b3b26', 'wood'); b.box('Sign', [0, 2.2, 0], [2.4, 1, 0.12], '#e8dcc0', 'wood'); }),
];

// parts for a preset, moved to (x, y, z)
export function buildPreset(id, x, y, z) {
  const pre = PRESETS.find(p => p.id === id); if (!pre) return null;
  const b = new Builder(Math.floor(Math.random() * 1e6));
  pre.build(b);
  for (const p of b.parts) { p.pos = [p.pos[0] + x, p.pos[1] + y, p.pos[2] + z]; }
  return { label: pre.label, parts: b.parts };
}
