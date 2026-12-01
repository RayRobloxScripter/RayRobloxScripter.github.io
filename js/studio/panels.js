// Studio side panels: Explorer (every part), Properties (the selected part) and World (environment).
import { el, esc } from '../core/ui.js';
import { JOINT_TYPES, cleanJoint } from '../engine/joints.js';
import { GRAPHICS_NEEDS, graphicsNeed } from '../engine/gpu.js';
import { MATERIALS } from '../engine/materials.js';
import { SHAPES } from '../engine/parts.js';
import { BASES } from '../engine/world.js';

export function explorer(host, ed) {
  const render = () => {
    const parts = [...ed.world.parts.values()].filter(e => !e.data.locked).map(e => e.data);
    const q = (host.querySelector('#exFilter')?.value || '').toLowerCase();
    const list = host.querySelector('#exList') || (() => {
      host.innerHTML = `<div class="panel-head">Explorer <span class="row" style="gap:.3rem"><span class="dim" id="exCount"></span><button class="btn sm ghost" id="exNewFolder" title="New folder (puts the selected part in it)">📁＋</button></span></div>
        <div style="padding:.4rem"><input class="input" id="exFilter" placeholder="Filter parts" style="padding:.35rem .6rem;font-size:.83rem"></div><div class="panel-body" id="exList"></div>`;
      host.querySelector('#exFilter').oninput = render;
      host.querySelector('#exNewFolder').onclick = () => {
        const name = prompt('Folder name', 'Folder'); if (name === null) return;
        const f = ed.addFolder(name.trim() || 'Folder', ed.selected ? [ed.selected] : []);
        ed.selectFolder(f.id);
      };
      return host.querySelector('#exList');
    })();
    host.querySelector('#exCount').textContent = parts.length;
    list.innerHTML = '';
    const row = (p, indent) => {
      const it = el('div', { class: 'ex-item' + (p.id === ed.selected ? ' sel' : ''), title: p.name, style: indent ? { paddingLeft: '1.6rem' } : {} }, el('span', { class: 'sw', style: { background: p.color } }), el('span', { text: p.name }));
      it.onclick = () => ed.select(p.id);
      it.ondblclick = () => { ed.select(p.id); ed.focusSelected(); };
      return it;
    };
    // folders first
    const known = new Set(ed.folders.map(f => f.id));
    for (const f of ed.folders) {
      const inside = parts.filter(p => p.folder === f.id), shown = inside.filter(p => !q || p.name.toLowerCase().includes(q));
      if (q && !shown.length && !f.name.toLowerCase().includes(q)) continue;
      const head = el('div', { class: 'ex-item ex-folder' + (ed.folder === f.id ? ' sel' : '') + (ed.activeFolder === f.id ? ' active' : ''), title: 'Click to select the whole folder · new parts go into the selected folder' });
      const caret = el('span', { class: 'ex-caret', text: f.open || q ? '▾' : '▸' });
      caret.onclick = e => { e.stopPropagation(); ed.toggleFolder(f.id); };
      const acts = el('span', { class: 'ex-acts' });
      const btn = (t, title, fn) => { const b = el('button', { class: 'ex-act', title, text: t }); b.onclick = e => { e.stopPropagation(); fn(); }; acts.append(b); };
      btn('✎', 'Rename', () => { const n = prompt('Rename folder', f.name); if (n !== null) ed.renameFolder(f.id, n.trim()); });
      btn('⊟', 'Ungroup (keep the parts)', () => ed.removeFolder(f.id, false));
      btn('🗑', 'Delete the folder and everything in it', () => { if (confirm(`Delete “${f.name}” and the ${inside.length} parts in it?`)) ed.removeFolder(f.id, true); });
      head.append(caret, el('span', { text: '📁' }), el('span', { class: 'grow', text: f.name }), el('span', { class: 'dim small', text: String(inside.length) }), acts);
      head.onclick = () => ed.selectFolder(f.id);
      head.ondblclick = () => { ed.selectFolder(f.id); ed.focusSelected(); };
      list.append(head);
      if (f.open || q) shown.slice(0, 400).forEach(p => list.append(row(p, true)));
    }
    const loose = parts.filter(p => !p.folder || !known.has(p.folder)).filter(p => !q || p.name.toLowerCase().includes(q));
    loose.slice(0, 600).forEach(p => list.append(row(p, false)));
    if (loose.length > 600) list.append(el('div', { class: 'dim small', style: { padding: '.4rem' }, text: `…and ${loose.length - 600} more (use the filter)` }));
    host.querySelector('.ex-item.sel')?.scrollIntoView({ block: 'nearest' });
  };
  ed.addEventListener('select', render); ed.addEventListener('change', render);
  render();
}

const num = v => Math.round(Number(v) * 1000) / 1000;
// the settings for each kind of joint (see engine/joints.js)
function jointFields(j) {
  if (!j) return '<p class="dim small" style="padding:0 .7rem">Make this part spin (Motor), swing like a door (Hinge), hang and swing (Rope) or bounce players (Spring). Joints work when you play.</p>';
  const axis = (label = 'Axis') => `<div class="prop"><label>${label}</label><select class="input" data-joint="axis">${['x', 'y', 'z'].map(a => `<option ${j.axis === a ? 'selected' : ''}>${a}</option>`).join('')}</select></div>`;
  const range = (k, label, min, max, step) => `<div class="prop"><label>${label}</label><input type="range" min="${min}" max="${max}" step="${step}" data-joint="${k}" value="${j[k]}" title="${j[k]}"></div>`;
  if (j.type === 'motor') return axis('Spin around') + range('speed', 'Speed (°/s)', -720, 720, 15);
  if (j.type === 'hinge') return axis('Hinge axis') + range('limit', 'Swing limit (°)', 10, 180, 5) + `<div class="prop"><label>Swings shut</label><input type="checkbox" data-joint="close" ${j.close ? 'checked' : ''}></div><p class="dim small" style="padding:0 .7rem">Axis y = a door on its left edge (players push it open). x or z = a gate or trapdoor hanging from its top edge.</p>`;
  if (j.type === 'rope') return `<div class="prop"><label>Hang from</label><input class="input" data-joint="to" value="${esc(j.to || '')}" placeholder="(a point above it)" maxlength="40" title="Name of the part it hangs from"></div>` + range('length', 'Rope length', 0, 40, 0.5) + '<p class="dim small" style="padding:0 .7rem">Length 0 = from where it hangs now. Players can push it.</p>';
  if (j.type === 'spring') return range('bounce', 'Bounce', 0, 3, 0.1) + range('stiffness', 'Stiffness', 5, 80, 1);
  return '';
}
export function properties(host, ed) {
  const render = () => {
    const p = ed.part();
    if (!p && ed.folder) {
      const f = ed.folderOf(ed.folder), n = ed.partsIn(ed.folder).length;
      host.innerHTML = `<div class="panel-head">Folder</div><div class="panel-body props">
        <div class="prop"><label>Name</label><input class="input" id="fName" value="${esc(f?.name || '')}" maxlength="40"></div>
        <p class="dim small" style="padding:.2rem .7rem">${n} part${n === 1 ? '' : 's'} inside. Use Move or Rotate to move them all together. New parts you add go into this folder.</p>
        <div class="row" style="padding:.4rem .7rem;flex-wrap:wrap;gap:.4rem"><button class="btn sm ghost" id="fDup">Duplicate</button><button class="btn sm ghost" id="fUngroup">Ungroup</button><button class="btn sm danger" id="fDel">Delete folder</button></div></div>`;
      host.querySelector('#fName').onchange = e => ed.renameFolder(ed.folder, e.target.value.trim());
      host.querySelector('#fDup').onclick = () => ed.duplicateFolder(ed.folder);
      host.querySelector('#fUngroup').onclick = () => ed.removeFolder(ed.folder, false);
      host.querySelector('#fDel').onclick = () => { if (confirm(`Delete this folder and the ${n} parts in it?`)) ed.removeFolder(ed.folder, true); };
      return;
    }
    if (!p) { host.innerHTML = `<div class="panel-head">Properties</div><div class="panel-body dim small" style="padding:1rem">Select a part to edit it. Click a part in the world or in the Explorer (click it again, or Alt-click, to select its whole folder).</div>`; return; }
    const vec = (key, label, step = 0.5) => `<div class="prop"><label>${label}</label><div class="vec">${p[key].map((v, i) => `<input class="input" type="number" step="${step}" data-vec="${key}" data-i="${i}" value="${num(v)}">`).join('')}</div></div>`;
    const opt = (o, v) => Object.entries(o).map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${esc(l.label || l)}</option>`).join('');
    host.innerHTML = `<div class="panel-head">Properties <span class="dim">${esc(p.shape)}</span></div><div class="panel-body props">
      <div class="prop"><label>Name</label><input class="input" data-k="name" value="${esc(p.name)}" maxlength="40"></div>
      <div class="prop"><label>Folder</label><select class="input" id="pFolder"><option value="">(none)</option>${ed.folders.map(f => `<option value="${esc(f.id)}" ${f.id === p.folder ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select></div>
      <div class="prop-sec">Transform</div>${vec('pos', 'Position')}${vec('rot', 'Rotation', 15)}${vec('size', 'Size')}
      <div class="prop-sec">Appearance</div>
      <div class="prop"><label>Shape</label><select class="input" data-k="shape">${opt(Object.fromEntries(SHAPES.map(s => [s, s[0].toUpperCase() + s.slice(1)])), p.shape)}</select></div>
      <div class="prop"><label>Colour</label><input class="input" type="color" data-k="color" value="${esc(p.color)}" style="padding:0;height:32px"></div>
      <div class="prop"><label>Material</label><select class="input" data-k="material">${opt(MATERIALS, p.material)}</select></div>
      <div class="prop"><label>Transparency</label><input type="range" min="0" max="1" step="0.05" data-k="transparency" value="${p.transparency || 0}"></div>
      <div class="prop"><label>Reflectance</label><input type="range" min="0" max="1" step="0.05" data-k="reflectance" value="${p.reflectance || 0}"></div>
      <div class="prop"><label>Cast shadow</label><input type="checkbox" data-k="shadow" ${p.shadow !== false ? 'checked' : ''}></div>
      <div class="prop-sec">Behaviour</div>
      <div class="prop"><label>Anchored</label><input type="checkbox" data-k="anchored" ${p.anchored !== false ? 'checked' : ''}></div>
      <div class="prop"><label>Can collide</label><input type="checkbox" data-k="collide" ${p.collide !== false ? 'checked' : ''}></div>
      <div class="prop"><label>Kill on touch</label><input type="checkbox" data-k="kill" ${p.kill ? 'checked' : ''}></div>
      <div class="prop-sec">Joint</div>
      <div class="prop"><label>Type</label><select class="input" data-joint="type"><option value="">None</option>${Object.entries(JOINT_TYPES).map(([k, l]) => `<option value="${k}" ${p.joint?.type === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
      ${jointFields(cleanJoint(p.joint))}
      <div class="prop-sec">Light</div>
      <div class="prop"><label>Emits light</label><input type="checkbox" data-light="on" ${p.light ? 'checked' : ''}></div>
      ${p.light ? `<div class="prop"><label>Light colour</label><input class="input" type="color" data-light="color" value="${esc(p.light.color || '#ffd9a0')}" style="padding:0;height:32px"></div>
      <div class="prop"><label>Brightness</label><input type="range" min="1" max="200" step="1" data-light="intensity" value="${p.light.intensity ?? 25}"></div>
      <div class="prop"><label>Range</label><input type="range" min="2" max="80" step="1" data-light="range" value="${p.light.range ?? 18}"></div>` : ''}
    </div>`;
    host.querySelectorAll('[data-k]').forEach(i => i.onchange = () => {
      const k = i.dataset.k, v = i.type === 'checkbox' ? i.checked : i.type === 'range' ? Number(i.value) : i.value;
      ed.update(p.id, { [k]: k === 'name' ? (v.trim() || 'Part').slice(0, 40) : v });
    });
    host.querySelector('#pFolder').onchange = e => ed.moveToFolder(p.id, e.target.value || null);
    host.querySelectorAll('[data-vec]').forEach(i => i.onchange = () => {
      const k = i.dataset.vec, arr = [...ed.part()[k]]; arr[+i.dataset.i] = Number(i.value) || 0;
      if (k === 'size') arr[+i.dataset.i] = Math.max(0.05, arr[+i.dataset.i]);
      ed.update(p.id, { [k]: arr });
    });
    host.querySelectorAll('[data-joint]').forEach(i => i.onchange = () => {
      const k = i.dataset.joint, cur = cleanJoint(ed.part().joint) || {};
      if (k === 'type') return ed.update(p.id, { joint: i.value ? cleanJoint({ type: i.value }) : null });
      ed.update(p.id, { joint: cleanJoint({ ...cur, [k]: i.type === 'checkbox' ? i.checked : i.type === 'range' || i.type === 'number' ? Number(i.value) : i.value }) });
    });
    host.querySelectorAll('[data-light]').forEach(i => i.onchange = () => {
      const cur = ed.part().light, k = i.dataset.light;
      if (k === 'on') return ed.update(p.id, { light: i.checked ? { color: '#ffd9a0', intensity: 30, range: 20 } : null });
      ed.update(p.id, { light: { ...cur, [k]: i.type === 'range' ? Number(i.value) : i.value } });
    });
  };
  // keep the transform numbers live while dragging, without rebuilding the panel
  ed.addEventListener('frame', () => {
    const e = ed.world.parts.get(ed.selected); if (!e || !ed.gizmo.dragging) return;
    const m = e.mesh;
    host.querySelectorAll('[data-vec="pos"]').forEach((i, k) => { i.value = num(m.position.getComponent(k)); });
  });
  ed.addEventListener('select', render); ed.addEventListener('change', render);
  render();
}

export function worldPanel(host, ed, onRebuild) {
  const d = ed.world.def, env = d.env;
  host.innerHTML = `<div class="panel-head">World</div><div class="panel-body props">
    <div class="prop"><label>Ground</label><select class="input" id="wBase">${Object.entries(BASES).map(([k, l]) => `<option value="${k}" ${k === d.base ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <div class="prop"><label>Time of day</label><input type="range" id="wTime" min="0" max="24" step="0.1" value="${env.time ?? 14}"></div>
    <div class="prop"><label>Weather</label><select class="input" id="wWeather">${['clear', 'rain', 'snow', 'fireflies'].map(w => `<option ${w === env.weather ? 'selected' : ''}>${w}</option>`).join('')}</select></div>
    <div class="prop"><label>Fog</label><input type="range" id="wFog" min="0" max="4" step="0.1" value="${env.fog ?? 1}"></div>
    <div class="prop"><label>Gravity</label><input type="range" id="wGrav" min="4" max="60" step="1" value="${env.gravity ?? 24}"></div>
    <div class="prop"><label>Terrain seed</label><input class="input" type="number" id="wSeed" value="${env.seed ?? 7}"></div>
    <div class="prop"><label>Players need</label><select class="input" id="wGfx" title="Which graphics system players must use to join">${Object.entries(GRAPHICS_NEEDS).map(([k, l]) => `<option value="${k}" ${k === graphicsNeed(d) ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    <p class="dim small" style="padding:0 .7rem">Players using the other one see a message telling them to switch it in Settings → Graphics.</p>
    <p class="dim small" style="padding:.4rem .7rem">Changing the ground, weather or seed rebuilds the world (your parts are kept).</p>
  </div>`;
  const $ = s => host.querySelector(s);
  $('#wTime').oninput = e => { env.time = Number(e.target.value); ed.world.env.opts.time = env.time; ed.world.env.setTime(env.time); ed.changed(); };
  $('#wFog').oninput = e => { env.fog = Number(e.target.value); ed.world.env.opts.fog = env.fog; ed.world.env.applyFog(); ed.changed(); };
  $('#wGrav').onchange = e => { env.gravity = Number(e.target.value); ed.changed(); };
  $('#wGfx').onchange = e => { if (e.target.value === 'both') delete env.graphics; else env.graphics = e.target.value; ed.changed(); };
  const rebuild = () => { d.base = $('#wBase').value; env.weather = $('#wWeather').value; env.seed = Number($('#wSeed').value) || 7; onRebuild({ base: d.base, env, spawn: d.spawn }); };
  $('#wBase').onchange = rebuild; $('#wWeather').onchange = rebuild; $('#wSeed').onchange = rebuild;
}
