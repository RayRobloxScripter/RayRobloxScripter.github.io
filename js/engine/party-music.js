// Party songs, made live from drums, bass and chords (no files). Where a song is depends only on when it started,
// so everyone at the party hears the same beat at the same moment.
import * as S from '../core/settings-store.js';

// 16 steps to a bar: kick / clap / hat / bass are strings (x = hit, - = rest). chords: one a bar (MIDI notes)
export const SONGS = {
  house: { name: 'House', icon: '🔊', bpm: 124, kick: 'x---x---x---x---', clap: '----x-------x---', hat: '--x---x---x---x-', bass: '--x-x-x---x-x-xx', stab: 'x--x--x---x--x--', lead: 'x---x-x---x-x---', chords: [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 65]] },
  disco: { name: 'Disco', icon: '🪩', bpm: 116, kick: 'x---x---x---x---', clap: '----x-------x---', hat: 'x-xxx-xxx-xxx-xx', bass: 'x-x-x-x-x-x-x-x-', oct: true, stab: '--x---x---x---x-', lead: '------x-x--x----', chords: [[50, 53, 57, 60], [55, 59, 62, 65], [48, 52, 55, 59], [57, 60, 64, 67]] },
  tropical: { name: 'Tropical', icon: '🌴', bpm: 104, kick: 'x---x---x---x---', clap: '---x--x----x--x-', hat: '--x---x---x---x-', bass: 'x--x--x-x--x--x-', stab: '', lead: 'x--x--x-x-x--x--', pluck: true, chords: [[53, 57, 60, 64], [55, 59, 62, 67], [57, 60, 64, 69], [52, 55, 59, 64]] },
  hiphop: { name: 'Hip hop', icon: '🎤', bpm: 88, kick: 'x--x--x---x-----', clap: '----x-------x---', hat: 'x-x-x-xxx-x-x-x-', bass: 'x--x--x---x-----', stab: 'x-------------x-', lead: '', chords: [[50, 53, 57, 62], [46, 50, 53, 58], [48, 51, 55, 60], [45, 49, 52, 57]] },
  lofi: { name: 'Lo-fi chill', icon: '☕', bpm: 76, kick: 'x------x--x-----', clap: '----x-------x---', hat: '--x-x-x---x-x-x-', bass: 'x-----x---x-----', stab: 'x-------x-------', lead: '----x---x-x-----', soft: true, chords: [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]] },
};
const hz = n => 440 * 2 ** ((n - 69) / 12);

export class PartyMusic {
  constructor(audio, now) { this.audio = audio; this.now = now; this.song = null; this.vol = 1; this.timer = setInterval(() => this.tick(), 90); }
  // song: a key of SONGS, or '' for silence. at = when it started (server time)
  play(song, at) { const s = SONGS[song] || null; if (s === this.song && at === this.at) return; this.song = s; this.at = at; this.step = null; this.cut(); }
  cut() { const b = this.bus; this.bus = null; if (b) { b.gain.setTargetAtTime(0, this.audio.ctx.currentTime, 0.06); setTimeout(() => b.disconnect(), 900); } this.audio.calm?.(!this.song); }
  stop() { clearInterval(this.timer); this.song = null; if (this.audio.ctx) this.cut(); }
  beat() { return this.song ? (this.now() - this.at) / 60000 * this.song.bpm : 0; }      // beats since the start, for lights and speakers
  // near 0..1: how close you are to the speakers (far away it's quieter and muffled)
  near(k) { this.vol = k; if (!this.bus) return; const t = this.audio.ctx.currentTime; this.bus.gain.setTargetAtTime(0.1 + k * 1.25, t, 0.15); this.lp.frequency.setTargetAtTime(350 + k * k * 15000, t, 0.15); }
  tick() {
    const A = this.audio, s = this.song; if (!A.ctx || !s || A.ctx.state !== 'running') return;
    const C = A.ctx;
    if (!this.bus) { this.bus = C.createGain(); this.lp = C.createBiquadFilter(); this.lp.type = 'lowpass'; this.bus.gain.value = 0; this.lp.connect(this.bus).connect(A.music); A.calm?.(false); this.near(this.vol); this.step = null; }
    const len = 15 / s.bpm, pos = (this.now() - this.at) / 1000, ahead = document.hidden ? 1.4 : 0.28;      // a hidden tab only wakes up once a second
    if (this.step == null || (this.step + 4) * len < pos || this.step * len > pos + 4) this.step = Math.max(0, Math.ceil(pos / len));
    for (; this.step * len < pos + ahead; this.step++) { const t = C.currentTime + this.step * len - pos; if (t > C.currentTime) this.hit(s, this.step, t, len); }
  }
  hit(s, n, t, len) {
    const i = n % 16, bar = Math.floor(n / 16), on = p => p && p[i] === 'x', ch = s.chords[bar % 4], drop = bar % 16 >= 14, soft = s.soft ? 0.6 : 1;   // a short break every 16 bars
    if (on(s.kick) && !(drop && bar % 2)) this.tone(150, t, 0.2, 0.75 * soft, 'sine', 45);
    if (on(s.clap)) this.noise(t, 0.13, 0.28 * soft, 1700, 'bandpass');
    if (on(s.hat)) this.noise(t, i % 4 === 2 ? 0.07 : 0.035, 0.12 * soft, 7500, 'highpass');
    if (on(s.bass) && !drop) this.tone(hz(ch[0] - 24 + (s.oct && i % 4 === 2 ? 12 : 0)) * 1, t, len * 1.7, 0.3 * soft, s.soft ? 'triangle' : 'sawtooth', 0, 420);
    if (on(s.stab)) for (const q of ch) this.tone(hz(q), t, s.soft ? len * 7 : len * 2, 0.055, s.soft ? 'triangle' : 'sawtooth', 0, drop ? 700 + i * 160 : s.soft ? 1200 : 2200);
    if (on(s.lead) && bar % 8 >= 2) { const k = (i * 7 + (bar % 4) * 5) % ch.length; this.tone(hz(ch[k] + 12), t, len * (s.pluck ? 2.6 : 2), 0.09 * soft, s.pluck ? 'triangle' : 'square', 0, s.pluck ? 4200 : 1800); }
  }
  tone(f, t, dur, vol, type, to = 0, cut = 0) {
    const C = this.audio.ctx, o = C.createOscillator(), g = C.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur * 0.6);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let last = o; if (cut) { const l = C.createBiquadFilter(); l.type = 'lowpass'; l.frequency.setValueAtTime(cut * 1.8, t); l.frequency.exponentialRampToValueAtTime(cut * 0.6, t + dur); o.connect(l); last = l; }
    last.connect(g).connect(this.lp); o.start(t); o.stop(t + dur + 0.03);
  }
  noise(t, dur, vol, f, type) {
    const C = this.audio.ctx, n = C.createBufferSource(), q = C.createBiquadFilter(), g = C.createGain(); n.buffer = this.audio.noise; q.type = type; q.frequency.value = f; q.Q.value = 0.8;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); n.connect(q).connect(g).connect(this.lp); n.start(t, Math.random()); n.stop(t + dur + 0.03);
  }
}
export const musicOff = () => !S.get('volMusic') || !S.get('volMaster');
