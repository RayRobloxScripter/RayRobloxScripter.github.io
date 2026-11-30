// Phone / tablet controls: a thumbstick, a jump button, and drag anywhere else to turn the camera.
import { el } from '../core/ui.js';
import * as S from '../core/settings-store.js';

export class TouchControls {
  constructor(host, input, cam) {
    this.input = input;
    const size = 130 * S.get('joySize'), jump = 84 * S.get('jumpSize'), side = S.get('joySide');
    this.root = el('div', { class: 'touch-ui' });
    const stick = el('div', { class: 'stick', style: { width: size + 'px', height: size + 'px', [side]: '28px' } }, el('div', { class: 'knob' }));
    const jb = el('button', { class: 'jump-btn', 'aria-label': 'Jump', style: { width: jump + 'px', height: jump + 'px', [side === 'left' ? 'right' : 'left']: '28px' } }, '⤒');
    this.root.append(stick, jb); host.append(this.root);
    const knob = stick.querySelector('.knob');
    let sid = null, c0 = null;
    stick.addEventListener('pointerdown', e => { sid = e.pointerId; stick.setPointerCapture(sid); const r = stick.getBoundingClientRect(); c0 = { x: r.left + r.width / 2, y: r.top + r.height / 2 }; move(e); });
    const move = e => {
      if (e.pointerId !== sid) return;
      let dx = e.clientX - c0.x, dy = e.clientY - c0.y; const max = size / 2, l = Math.hypot(dx, dy);
      if (l > max) { dx *= max / l; dy *= max / l; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      input.touch.x = dx / max; input.touch.z = -dy / max; input.touch.run = l > max * 0.92;
    };
    stick.addEventListener('pointermove', move);
    const end = e => { if (e.pointerId !== sid) return; sid = null; knob.style.transform = ''; input.touch.x = input.touch.z = 0; input.touch.run = false; };
    stick.addEventListener('pointerup', end); stick.addEventListener('pointercancel', end);
    jb.addEventListener('pointerdown', e => { e.preventDefault(); input.touch.jump = true; if (S.get('vibration')) navigator.vibrate?.(12); });
    const up = () => { input.touch.jump = false; };
    jb.addEventListener('pointerup', up); jb.addEventListener('pointercancel', up); jb.addEventListener('pointerleave', up);
    // camera: drag anywhere on the game view; pinch to zoom
    const canvas = input.canvas, pts = new Map();
    canvas.addEventListener('pointerdown', e => { if (e.pointerType === 'touch') { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); canvas.setPointerCapture(e.pointerId); } });
    canvas.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) return;
      const p = pts.get(e.pointerId);
      if (pts.size === 1) cam.rotate(e.clientX - p.x, e.clientY - p.y, 1.4 * S.get('touchSens'));
      else if (pts.size === 2) {
        const [a, b] = [...pts.values()], before = Math.hypot(a.x - b.x, a.y - b.y);
        p.x = e.clientX; p.y = e.clientY;
        const [c, d] = [...pts.values()], after = Math.hypot(c.x - d.x, c.y - d.y);
        cam.zoom((before - after) * 4); return;
      }
      p.x = e.clientX; p.y = e.clientY;
    });
    const tend = e => pts.delete(e.pointerId);
    canvas.addEventListener('pointerup', tend); canvas.addEventListener('pointercancel', tend);
  }
  destroy() { this.root.remove(); }
}
