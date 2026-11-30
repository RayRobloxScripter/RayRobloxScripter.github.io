// Keyboard + mouse controls (computer). Touch controls live in touch.js and feed the same values.
import * as S from '../core/settings-store.js';

export class Input {
  constructor(canvas, cam) {
    this.canvas = canvas; this.cam = cam; this.keys = new Set(); this.pressed = new Set();
    this.touch = { x: 0, z: 0, jump: false, run: false };
    this.sprintToggled = false; this.locked = false; this.enabled = true;
    const typing = e => /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable;
    addEventListener('keydown', e => {
      if (typing(e) || !this.enabled) return;
      const k = e.code;
      if (!this.keys.has(k)) this.pressed.add(k);
      this.keys.add(k);
      if (k === 'Space' || k.startsWith('Arrow')) e.preventDefault();
      if ((k === 'ShiftLeft' || k === 'ShiftRight') && S.get('sprintMode') === 'toggle') this.sprintToggled = !this.sprintToggled;
      if ((k === 'ControlLeft' || k === 'ControlRight') && S.get('shiftLock')) this.toggleLock();
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    let drag = null;
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch') return;
      drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      if (this.locked) { cam.rotate(e.movementX, e.movementY); return; }
      if (!drag) return;
      cam.rotate(e.clientX - drag.x, e.clientY - drag.y); drag = { x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener('pointerup', () => { drag = null; });
    canvas.addEventListener('wheel', e => { e.preventDefault(); cam.zoom(e.deltaY); }, { passive: false });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === canvas; document.documentElement.classList.toggle('shiftlocked', this.locked); });
  }
  toggleLock() { if (this.locked) document.exitPointerLock(); else this.canvas.requestPointerLock?.(); }
  down(...codes) { return codes.some(c => this.keys.has(c)); }
  // movement in camera space: x = right, z = forward (-1..1)
  move() {
    let x = (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0);
    let z = (this.down('KeyW', 'ArrowUp') ? 1 : 0) - (this.down('KeyS', 'ArrowDown') ? 1 : 0);
    x += this.touch.x; z += this.touch.z;
    const l = Math.hypot(x, z);
    return l > 1 ? { x: x / l, z: z / l, mag: 1 } : { x, z, mag: l };
  }
  jumping() { return this.enabled && (this.down('Space') || this.touch.jump); }
  sprinting() {
    if (this.touch.run) return true;
    return S.get('sprintMode') === 'toggle' ? this.sprintToggled : this.down('ShiftLeft', 'ShiftRight');
  }
  // keys pressed since the last frame (for scripts and hotkeys)
  consume() { const p = [...this.pressed]; this.pressed.clear(); return p; }
}
