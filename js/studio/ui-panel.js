// Studio → UI: lay out the room's screen UI (buttons, text, panels, bars, icons) on a preview of the
// screen, and pick the tools everyone starts with. Scripts find UI by its Name: game.ui.get('ShopButton').
import { el, esc, toast } from '../core/ui.js';
import { GUI_TYPES, MAX_GUI, cleanGui, cleanGuiList, paintGui } from '../core/gui.js';
import { TOOL_KINDS, MAX_TOOLS, cleanTool } from '../engine/tools.js';

export function uiPanel(host, ed) {
  let sel = null;
  const def = () => ed.world.def;
  const list = () => (def().gui = cleanGuiList(def().gui));
  const tools = () => (def().tools = (def().tools || []).map(cleanTool));
  const changed = () => { ed.dirty = true; };
  const uniqueName = base => { const names = new Set(list().map(g => g.name)); let n = base, i = 2; while (names.has(n)) n = base + i++; return n; };

  const render = () => {
    const items = list();
    if (sel && !items.some(g => g.id === sel)) sel = null;
    host.innerHTML = `<div class="panel-head">Screen UI <span class="dim small">${items.length}/${MAX_GUI}</span></div>
      <div class="panel-body ui-body">
        <div class="ui-add">${Object.entries(GUI_TYPES).map(([k, t]) => `<button class="btn sm ghost" data-add="${k}">${t.icon} ${t.label}</button>`).join('')}</div>
        <div class="ui-prev" id="uiPrev" title="Drag things to move them"></div>
        <div class="ui-list" id="uiList"></div>
        <div id="uiProps"></div>
        <div class="panel-head" style="margin-top:.6rem">Starter tools</div>
        <p class="dim small" style="padding:0 .7rem">Everyone gets these when they join (1–9 to equip, click to use). Scripts can give more: <code>game.tools.give('sword')</code></p>
        <div id="uiTools"></div>
        <p class="dim small" style="padding:.4rem .7rem">In your script: <code>game.ui.get('Name').onClick(() => …)</code> · <code>.setText('Hi')</code> · <code>.hide()</code> · bars: <code>.setValue(0.5)</code>. See the API tab for everything.</p>
      </div>`;
    host.querySelectorAll('[data-add]').forEach(b => b.onclick = () => {
      if (list().length >= MAX_GUI) return toast(`You can have up to ${MAX_GUI} UI things.`);
      const T = GUI_TYPES[b.dataset.add];
      const g = cleanGui({ type: b.dataset.add, name: uniqueName(T.label.replace(/\s/g, '')), x: 50 - T.w / 2, y: 50 - T.h / 2 });
      def().gui.push(g); sel = g.id; changed(); render();
    });
    preview(); listView(); props(); toolView();
  };
  // the screen preview (16:9), drag to move
  const preview = () => {
    const box = host.querySelector('#uiPrev'), H = box.clientHeight || 160;
    for (const g of list()) {
      const n = paintGui({ ...g, visible: true }, null);
      n.style.fontSize = Math.max(4, g.size / 9 * H / 100) + 'px';           // the game's text size, scaled to this preview
      n.classList.add('ui-edit'); if (g.id === sel) n.classList.add('sel'); if (!g.visible) n.classList.add('ghosted');
      n.onpointerdown = e => {
        e.preventDefault(); sel = g.id; host.querySelectorAll('.ui-edit').forEach(x => x.classList.toggle('sel', x === n));
        const r = box.getBoundingClientRect(), sx = e.clientX, sy = e.clientY, ox = g.x, oy = g.y;
        const move = ev => { g.x = Math.round((ox + (ev.clientX - sx) / r.width * 100) * 2) / 2; g.y = Math.round((oy + (ev.clientY - sy) / r.height * 100) * 2) / 2; n.style.left = g.x + '%'; n.style.top = g.y + '%'; };
        const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); changed(); listView(); props(); };
        addEventListener('pointermove', move); addEventListener('pointerup', up);
      };
      box.append(n);
    }
  };
  const listView = () => {
    const box = host.querySelector('#uiList'); box.innerHTML = '';
    if (!list().length) box.innerHTML = '<p class="dim small" style="padding:.3rem .7rem">Nothing yet — add a Button, Text, Panel, Bar or Icon above.</p>';
    for (const g of list()) {
      const it = el('div', { class: 'ex-item' + (g.id === sel ? ' sel' : ''), html: `<span>${GUI_TYPES[g.type].icon}</span><span>${esc(g.name)}</span>${g.visible ? '' : '<span class="dim small">(hidden)</span>'}` });
      it.onclick = () => { sel = g.id; render(); };
      box.append(it);
    }
  };
  const props = () => {
    const box = host.querySelector('#uiProps'), g = list().find(x => x.id === sel);
    if (!g) { box.innerHTML = ''; return; }
    const alpha = c => (c && c.length === 9 ? Math.round(parseInt(c.slice(7), 16) / 2.55) : c ? 100 : 0);
    const hex6 = c => (c ? c.slice(0, 7) : '#000000');
    box.innerHTML = `<div class="props ui-props">
      <div class="prop"><label>Name</label><input class="input" data-k="name" maxlength="30" value="${esc(g.name)}"></div>
      ${g.type === 'bar' || g.type === 'panel' ? '' : `<div class="prop"><label>${g.type === 'icon' ? 'Emoji' : 'Text'}</label><input class="input" data-k="text" maxlength="200" value="${esc(g.text)}"></div>`}
      ${g.type === 'bar' ? `<div class="prop"><label>Label</label><input class="input" data-k="text" maxlength="60" value="${esc(g.text)}"></div><div class="prop"><label>Filled</label><input type="range" data-k="value" min="0" max="1" step="0.01" value="${g.value}"></div><div class="prop"><label>Fill colour</label><input type="color" data-k="fill" value="${esc(hex6(g.fill))}"></div>` : ''}
      <div class="prop"><label>Position %</label><div class="row" style="gap:.3rem"><input class="input" type="number" data-k="x" step="0.5" value="${g.x}" title="From the left"><input class="input" type="number" data-k="y" step="0.5" value="${g.y}" title="From the top"></div></div>
      <div class="prop"><label>Size %</label><div class="row" style="gap:.3rem"><input class="input" type="number" data-k="w" step="0.5" min="0.5" value="${g.w}" title="Width"><input class="input" type="number" data-k="h" step="0.5" min="0.5" value="${g.h}" title="Height"></div></div>
      <div class="prop"><label>Background</label><div class="row" style="gap:.3rem"><input type="color" data-k="bgc" value="${esc(hex6(g.bg))}"><input type="range" data-k="bga" min="0" max="100" value="${alpha(g.bg)}" title="Opacity"></div></div>
      <div class="prop"><label>Text colour</label><input type="color" data-k="color" value="${esc(hex6(g.color))}"></div>
      <div class="prop"><label>Text size</label><input type="range" data-k="size" min="8" max="120" value="${g.size}"></div>
      <div class="prop"><label>Corners</label><input type="range" data-k="radius" min="0" max="60" value="${g.radius}"></div>
      <div class="prop"><label>Layer</label><input class="input" type="number" data-k="z" min="-10" max="10" value="${g.z}" title="Higher layers are drawn on top"></div>
      <div class="prop"><label>Visible at start</label><input type="checkbox" data-k="visible" ${g.visible ? 'checked' : ''}></div>
      <div class="row" style="gap:.4rem;padding:.4rem .7rem"><button class="btn sm ghost" id="uiDup">⧉ Duplicate</button><button class="btn sm danger" id="uiDel">🗑 Delete</button></div></div>`;
    box.querySelectorAll('[data-k]').forEach(i => i.oninput = () => {
      const k = i.dataset.k;
      if (k === 'bgc' || k === 'bga') {
        const c = box.querySelector('[data-k=bgc]').value, a = Number(box.querySelector('[data-k=bga]').value);
        g.bg = a <= 0 ? '' : c + (a >= 100 ? '' : Math.round(a * 2.55).toString(16).padStart(2, '0'));
      } else if (k === 'name') {
        const v = i.value.trim().slice(0, 30); if (!v || list().some(x => x !== g && x.name === v)) { i.classList.add('bad'); return; }
        i.classList.remove('bad'); g.name = v;
      } else g[k] = i.type === 'checkbox' ? i.checked : i.type === 'number' || i.type === 'range' ? Number(i.value) : i.value;
      Object.assign(g, cleanGui(g));
      changed(); redrawPreview();
      if (k === 'name' || k === 'visible') listView();
    });
    box.querySelector('#uiDel').onclick = () => { def().gui = list().filter(x => x !== g); sel = null; changed(); render(); };
    box.querySelector('#uiDup').onclick = () => {
      if (list().length >= MAX_GUI) return;
      const c = cleanGui({ ...g, id: undefined, name: uniqueName(g.name), x: g.x + 2, y: g.y + 2 }); def().gui.push(c); sel = c.id; changed(); render();
    };
  };
  const redrawPreview = () => { const box = host.querySelector('#uiPrev'); box.innerHTML = ''; preview(); };
  // starter tools
  const toolView = () => {
    const box = host.querySelector('#uiTools'), have = tools();
    box.innerHTML = `<div class="ui-tools">${Object.entries(TOOL_KINDS).filter(([k]) => k !== 'custom').map(([k, t]) => `<label class="ui-tool"><input type="checkbox" data-tool="${k}" ${have.some(x => x.kind === k) ? 'checked' : ''}> ${t.icon} ${t.name}</label>`).join('')}</div>
      ${have.filter(x => x.kind === 'custom').map(x => `<div class="frow" style="padding:.2rem .7rem"><span>${esc(x.icon)}</span><div class="grow">${esc(x.name)} <span class="dim small">· damage ${x.damage}</span></div><button class="btn sm ghost" data-rm="${esc(x.name)}">✕</button></div>`).join('')}
      <div class="row" style="gap:.3rem;padding:.3rem .7rem;flex-wrap:wrap"><input class="input" id="ctIcon" maxlength="4" value="🪄" style="width:3.2rem"><input class="input" id="ctName" maxlength="24" placeholder="Custom tool name" style="flex:1;min-width:7rem"><input class="input" type="number" id="ctDmg" min="0" max="100" value="0" title="Damage to other players" style="width:4.2rem"><button class="btn sm primary" id="ctAdd">Add</button></div>`;
    box.querySelectorAll('[data-tool]').forEach(c => c.onchange = () => {
      const k = c.dataset.tool; let t = tools().filter(x => x.kind !== k);
      if (c.checked) { if (t.length >= MAX_TOOLS) { c.checked = false; return toast(`Up to ${MAX_TOOLS} tools.`); } t.push(cleanTool(k)); }
      def().tools = t; changed();
    });
    box.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { def().tools = tools().filter(x => x.name !== b.dataset.rm); changed(); toolView(); });
    box.querySelector('#ctAdd').onclick = () => {
      const name = box.querySelector('#ctName').value.trim();
      if (!name) return toast('Give the tool a name');
      if (tools().some(x => x.name === name)) return toast('You already have a tool with that name');
      if (tools().length >= MAX_TOOLS) return toast(`Up to ${MAX_TOOLS} tools.`);
      def().tools.push(cleanTool({ kind: 'custom', name, icon: box.querySelector('#ctIcon').value.trim() || '🧰', damage: Number(box.querySelector('#ctDmg').value) || 0 }));
      changed(); toolView();
    };
  };
  render();
  return { refresh: render };
}
