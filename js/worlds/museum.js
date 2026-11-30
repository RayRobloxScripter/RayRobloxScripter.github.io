// The Glass Museum — polished marble floors with real reflections, glass cases, gold and chrome sculptures.
import { Builder } from './builder.js';

export default {
  id: 'museum', name: 'The Glass Museum', tags: ['Showcase', 'Reflections'], players: 20,
  desc: 'A modern gallery of mirror-polished marble, glass display cases, gold and chrome sculptures, under a huge glass roof.',
  gradient: 'linear-gradient(135deg,#d9d4ca,#a9b7c2 50%,#c9a24a)',
  build() {
    const b = new Builder(3), W = 70, D = 50, H = 12;
    b.box('MuseumFloor', [0, 0.25, 0], [W, 0.5, D], '#5b5f66', 'marble', { reflectance: 0.6 });
    b.box('Wall', [0, H / 2, -D / 2], [W, H, 1], '#b9b2a6', 'concrete');
    b.box('Wall', [-W / 2, H / 2, 0], [1, H, D], '#b9b2a6', 'concrete');
    b.box('Wall', [W / 2, H / 2, 0], [1, H, D], '#b9b2a6', 'concrete');
    // front: glass facade with a doorway
    b.box('FrontGlass', [-W / 4 - 3, H / 2, D / 2], [W / 2 - 6, H, 0.2], '#c8dbe6', 'glass');
    b.box('FrontGlass', [W / 4 + 3, H / 2, D / 2], [W / 2 - 6, H, 0.2], '#c8dbe6', 'glass');
    b.box('FrontGlass', [0, H - 2, D / 2], [12, 4, 0.2], '#c8dbe6', 'glass');
    for (let x = -W / 2; x <= W / 2; x += 7) b.box('Mullion', [x, H / 2, D / 2], [0.25, H, 0.4], '#2b2d30', 'metal');
    // glass roof on steel beams
    for (let x = -W / 2 + 5; x < W / 2; x += 10) b.box('RoofBeam', [x, H + 0.3, 0], [0.5, 0.6, D], '#2b2d30', 'metal');
    for (let x = -W / 2; x < W / 2; x += 10) {      // roof strips with long skylights between them
      b.box('RoofPanel', [x + 3.25, H + 0.75, 0], [6.5, 0.3, D], '#3a3d42', 'concrete');
      b.box('Skylight', [x + 8.25, H + 0.75, 0], [3.5, 0.08, D], '#dfeaf0', 'glass', { shadow: false });
    }
    // mirror wall
    b.box('MirrorWall', [0, 5, -D / 2 + 0.6], [24, 8, 0.2], '#ffffff', 'mirror', { reflectance: 1 });
    // exhibits
    const exhibits = [
      ['GoldenKnot', 'torus', '#d4a64a', 'gold', [3, 3, 3]], ['ChromeSphere', 'sphere', '#ffffff', 'chrome', [2.6, 2.6, 2.6]],
      ['GlassOrb', 'sphere', '#e8f6ff', 'glass', [2.4, 2.4, 2.4]], ['BronzeCone', 'cone', '#b07a46', 'metal', [2, 3, 2]],
      ['MarbleBust', 'cylinder', '#e9e6e0', 'marble', [1.6, 3, 1.6]], ['NeonCube', 'box', '#7c4dff', 'neon', [1.8, 1.8, 1.8]],
    ];
    exhibits.forEach(([name, shape, color, mat, size], i) => {
      const x = -24 + (i % 3) * 24, z = i < 3 ? -6 : 10;
      b.box('Pedestal', [x, 1.5, z], [3.4, 2, 3.4], '#22252a', 'marble', { reflectance: 0.2 });
      b.part(shape, name, [x, 2.5 + size[1] / 2 + 0.2, z], size, color, mat, { rot: shape === 'torus' ? [70, 0, 0] : [0, 0, 0] });
      b.box('Case', [x, 4.2, z], [3.2, 3.4, 3.2], '#f2fbff', 'glass', { collide: false, shadow: false });
      b.box('Spotlight', [x, H - 0.3, z], [0.6, 0.2, 0.6], '#fff6e4', 'neon', { light: { color: '#fff1dc', intensity: 40, range: 13 }, collide: false });
    });
    b.box('Bench', [0, 0.9, 2], [6, 0.3, 1.4], '#2b211b', 'wood');
    b.box('Reception', [-26, 1.2, 18], [8, 1.8, 2], '#1f2226', 'marble', { reflectance: 0.3 });
    for (const x of [-10, 10]) b.tree(x, 0, D / 2 + 12);
    b.part('spawn', 'SpawnLocation', [0, 0.1, D / 2 + 8], [6, 0.4, 6], '#4f8cff', 'smooth');
    return {
      base: 'baseplate',
      env: { time: 15.5, weather: 'clear', fog: 0.7, ibl: 0.4 },
      parts: b.parts,
      script: `// The Glass Museum: exhibits slowly turn on their pedestals
const spin = ['GoldenKnot', 'BronzeCone', 'NeonCube', 'MarbleBust'].map(n => game.part(n)).filter(Boolean);
let a = 0;
game.every(0.05, () => { a += 1.5; spin.forEach((p, i) => p.set({ rotation: [i === 0 ? 70 : 0, a + i * 40, 0] })); });
game.onTouch('Reception', () => game.notify('Welcome to the Glass Museum. Please don’t touch the exhibits!'));`,
    };
  },
};
