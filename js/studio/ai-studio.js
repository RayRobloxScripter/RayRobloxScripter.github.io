// AI Studio: describe a game and Dash builds it in front of you. Dash's reply streams in; every "@command"
// line (a part, a model, a rename, world / room settings, UI, tools) is applied the moment it arrives, and a
// ```js block becomes the room script, typed into the Script tab live. When Dash writes a script, Studio checks
// it for syntax errors and test-runs it in a sandbox; the results go back to Dash, which fixes what broke.
import * as THREE from 'three';
import { el, esc, toast } from '../core/ui.js';
import { CONFIG, OFFLINE } from '../core/config.js';
import { ME } from '../core/auth.js';
import { defaults, SHAPES } from '../engine/parts.js';
import { MATERIALS } from '../engine/materials.js';
import { cleanGui, MAX_GUI } from '../core/gui.js';
import { TOOL_KINDS, MAX_TOOLS, cleanTool } from '../engine/tools.js';
import { GRAPHICS_NEEDS } from '../engine/gpu.js';
import { cleanJoint } from '../engine/joints.js';

const AsyncFunction = (async () => {}).constructor;
const MAX_FIX_ROUNDS = 3, MAX_PARTS_PER_TURN = 400;
const BASES = ['baseplate', 'island', 'alpine', 'desert', 'ocean', 'city', 'void'];
const WEATHER = ['clear', 'rain', 'snow', 'fireflies'];
const num = (v, d, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
const vec3 = (v, d, lo, hi) => (Array.isArray(v) && v.length === 3 ? v.map((x, i) => Math.round(num(x, d[i], lo, hi) * 1000) / 1000) : d);
const color = (v, d) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : /^#[0-9a-f]{3}$/i.test(v || '') ? '#' + [...v.slice(1)].map(c => c + c).join('') : d);
const name = (v, d) => (String(v ?? '').trim().replace(/[^\w .:'-]/g, '').slice(0, 40) || d);

/* ---------------- what Dash sees about the room ---------------- */
function describe(ed, hooks) {
  const w = ed.world, d = w.def, env = d.env || {}, meta = hooks.getMeta();
  const folders = new Map((d.folders || []).map(f => [f.id, f.name]));
  const r = n => Math.round(n * 10) / 10;
  const parts = [...w.parts.values()].filter(e => !e.data.locked).map(e => e.data);
  const lines = [`Room "${meta.name}" — ${meta.desc || 'no description'} · max ${meta.maxPlayers} players`,
    `World: base ${d.base}, time ${env.time ?? 14}, weather ${env.weather || 'clear'}, fog ${env.fog ?? 1}, gravity ${env.gravity ?? 24}, players need ${env.graphics || 'both'}`,
    w.terrain ? `Terrain: ground height varies (use "onGround":true). Height at 0,0 is ${r(w.terrain.heightAt(0, 0))}.` : 'Ground: flat, top at y = 0.',
    `Parts (${parts.length}${parts.length > 160 ? ', first 160' : ''}) as name | shape | pos | size | colour | material | model:`];
  for (const p of parts.slice(0, 160)) lines.push(`${p.name} | ${p.shape} | ${p.pos.map(r)} | ${p.size.map(r)} | ${p.color} | ${p.material}${p.folder ? ' | ' + (folders.get(p.folder) || '') : ''}`);
  if (folders.size) lines.push('Models: ' + [...folders.values()].join(', '));
  if ((d.gui || []).length) lines.push('Screen UI: ' + d.gui.map(g => `${g.name} (${g.type})`).join(', '));
  if ((d.tools || []).length) lines.push('Starter tools: ' + d.tools.map(t => t.name).join(', '));
  const code = hooks.getScript();
  lines.push('Room script:\n```js\n' + (code.length > 9000 ? code.slice(0, 9000) + '\n// …(cut)' : code) + '\n```');
  return lines.join('\n');
}

/* ---------------- applying commands ---------------- */
class Applier {
  constructor(ed, hooks, ui) {
    this.ed = ed; this.h = hooks; this.ui = ui;
    this.models = new Map();        // model name → folder id (this turn + existing)
    for (const f of ed.folders) this.models.set(f.name, f.id);
    this.added = 0; this.rebuild = null; this.changed = new Set(); this.recent = [];
  }
  ground(x, z) { const t = this.ed.world.terrain; return t ? t.heightAt(x, z) : 0; }
  folderFor(model, create = true) {
    if (!model) return null;
    const m = name(model, 'Model');
    if (this.models.has(m) && this.ed.folderOf(this.models.get(m))) return this.models.get(m);
    if (!create) return null;
    const f = this.ed.addFolder(m); f.open = false; this.models.set(m, f.id); return f.id;
  }
  partsNamed(o) {
    const fid = o.model ? this.folderFor(o.model, false) : null;
    if (o.model && !fid) return [];
    const list = [...this.ed.world.parts.values()].filter(e => !e.data.locked && (!o.name || e.data.name === o.name) && (!o.model || e.data.folder === fid));
    return o.all === false ? list.slice(0, 1) : list;            // every part with that name, unless "all": false
  }
  props(o, base) {
    const p = {};
    if (o.shape && SHAPES.includes(o.shape)) p.shape = o.shape;
    if (o.pos) p.pos = vec3(o.pos, base?.pos || [0, 2, 0], -5000, 5000);
    if (o.rot) p.rot = vec3(o.rot, [0, 0, 0], -360, 360);
    if (o.size) p.size = vec3(o.size, base?.size || [4, 1.2, 2], 0.05, 2000);
    if (o.color) p.color = color(o.color, base?.color || '#a3a2a5');
    if (o.material && MATERIALS[o.material]) p.material = o.material;
    for (const k of ['transparency', 'reflectance']) if (o[k] != null) p[k] = num(o[k], 0, 0, 1);
    for (const k of ['anchored', 'collide', 'kill', 'shadow', 'car', 'heli', 'pad', 'yacht']) if (o[k] != null) p[k] = !!o[k];
    if (o.light === null || o.light === false) p.light = null;
    else if (o.light && typeof o.light === 'object') p.light = { color: color(o.light.color, '#ffd9a0'), intensity: num(o.light.intensity, 30, 0, 200), range: num(o.light.range, 20, 1, 120) };
    if (o.joint !== undefined) p.joint = cleanJoint(o.joint);     // motor / hinge / rope / spring (engine/joints.js)
    return p;
  }
  apply(cmd, o) {
    const ed = this.ed, W = ed.world, def = W.def;
    switch (cmd) {
      case 'model': {
        const fid = this.folderFor(o.name || 'Model');
        if (o.rename) { ed.renameFolder(fid, name(o.rename, 'Model')); this.models.set(name(o.rename, 'Model'), fid); }
        return { icon: '📦', text: o.name || 'Model' };
      }
      case 'part': {
        if (this.added >= MAX_PARTS_PER_TURN) return null;
        const shape = SHAPES.includes(o.shape) ? o.shape : 'box';
        const p = { ...defaults(shape), ...this.props(o, null) };
        if (o.car) Object.assign(p, { shape: 'box', car: true, size: o.size ? p.size : [2.3, 1.1, 4.6], material: p.material === 'plastic' ? 'smooth' : p.material });
        if (o.heli) Object.assign(p, { shape: 'box', size: [2.4, 3.2, 10] }); if (o.yacht) Object.assign(p, { shape: 'box', size: [8.8, 9, 44] }); if (o.pad) Object.assign(p, { size: o.size ? p.size : [11, 0.3, 11], material: 'concrete' });
        p.name = name(o.name, p.name);
        if (o.onGround) p.pos[1] = this.ground(p.pos[0], p.pos[2]) + p.size[1] / 2;
        const fid = this.folderFor(o.model);
        if (fid) p.folder = fid;
        const entry = W.addPart(p);
        this.added++; this.pop(entry.mesh); this.recent.push(entry.mesh.position.clone());
        return { icon: shape === 'spawn' ? '⊕' : p.light ? '💡' : p.car ? '🚗' : '🧱', text: p.name };
      }
      case 'set': {
        if (!o.name && !o.model) return { icon: '⚠', text: '@set needs a name', bad: true };
        const list = this.partsNamed({ name: o.name, model: o.model, all: o.all });
        if (!list.length) return { icon: '⚠', text: `no part named ${o.name || '?'}`, bad: true };
        const props = this.props(o, list[0].data);
        if (o.rename) props.name = name(o.rename, list[0].data.name);
        if (o.onGround && props.pos) props.pos[1] = this.ground(props.pos[0], props.pos[2]) + (props.size || list[0].data.size)[1] / 2;
        if (o.model && o.moveTo) { const fid = this.folderFor(o.moveTo); props.folder = fid; }
        for (const e of list) { const n = W.updatePart(e.data.id, { ...props }); if (n) this.flash(n.mesh); }
        return { icon: o.rename ? '✏️' : '🎨', text: o.rename ? `${o.name} → ${props.name}` : `${o.name}${list.length > 1 ? ' ×' + list.length : ''}` };
      }
      case 'delete': {
        if (o.model && !o.name) { const fid = this.folderFor(o.model, false); if (!fid) return { icon: '⚠', text: `no model ${o.model}`, bad: true }; ed.removeFolder(fid, true); this.models.delete(o.model); return { icon: '🗑', text: o.model }; }
        const list = this.partsNamed({ name: o.name, model: o.model, all: o.all !== false });
        list.forEach(e => W.removePart(e.data.id));
        if (list.some(e => e.data.id === ed.selected)) ed.select(null);
        return list.length ? { icon: '🗑', text: o.name + (list.length > 1 ? ' ×' + list.length : '') } : { icon: '⚠', text: `no part named ${o.name}`, bad: true };
      }
      case 'renamemodel': {
        const fid = this.folderFor(o.name, false); if (!fid) return { icon: '⚠', text: `no model ${o.name}`, bad: true };
        const to = name(o.to, o.name); ed.renameFolder(fid, to); this.models.delete(o.name); this.models.set(to, fid);
        return { icon: '✏️', text: `${o.name} → ${to}` };
      }
      case 'world': {
        const env = def.env ||= {}, out = [];
        if (o.time != null) { env.time = num(o.time, 14, 0, 24); W.env.opts.time = env.time; W.env.setTime(env.time); out.push('time ' + env.time); }
        if (o.fog != null) { env.fog = num(o.fog, 1, 0, 4); W.env.opts.fog = env.fog; W.env.applyFog(); out.push('fog'); }
        if (o.gravity != null) { env.gravity = num(o.gravity, 24, 4, 60); out.push('gravity ' + env.gravity); }
        if (o.graphics && GRAPHICS_NEEDS[o.graphics]) { if (o.graphics === 'both') delete env.graphics; else env.graphics = o.graphics; out.push('players need ' + GRAPHICS_NEEDS[o.graphics]); }
        // ground and weather rebuild the whole world: done once, when Dash finishes
        if (o.base && BASES.includes(o.base) && o.base !== def.base) { this.rebuild = { ...(this.rebuild || {}), base: o.base }; out.push('ground ' + o.base); }
        if (o.weather && WEATHER.includes(o.weather) && o.weather !== env.weather) { this.rebuild = { ...(this.rebuild || {}), weather: o.weather }; out.push(o.weather); }
        this.changed.add('world');
        return { icon: '🌍', text: out.join(', ') || 'world' };
      }
      case 'room': {
        const m = this.h.getMeta(), next = { ...m };
        if (o.name) next.name = String(o.name).slice(0, 50);
        if (o.desc != null) next.desc = String(o.desc).slice(0, 1000);
        if (o.maxPlayers != null) next.maxPlayers = Math.round(num(o.maxPlayers, 20, 1, 30));
        this.h.setMeta(next);
        return { icon: '🏷️', text: next.name };
      }
      case 'ui': {
        const list = def.gui = (def.gui || []);
        const i = list.findIndex(g => g.name === o.name);
        if (i < 0 && list.length >= MAX_GUI) return null;
        const g = cleanGui({ ...(i >= 0 ? list[i] : {}), ...o, name: name(o.name, 'UI') });
        if (i >= 0) list[i] = g; else list.push(g);
        this.changed.add('ui');
        return { icon: '🖼️', text: g.name };
      }
      case 'tool': {
        const list = def.tools = (def.tools || []).map(cleanTool);
        if (!TOOL_KINDS[o.kind] || o.kind === 'custom' || list.some(t => t.kind === o.kind) || list.length >= MAX_TOOLS) return null;
        list.push(cleanTool(o.kind)); this.changed.add('ui');
        return { icon: TOOL_KINDS[o.kind].icon, text: TOOL_KINDS[o.kind].name };
      }
      case 'look': {
        const p = vec3(o.pos, [0, 0, 0], -5000, 5000);
        this.h.lookAt?.(new THREE.Vector3(...p)); return null;
      }
    }
    return { icon: '⚠', text: `unknown command @${cmd}`, bad: true };
  }
  // new parts grow in; changed parts blink
  pop(mesh) {
    const t0 = performance.now(); mesh.scale.setScalar(0.01);
    const step = () => { const k = Math.min(1, (performance.now() - t0) / 260); mesh.scale.setScalar(k < 1 ? 1 - (1 - k) ** 3 + Math.sin(k * Math.PI) * 0.08 : 1); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }
  flash(mesh) {
    const t0 = performance.now();
    const step = () => { const k = Math.min(1, (performance.now() - t0) / 300); mesh.scale.setScalar(1 + Math.sin(k * Math.PI) * 0.06); if (k < 1) requestAnimationFrame(step); else mesh.scale.setScalar(1); };
    requestAnimationFrame(step);
  }
}

// one part from a spec ({name, shape, pos, size, color, material, rot, joint, light, …}), cleaned — used by World Import
export function partFromSpec(o) {
  const shape = SHAPES.includes(o.shape) ? o.shape : 'box';
  const p = { ...defaults(shape), ...Applier.prototype.props.call(null, o, null) };
  if (o.car) Object.assign(p, { shape: 'box', car: true, size: o.size ? p.size : [2.3, 1.1, 4.6] });
  p.name = name(o.name, p.name);
  return p;
}

/* ---------------- testing a script ---------------- */
// names a script refers to that don't exist in the room
function missingNames(code, ed) {
  const parts = new Set([...ed.world.parts.values()].map(e => e.data.name)), gui = new Set((ed.world.def.gui || []).map(g => g.name));
  const spawned = new Set([...code.matchAll(/name\s*:\s*['"`]([^'"`]+)['"`]/g)].map(m => m[1]));
  const out = [];
  for (const m of code.matchAll(/game\.(?:part|parts|onTouch)\(\s*['"`]([^'"`$]+)['"`]/g)) if (!parts.has(m[1]) && !spawned.has(m[1])) out.push(`part "${m[1]}"`);
  for (const m of code.matchAll(/game\.ui\.get\(\s*['"`]([^'"`$]+)['"`]/g)) if (!gui.has(m[1])) out.push(`UI "${m[1]}"`);
  return [...new Set(out)];
}
// run the script for a few seconds in a sandbox with a pretend player: join, touch parts, press keys, click UI
export function testScript(code, ed, seconds = 3.5) {
  return new Promise(resolve => {
    const res = { syntax: null, errors: [], prints: [], calls: 0, missing: missingNames(code, ed), loop: false };
    try { new AsyncFunction('game', 'print', 'vec', code); } catch (e) { res.syntax = e.message; resolve(res); return; }
    const parts = [...ed.world.parts.values()].filter(p => !p.data.locked).map(({ data: d }) => ({ id: d.id, name: d.name, shape: d.shape, pos: d.pos, rot: d.rot, size: d.size, color: d.color, material: d.material, anchored: d.anchored, collide: d.collide, transparency: d.transparency }));
    const w = new Worker(new URL('../scripting/sandbox-worker.js', import.meta.url));
    let pong = performance.now(), done = false;
    const seenErr = new Set();
    w.onmessage = e => {
      const m = e.data;
      if (m.t === 'pong') pong = performance.now();
      else if (m.t === 'error') { const k = m.text + '|' + m.line; if (!seenErr.has(k) && res.errors.length < 8) { seenErr.add(k); res.errors.push((m.line ? `line ${m.line}: ` : '') + m.text); } }
      else if (m.t === 'log') { if (res.prints.length < 12) res.prints.push(String(m.text).slice(0, 160)); }
      else {
        res.calls++;
        if (m.t === 'tween') setTimeout(() => w.postMessage({ t: 'tweenDone', seq: m.seq }), Math.min(200, m.ms || 0));
        else if (m.t === 'data') w.postMessage({ t: 'dataRes', req: m.req, ok: true, value: null });
        else if (m.t === 'npc' && m.op === 'move') w.postMessage({ t: 'npcArrived', id: m.id, ok: true, seq: m.seq });
        else if (m.t === 'spawn') parts.push({ id: m.id, name: m.part?.name });
      }
    };
    w.onerror = e => { e.preventDefault(); res.errors.push(e.message || 'Script error'); };
    w.postMessage({ t: 'init', code, parts, player: { name: 'Tester' }, me: { id: 'tester', name: 'Tester' }, roster: [{ id: 'tester', name: 'Tester', pos: [0, 3, 0] }], host: true,
      server: { id: 'test', maxPlayers: 10, locked: false, access: 'public' }, shared: {}, gui: ed.world.def.gui || [] });
    const tick = setInterval(() => {
      if (performance.now() - pong > 2500) { res.loop = true; finish(); return; }
      w.postMessage({ t: 'tick', pos: [0, 3, 0], health: 100, host: true });
    }, 100);
    const t = (ms, fn) => setTimeout(() => !done && fn(), ms);
    t(300, () => w.postMessage({ t: 'join', name: 'Tester', id: 'tester' }));
    t(500, () => w.postMessage({ t: 'chat', name: 'Tester', text: 'hi' }));
    t(700, () => { for (const k of new Set([...code.matchAll(/onKey\(\s*['"`](\w+)['"`]/g)].map(m => m[1].toLowerCase()))) w.postMessage({ t: 'key', key: k }); });
    t(900, () => { for (const g of (ed.world.def.gui || []).filter(g => g.type === 'button')) w.postMessage({ t: 'guiClick', name: g.name }); });
    t(1100, () => parts.slice(0, 120).forEach((p, i) => setTimeout(() => !done && w.postMessage({ t: 'touch', id: p.id }), i * 12)));
    const timer = setTimeout(finish, seconds * 1000);
    function finish() { if (done) return; done = true; clearInterval(tick); clearTimeout(timer); w.terminate(); resolve(res); }
  });
}
function report(r) {
  if (r.syntax) return `TEST RESULTS: FAILED — syntax error: ${r.syntax}. Rewrite the whole script without it.`;
  const bad = [...r.errors.map(e => 'error ' + e), ...(r.loop ? ['the script froze (a loop without await game.wait?)'] : []), ...r.missing.map(m => `uses ${m}, which doesn't exist (create it with @part / @ui, or use an existing name)`)];
  if (!bad.length) return `TEST RESULTS: passed — no errors in ${r.calls} game actions.${r.prints.length ? ' print output: ' + r.prints.join(' | ') : ''}`;
  return `TEST RESULTS: FAILED\n- ${bad.join('\n- ')}${r.prints.length ? '\nprint output: ' + r.prints.join(' | ') : ''}\nFix it: write the whole corrected script again (and any missing parts).`;
}

/* ---------------- the chat panel ---------------- */
export function aiStudioPanel(host, ed, hooks) {
  host.innerHTML = `<div class="panel-head">✨ AI Studio <span class="dim small" id="aiLeft"></span></div>
    <div class="ai-log" id="aiLog"><div class="ai-hello"><div class="ai-orb sm"></div><div><b>Tell Dash what to build.</b><div class="dim small">It builds right here while you watch — parts, models, UI, settings and a tested script.</div></div></div>
      <div class="ai-ideas">${['An obby with 10 stages and checkpoints', 'A cozy cabin by a lake at sunset', 'A coin-collecting game with a score', 'Rename every Wall to Fence and make them wooden'].map(s => `<button class="chip">${esc(s)}</button>`).join('')}</div></div>
    <div class="ai-input"><textarea class="input" id="aiIn" rows="2" maxlength="1500" placeholder="e.g. A haunted house with a jump-scare and a timer"></textarea>
      <div class="row" style="gap:.4rem"><label class="dim small row" style="gap:.3rem"><input type="checkbox" id="aiFollow" checked> Follow the build</label><div class="grow"></div><button class="btn sm ghost hide" id="aiStop">■ Stop</button><button class="btn sm primary" id="aiGo">Build ✨</button></div></div>`;
  const log = host.querySelector('#aiLog'), input = host.querySelector('#aiIn'), go = host.querySelector('#aiGo'), stopBtn = host.querySelector('#aiStop');
  const history = [];
  let busy = false, abort = null;
  host.querySelectorAll('.ai-ideas .chip').forEach(c => c.onclick = () => { input.value = c.textContent; input.focus(); });
  input.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
  go.onclick = () => send();
  stopBtn.onclick = () => abort?.abort();
  const scroll = () => { log.scrollTop = log.scrollHeight; };
  const bubble = (who, html = '') => { const b = el('div', { class: 'ai-msg ' + who, html }); log.append(b); scroll(); return b; };

  async function send(text = input.value.trim()) {
    if (busy || !text) return;
    if (!OFFLINE && !ME?.help) return toast('Sign in to build with AI.');
    input.value = ''; busy = true; go.disabled = true; stopBtn.classList.remove('hide');
    log.querySelector('.ai-hello')?.remove(); log.querySelector('.ai-ideas')?.remove();
    bubble('me', esc(text));
    ed.snapshot();                                       // one Undo takes back everything Dash does this turn
    history.push({ role: 'user', content: text });
    try {
      for (let round = 0; round <= MAX_FIX_ROUNDS; round++) {
        const turn = await stream(round > 0);
        if (!turn) break;
        history.push({ role: 'assistant', content: turn.raw.slice(0, 12000) });
        if (!turn.script && !turn.wantsTest) break;
        const card = bubble('test', '<span class="ai-spin"></span> Testing the script…');
        const r = await testScript(hooks.getScript(), ed);
        const ok = !r.syntax && !r.errors.length && !r.loop && !r.missing.length;
        card.innerHTML = ok ? `✅ Script tested — no errors${r.prints.length ? `<div class="ai-prints">${r.prints.map(p => '› ' + esc(p)).join('<br>')}</div>` : ''}`
          : `⚠ Test found problems${round < MAX_FIX_ROUNDS ? ' — Dash is fixing them' : ''}<div class="ai-prints">${[r.syntax && 'Syntax: ' + r.syntax, ...r.errors, r.loop && 'Script froze (loop without game.wait)', ...r.missing.map(m => 'Missing ' + m)].filter(Boolean).map(esc).join('<br>')}</div>`;
        hooks.log?.(ok ? 'info' : 'error', ok ? 'AI Studio: script tested, no errors' : 'AI Studio test: ' + [r.syntax, ...r.errors, ...r.missing].filter(Boolean).join(' · '));
        if (ok || round === MAX_FIX_ROUNDS) break;
        history.push({ role: 'user', content: report(r) });
      }
    } catch (e) {
      bubble('err', esc(e.name === 'AbortError' ? 'Stopped.' : e.message || 'Something went wrong'));
    } finally {
      busy = false; go.disabled = false; stopBtn.classList.add('hide'); abort = null; scroll();
    }
  }

  // one streamed reply from Dash, applied live
  async function stream(isFix) {
    const msg = bubble('dash', `<div class="ai-text"></div><div class="ai-acts"></div><span class="ai-caret"></span>`);
    const textEl = msg.querySelector('.ai-text'), acts = msg.querySelector('.ai-acts');
    if (isFix) textEl.textContent = '';
    const A = new Applier(ed, hooks);
    abort = new AbortController();
    const body = { help: ME?.help, messages: history.slice(-10), world: describe(ed, hooks) };
    const doFetch = OFFLINE && window.__aiFetch ? window.__aiFetch : fetch;     // local testing can plug in a fake Dash
    const res = await doFetch(CONFIG.serviceUrl + '/build', { method: 'POST', signal: abort.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) {
      let j = {}; try { j = await res.json(); } catch {}
      msg.remove();
      throw new Error(j.error || (res.status === 404 ? 'AI Studio isn’t set up on the Playerr service yet.' : 'Dash couldn’t build right now (' + res.status + ')'));
    }
    const left = res.headers.get('X-Builds-Left'); if (left != null) host.querySelector('#aiLeft').textContent = left + ' left today';
    const reader = res.body.getReader(), dec = new TextDecoder();
    let buf = '', raw = '', said = '', inCode = false, code = [], script = false, wantsTest = false, chips = 0, pre = null;
    const chip = c => { if (!c) return; chips++; const s = el('span', { class: 'ai-chip' + (c.bad ? ' bad' : ''), text: `${c.icon} ${c.text}` }); acts.append(s); if (acts.children.length > 80) acts.firstChild.remove(); };
    const say = t => { said += (said ? '\n' : '') + t; textEl.textContent = said; };
    const line = l => {
      const tl = l.trim();
      if (inCode) {
        if (/^```/.test(tl)) { inCode = false; hooks.setScript(code.join('\n')); script = true; pre?.classList.add('done'); chip({ icon: '📜', text: `script (${code.length} lines)` }); return; }
        code.push(l); if (pre) { pre.textContent = code.slice(-14).join('\n'); pre.dataset.n = code.length; } if (code.length % 4 === 0) hooks.setScript(code.join('\n')); return;
      }
      if (/^```/.test(tl)) { inCode = true; code = []; pre = el('pre', { class: 'ai-code' }); msg.insertBefore(pre, acts.nextSibling); return; }
      const m = /^@(\w+)\s*(\{.*\})?\s*$/.exec(tl);
      if (m) {
        const cmd = m[1].toLowerCase();
        if (cmd === 'test') { wantsTest = true; return; }
        let o = {}; try { o = m[2] ? JSON.parse(m[2]) : {}; } catch { chip({ icon: '⚠', text: `couldn't read @${m[1]}`, bad: true }); return; }
        try { chip(A.apply(cmd, o)); } catch (e) { console.warn('[AI Studio]', e); chip({ icon: '⚠', text: `@${m[1]} failed`, bad: true }); }
        follow(); refresh(); return;
      }
      if (tl) say(tl);
    };
    let lastFollow = 0, lastRefresh = 0;
    // keep the Explorer and Properties up to date while parts arrive (a few times a second)
    const refresh = () => { if (performance.now() - lastRefresh > 300) { lastRefresh = performance.now(); ed.changed(); } };
    const follow = () => {
      if (!host.querySelector('#aiFollow').checked || !A.recent.length || performance.now() - lastFollow < 400) return;
      lastFollow = performance.now();
      const c = new THREE.Vector3(); A.recent.slice(-12).forEach(p => c.add(p)); c.divideScalar(Math.min(12, A.recent.length));
      hooks.lookAt?.(c, true);
    };
    try {
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        const piece = dec.decode(value, { stream: true }); raw += piece; buf += piece;
        let i; while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i)); buf = buf.slice(i + 1); }
        // show the sentence being written (not half-written commands or code)
        const partial = buf.trim();
        textEl.textContent = said + (partial && !inCode && !partial.startsWith('@') && !partial.startsWith('`') ? (said ? '\n' : '') + partial : '');
        scroll();
      }
      buf += dec.decode(); if (buf) line(buf);
      if (inCode && code.length) { hooks.setScript(code.join('\n')); script = true; pre?.classList.add('done'); chip({ icon: '📜', text: `script (${code.length} lines)` }); }
    } finally {
      msg.querySelector('.ai-caret')?.remove();
      if (!said && !chips) textEl.textContent = 'Done.';
      textEl.textContent = said || textEl.textContent;
      if (A.rebuild) { chip({ icon: '🌍', text: 'rebuilding the world…' }); await hooks.rebuild(A.rebuild); }
      if (A.changed.has('ui')) hooks.refreshUi?.();
      if (A.changed.size || chips) hooks.changed();
      follow();
    }
    return { raw, script, wantsTest };
  }
  return { send };
}
