// Studio → ⛰ Terrain: sculpt and paint the ground with a brush. Click-drag on the terrain:
//   Raise / Lower / Smooth / Flatten change its height (dig below the water line to make a lake),
//   Grass / Sand / Rock / Snow paint it. Size and Strength set the brush. Edits are saved with the room
//   (world env.sculpt / env.paint, see engine/terrain.js) and Undo takes back a whole stroke.
import * as THREE from 'three';
import { el, esc } from '../core/ui.js';
import { PAINTS } from '../engine/terrain.js';

const BRUSHES = [['raise', '⬆', 'Raise'], ['lower', '⬇', 'Lower'], ['smooth', '〰', 'Smooth'], ['flatten', '▬', 'Flatten'],
  ['grass', '🌿', 'Grass'], ['sand', '🏖', 'Sand'], ['rock', '🪨', 'Rock'], ['snow', '❄', 'Snow']];

export function terrainTool(ed, vp, button) {
  let on = false, brush = 'raise', size = 10, strength = 0.5, stroke = null, hit = null, lastNormals = 0;
  const panel = el('div', { class: 'tt-panel hide' });
  vp.append(panel);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.94, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthTest: false }));
  ring.renderOrder = 999; ring.visible = false;
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const T = () => ed.world.terrain;
  const paint = () => {
    const t = T();
    panel.innerHTML = t ? `<div class="tt-head">⛰ Terrain <button class="tt-x" title="Close">✕</button></div>
      <div class="tt-brushes">${BRUSHES.map(([k, i, l]) => `<button class="${k === brush ? 'on' : ''}" data-b="${k}" title="${l}"><span>${i}</span>${l}</button>`).join('')}</div>
      <label class="tt-row">Size <input type="range" min="2" max="60" step="1" value="${size}" data-s="size"><b>${size} m</b></label>
      <label class="tt-row">Strength <input type="range" min="0.05" max="1" step="0.05" value="${strength}" data-s="strength"><b>${Math.round(strength * 100)}%</b></label>
      <p class="dim small">Click and drag on the ground. Dig below the water line for a lake. Undo takes back a whole stroke.</p>`
      : `<div class="tt-head">⛰ Terrain <button class="tt-x" title="Close">✕</button></div><p class="dim small">This room has no terrain to shape. In the <b>World</b> tab, set Ground to <b>Sculptable land</b> or one of the open worlds (island, alpine, desert).</p>`;
    panel.querySelector('.tt-x').onclick = () => toggle(false);
    panel.querySelectorAll('[data-b]').forEach(b => b.onclick = () => { brush = b.dataset.b; paint(); });
    panel.querySelectorAll('[data-s]').forEach(i => i.oninput = () => { if (i.dataset.s === 'size') size = +i.value; else strength = +i.value; i.nextElementSibling.textContent = i.dataset.s === 'size' ? size + ' m' : Math.round(strength * 100) + '%'; });
  };
  const toggle = v => {
    on = v ?? !on; button.classList.toggle('on', on); panel.classList.toggle('hide', !on);
    ed.terrainTool = on; ring.visible = false;
    if (on) { paint(); ed.select(null); if (!ring.parent) ed.world.scene.add(ring); }
  };
  button.onclick = () => toggle();
  // where the mouse is on the terrain
  const pick = e => {
    const t = T(); if (!t) return null;
    const r = ed.canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, ed.world.camera);
    return ray.intersectObject(t.mesh, false)[0]?.point || null;
  };
  const attach = () => {
    const c = ed.canvas;
    if (c._ttBound) return; c._ttBound = true;
    // capture phase: runs before the camera controls, so a brush stroke doesn't also spin the camera
    c.addEventListener('pointerdown', e => {
      if (!on || e.button !== 0 || !T()) return;
      const p = pick(e); if (!p) return;
      e.stopImmediatePropagation(); e.preventDefault();
      ed.orbit.enabled = false; c.setPointerCapture?.(e.pointerId);
      ed.snapshot();
      stroke = { flat: T().raw(p.x, p.z), touched: new Set() }; hit = p;
    }, { capture: true });
    c.addEventListener('pointermove', e => {
      if (!on) return;
      const p = pick(e); hit = p;
      ring.visible = !!p;
      if (p) { ring.position.set(p.x, p.y + 0.15, p.z); ring.scale.setScalar(size); }
    });
    const end = () => {
      if (!stroke) return;
      const t = T(); stroke = null; ed.orbit.enabled = true;
      t.geometry.computeVertexNormals(); t.geometry.computeBoundingSphere();
      Object.assign(ed.world.def.env, t.edits());
      ed.changed();
    };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end); c.addEventListener('pointerleave', end);
  };
  attach();
  // each frame while the mouse is held: apply the brush where it is
  ed.addEventListener('frame', () => {
    if (!on || !stroke || !hit) return;
    const t = T(); if (!t) return;
    const dt = 1 / 60, c = t.ec, R = size, k = strength;
    const x0 = Math.floor((hit.x - R) / c), x1 = Math.ceil((hit.x + R) / c), z0 = Math.floor((hit.z - R) / c), z1 = Math.ceil((hit.z + R) / c);
    const paintKind = PAINTS.indexOf(brush), changed = [];
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
      const gx = ix * c, gz = iz * c, d = Math.hypot(gx - hit.x, gz - hit.z); if (d > R) continue;
      let f = 1 - d / R; f = f * f * (3 - 2 * f);
      const key = ix + ',' + iz;
      if (paintKind >= 0) {
        const cur = t.pd.get(key);
        if (!cur || cur[0] === paintKind) t.pd.set(key, [paintKind, Math.min(1, (cur?.[1] || 0) + f * k * dt * 6)]);
        else { const a = cur[1] - f * k * dt * 6; t.pd.set(key, a > 0 ? [cur[0], a] : [paintKind, -a]); }
        changed.push(key); continue;
      }
      const h = t.raw(gx, gz), cur = t.sd.get(key) || 0;
      let next = cur;
      if (brush === 'raise') next = cur + f * k * dt * 14;
      else if (brush === 'lower') next = cur - f * k * dt * 14;
      else if (brush === 'flatten') next = cur + (stroke.flat - h) * Math.min(1, f * k * dt * 8);
      else if (brush === 'smooth') { const avg = (t.raw(gx + c, gz) + t.raw(gx - c, gz) + t.raw(gx, gz + c) + t.raw(gx, gz - c)) / 4; next = cur + (avg - h) * Math.min(1, f * k * dt * 8); }
      t.sd.set(key, Math.max(-200, Math.min(300, next)));
    }
    if (paintKind >= 0) t.repaint(changed);
    else {
      const now = performance.now(), normals = now - lastNormals > 90; if (normals) lastNormals = now;
      t.reshape(hit.x - R - c, hit.z - R - c, hit.x + R + c, hit.z + R + c, normals);
      ring.position.y = t.heightAt(hit.x, hit.z) + 0.15;
    }
  });
  return { toggle, get on() { return on; }, rebind() { attach(); if (ring.parent !== ed.world.scene) ed.world.scene.add(ring); if (on) paint(); } };
}
