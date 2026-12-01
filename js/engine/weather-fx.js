// Weather events room scripts can trigger: change the weather, storms with lightning and thunder,
// earthquakes, blackouts, fog and wind. Everything here is on this player's screen; room scripts run for
// every player, so calling it from a shared value or an event (game.shared / game.broadcast) makes it
// happen for everyone at once.
import { Weather } from './particles.js';

const KINDS = ['clear', 'rain', 'snow', 'fireflies'];
export class WeatherFX {
  constructor(world, { audio, cam } = {}) {
    this.world = world; this.audio = audio; this.cam = cam;
    this.flash = Object.assign(document.createElement('div'), { className: 'wx-flash' });
    document.body.append(this.flash);
    this.storm = null; this.quake = null; this.hemiBoost = 0; this.saved = null;
  }
  // { op, v, s } from the script
  run(m) {
    switch (m.op) {
      case 'weather': return this.setWeather(m.v);
      case 'storm': return m.v === false || m.v === 0 ? this.endStorm() : this.startStorm(Number(m.v) || 30, m.lightning !== false);
      case 'lightning': return this.lightning();
      case 'quake': return this.startQuake(Math.min(60, Math.max(0.2, Number(m.v) || 4)), Math.min(5, Math.max(0.1, Number(m.s) || 1)));
      case 'blackout': return this.blackout(!!m.v);
      case 'fog': { const W = this.world; W.env.opts.fog = Math.min(10, Math.max(0, Number(m.v) || 0)); W.env.applyFog(); return; }
      case 'wind': this.world.windScale = Math.min(8, Math.max(0, Number(m.v) || 0)); return;
    }
  }
  setWeather(kind) {
    kind = KINDS.includes(kind) ? kind : 'clear';
    const W = this.world;
    W.weather?.obj?.removeFromParent(); W.weather?.obj?.geometry?.dispose();
    W.weather = new Weather(W.scene, kind === 'clear' ? null : kind, W.q);
    W.def.env.weather = kind;
  }
  exposure(k) { const R = this.world.renderer; R.fxExposure = k; R.applySettings(); }
  // a storm: rain, a dark sky, strong wind and lightning, then it all goes back to how it was
  startStorm(seconds, lightning) {
    const W = this.world;
    if (!this.storm) this.storm = { weather: W.def.env.weather || 'clear', fog: W.env.opts.fog ?? 1, wind: W.windScale ?? 1, exp: W.renderer.fxExposure ?? 1 };
    this.storm.t = seconds; this.storm.lightning = lightning; this.storm.next = 1 + Math.random() * 3;
    this.setWeather('rain');
    W.env.opts.fog = Math.max(2.2, this.storm.fog * 2.2); W.env.applyFog();
    W.windScale = Math.max(3, this.storm.wind); this.exposure(this.storm.exp * 0.7);
  }
  endStorm() {
    const s = this.storm; if (!s) return; this.storm = null;
    const W = this.world;
    this.setWeather(s.weather); W.env.opts.fog = s.fog; W.env.applyFog(); W.windScale = s.wind; this.exposure(s.exp);
  }
  // a flash (twice, like real lightning) and thunder a moment later
  lightning() {
    const f = this.flash;
    f.style.transition = 'none'; f.style.opacity = '0.85';
    setTimeout(() => { f.style.transition = 'opacity .08s'; f.style.opacity = '0.1'; }, 60);
    setTimeout(() => { f.style.opacity = '0.6'; }, 160);
    setTimeout(() => { f.style.transition = 'opacity .5s'; f.style.opacity = '0'; }, 240);
    this.hemiBoost = 7;
    const a = this.audio; if (!a?.burst) return;
    setTimeout(() => { a.burst(1800, 0.6, 0.25, 0.5); a.burst(90, 0.7, 2.2, 1.1, 'lowpass'); a.burst(45, 0.6, 2.8, 0.9, 'lowpass'); }, 400 + Math.random() * 1500);
  }
  startQuake(seconds, strength) { this.quake = { t: seconds, total: seconds, s: strength, rumble: 0, bump: 0 }; }
  // every light goes out (flashlights still work), and the world gets darker
  blackout(on) {
    const L = this.world.lights;
    if (on && !this.saved) { this.saved = { lights: [...L.sources], exp: this.world.renderer.fxExposure ?? 1 }; L.sources.length = 0; this.exposure(this.saved.exp * 0.55); this.audio?.burst?.(120, 0.8, 0.3, 0.5, 'lowpass'); }
    else if (!on && this.saved) { L.sources.push(...this.saved.lights); this.exposure(this.saved.exp); this.saved = null; }
  }
  update(dt) {
    const W = this.world;
    // lightning brightens the sky light for a moment
    if (this.hemiBoost > 0) { const b = this.hemiBoost; this.hemiBoost = Math.max(0, b - dt * 14); W.env.hemi.intensity = Math.max(0.05, W.env.hemi.intensity + this.hemiBoost - b); }
    const s = this.storm;
    if (s) {
      s.t -= dt; s.next -= dt;
      if (s.lightning && s.next <= 0) { this.lightning(); s.next = 2.5 + Math.random() * 6; }
      if (s.t <= 0) this.endStorm();
    }
    const q = this.quake;
    if (q) {
      q.t -= dt;
      const k = Math.min(1, q.t / 0.8) * Math.min(1, (q.total - q.t) / 0.4);       // eases in and out
      if (this.cam) this.cam.shake = Math.max(this.cam.shake || 0, 0.9 * q.s * k);
      if ((q.rumble -= dt) <= 0) { q.rumble = 0.35; this.audio?.burst?.(40 + Math.random() * 20, 0.7, 0.5, 0.45 * q.s * k, 'lowpass'); }
      // loose (unanchored) parts hop about
      if ((q.bump -= dt) <= 0) { q.bump = 0.25; for (const e of W.dynamic) if (Math.random() < 0.5) e.data._vy = (e.data._vy || 0) + Math.random() * 3 * q.s * k; }
      if (q.t <= 0) this.quake = null;
    }
  }
}
