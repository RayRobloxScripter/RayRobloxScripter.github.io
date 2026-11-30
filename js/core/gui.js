// Room UI: buttons, labels, panels, bars and icons that creators lay out in Studio → UI and control from
// their script (game.ui.get('ShopButton').onClick(…)). Positions and sizes are % of the screen, so the
// same layout works on a phone and a big monitor. Used by Studio (the editor preview) and the game.
import { el } from './ui.js';

export const GUI_TYPES = {
  button: { label: 'Button', icon: '🔘', w: 18, h: 8, text: 'Button', bg: '#4f8cff', color: '#ffffff' },
  label: { label: 'Text', icon: '🔤', w: 30, h: 7, text: 'Text', bg: '', color: '#ffffff' },
  panel: { label: 'Panel', icon: '▭', w: 30, h: 30, text: '', bg: '#10131acc', color: '#ffffff' },
  bar: { label: 'Bar', icon: '▬', w: 30, h: 4, text: '', bg: '#00000088', color: '#ffffff', fill: '#33d17a', value: 0.6 },
  icon: { label: 'Icon', icon: '⭐', w: 8, h: 12, text: '⭐', bg: '', color: '#ffffff' },
};
export const MAX_GUI = 60;
const num = (v, d, lo, hi) => Math.max(lo, Math.min(hi, Number.isFinite(Number(v)) ? Number(v) : d));
const col = (v, d) => (/^#[0-9a-f]{3,8}$/i.test(v || '') ? v : d);
// a clean UI element from whatever a room or script gave us
export function cleanGui(g = {}, i = 0) {
  const type = GUI_TYPES[g.type] ? g.type : 'label', T = GUI_TYPES[type];
  return {
    id: String(g.id || 'g' + Math.random().toString(36).slice(2, 9)).slice(0, 20),
    name: String(g.name || T.label + (i ? ' ' + (i + 1) : '')).slice(0, 30), type,
    text: String(g.text ?? T.text).slice(0, 200),
    x: num(g.x, 41, -50, 150), y: num(g.y, 10, -50, 150), w: num(g.w, T.w, 0.5, 100), h: num(g.h, T.h, 0.5, 100),
    bg: g.bg === '' ? '' : col(g.bg, T.bg), color: col(g.color, T.color), fill: col(g.fill, T.fill || '#33d17a'),
    size: num(g.size, type === 'icon' ? 40 : 18, 8, 120), radius: num(g.radius, type === 'label' || type === 'icon' ? 0 : 12, 0, 100),
    value: num(g.value, T.value ?? 1, 0, 1), visible: g.visible !== false, z: num(g.z, 0, -10, 10),
  };
}
export const cleanGuiList = list => (Array.isArray(list) ? list : Object.values(list || {})).slice(0, MAX_GUI).map(cleanGui);

// draw one element into `node` (creates the node if missing)
export function paintGui(g, node) {
  node ??= el('div');
  node.className = 'gui gui-' + g.type + (g.visible ? '' : ' gui-hidden');
  Object.assign(node.style, {
    left: g.x + '%', top: g.y + '%', width: g.w + '%', height: g.h + '%', zIndex: String(20 + g.z),
    background: g.type === 'bar' ? g.bg || 'transparent' : g.bg || 'transparent', color: g.color, borderRadius: g.radius + 'px',
    fontSize: `clamp(8px, ${g.size / 9}vmin, ${g.size}px)`,
  });
  if (g.type === 'bar') {
    node.textContent = '';
    const fill = el('i', { style: { width: (g.value * 100) + '%', background: g.fill, borderRadius: g.radius + 'px' } });
    node.append(fill);
    if (g.text) node.append(el('span', { text: g.text }));
  } else node.textContent = g.text;
  node.dataset.name = g.name;
  return node;
}

// the in-game layer: draws the room's UI and lets scripts change it
export class GuiLayer {
  constructor(host, list, { onClick } = {}) {
    this.host = host; this.onClick = onClick; this.items = new Map(); this.nodes = new Map();
    for (const g of cleanGuiList(list)) this.add(g);
  }
  add(g) {
    g = cleanGui(g, this.items.size);
    if (this.items.size >= MAX_GUI && !this.items.has(g.name)) return null;
    this.items.set(g.name, g);
    const node = paintGui(g, this.nodes.get(g.name));
    if (!this.nodes.has(g.name)) {
      this.nodes.set(g.name, node); this.host.append(node);
      if (g.type === 'button') { node.setAttribute('role', 'button'); node.tabIndex = 0; node.onclick = e => { e.stopPropagation(); this.onClick?.(this.items.get(node.dataset.name)?.name); }; }
    }
    return g;
  }
  set(name, props) {
    const g = this.items.get(name); if (!g) return;
    const next = cleanGui({ ...g, ...props, id: g.id, name: g.name, type: props.type && GUI_TYPES[props.type] ? props.type : g.type });
    this.items.set(name, next); paintGui(next, this.nodes.get(name));
  }
  remove(name) { this.nodes.get(name)?.remove(); this.nodes.delete(name); this.items.delete(name); }
}
