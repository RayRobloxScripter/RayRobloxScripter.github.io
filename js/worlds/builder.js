// Helpers for building premade worlds out of parts (houses, lamps, piers, cars…).
import { newPartId } from '../engine/parts.js';
import { rng } from '../engine/noise.js';

// mix a #rrggbb colour towards white (k = 0..1)
const lighten = (hex, k) => '#' + [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) + (255 - parseInt(hex.slice(i, i + 2), 16)) * k).toString(16).padStart(2, '0')).join('');

export class Builder {
  constructor(seed = 1) { this.parts = []; this.frames = [{ x: 0, y: 0, z: 0, yaw: 0 }]; this.R = rng(seed); }
  get f() { return this.frames[this.frames.length - 1]; }
  // build inside a moved/rotated frame
  at(x, y, z, yaw, fn) {
    const f = this.f, a = f.yaw * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    this.frames.push({ x: f.x + x * c + z * s, y: f.y + y, z: f.z - x * s + z * c, yaw: f.yaw + yaw });
    fn(this); this.frames.pop(); return this;
  }
  part(shape, name, pos, size, color, material = 'plastic', extra = {}) {
    const f = this.f, a = f.yaw * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    const rot = extra.rot || [0, 0, 0];
    const p = {
      id: newPartId(), name, shape, size, color, material, anchored: true, collide: true, transparency: 0, reflectance: 0, shadow: true, light: null,
      ...extra,
      pos: [f.x + pos[0] * c + pos[2] * s, f.y + pos[1], f.z - pos[0] * s + pos[2] * c],
      rot: [rot[0], rot[1] + f.yaw, rot[2]],
    };
    this.parts.push(p); return p;
  }
  box(n, pos, size, color, mat, extra) { return this.part('box', n, pos, size, color, mat, extra); }
  cyl(n, pos, size, color, mat, extra) { return this.part('cylinder', n, pos, size, color, mat, extra); }
  wedge(n, pos, size, color, mat, extra) { return this.part('wedge', n, pos, size, color, mat, extra); }
  sphere(n, pos, size, color, mat, extra) { return this.part('sphere', n, pos, size, color, mat, extra); }
  pick(arr) { return arr[Math.floor(this.R() * arr.length)]; }

  // a cottage: walls, windows, door, gable roof, chimney, porch light
  house(w = 9, d = 7, h = 3.4, { wall = '#e9e2d3', wallMat = 'plaster', roof = '#7b3a2c', trim = '#f4f1ea', glass = '#a9c7d8' } = {}) {
    const t = 0.3;
    this.box('Floor', [0, 0.2, 0], [w, 0.4, d], '#8b6a4a', 'planks');
    this.box('Wall', [0, h / 2 + 0.4, -d / 2 + t / 2], [w, h, t], wall, wallMat);
    this.box('Wall', [0, h / 2 + 0.4, d / 2 - t / 2], [w, h, t], wall, wallMat);
    this.box('Wall', [-w / 2 + t / 2, h / 2 + 0.4, 0], [t, h, d - t * 2], wall, wallMat);
    this.box('Wall', [w / 2 - t / 2, h / 2 + 0.4, 0], [t, h, d - t * 2], wall, wallMat);
    // windows on the long sides
    for (const sx of [-w / 4, w / 4]) for (const sz of [-1, 1]) {
      this.box('Window', [sx, h * 0.55 + 0.4, sz * (d / 2 + 0.01)], [1.5, 1.2, 0.08], glass, 'glass', { collide: false });
      this.box('WindowFrame', [sx, h * 0.55 + 0.4 - 0.66, sz * (d / 2 + 0.06)], [1.8, 0.12, 0.2], trim, 'smooth');
      this.box('WindowFrame', [sx, h * 0.55 + 0.4 + 0.66, sz * (d / 2 + 0.06)], [1.8, 0.12, 0.2], trim, 'smooth');
    }
    this.box('Door', [0, 1.4, -d / 2 - 0.02], [1.2, 2.1, 0.12], '#5b3b26', 'wood', { collide: false });
    this.box('Step', [0, 0.12, -d / 2 - 0.7], [2.2, 0.24, 1.2], '#9a958c', 'concrete');
    // gable roof (two ramps meeting at the ridge)
    const rh = 2.2, over = 0.6;
    const tile = lighten(roof, 0.82);           // roof tiles are already coloured by the photo: only tint them
    this.wedge('Roof', [0, h + 0.4 + rh / 2, -d / 4 - over / 4], [w + over * 2, rh, d / 2 + over / 2], tile, 'tiles');
    this.at(0, 0, 0, 180, b => b.wedge('Roof', [0, h + 0.4 + rh / 2, -d / 4 - over / 4], [w + over * 2, rh, d / 2 + over / 2], tile, 'tiles'));
    this.box('Chimney', [w / 3, h + rh + 0.6, d / 6], [0.8, 2.2, 0.8], '#8a5a48', 'brick');
    this.box('PorchLight', [0.9, 2.8, -d / 2 - 0.12], [0.18, 0.28, 0.18], '#ffcc88', 'neon', { light: { color: '#ffc27a', intensity: 14, range: 9 }, collide: false });
    return this;
  }
  lamp(x, z, { h = 5.2, color = '#ffd6a0', y = 0 } = {}) {
    this.cyl('LampPost', [x, y + h / 2, z], [0.22, h, 0.22], '#2b2d30', 'metal');
    this.box('LampArm', [x + 0.5, y + h - 0.1, z], [1.1, 0.12, 0.12], '#2b2d30', 'metal');
    this.box('LampHead', [x + 1, y + h - 0.25, z], [0.5, 0.18, 0.35], color, 'neon', { light: { color, intensity: 30, range: 16 }, collide: false });
  }
  pier(x, z, len, yaw = 0, y = 1.2) {
    this.at(x, 0, z, yaw, b => {
      b.box('Pier', [0, y, len / 2], [3.2, 0.25, len], '#8a6b4c', 'planks');
      for (let i = 0; i <= len; i += 4) for (const s of [-1.4, 1.4]) b.cyl('PierPost', [s, y / 2 - 1.5, i], [0.35, y + 3.4, 0.35], '#5d4632', 'wood');
      b.box('Rail', [1.55, y + 0.6, len / 2], [0.12, 0.12, len], '#5d4632', 'wood');
      b.box('Rail', [-1.55, y + 0.6, len / 2], [0.12, 0.12, len], '#5d4632', 'wood');
    });
  }
  car(x, y, z, yaw, color = '#b01e2a') {
    this.at(x, y, z, yaw, b => {
      b.box('CarBody', [0, 0.55, 0], [1.9, 0.6, 4.4], color, 'smooth', { reflectance: 0.15 });
      b.box('CarCabin', [0, 1.1, -0.2], [1.7, 0.55, 2.3], '#20252c', 'glass');
      for (const sx of [-0.85, 0.85]) for (const sz of [-1.4, 1.4]) b.cyl('Wheel', [sx, 0.34, sz], [0.68, 0.32, 0.68], '#151515', 'rock', { rot: [0, 0, 90] });
      b.box('Headlight', [0.6, 0.6, 2.21], [0.4, 0.14, 0.04], '#fff6e0', 'neon', { collide: false });
      b.box('Headlight', [-0.6, 0.6, 2.21], [0.4, 0.14, 0.04], '#fff6e0', 'neon', { collide: false });
      b.box('Taillight', [0, 0.65, -2.21], [1.6, 0.1, 0.04], '#ff2030', 'neon', { collide: false });
    });
  }
  // a gas station: canopy on pillars, two pumps (parts named GasPump — cars refuel next to them), shop, sign
  gasStation(x, y, z, yaw = 0) {
    this.at(x, y, z, yaw, b => {
      b.box('StationPad', [0, 0.1, 0], [22, 0.2, 16], '#8d8b86', 'concrete');
      for (const [px, pz] of [[-6, -3], [6, -3], [-6, 3], [6, 3]]) b.box('CanopyPillar', [px, 2.8, pz], [0.5, 5.4, 0.5], '#e9e9e9', 'metal');
      b.box('Canopy', [0, 5.7, 0], [16, 0.6, 10], '#f2f2f2', 'smooth');
      b.box('CanopyStripe', [0, 5.7, 5.02], [16, 0.35, 0.05], '#d81e2a', 'neon', { collide: false });
      b.box('CanopyStripe', [0, 5.7, -5.02], [16, 0.35, 0.05], '#d81e2a', 'neon', { collide: false });
      b.box('CanopyLight', [0, 5.38, 0], [12, 0.06, 7], '#fff6e8', 'neon', { collide: false, light: { color: '#fff3df', intensity: 45, range: 16 } });
      for (const px of [-3, 3]) {
        b.box('PumpIsland', [px, 0.3, 0], [1.4, 0.4, 4.4], '#bdbab3', 'concrete');
        b.box('GasPump', [px, 1.45, 0], [0.8, 1.9, 1.1], '#d81e2a', 'smooth');
        b.box('PumpScreen', [px + 0.41, 1.9, 0], [0.04, 0.35, 0.6], '#8fe3ff', 'neon', { collide: false });
        b.box('PumpScreen', [px - 0.41, 1.9, 0], [0.04, 0.35, 0.6], '#8fe3ff', 'neon', { collide: false });
        b.cyl('Hose', [px + 0.5, 1.2, 0.35], [0.08, 1.4, 0.08], '#1a1a1a', 'rock', { collide: false });
      }
      b.box('Shop', [0, 2, -10], [12, 4, 5], '#e8e4dc', 'plaster');
      b.box('ShopGlass', [0, 1.8, -7.48], [8, 2.6, 0.05], '#bfd4e2', 'glass', { collide: false });
      b.box('ShopSign', [0, 4.4, -7.45], [6, 0.8, 0.12], '#d81e2a', 'neon', { collide: false, light: { color: '#ff5a5a', intensity: 20, range: 10 } });
      b.cyl('PriceSignPole', [10, 3.5, 6], [0.3, 7, 0.3], '#cfcfcf', 'metal');
      b.box('PriceSign', [10, 7.4, 6], [2.6, 1.8, 0.3], '#ffffff', 'smooth');
      b.box('PriceSignGas', [10, 7.8, 6.16], [2.2, 0.5, 0.02], '#d81e2a', 'neon', { collide: false });
    });
  }
  // a stunt ramp (a wedge that rises towards +Z in its own frame)
  ramp(x, y, z, yaw = 0, { w = 7, h = 2.6, l = 12, color = '#f2b705' } = {}) {
    this.at(x, y, z, yaw, b => {
      b.wedge('Ramp', [0, h / 2, 0], [w, h, l], color, 'smooth');
      b.box('RampStripe', [-w / 2 + 0.25, h + 0.02, l / 2 - 0.3], [0.5, 0.05, 0.6], '#111111', 'smooth', { collide: false });
      b.box('RampStripe', [w / 2 - 0.25, h + 0.02, l / 2 - 0.3], [0.5, 0.05, 0.6], '#111111', 'smooth', { collide: false });
    });
  }
  // flyable / sailable ones (engine/crafts.js), and a helipad to land on (refuels and repairs)
  helicopter(id, x, y, z, yaw = 0, color = '#c8102e') { (this.crafts ||= []).push({ kind: 'heli', id, pos: [x, y, z], yaw, color }); }
  yacht(id, x, z, yaw = 0, name = 'SEA BREEZE', color = '#12253f') { (this.crafts ||= []).push({ kind: 'yacht', id, pos: [x, 0, z], yaw, name, color }); }
  helipad(x, y, z, size = 11) { this.box('HeliPad', [x, y, z], [size, 0.3, size], '#474c50', 'concrete', { pad: true }); }
  drivable(id, x, y, z, yaw = 0, color = '#b0161e') { (this.cars ||= []).push({ id, pos: [x, y, z], yaw, color }); }
  tree(x, y, z) {     // a simple placed tree for flat worlds (terrain worlds grow their own forests)
    this.cyl('Trunk', [x, y + 2, z], [0.5, 4, 0.5], '#5a4130', 'wood');
    this.sphere('Leaves', [x, y + 5, z], [4.2, 3.6, 4.2], '#4f7a32', 'grass');
  }
}
