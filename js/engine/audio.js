// All sound is synthesised live (no files to download): wind, waves, rain, footsteps, effects and calm music.
import * as S from '../core/settings-store.js';

export class Audio {
  constructor() {
    this.ctx = null; this.started = false;
    const start = () => { this.start(); removeEventListener('pointerdown', start); removeEventListener('keydown', start); };
    addEventListener('pointerdown', start); addEventListener('keydown', start);
    document.addEventListener('visibilitychange', () => { if (!this.ctx) return; document.hidden && S.get('muteHidden') ? this.ctx.suspend() : this.ctx.resume(); });
    S.onChange(() => this.volumes());
  }
  start() {
    if (this.started) return; this.started = true;
    const C = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = C.createGain(); this.master.connect(C.destination);
    this.sfx = C.createGain(); this.amb = C.createGain(); this.music = C.createGain();
    [this.sfx, this.amb, this.music].forEach(g => g.connect(this.master));
    const len = C.sampleRate * 2, buf = C.createBuffer(1, len, C.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    this.wind = this.loop('lowpass', 380, 0.05); this.waves = this.loop('lowpass', 520, 0); this.rain = this.loop('highpass', 1400, 0);
    this.lfo(this.waves.g, 0.14);
    this.lfo(this.wind.g, 0.05, 0.4);
    this.volumes(); this.startMusic();
    this.setAmbience(this.pending || {});
  }
  volumes() {
    if (!this.ctx) return;
    const s = S.load(), t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(s.volMaster, t, 0.1); this.sfx.gain.setTargetAtTime(s.volSfx, t, 0.1);
    this.amb.gain.setTargetAtTime(s.volAmbient, t, 0.1); this.music.gain.setTargetAtTime(s.volMusic * 0.5, t, 0.1);
  }
  loop(type, freq, vol) {
    const C = this.ctx, src = C.createBufferSource(); src.buffer = this.noise; src.loop = true;
    const f = C.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = C.createGain(); g.gain.value = vol;
    const out = C.createGain(); out.gain.value = vol ? 1 : 0;
    src.connect(f).connect(g).connect(out).connect(this.amb); src.start();
    return { g, out, f };
  }
  lfo(param, rate, depth = 0.6) {
    const C = this.ctx, o = C.createOscillator(), g = C.createGain();
    o.frequency.value = rate; g.gain.value = depth * 0.08; o.connect(g).connect(param.gain || param); o.start();
  }
  // { wind 0..1, water 0..1 (how close the sea is), rain bool }
  setAmbience(a) {
    if (!this.ctx) { this.pending = a; return; }
    const t = this.ctx.currentTime;
    this.wind.out.gain.setTargetAtTime(0.4 + (a.wind ?? 0.5), t, 1);
    this.waves.g.gain.setTargetAtTime(0.12 * (a.water ?? 0), t, 1); this.waves.out.gain.setTargetAtTime(a.water ? 1 : 0, t, 1);
    this.rain.g.gain.setTargetAtTime(a.rain ? 0.09 : 0, t, 1); this.rain.out.gain.setTargetAtTime(a.rain ? 1 : 0, t, 1);
  }
  burst(freq, q, dur, vol, type = 'bandpass') {
    if (!this.ctx) return;
    const C = this.ctx, t = C.currentTime, src = C.createBufferSource(); src.buffer = this.noise;
    const f = C.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = C.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.sfx); src.start(t, Math.random()); src.stop(t + dur + 0.05);
  }
  tone(freq, dur, vol = 0.12, type = 'sine', slide = 0, delay = 0) {
    if (!this.ctx) return;
    const C = this.ctx, t = C.currentTime + delay, o = C.createOscillator(), g = C.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.sfx); o.start(t); o.stop(t + dur + 0.05);
  }
  step(surface = 'grass') {
    if (!S.get('footsteps')) return;
    const f = { grass: 900, sand: 650, wood: 480, metal: 2400, stone: 1500, snow: 380, water: 700, plastic: 1100 }[surface] || 1000;
    this.burst(f * (0.85 + Math.random() * 0.3), surface === 'metal' ? 6 : 1.2, surface === 'water' ? 0.22 : 0.09, surface === 'water' ? 0.5 : 0.35);
  }
  play(kind) {
    switch (kind) {
      case 'jump': this.burst(300, 0.8, 0.12, 0.25, 'lowpass'); break;
      case 'land': this.burst(160, 0.7, 0.16, 0.5, 'lowpass'); break;
      case 'coin': this.tone(988, 0.08, 0.12, 'square'); this.tone(1319, 0.22, 0.1, 'square', 0, 0.07); break;
      case 'win': [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.3, 0.1, 'triangle', 0, i * 0.11)); break;
      case 'hit': this.tone(220, 0.25, 0.18, 'sawtooth', 0.4); break;
      case 'click': this.tone(1400, 0.05, 0.06, 'sine'); break;
      case 'splash': this.burst(900, 0.6, 0.5, 0.6); break;
      case 'crash': this.burst(420, 0.5, 0.45, 0.9, 'lowpass'); this.burst(2600, 0.8, 0.22, 0.3); this.tone(95, 0.3, 0.25, 'sawtooth', 0.5); break;
      case 'door': this.burst(130, 0.9, 0.14, 0.7, 'lowpass'); this.tone(70, 0.12, 0.15, 'sine', 0.6); break;
      case 'doorOpen': this.tone(760, 0.04, 0.05, 'square'); this.burst(1100, 0.8, 0.07, 0.18); break;
      case 'error': this.tone(180, 0.3, 0.15, 'square', 0.7); break;
      default: this.tone(660, 0.15, 0.1);
    }
  }
  // car engine: two detuned saw waves through a low-pass filter; pitch follows speed and throttle
  engineStart() {
    if (!this.ctx || this.eng) return;
    const C = this.ctx, out = C.createGain(), lp = C.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 700; out.gain.value = 0;
    const oscs = [0, 7].map(det => { const o = C.createOscillator(); o.type = 'sawtooth'; o.detune.value = det; o.frequency.value = 45; o.connect(lp); o.start(); return o; });
    const sub = C.createOscillator(); sub.type = 'square'; sub.frequency.value = 22; const sg = C.createGain(); sg.gain.value = 0.3; sub.connect(sg).connect(lp); sub.start();
    lp.connect(out).connect(this.sfx);
    out.gain.setTargetAtTime(0.06, C.currentTime, 0.3);
    this.eng = { out, lp, oscs, sub };
  }
  engine(speed, throttle, running = true) {
    if (!this.eng) this.engineStart();
    if (!this.eng) return;
    const t = this.ctx.currentTime, v = Math.abs(speed), gearV = v % 11, f = running ? 42 + gearV * 7 + v * 1.2 + Math.max(0, throttle) * 18 : 0.01;
    this.eng.oscs.forEach(o => o.frequency.setTargetAtTime(f, t, 0.08));
    this.eng.sub.frequency.setTargetAtTime(f / 2, t, 0.08);
    this.eng.lp.frequency.setTargetAtTime(500 + Math.max(0, throttle) * 900 + v * 15, t, 0.1);
    this.eng.out.gain.setTargetAtTime(running ? 0.05 + Math.abs(throttle) * 0.05 : 0, t, 0.15);
  }
  engineStop() {
    if (!this.eng) return;
    const e = this.eng; this.eng = null;
    e.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
    setTimeout(() => { e.oscs.forEach(o => o.stop()); e.sub.stop(); }, 1200);
  }
  calm(on) { this.hush = !on; this.pad?.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.6); }      // the calm background music makes way for a party
  startMusic() {
    const C = this.ctx, chords = [[220, 277.2, 329.6], [196, 246.9, 293.7], [174.6, 220, 261.6], [196, 246.9, 329.6]];
    const lp = C.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; this.pad = C.createGain(); this.pad.gain.value = this.hush ? 0 : 1; lp.connect(this.pad).connect(this.music);
    let i = 0;
    const play = () => {
      const t = C.currentTime;
      chords[i++ % chords.length].forEach((f, k) => {
        for (const det of [-6, 6]) {
          const o = C.createOscillator(), g = C.createGain();
          o.type = k === 0 ? 'triangle' : 'sawtooth'; o.frequency.value = f / (k === 0 ? 2 : 1); o.detune.value = det;
          g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.025, t + 2.5); g.gain.exponentialRampToValueAtTime(0.0001, t + 9);
          o.connect(g).connect(lp); o.start(t); o.stop(t + 9.2);
        }
      });
    };
    play(); this.musicTimer = setInterval(play, 8000);
  }
}
