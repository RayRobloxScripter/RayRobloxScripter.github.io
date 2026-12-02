// Playerr Studio: pick a template or one of your rooms, then build, script, test and publish.
import { pageDone, pageFail } from '../core/page-loader.js';
import { requireAccount, ME } from '../core/auth.js';
import { OFFLINE } from '../core/config.js';
import { $, el, esc, toast, modal, confirmBox, spinner, timeAgo, fmtCount, avatarColor, initials } from '../core/ui.js';
import * as S from '../core/settings-store.js';
import { applyDeviceClass, isMobile } from '../core/device.js';
import { renderNav } from '../core/nav.js';
import { getRoom, getRoomData, saveRoom, byOwner, deleteRoom } from '../core/rooms.js';
import { accessOf, accessLabel, accessRows, linkBox } from '../core/access.js';
import { canvasThumb } from '../core/images.js';
import { PREMADE, TEMPLATES, GAME_TEMPLATES, premade, thumbFor } from '../worlds/index.js';
import { Editor } from '../studio/editor.js';
import { explorer, properties, worldPanel } from '../studio/panels.js';
import { codePanel } from '../studio/code.js';
import { PRESETS } from '../studio/presets.js';
import { passesPanel } from '../studio/passes-panel.js';
import { uiPanel } from '../studio/ui-panel.js';
import { aiStudioPanel } from '../studio/ai-studio.js';
import { terrainTool } from '../studio/terrain-tool.js';
import { importDialog, exportWorld } from '../studio/world-import.js';
import { TeamCreate, listCollaborators, addCollaborator, removeCollaborator, sharedWithMe, isCollaborator } from '../studio/teamcreate.js';
import { listFriends } from '../core/friends.js';

const qs = new URLSearchParams(location.search);
const app = $('#app');

async function main() {
  await requireAccount();
  applyDeviceClass();
  if (qs.get('room') || qs.get('new') || qs.get('copy')) return openEditor();
  dashboard();
}

/* ---------- dashboard: new room / my rooms ---------- */
async function dashboard() {
  document.documentElement.classList.remove('studio');
  app.innerHTML = `<header id="nav"></header><main class="page">
    <h1>Create</h1><p class="dim">Build your own world in Playerr Studio, script it, and publish it for everyone to play.</p>
    <section class="section"><div class="section-head"><h2>Start from a game template</h2><span class="dim small">Complete games with full scripts you can change</span></div><div class="tpl-grid" id="games"></div></section>
    <section class="section"><div class="section-head"><h2>Start a new room</h2></div><div class="tpl-grid" id="tpls"></div></section>
    <section class="section"><div class="section-head"><h2>Start from a Playerr world</h2><span class="dim small">Make your own version of a premade world</span></div><div class="tpl-grid" id="pre"></div></section>
    <section class="section"><div class="section-head"><h2>My rooms</h2></div><div class="grid" id="mine">${spinner()}</div></section>
    <section class="section" id="sharedSec" style="display:none"><div class="section-head"><h2>Shared with me</h2><span class="dim small">Rooms you were added to with Team Create</span></div><div class="grid" id="shared"></div></section></main>`;
  renderNav('create');
  const card = (t, href, img) => {
    const c = el('a', { class: 'tpl', href });
    c.innerHTML = `<div class="rthumb" style="background:${img ? `url('${img}') center/cover, ` : ''}${t.gradient}"></div><div class="t">${esc(t.name)}</div><div class="d">${esc(t.desc)}</div>`;
    return c;
  };
  GAME_TEMPLATES.forEach(t => $('#games').append(card(t, '/studio.html?new=' + t.id)));
  TEMPLATES.forEach(t => $('#tpls').append(card(t, '/studio.html?new=' + t.id)));
  PREMADE.forEach(w => $('#pre').append(card(w, '/studio.html?copy=' + w.id, thumbFor(w.id))));
  if (OFFLINE) { $('#mine').innerHTML = '<div class="empty">Sign in to save rooms.</div>'; return; }
  sharedWithMe().then(async ids => {
    const rooms = (await Promise.all(ids.map(id => getRoom(id).catch(() => null)))).filter(Boolean);
    if (!rooms.length) return;
    $('#sharedSec').style.display = '';
    rooms.forEach(rm => { const c = el('div', { class: 'rcard' }); c.innerHTML = `<div class="rthumb" style="background-image:url('${esc(rm.thumb || '')}')"></div><div class="rbody"><div class="rname">${esc(rm.name)}</div><div class="rmeta"><span>by ${esc(rm.ownerName)}</span></div><div class="row" style="margin-top:.5rem"><a class="btn sm primary" href="/studio.html?room=${rm.id}">Edit together</a></div></div>`; $('#shared').append(c); });
  }).catch(() => {});
  const rooms = await byOwner(ME.pid).catch(() => []);
  const mine = $('#mine'); mine.innerHTML = '';
  if (!rooms.length) mine.innerHTML = '<div class="empty">You haven’t made any rooms yet. Pick a template above to start.</div>';
  rooms.forEach(rm => {
    const c = el('div', { class: 'rcard' });
    c.innerHTML = `<div class="rthumb" style="background-image:url('${esc(rm.thumb || '')}')"></div><div class="rbody"><div class="rname">${esc(rm.name)}</div>
      <div class="rmeta"><span>${accessLabel(accessOf(rm))}</span><span>${fmtCount(rm.visits)} visits</span><span>${timeAgo(rm.updatedAt)}</span></div>
      <div class="row" style="margin-top:.5rem"><a class="btn sm primary" href="/studio.html?room=${rm.id}">Edit</a><a class="btn sm ghost" href="/room.html?id=${rm.id}">View</a><button class="btn sm ghost del">Delete</button></div></div>`;
    c.querySelector('.del').onclick = async () => {
      if (!(await confirmBox('Delete this room?', `“${rm.name}” and all its photos will be permanently deleted. This can’t be undone.`, 'Delete', true))) return;
      await deleteRoom(rm.id); c.remove(); toast('Room deleted');
    };
    mine.append(c);
  });
}

/* ---------- the editor ---------- */
async function openEditor() {
  document.documentElement.classList.add('studio');
  let roomId = qs.get('room'), meta = { name: 'Untitled room', desc: '', access: 'public', maxPlayers: 20 }, def, script = '';
  app.innerHTML = `<div class="gate soft"><div class="gate-card">${spinner('Opening Studio…')}</div></div>`;
  try {
    if (roomId) {
      const room = await getRoom(roomId);
      if (!room) throw new Error('That room doesn’t exist.');
      if (room.owner !== ME.pid && !(await isCollaborator(roomId))) throw new Error('You can only edit your own rooms, or rooms you were added to with Team Create.');
      const data = await getRoomData(roomId, room);
      meta = { name: room.name, desc: room.desc, access: accessOf(room), mine: room.owner === ME.pid, maxPlayers: room.maxPlayers || 20, thumb: room.thumb };
      def = data || { base: 'baseplate', parts: [] }; script = data?.script || '';
    } else if (qs.get('copy')) {
      const w = premade(qs.get('copy')); if (!w) throw new Error('Unknown world.');
      const b = w.build(); def = b; script = b.script || ''; meta.name = 'My ' + w.name; meta.maxPlayers = Math.min(30, w.players || 20);
    } else {
      const t = [...GAME_TEMPLATES, ...TEMPLATES].find(x => x.id === qs.get('new')) || TEMPLATES[0];
      def = t.def(); meta.name = 'My ' + t.name; if (t.maxPlayers) meta.maxPlayers = t.maxPlayers;
      script = def.script || `// Welcome to your room's script! It runs when someone joins.\n// Open "Script Help" to ask Dash Lite to write code for you.\n\ngame.notify('Welcome to ${meta.name.replace(/'/g, '')}!');\n`;
    }
  } catch (e) {
    app.innerHTML = `<div class="gate"><div class="gate-card"><div class="gate-icon">😕</div><h1>Can’t open this room</h1><p class="dim">${esc(e.message)}</p><a class="btn primary" href="/studio.html">Back to Create</a></div></div>`;
    return;
  }
  const draftKey = 'playerr.draft.' + (roomId || 'new');
  app.innerHTML = `<div class="st">
    <div class="st-bar">
      <a class="brand" href="/studio.html" title="Back to Create"><span class="logo-mark">P</span></a>
      <div class="st-title" id="title" title="Rename">${esc(meta.name)}</div>
      <div class="tc-people" id="tcPeople"></div><button class="tool" id="tTeam" title="Team Create: build together"><span>👥</span>Team</button>
      <div class="sep"></div>
      <button class="tool mobile-only" id="tLeft"><span>☰</span>Explorer</button>
      <button class="tool on" data-mode="select"><span>↖</span>Select</button>
      <button class="tool" data-mode="translate"><span>✥</span>Move</button>
      <button class="tool" data-mode="rotate"><span>⟳</span>Rotate</button>
      <button class="tool" data-mode="scale"><span>⤢</span>Scale</button>
      <div class="sep"></div>
      ${[['box', '▭', 'Part'], ['sphere', '●', 'Sphere'], ['cylinder', '⬭', 'Cylinder'], ['wedge', '◺', 'Wedge'], ['cone', '▲', 'Cone'], ['torus', '◎', 'Ring'], ['spawn', '⊕', 'Spawn'], ['light', '💡', 'Light'], ['car', '🚗', 'Car'], ['heli', '🚁', 'Helicopter'], ['pad', '🛬', 'Helipad'], ['yacht', '🛥️', 'Yacht']].map(([s, i, l]) => `<button class="tool" data-ins="${s}"><span>${i}</span>${l}</button>`).join('')}
      <button class="tool" id="tMore" title="Trees, houses, fences, coins and more"><span>＋</span>More</button>
      <button class="tool" id="tTerrain" title="Sculpt and paint the ground"><span>⛰</span>Terrain</button>
      <button class="tool" id="tImport" title="Import a world (.json or .js world file)"><span>📥</span>Import</button><button class="tool" id="tExport" title="Download this world as a file"><span>📤</span>Export</button>
      <div class="sep"></div>
      <button class="tool" id="tDup"><span>⧉</span>Duplicate</button><button class="tool" id="tDel"><span>🗑</span>Delete</button>
      <button class="tool" id="tUndo"><span>↶</span>Undo</button><button class="tool" id="tRedo"><span>↷</span>Redo</button>
      <div class="grow"></div>
      <button class="tool mobile-only" id="tRight"><span>⚙</span>Properties</button>
      <button class="btn sm ghost" id="tTest">▶ Test</button><button class="btn sm ghost" id="tSave">Save</button><button class="btn sm primary" id="tPub">Publish</button>
    </div>
    <div class="st-main" id="main">
      <aside class="panel" id="pLeft"></aside>
      <div class="viewport" id="vp"><canvas id="cv"></canvas><div class="vp-hint" id="hint">${isMobile() ? 'Drag to orbit · pinch to zoom · tap a part to select' : 'Right-drag to orbit · Shift-drag / middle to pan · WASD QE to fly · 1–4 tools · Ctrl+D duplicate · F focus'}</div></div>
      <aside class="panel right" id="pRight"><div class="rtabs"><button class="on" data-r="props">Properties</button><button data-r="ai" class="ai-tab">✨ AI</button><button data-r="world">World</button><button data-r="script">Script</button><button data-r="ui">UI</button><button data-r="passes">Passes</button></div><div id="rAi" class="hide" style="flex:1;min-height:0;display:flex;flex-direction:column"></div><div id="rUi" class="hide" style="flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column"></div><div id="rProps" style="display:flex;flex-direction:column;flex:1;min-height:0"></div><div id="rPasses" class="hide" style="flex:1;min-height:0;overflow:auto"></div><div id="rWorld" class="hide" style="flex:1;min-height:0;overflow:auto"></div><div id="rScript" class="hide" style="display:flex;flex-direction:column;flex:1;min-height:0"></div></aside>
    </div></div>`;
  const loadingGate = el('div', { class: 'gate soft', html: `<div class="gate-card">${spinner('Building your world…')}<div class="dim small" id="lstep"></div></div>` }); document.body.append(loadingGate);
  const ed = new Editor($('#cv'), def);
  const progress = (k, t) => { const s = loadingGate.querySelector('#lstep'); if (s) s.textContent = t || ''; };
  await ed.init(progress);
  loadingGate.remove();
  if (OFFLINE) window.__ed = ed;     // local testing only
  const rebuildWorld = async d => {
    const g = el('div', { class: 'gate soft', html: `<div class="gate-card">${spinner('Rebuilding the world…')}</div>` }); document.body.append(g);
    await ed.rebuild(d, () => {}); mountPanels(); terrain?.rebind(); ed.changed(); g.remove();
  };
  let terrain = null;
  const mountPanels = () => {
    explorer($('#pLeft'), ed); properties($('#rProps'), ed);
    worldPanel($('#rWorld'), ed, rebuildWorld);
  };
  mountPanels();
  terrain = terrainTool(ed, $('#vp'), $('#tTerrain'));
  // 📥 / 📤 world files: parts, models, scripts, UI, tools, joints, terrain and settings
  $('#tImport').onclick = () => importDialog(ed, {
    getScript: () => script, setScript: v => { script = v; code.refresh(); ed.dirty = true; },
    getMeta: () => meta, setMeta: m => { meta = m; $('#title').textContent = meta.name; ed.dirty = true; },
    rebuild: d => rebuildWorld(d), refreshUi: () => ui.refresh(), changed: () => { ed.changed(); worldPanel($('#rWorld'), ed, rebuildWorld); },
  });
  $('#tExport').onclick = () => exportWorld(ed, meta, script);
  const passes = passesPanel($('#rPasses'), () => roomId);
  const ui = uiPanel($('#rUi'), ed);
  const code = codePanel($('#rScript'), { get: () => script, set: v => { script = v; }, onChange: () => { ed.dirty = true; } });
  // ✨ AI Studio: Dash builds in the viewport while you watch
  let lookAnim = 0;
  aiStudioPanel($('#rAi'), ed, {
    getScript: () => script, setScript: v => { script = v; code.refresh(); ed.dirty = true; },
    getMeta: () => meta, setMeta: m => { meta = m; $('#title').textContent = meta.name; ed.dirty = true; },
    rebuild: d => rebuildWorld({ base: d.base || ed.world.def.base, env: { ...ed.world.def.env, ...(d.weather ? { weather: d.weather } : {}) }, spawn: ed.world.def.spawn }),
    refreshUi: () => ui.refresh(), changed: () => { ed.changed(); worldPanel($('#rWorld'), ed, rebuildWorld); }, log: (k, t) => code.log(k, t),
    // glide the camera to look at what's being built (keeps its angle; backs off to see the whole build)
    lookAt: (p, smooth) => {
      const o = ed.orbit, cam = ed.world.camera, off = cam.position.clone().sub(o.target);
      if (off.length() < 18) off.setLength(18);
      const fromT = o.target.clone(), fromC = cam.position.clone(), toC = p.clone().add(off), t0 = performance.now(), id = ++lookAnim;
      if (!smooth) { o.target.copy(p); cam.position.copy(toC); return; }
      const step = () => { if (id !== lookAnim) return; const k = Math.min(1, (performance.now() - t0) / 700), e = 1 - (1 - k) ** 3; o.target.lerpVectors(fromT, p, e); cam.position.lerpVectors(fromC, toC, e); if (k < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    },
  });
  // right panel tabs
  // only the panel's own tabs (the Script panel has its own Script / Script Help / API tabs inside it)
  const topTabs = $('#pRight').querySelectorAll(':scope > .rtabs button');
  topTabs.forEach(b => b.onclick = () => {
    topTabs.forEach(x => x.classList.toggle('on', x === b));
    $('#main').classList.remove('code-full');
    if (b.dataset.r === 'script') $('#rScript').querySelector('.rtabs button[data-t="code"]')?.click();
    ['props', 'ai', 'world', 'script', 'passes', 'ui'].forEach(t => $('#r' + t[0].toUpperCase() + t.slice(1)).classList.toggle('hide', b.dataset.r !== t));
    if (b.dataset.r === 'passes') passes.refresh();
    if (b.dataset.r === 'ui') ui.refresh();
    $('#main').classList.toggle('code-open', b.dataset.r === 'script');
    dispatchEvent(new Event('resize'));
  });
  // tools
  const tools = app.querySelectorAll('[data-mode]');
  const setMode = m => { tools.forEach(t => t.classList.toggle('on', t.dataset.mode === m)); if (m === 'select') { ed.gizmo.showX = ed.gizmo.showY = ed.gizmo.showZ = false; } else { ed.gizmo.showX = ed.gizmo.showY = ed.gizmo.showZ = true; ed.setMode(m); } };
  tools.forEach(t => t.onclick = () => setMode(t.dataset.mode));
  setMode('translate');
  app.querySelectorAll('[data-ins]').forEach(b => b.onclick = () => {
    // a Car is a car-sized block in Studio (its front faces +Z); in the game it becomes a real drivable car in its colour
    if (b.dataset.ins === 'car') ed.insert('box', { name: 'Car', car: true, size: [2.3, 1.1, 4.6], color: '#c8102e', material: 'smooth' });
    // same idea: blocks that become a real helicopter, helipad (refuels and repairs) and yacht (needs water: it floats at sea level)
    else if (b.dataset.ins === 'heli') ed.insert('box', { name: 'Helicopter', heli: true, size: [2.4, 3.2, 10], color: '#c8102e', material: 'smooth' });
    else if (b.dataset.ins === 'pad') ed.insert('box', { name: 'HeliPad', pad: true, size: [11, 0.3, 11], color: '#474c50', material: 'concrete' });
    else if (b.dataset.ins === 'yacht') { if (!ed.world.water) toast('Yachts need water. Pick a world with the sea (World → Island or Ocean).'); else ed.insert('box', { name: 'Yacht', yacht: true, size: [8.8, 9, 44], color: '#12253f', material: 'smooth' }); }
    else ed.insert(b.dataset.ins);
    setMode('translate');
  });
  // more objects: a palette of ready-made things
  $('#tMore').onclick = e => {
    e.stopPropagation();
    const old = document.querySelector('.palette'); if (old) { old.remove(); return; }
    const pal = el('div', { class: 'palette', role: 'menu' });
    PRESETS.forEach(p => { const b = el('button', { html: `<span>${p.icon}</span>${esc(p.label)}` }); b.onclick = () => { ed.insertPreset(p.id); setMode('translate'); pal.remove(); }; pal.append(b); });
    document.body.append(pal);
    const off = ev => { if (!pal.contains(ev.target)) { pal.remove(); removeEventListener('pointerdown', off); } };
    setTimeout(() => addEventListener('pointerdown', off), 0);
  };
  const del = () => { if (ed.folder) { const n = ed.partsIn(ed.folder).length; if (!confirm(`Delete this folder and the ${n} part${n === 1 ? '' : 's'} in it?`)) return; } ed.remove(); };
  $('#tDup').onclick = () => ed.duplicate(); $('#tDel').onclick = del;
  $('#tUndo').onclick = () => ed.undo(); $('#tRedo').onclick = () => ed.redo();
  $('#tLeft').onclick = () => $('#pLeft').classList.toggle('open');
  $('#tRight').onclick = () => $('#pRight').classList.toggle('open');
  addEventListener('keydown', e => {
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? ed.redo() : ed.undo(); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); ed.redo(); }
    else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); ed.duplicate(); }
    else if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); del(); }
    else if (e.key === 'Escape') ed.select(null);
    else if (e.key === 'f' || e.key === 'F') ed.focusSelected();
    else if (!mod && ['1', '2', '3', '4'].includes(e.key)) setMode(['select', 'translate', 'rotate', 'scale'][e.key - 1]);
  });
  // Team Create: live editing with collaborators
  let tc = null, people = [];
  const paintPeople = () => { const box = $('#tcPeople'); box.innerHTML = people.filter(p => p.pid !== ME.pid).map(p => `<span class="pfp" title="${esc(p.n)} is editing" style="background:${esc(p.c)}">${esc(initials(p.n))}</span>`).join(''); };
  const startTeam = () => { if (tc || !roomId || OFFLINE) return; tc = new TeamCreate(ed, roomId, { onPeople: l => { people = l; paintPeople(); } }); tc.start(); };
  startTeam();
  addEventListener('pagehide', () => tc?.stop());
  $('#tTeam').onclick = () => teamDialog();
  async function teamDialog() {
    if (OFFLINE) return toast('Sign in to build with friends.');
    if (!roomId) return toast('Publish your room first, then you can add collaborators.');
    const room = await getRoom(roomId), mine = room.owner === ME.pid;
    const body = el('div', { html: spinner() });
    modal({ title: '👥 Team Create', body, actions: [{ label: 'Done' }] });
    const [collab, friends] = await Promise.all([listCollaborators(roomId), mine ? listFriends().catch(() => []) : []]);
    body.innerHTML = `<p class="dim small" style="margin-top:0">Collaborators can open this room in Studio and edit it with you, live. Everyone sees each other’s changes, cameras and selections.</p>
      <div class="dim small" style="font-weight:700;margin:.6rem 0 .3rem">Editing now</div><div id="tcNow" class="dim small">${people.length ? people.map(p => esc(p.n)).join(', ') : 'Just you'}</div>
      <div class="dim small" style="font-weight:700;margin:.9rem 0 .3rem">Collaborators</div><div id="tcList" class="flist"></div>`;
    const list = body.querySelector('#tcList');
    const paint = () => {
      list.innerHTML = '';
      const ids = Object.keys(collab);
      if (!ids.length) list.innerHTML = '<div class="dim small">Nobody yet.</div>';
      for (const pid of ids) {
        const row = el('div', { class: 'frow', html: `<span class="pfp" style="background:${avatarColor(pid)}">${esc(initials(collab[pid]))}</span><div class="grow"><div class="fname">${esc(collab[pid])}</div></div>` });
        if (mine) { const b = el('button', { class: 'btn sm ghost' }, 'Remove'); b.onclick = async () => { await removeCollaborator(roomId, pid); delete collab[pid]; paint(); }; row.append(b); }
        list.append(row);
      }
      if (mine) for (const f of friends.filter(f => !collab[f.pid])) {
        const row = el('div', { class: 'frow', html: `<span class="pfp" style="background:${avatarColor(f.pid)}">${esc(initials(f.username))}</span><div class="grow"><div class="fname">${esc(f.username)}</div><div class="fsub">Friend</div></div>` });
        const b = el('button', { class: 'btn sm primary' }, 'Add'); b.onclick = async () => { await addCollaborator(roomId, f.pid, f.username); collab[f.pid] = f.username; toast(`${f.username} can now edit this room`); paint(); }; row.append(b);
        list.append(row);
      }
    };
    paint();
  }
  // title rename
  $('#title').onclick = () => publishDialog(false);

  const worldData = () => ({ ...ed.world.serialize() });
  const thumb = () => { try { ed.world.render(0); return canvasThumb(ed.canvas); } catch { return null; } };
  async function save(quiet) {
    if (OFFLINE) { localStorage.setItem(draftKey, JSON.stringify({ meta, world: worldData(), script })); if (!quiet) toast('Saved on this device (offline preview)'); return; }
    if (!roomId && !quiet) return publishDialog(true);
    if (!roomId) return;
    try {
      meta.thumb = thumb() || meta.thumb;
      await saveRoom(roomId, meta, worldData(), script);
      ed.dirty = false; if (!quiet) toast('Saved', { kind: 'good' });
    } catch (e) { toast('Couldn’t save: ' + e.message, { kind: 'bad' }); }
  }
  function publishDialog(andSave) {
    const body = el('div');
    body.innerHTML = `<label class="dim small">Name</label><input class="input" id="pn" maxlength="50" value="${esc(meta.name)}">
      <label class="dim small" style="display:block;margin-top:.8rem">Description</label><textarea class="input" id="pd" rows="3" maxlength="1000" placeholder="What can people do here?">${esc(meta.desc || '')}</textarea>
      ${meta.mine === false ? `<p class="dim small" style="margin:.8rem 0 0">${accessLabel(meta.access)} · only the room’s owner can change who gets in</p>` : `<div class="dim small" style="margin-top:.8rem">Who can play it</div>${accessRows(meta.access)}`}
      <div class="row" style="margin-top:.6rem;justify-content:space-between"><label for="pm">Max players</label><input class="input" type="number" id="pm" min="1" max="30" value="${meta.maxPlayers}" style="width:90px"></div>`;
    modal({ title: andSave || roomId ? 'Publish room' : 'Room details', body, actions: [{ label: 'Cancel' }, { label: andSave || !roomId ? 'Save & publish' : 'Save', primary: true, onClick: async (close, btn) => {
      const name = body.querySelector('#pn').value.trim();
      if (name.length < 2) { toast('Give your room a name'); return false; }
      meta = { ...meta, name, desc: body.querySelector('#pd').value.trim(), access: body.querySelector('input[name=acc]:checked')?.value || meta.access, maxPlayers: Number(body.querySelector('#pm').value) || 20 };
      $('#title').textContent = meta.name;
      if (OFFLINE) { await save(); return; }
      btn.disabled = true;
      try {
        meta.thumb = thumb() || meta.thumb;
        roomId = await saveRoom(roomId, meta, worldData(), script);
        history.replaceState(null, '', '/studio.html?room=' + roomId); startTeam();
        ed.dirty = false; localStorage.removeItem(draftKey);
        if (meta.access === 'link' && meta.mine !== false) setTimeout(() => modal({ title: '🔗 Send people this link', body: linkBox({ id: roomId, url: k => `${location.origin}/room.html?id=${roomId}&k=${k}` }), actions: [{ label: 'Done', primary: true }] }), 250);
        toast({ public: 'Published! Anyone can play it now.', link: 'Published! Anyone with the link can play it.', friends: 'Published for your friends.', private: 'Saved as a private room.' }[meta.access], { kind: 'good', actions: [{ label: 'View room', primary: true, onClick: () => open('/room.html?id=' + roomId, '_blank') }] });
      } catch (e) { toast('Couldn’t publish: ' + e.message, { kind: 'bad' }); btn.disabled = false; return false; }
    } }] });
  }
  $('#tSave').onclick = () => save();
  $('#tPub').onclick = () => publishDialog(true);
  $('#tTest').onclick = () => {
    sessionStorage.setItem('playerr.test', JSON.stringify({ name: meta.name, world: { ...worldData(), script } }));
    const w = open('/play.html?test=1' + (OFFLINE ? '&offline=1' : ''), '_blank');
    if (!w) location.href = '/play.html?test=1';
    code.log('info', 'Testing in a new tab…');
  };
  setInterval(() => { if (S.get('autosave') && ed.dirty) { localStorage.setItem(draftKey, JSON.stringify({ meta, world: worldData(), script, at: Date.now() })); if (roomId) save(true); } }, 60000);
  addEventListener('beforeunload', e => { if (ed.dirty) { e.preventDefault(); e.returnValue = ''; } });
  // offer to restore an unsaved draft
  try {
    const d = JSON.parse(localStorage.getItem(draftKey) || 'null');
    if (d && d.at && !roomId) toast('You have an unsaved draft from ' + timeAgo(d.at) + '.', { actions: [{ label: 'Discard', onClick: () => localStorage.removeItem(draftKey) }, { label: 'Restore', primary: true, onClick: async () => { meta = { access: d.meta.public === false ? 'private' : 'public', ...d.meta }; script = d.script; await ed.rebuild(d.world, () => {}); mountPanels(); code.refresh(); $('#title').textContent = meta.name; } }] });
  } catch {}
}

main().then(pageDone).catch(e => { pageFail(e);  console.error(e); toast('Something went wrong: ' + e.message, { kind: 'bad' }); });
