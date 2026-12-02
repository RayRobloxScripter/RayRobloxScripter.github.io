// Glass-cockpit displays, drawn on a canvas. The same drawings are used on the screens inside the helicopter and
// yacht and on the panel at the bottom of your screen, so they always agree.
const C = { bg: '#05080c', line: '#e9f1f7', dim: '#7c8b98', green: '#3ee08f', amber: '#ffb938', red: '#ff4d4d', cyan: '#54d6ff', mag: '#ff6bf0' };
const F = (g, px, w = 600) => { g.font = `${w} ${px}px ui-monospace, "SF Mono", Menlo, Consolas, monospace`; };
const txt = (g, s, x, y, px, color = C.line, align = 'center', w = 600) => { F(g, px, w); g.fillStyle = color; g.textAlign = align; g.textBaseline = 'middle'; g.fillText(s, x, y); };
const level = v => (v < 0.3 ? C.red : v < 0.65 ? C.amber : C.green);
const clip = (g, x, y, w, h, fn) => { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); fn(); g.restore(); };

// a moving number tape with a box around the current value
function tape(g, x, y, w, h, v, { step, per, right, unit, red, amber }) {
  clip(g, x, y, w, h, () => {
    g.fillStyle = 'rgba(8,14,20,.72)'; g.fillRect(x, y, w, h);
    const cy = y + h / 2, px = h / per;
    if (red != null) { const ry = cy - (red - v) * px; g.fillStyle = C.red; g.fillRect(right ? x : x + w - 4, Math.min(ry, y), 4, ry - y > 0 ? ry - y : 0); if (amber != null) { const ay = cy - (amber - v) * px; g.fillStyle = C.amber; g.fillRect(right ? x : x + w - 4, Math.max(y, ry), 4, Math.max(0, ay - Math.max(y, ry))); } }
    for (let n = Math.floor((v - per / 2) / step) * step; n <= v + per / 2 + step; n += step) {
      const ty = cy - (n - v) * px; g.strokeStyle = C.line; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(right ? x : x + w, ty); g.lineTo(right ? x + 8 : x + w - 8, ty); g.stroke();
      if (n >= 0 || right) txt(g, String(Math.round(n)), right ? x + 12 : x + w - 12, ty, h * 0.075, C.dim, right ? 'left' : 'right');
    }
    g.fillStyle = '#000'; g.strokeStyle = C.line; g.lineWidth = 2; const bh = h * 0.17;
    g.fillRect(x + 1, cy - bh / 2, w - 2, bh); g.strokeRect(x + 1, cy - bh / 2, w - 2, bh);
    txt(g, String(Math.round(v)), x + w / 2, cy + 1, h * 0.12, red != null && v > red ? C.red : C.line);
  });
  txt(g, unit, x + w / 2, y + h - h * 0.05, h * 0.055, C.cyan);
}
function heading(g, x, y, w, h, deg) {
  clip(g, x, y, w, h, () => {
    g.fillStyle = 'rgba(8,14,20,.72)'; g.fillRect(x, y, w, h);
    const px = w / 90;
    for (let d = Math.floor((deg - 45) / 10) * 10; d <= deg + 50; d += 10) {
      const tx = x + w / 2 + (d - deg) * px, n = ((d % 360) + 360) % 360;
      g.strokeStyle = C.line; g.lineWidth = 1.5; g.beginPath(); g.moveTo(tx, y); g.lineTo(tx, y + 6); g.stroke();
      if (n % 30 === 0) txt(g, { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[n] || String(n / 10), tx, y + h * 0.62, h * 0.42, n % 90 ? C.dim : C.line);
    }
    g.fillStyle = C.amber; g.beginPath(); g.moveTo(x + w / 2, y + 9); g.lineTo(x + w / 2 - 6, y); g.lineTo(x + w / 2 + 6, y); g.fill();
  });
}

// primary flight display: s = { pitch, roll (rad), speed (km/h), alt (m), agl (m), vs (m/s), hdg (deg), warn: [], hold }
export function pfd(g, x, y, w, h, s) {
  clip(g, x, y, w, h, () => {
    const cx = x + w / 2, cy = y + h * 0.5, deg = h / 52;
    g.save(); g.translate(cx, cy); g.rotate(-s.roll); g.translate(0, s.pitch * 57.3 * deg);
    const sky = g.createLinearGradient(0, -h, 0, 0); sky.addColorStop(0, '#0a3f86'); sky.addColorStop(1, '#3d8fdc'); g.fillStyle = sky; g.fillRect(-w * 2, -h * 4, w * 4, h * 4);
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#8a5a2b'); gr.addColorStop(1, '#4a2e14'); g.fillStyle = gr; g.fillRect(-w * 2, 0, w * 4, h * 4);
    g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(-w * 2, 0); g.lineTo(w * 2, 0); g.stroke();
    for (let p = -60; p <= 60; p += 5) { if (!p) continue; const l = p % 10 ? w * 0.05 : w * 0.11, py = -p * deg; g.beginPath(); g.moveTo(-l, py); g.lineTo(l, py); g.stroke(); if (p % 10 === 0) { txt(g, Math.abs(p), -l - 12, py, h * 0.05); txt(g, Math.abs(p), l + 12, py, h * 0.05); } }
    g.restore();
    // bank scale
    g.save(); g.translate(cx, cy); g.strokeStyle = '#fff'; g.lineWidth = 2; const R = h * 0.4;
    for (const a of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) { const t = a / 57.3; g.beginPath(); g.moveTo(Math.sin(t) * R, -Math.cos(t) * R); g.lineTo(Math.sin(t) * (R + (a % 30 ? 5 : 9)), -Math.cos(t) * (R + (a % 30 ? 5 : 9))); g.stroke(); }
    g.rotate(-s.roll); g.fillStyle = C.amber; g.beginPath(); g.moveTo(0, -R + 2); g.lineTo(-6, -R + 12); g.lineTo(6, -R + 12); g.fill(); g.restore();
    // aircraft symbol
    g.strokeStyle = '#000'; g.lineWidth = 7; const sym = () => { g.beginPath(); g.moveTo(cx - w * 0.15, cy); g.lineTo(cx - w * 0.06, cy); g.lineTo(cx - w * 0.06, cy + 8); g.moveTo(cx + w * 0.15, cy); g.lineTo(cx + w * 0.06, cy); g.lineTo(cx + w * 0.06, cy + 8); g.stroke(); };
    sym(); g.strokeStyle = C.amber; g.lineWidth = 3.5; sym(); g.fillStyle = C.amber; g.fillRect(cx - 3, cy - 3, 6, 6);
    const tw = w * 0.17, th = h * 0.7, ty = y + h * 0.1;
    tape(g, x, ty, tw, th, s.speed, { step: 20, per: 110, right: false, unit: 'KM/H', red: 280, amber: 245 });
    tape(g, x + w - tw - w * 0.05, ty, tw, th, s.alt, { step: 10, per: 70, right: true, unit: 'ALT M' });
    // vertical speed
    const vx = x + w - w * 0.045, vm = ty + th / 2, vy = vm - Math.max(-1, Math.min(1, s.vs / 12)) * th / 2; g.fillStyle = 'rgba(8,14,20,.72)'; g.fillRect(vx, ty, w * 0.045, th);
    g.fillStyle = s.vs < -5 && s.agl < 40 ? C.red : C.green; g.fillRect(vx + 3, Math.min(vm, vy), w * 0.045 - 6, Math.abs(vy - vm)); g.strokeStyle = C.line; g.beginPath(); g.moveTo(vx, vm); g.lineTo(vx + w * 0.045, vm); g.stroke();
    heading(g, x + w * 0.19, y + h * 0.87, w * 0.58, h * 0.13, s.hdg);
    if (s.agl < 150) { g.fillStyle = 'rgba(0,0,0,.7)'; g.fillRect(cx - w * 0.09, y + h * 0.71, w * 0.18, h * 0.11); txt(g, 'RA ' + s.agl.toFixed(s.agl < 10 ? 1 : 0), cx, y + h * 0.765, h * 0.07, s.agl < 5 ? C.amber : C.green); }
    if (s.hold) txt(g, 'HOVER HOLD', cx, y + h * 0.05, h * 0.06, C.green);
    (s.warn || []).slice(0, 2).forEach((t, i) => { if (Math.floor(performance.now() / 280) % 2) return; const bw = w * 0.56; g.fillStyle = C.red; g.fillRect(cx - bw / 2, y + h * (0.12 + i * 0.12), bw, h * 0.1); txt(g, t, cx, y + h * (0.17 + i * 0.12), h * 0.07, '#fff', 'center', 800); });
  });
}
function gauge(g, cx, cy, r, v, label, text, { green = [0.6, 1], red = 1.05, max = 1.2 } = {}) {
  const a0 = Math.PI * 0.75, a = k => a0 + Math.min(1, k / max) * Math.PI * 1.5, arc = (f, t, c) => { g.strokeStyle = c; g.beginPath(); g.arc(cx, cy, r, a(f), a(t)); g.stroke(); };
  g.lineWidth = r * 0.14; arc(0, max, '#26323d'); arc(green[0], green[1], C.green); if (red < max) arc(red, max, C.red);
  const t = a(Math.max(0, v)); g.strokeStyle = C.line; g.lineWidth = 3; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(t) * r * 0.95, cy + Math.sin(t) * r * 0.95); g.stroke();
  g.fillStyle = C.line; g.beginPath(); g.arc(cx, cy, 4, 0, 7); g.fill();
  txt(g, text, cx, cy + r * 0.52, r * 0.36, v > red || (green[0] > 0.5 && v < green[0] && v > 0.05) ? C.amber : C.line); txt(g, label, cx, cy + r * 0.92, r * 0.28, C.cyan);
}
const bar = (g, x, y, w, h, v, label, color) => { g.fillStyle = '#26323d'; g.fillRect(x, y, w, h); g.fillStyle = color || level(v); g.fillRect(x, y, w * Math.max(0, Math.min(1, v)), h); txt(g, label, x - 6, y + h / 2 + 1, h * 1.15, C.dim, 'right'); txt(g, Math.round(v * 100) + '%', x + w + 5, y + h / 2 + 1, h * 1.1, C.line, 'left'); };

// engine & systems: s = { rotor, torque, fuel, coll, engine: 'OFF|START|RUN|FAIL', parts: { hull, engine, rotor, tail, skids } }
export function heliSystems(g, x, y, w, h, s) {
  g.fillStyle = C.bg; g.fillRect(x, y, w, h);
  const r = Math.min(w * 0.15, h * 0.2);
  gauge(g, x + w * 0.18, y + h * 0.24, r, s.rotor, 'ROTOR', Math.round(s.rotor * 100) + '%', { green: [0.9, 1.04], red: 1.08 });
  gauge(g, x + w * 0.5, y + h * 0.24, r, s.torque, 'TORQUE', Math.round(s.torque * 100) + '%', { green: [0, 1], red: 1.02 });
  gauge(g, x + w * 0.82, y + h * 0.24, r, s.fuel, 'FUEL', Math.round(s.fuel * 100) + '%', { green: [0.2, 1], red: 2, max: 1 });
  // the helicopter from the side, each part in its own health colour
  const ox = x + w * 0.24, oy = y + h * 0.73, u = w * 0.036, P = s.parts, fill = (k, fn) => { g.fillStyle = level(P[k]); g.beginPath(); fn(); g.fill(); };
  fill('hull', () => { g.ellipse(ox + u * 0.8, oy, u * 2.7, u * 1.35, 0, 0, 7); }); fill('tail', () => { g.moveTo(ox - u * 1.2, oy - u * 0.8); g.lineTo(ox - u * 5.2, oy - u * 0.9); g.lineTo(ox - u * 5.6, oy - u * 2); g.lineTo(ox - u * 4.7, oy - u * 0.9); g.lineTo(ox - u * 1.2, oy + u * 0.3); });
  fill('engine', () => g.rect(ox - u * 1.1, oy - u * 1.9, u * 2.4, u * 0.75)); fill('rotor', () => g.rect(ox - u * 4, oy - u * 2.5, u * 9, u * 0.3)); fill('skids', () => g.rect(ox - u * 1.6, oy + u * 1.9, u * 4.6, u * 0.3));
  [['hull', 'HULL'], ['engine', 'ENG'], ['rotor', 'ROTR'], ['tail', 'TAIL'], ['skids', 'SKID']].forEach(([k, l], i) => bar(g, x + w * 0.66, y + h * (0.53 + i * 0.09), w * 0.2, h * 0.045, P[k], l));
  txt(g, 'ENGINE ' + s.engine, x + w * 0.24, y + h * 0.94, h * 0.06, s.engine === 'RUN' ? C.green : s.engine === 'FAIL' ? C.red : C.amber);
}

// yacht: s = { knots, hdg, rudder, throttle, rpm, fuel, depth, hull, anchor, lights, blips: [{x, z, c}] (metres, boat space), land: fn(x, z) → metres above water }
export function yachtHelm(g, x, y, w, h, s) {
  g.fillStyle = C.bg; g.fillRect(x, y, w, h);
  const cx = x + w * 0.26, cy = y + h * 0.52, R = Math.min(w * 0.23, h * 0.42), range = 260;
  clip(g, x, y, w * 0.52, h, () => {
    g.save(); g.beginPath(); g.arc(cx, cy, R, 0, 7); g.clip(); g.fillStyle = '#04231c'; g.fillRect(x, y, w, h);
    if (s.land) { const n = 26, c = R * 2 / n; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const lx = (i + 0.5 - n / 2) * c, ly = (j + 0.5 - n / 2) * c, d = s.land(lx / R * range, -ly / R * range); if (d > -3) { g.fillStyle = d > 0 ? '#b98a2e' : '#1d5f7a'; g.fillRect(cx + lx - c / 2, cy + ly - c / 2, c + 1, c + 1); } } }
    const a = performance.now() / 900 % 6.283; g.fillStyle = 'rgba(62,224,143,.12)'; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R, a - 0.6, a); g.fill();
    g.strokeStyle = 'rgba(62,224,143,.45)'; g.lineWidth = 1; for (const k of [1 / 3, 2 / 3, 1]) { g.beginPath(); g.arc(cx, cy, R * k, 0, 7); g.stroke(); } g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy - R); g.stroke();
    for (const b of s.blips || []) { const bx = cx + b.x / range * R, by = cy - b.z / range * R; g.fillStyle = b.c || C.amber; g.beginPath(); g.arc(bx, by, 3.5, 0, 7); g.fill(); }
    g.fillStyle = C.line; g.beginPath(); g.moveTo(cx, cy - 8); g.lineTo(cx - 4, cy + 6); g.lineTo(cx + 4, cy + 6); g.fill(); g.restore();
    txt(g, `RADAR ${range} M`, x + 8, y + h * 0.06, h * 0.055, C.cyan, 'left');
  });
  heading(g, x + w * 0.54, y + h * 0.02, w * 0.44, h * 0.14, s.hdg);
  txt(g, s.knots.toFixed(1), x + w * 0.64, y + h * 0.32, h * 0.2); txt(g, 'KNOTS', x + w * 0.64, y + h * 0.46, h * 0.06, C.cyan);
  txt(g, s.depth == null ? '---' : s.depth.toFixed(1), x + w * 0.87, y + h * 0.32, h * 0.2, s.depth != null && s.depth < 3 ? C.red : C.line); txt(g, 'DEPTH M', x + w * 0.87, y + h * 0.46, h * 0.06, C.cyan);
  // engine order telegraph + rudder
  const ty = y + h * 0.58, tw = w * 0.42, tx = x + w * 0.55; g.fillStyle = '#26323d'; g.fillRect(tx, ty, tw, h * 0.05); g.fillStyle = s.throttle < 0 ? C.amber : C.green; g.fillRect(tx + tw * 0.25, ty, tw * 0.75 * Math.max(0, s.throttle), h * 0.05); if (s.throttle < 0) g.fillRect(tx + tw * 0.25 * (1 + s.throttle), ty, -tw * 0.25 * s.throttle, h * 0.05);
  txt(g, 'ASTERN', tx, ty - h * 0.035, h * 0.045, C.dim, 'left'); txt(g, 'AHEAD', tx + tw, ty - h * 0.035, h * 0.045, C.dim, 'right');
  const ry = y + h * 0.72; g.fillStyle = '#26323d'; g.fillRect(tx, ry, tw, h * 0.05); g.fillStyle = C.cyan; g.fillRect(tx + tw / 2 - Math.max(0, s.rudder) * tw / 2, ry, Math.abs(s.rudder) * tw / 2, h * 0.05); g.fillStyle = C.line; g.fillRect(tx + tw / 2 - 1, ry - 3, 2, h * 0.05 + 6); txt(g, 'RUDDER', tx, ry - h * 0.035, h * 0.045, C.dim, 'left');
  bar(g, x + w * 0.62, y + h * 0.83, w * 0.1, h * 0.045, s.fuel, 'FUEL'); bar(g, x + w * 0.86, y + h * 0.83, w * 0.07, h * 0.045, s.hull, 'HULL');
  txt(g, s.anchor ? '⚓ ANCHORED' : 'UNDER WAY', x + w * 0.76, y + h * 0.945, h * 0.06, s.anchor ? C.amber : C.green);
}
