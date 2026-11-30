// Sharing cars in multiplayer: vehicles/<room>/<car> holds where the car is, who's in which seat, how
// much fuel it has, how damaged it is and whether it's sinking. Seats are claimed with a transaction (two
// people can't take the same seat), and a seat frees itself if that player disconnects.
// Dents go to vehicles/<room>/<car>~d (one entry per crash), so anyone joining later sees the same
// battered car; a repair clears them.
import * as THREE from 'three';
import { r, set, update, onValue, onChildAdded, runTransaction, onDisconnect } from '../core/firebase.js';

const SIDE = { d: 'L', ps: 'R' };

export class VehicleNet {
  constructor(roomKey, me) { this.room = roomKey; this.me = me; this.last = new Map(); this.unsubs = []; this.sid = Math.random().toString(36).slice(2, 10); }
  async start(vm) {
    this.vm = vm;
    for (const car of vm.cars.values()) {
      const seen = { d: undefined, ps: undefined };
      this.unsubs.push(onValue(r(`vehicles/${this.room}/${car.id}`), s => {
        const v = s.val(); if (!v) return;
        // someone got in or out: their door swings open and shut
        for (const k of ['d', 'ps']) {
          const now = v[k] || null;
          if (seen[k] !== undefined && seen[k] !== now && now !== this.me.pid && seen[k] !== this.me.pid) car.body?.cycleDoor(SIDE[k], 1.0);
          seen[k] = now;
        }
        car.seats.driver = v.d || null; car.seats.passenger = v.ps || null;
        let respawned = false;
        if (!car.rvSeen) { car.rvSeen = true; car.rv = v.rv || 0; }           // joining: dents already on their way
        else if ((v.rv || 0) !== car.rv) { car.rv = v.rv || 0; car.body?.repair(); respawned = !v.d; }
        // someone else brought the car back (repaired / respawned) while nobody drives it: their game wins, even if
        // mine was still running it (e.g. my tab was in the background while it sank)
        if (respawned && car.simByMe && v.d !== this.me.pid) { car.simByMe = false; car.sinking = null; car.awayT = 0; if (v.p) car.respawn({ pos: new THREE.Vector3(...v.p), yaw: v.r?.[0] || 0 }); }
        if (v.d === this.me.pid || (car.simByMe && !v.d)) return;          // my game is the truth for this car
        if (car.simByMe && v.d) car.simByMe = false;                       // someone else took the wheel
        if (v.hp != null && car.body) { car.body.health = v.hp; car.body.scuff(); }
        // sinking only counts while the car really is under the water (an old "sinking" flag never sticks to a car
        // that's back on land)
        const lvl = this.vm.world.water?.level, under = v.p && lvl != null && v.p[1] < lvl;
        if (v.sk && under && !car.sinking) car.sinking = { t: 0, fx: 0, remote: true }; else if (!v.sk || !under) car.sinking = null;
        if (v.p) car.target = { pos: new THREE.Vector3(...v.p), yaw: v.r?.[0] || 0, pitch: v.r?.[1] || 0, roll: v.r?.[2] || 0, speed: v.s || 0, steer: v.st || 0, fuel: v.f ?? 1 };
      }));
      this.unsubs.push(onChildAdded(r(`vehicles/${this.room}/${car.id}~d`), s => {
        const v = s.val(); if (!v || s.key === 't' || v.by === this.sid || !car.body) return;
        car.body.dent(new THREE.Vector3(...v.p), new THREE.Vector3(...v.d).normalize(), v.s, v.r);
      }));
    }
  }
  // take a seat if it's free. The transaction is on the seat itself (vehicles/<room>/<car>/d or /ps), not the
  // whole car: the driver rewrites the car 10× a second, which made whole-car transactions keep failing.
  async claim(car, seat) {
    if (this.vm.underWater?.(car)) return false;
    const key = seat === 'driver' ? 'd' : 'ps', me = this.me.pid, path = `vehicles/${this.room}/${car.id}`;
    await update(r(path), { t: Date.now() }).catch(() => {});             // make sure the car exists in the database
    const res = await runTransaction(r(`${path}/${key}`), v => (v && v !== me ? undefined : me)).catch(e => { console.warn('[Playerr] seat', e); return null; });
    if (!res?.committed) return false;
    onDisconnect(r(`${path}/${key}`)).remove();
    return true;
  }
  release(car, seat) { update(r(`vehicles/${this.room}/${car.id}`), { [seat === 'driver' ? 'd' : 'ps']: null, t: Date.now() }).catch(() => {}); }
  send(car, force = false) {
    const now = performance.now(); if (!force && now - (this.last.get(car.id) || 0) < 100) return; this.last.set(car.id, now);
    update(r(`vehicles/${this.room}/${car.id}`), {
      p: car.pos.toArray().map(n => +n.toFixed(2)), r: [car.yaw, car.pitch, car.roll].map(n => +n.toFixed(3)),
      s: +car.speed.toFixed(2), st: +car.steer.toFixed(2), f: +car.fuel.toFixed(4),
      hp: +(car.body?.health ?? 1).toFixed(3), sk: car.sinking ? 1 : null, rv: car.rv || 0, t: Date.now(),
    }).catch(() => {});
  }
  dent(car, p, d, depth, radius) {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    update(r(`vehicles/${this.room}/${car.id}~d`), { t: Date.now(), [id]: { p: p.toArray().map(n => +n.toFixed(3)), d: d.toArray().map(n => +n.toFixed(3)), s: +depth.toFixed(3), r: +radius.toFixed(3), by: this.sid } }).catch(() => {});
    if (!car.simByMe) update(r(`vehicles/${this.room}/${car.id}`), { hp: +car.body.health.toFixed(3), t: Date.now() }).catch(() => {});
  }
  repaired(car) {
    set(r(`vehicles/${this.room}/${car.id}~d`), { t: Date.now() }).catch(() => {});
    update(r(`vehicles/${this.room}/${car.id}`), { rv: car.rv, hp: 1, t: Date.now() }).catch(() => {});
  }
  stop() { this.unsubs.forEach(u => u()); }
}
