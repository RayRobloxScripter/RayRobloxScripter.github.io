// World Import / Export: a whole world in one file — parts and models, the room script, screen UI (clickable
// buttons included), starter tools, joints, terrain sculpt/paint, and world + room settings.
//
// .json  { "playerr": 1, "room": {name, desc, maxPlayers}, "base": "baseplate", "env": {time, weather, fog, gravity,
//          sculpt, paint}, "spawn": [x,y,z], "parts": [{name, shape, pos, size, color, material, rot, model, joint,
//          light, kill, anchored, collide, transparency, reflectance, car, heli, pad, yacht}], "script": "…", "gui": [{name, type, text,
//          x, y, w, h, …}], "tools": ["sword", …] }                      ← what Export makes
// .js    the same world written as code, run in a locked-down worker (no page, no network, 5 seconds max):
//          world.room({ name: 'Coin Rush', maxPlayers: 12 }); world.ground('island'); world.env({ time: 18 });
//          world.model('House', () => { world.part({ name: 'Wall', pos: [0, 1.5, 0], size: [8, 3, 0.4], material: 'brick' }); });
//          for (let i = 0; i < 10; i++) world.part({ name: 'Coin', shape: 'cylinder', pos: [i * 3, 1.5, 0], size: [1.2, 0.2, 1.2], color: '#ffd34d', material: 'gold' });
//          world.ui({ name: 'Score', type: 'label', text: 'Coins: 0', x: 2, y: 2, w: 20, h: 6 }); world.tool('sword');
//          world.script(() => { game.onTouch('Coin', (p, part) => part.destroy()); });   // or a string
import { el, esc, toast, modal } from '../core/ui.js';
import { partFromSpec } from './ai-studio.js';
import { cleanGuiList } from '../core/gui.js';
import { cleanTool, TOOL_KINDS, MAX_TOOLS } from '../engine/tools.js';
import { BASES } from '../engine/world.js';
import { newPartId } from '../engine/parts.js';

const MAX_PARTS = 5000;

/* ---------- export ---------- */
export function exportWorld(ed, meta, script) {
  const w = ed.world, d = w.def, folders = new Map((d.folders || []).map(f => [f.id, f.name]));
  const parts = [...w.parts.values()].filter(e => !e.data.locked).map(e => {
    const { id, folder, _vy, ...p } = e.data;
    return folder && folders.has(folder) ? { ...p, model: folders.get(folder) } : p;
  });
  const out = { playerr: 1, room: { name: meta.name, desc: meta.desc || '', maxPlayers: meta.maxPlayers }, base: d.base, env: d.env, spawn: d.spawn, parts, script, gui: d.gui || [], tools: d.tools || [] };
  const blob = new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: (meta.name || 'world').replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() + '.playerr.json' });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* ---------- running a .js world file safely ---------- */
const WORKER = `'use strict';
for (const k of ['fetch','XMLHttpRequest','WebSocket','EventSource','importScripts','indexedDB','caches','Worker','BroadcastChannel','navigator','location','Request','Response'])
  { try { Object.defineProperty(self, k, { value: undefined, writable: false, configurable: false }); } catch {} }
onmessage = e => {
  const out = { parts: [], gui: [], tools: [], env: {} }; let model = null;
  const fnBody = f => { const s = String(f); return typeof f === 'function' ? s.slice(s.indexOf('{') + 1, s.lastIndexOf('}')) : s; };
  const world = {
    room(o) { out.room = { ...(out.room || {}), ...o }; return world; },
    ground(b) { out.base = String(b); return world; }, base(b) { out.base = String(b); return world; },
    env(o) { Object.assign(out.env, o); return world; }, spawn(p) { out.spawn = p; return world; },
    part(o) { const p = { ...o }; if (model && !p.model) p.model = model; out.parts.push(p); return p; },
    model(name, fn) { const prev = model; model = String(name); try { fn && fn(); } finally { model = prev; } return world; },
    ui(o) { out.gui.push({ ...o }); return world; }, tool(t) { out.tools.push(t); return world; },
    script(s) { out.script = fnBody(s); return world; },
    load(obj) { Object.assign(out, obj); return world; },
  };
  try {
    const exportsObj = {};
    const ret = new Function('world', 'exports', e.data)(world, exportsObj);
    const obj = ret && typeof ret === 'object' ? ret : exportsObj.default;
    if (obj && typeof obj === 'object') Object.assign(out, obj);
    postMessage({ ok: true, world: JSON.parse(JSON.stringify(out)) });
  } catch (err) { postMessage({ ok: false, error: String(err && err.message || err) }); }
};`;
function runWorldJs(code) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }));
    const w = new Worker(url); URL.revokeObjectURL(url);
    const timer = setTimeout(() => { w.terminate(); reject(new Error('The world file took too long (more than 5 seconds).')); }, 5000);
    w.onmessage = e => { clearTimeout(timer); w.terminate(); e.data.ok ? resolve(e.data.world) : reject(new Error('Error in the world file: ' + e.data.error)); };
    w.onerror = e => { clearTimeout(timer); w.terminate(); e.preventDefault(); reject(new Error('Error in the world file: ' + (e.message || 'it couldn’t run'))); };
    // strip ES-module wrappers so simple "export default {...}" files work too
    w.postMessage(String(code).replace(/^\s*export\s+default\s+/m, 'return ').replace(/^\s*import\s.*$/gm, ''));
  });
}

/* ---------- reading + cleaning a world ---------- */
export async function readWorldFile(file) {
  if (file.size > 8e6) throw new Error('That file is too big (over 8 MB).');
  const text = await file.text();
  let raw;
  if (/\.json$/i.test(file.name) || /^\s*\{/.test(text)) { try { raw = JSON.parse(text); } catch (e) { throw new Error('That JSON file has a mistake in it: ' + e.message); } }
  else raw = await runWorldJs(text);
  return cleanWorld(raw);
}
export function cleanWorld(raw) {
  if (!raw || typeof raw !== 'object') throw new Error('That file doesn’t contain a world.');
  const list = Array.isArray(raw.parts) ? raw.parts : Object.values(raw.parts || {});
  if (list.length > MAX_PARTS) throw new Error(`That world has ${list.length} parts — the most a room can have is ${MAX_PARTS}.`);
  const models = new Map(), parts = [];
  for (const o of list) {
    if (!o || typeof o !== 'object') continue;
    const p = partFromSpec(o);
    const m = o.model ? String(o.model).slice(0, 40) : null;
    if (m) { if (!models.has(m)) models.set(m, 'f' + newPartId().slice(-8)); p.folder = models.get(m); }
    parts.push(p);
  }
  const env = raw.env && typeof raw.env === 'object' ? { ...raw.env } : {};
  for (const k of ['sculpt', 'paint']) if (env[k] && (typeof env[k] !== 'object' || typeof env[k].d !== 'object')) delete env[k];
  const tools = (Array.isArray(raw.tools) ? raw.tools : []).map(t => (typeof t === 'string' ? (TOOL_KINDS[t] ? cleanTool(t) : null) : cleanTool(t))).filter(Boolean).slice(0, MAX_TOOLS);
  const room = raw.room || {};
  return {
    room: { name: room.name ? String(room.name).slice(0, 50) : null, desc: room.desc != null ? String(room.desc).slice(0, 1000) : null, maxPlayers: room.maxPlayers ? Math.max(1, Math.min(30, Math.round(Number(room.maxPlayers) || 20))) : null },
    base: BASES[raw.base] ? raw.base : null, env, spawn: Array.isArray(raw.spawn) && raw.spawn.length === 3 ? raw.spawn.map(Number) : null,
    parts, folders: [...models].map(([name, id]) => ({ id, name, open: false })),
    script: typeof raw.script === 'string' ? raw.script.slice(0, 100000) : null,
    gui: cleanGuiList(raw.gui || []), tools,
  };
}

/* ---------- the Import button ---------- */
// hooks: { getScript, setScript, getMeta, setMeta, rebuild(def), refreshUi, changed }
export function importDialog(ed, hooks) {
  const inp = el('input', { type: 'file', accept: '.json,.js,.mjs,application/json,text/javascript', class: 'hide' });
  document.body.append(inp);
  inp.onchange = async () => {
    const f = inp.files[0]; inp.remove(); if (!f) return;
    let w;
    try { w = await readWorldFile(f); } catch (e) { toast(e.message, { kind: 'bad' }); return; }
    const scriptLines = w.script ? w.script.split('\n').length : 0;
    const body = el('div', { html: `<p style="margin-top:0"><b>${esc(w.room.name || f.name)}</b></p>
      <ul class="imp-sum">
        <li>🧱 ${w.parts.length} part${w.parts.length === 1 ? '' : 's'}${w.folders.length ? ` in ${w.folders.length} model${w.folders.length === 1 ? '' : 's'} (${esc(w.folders.slice(0, 6).map(x => x.name).join(', '))}${w.folders.length > 6 ? '…' : ''})` : ''}</li>
        ${w.script ? `<li>📜 a script (${scriptLines} lines)</li>` : ''}${w.gui.length ? `<li>🖼️ ${w.gui.length} screen UI item${w.gui.length === 1 ? '' : 's'}${w.gui.some(g => g.type === 'button') ? ' (with clickable buttons)' : ''}</li>` : ''}
        ${w.tools.length ? `<li>🗡️ ${w.tools.length} starter tool${w.tools.length === 1 ? '' : 's'}</li>` : ''}${w.base ? `<li>🌍 ground: ${esc(BASES[w.base])}</li>` : ''}
        ${w.env.sculpt || w.env.paint ? '<li>⛰ sculpted / painted terrain</li>' : ''}${w.parts.some(p => p.joint) ? '<li>⚙️ joints (motors, hinges, ropes, springs)</li>' : ''}
      </ul>
      <label class="row" style="gap:.5rem;margin-top:.6rem"><input type="radio" name="imode" value="replace" checked> <span><b>Replace this room</b> with it</span></label>
      <label class="row" style="gap:.5rem;margin-top:.35rem"><input type="radio" name="imode" value="add"> <span><b>Add it</b> into this room (keeps what's here)</span></label>
      <p class="dim small">You can take it back with Undo (parts) — or just don't save.</p>` });
    const ok = await modal({ title: '📥 Import world', body, actions: [{ label: 'Cancel', value: false }, { label: 'Import', primary: true, value: true, onClick: () => body.querySelector('[name=imode]:checked').value }] });
    if (!ok) return;
    await applyImport(ed, hooks, w, ok === 'replace');
    toast(`Imported ${w.parts.length} parts${w.script ? ' and a script' : ''}`, { kind: 'good' });
  };
  inp.click();
}
async function applyImport(ed, hooks, w, replace) {
  const def = ed.world.def;
  ed.snapshot();
  if (replace) {
    const env = { ...(w.base ? {} : def.env), ...w.env };
    if (w.script != null) hooks.setScript(w.script);
    const m = hooks.getMeta(); hooks.setMeta({ ...m, ...Object.fromEntries(Object.entries(w.room).filter(([, v]) => v != null)) });
    await hooks.rebuild({ base: w.base || def.base, env, spawn: w.spawn || def.spawn, parts: w.parts, folders: w.folders, gui: w.gui, tools: w.tools });
    hooks.refreshUi?.();
  } else {
    // add: new models get their own folders; UI and tools are merged; a script is added under the room's own
    for (const f of w.folders) ed.folders.push(f);
    for (const p of w.parts) ed.world.addPart(p);
    const names = new Set((def.gui ||= []).map(g => g.name));
    for (const g of w.gui) if (!names.has(g.name)) def.gui.push(g);
    def.tools = def.tools || [];
    for (const t of w.tools) if (!def.tools.some(x => x.name === t.name) && def.tools.length < MAX_TOOLS) def.tools.push(t);
    if (w.script) hooks.setScript((hooks.getScript().trim() ? hooks.getScript().trimEnd() + '\n\n// ---- imported ----\n' : '') + w.script);
    if (w.env.sculpt || w.env.paint || w.base) toast('The imported ground and terrain were skipped (Add keeps this room’s ground).');
    hooks.refreshUi?.(); hooks.changed();
  }
}
