// Every Playerr setting: its category, kind, default and label. The Settings page is built from this list.
// Saved on this device (instant) and in your private account record (so they follow you to other devices).
export const CATEGORIES = [
  { id: 'account', label: 'Account', icon: '👤' },
  { id: 'avatar', label: 'Avatar', icon: '🧍' },
  { id: 'performance', label: 'Performance', icon: '⚡' },
  { id: 'graphics', label: 'Graphics', icon: '🎨' },
  { id: 'controls', label: 'Controls', icon: '🎮' },
  { id: 'audio', label: 'Audio', icon: '🔊' },
  { id: 'social', label: 'Privacy & Social', icon: '💬' },
  { id: 'accessibility', label: 'Accessibility', icon: '♿' },
  { id: 'studio', label: 'Studio', icon: '🛠️' },
  { id: 'danger', label: 'Deactivate & Delete', icon: '⚠️' },
];

const opt = (...pairs) => pairs.map(p => (Array.isArray(p) ? { v: p[0], l: p[1] } : { v: p, l: String(p) }));
export const SETTINGS = [
  // Avatar
  { key: 'avatarModel', cat: 'avatar', kind: 'select', def: 'soldier', label: 'Character', options: opt(['soldier', 'Vanguard (realistic armour)'], ['michelle', 'Michelle'], ['avatar', 'Riley (realistic)'], ['vegas', 'Big Vegas'], ['clown', 'Clown'], ['goblin', 'Goblin'], ['xbot', 'X Bot']) },
  { key: 'avatarSkin', cat: 'hidden', kind: 'text', def: '', label: 'Equipped shop avatar' },   // set from the Avatar Shop
  { key: 'pet', cat: 'hidden', kind: 'text', def: '', label: 'Equipped pet' },                     // set from the Avatar Shop → Pets
  { key: 'avatarTint', cat: 'avatar', kind: 'color', def: '#ffffff', label: 'Outfit tint' },
  { key: 'avatarHeight', cat: 'avatar', kind: 'range', def: 1.0, min: 0.85, max: 1.15, step: 0.01, label: 'Height', fmt: v => Math.round(v * 180) + ' cm' },
  // Performance
  { key: 'quality', cat: 'performance', kind: 'select', def: 'auto', label: 'Graphics quality', desc: 'Auto picks the best setting for this device.', options: opt(['auto', 'Auto'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']) },
  { key: 'resScale', cat: 'performance', kind: 'range', def: 1, min: 0.5, max: 1, step: 0.05, label: 'Render resolution', fmt: v => Math.round(v * 100) + '%' },
  { key: 'dynamicRes', cat: 'performance', kind: 'toggle', def: true, label: 'Dynamic resolution', desc: 'Lowers resolution a little when the frame rate drops.' },
  { key: 'maxFps', cat: 'performance', kind: 'select', def: '0', label: 'Frame rate limit', options: opt(['30', '30 FPS'], ['60', '60 FPS'], ['120', '120 FPS'], ['0', 'Unlimited']) },
  { key: 'shadows', cat: 'performance', kind: 'toggle', def: true, label: 'Shadows' },
  { key: 'shadowRes', cat: 'performance', kind: 'select', def: 'auto', label: 'Shadow quality', options: opt(['auto', 'Auto'], ['1024', 'Low'], ['2048', 'Medium'], ['4096', 'High']) },
  { key: 'ao', cat: 'performance', kind: 'select', def: 'auto', label: 'Ambient occlusion', desc: 'Soft contact shadows in corners.', options: opt(['auto', 'Auto'], ['off', 'Off'], ['on', 'On']) },
  { key: 'bloom', cat: 'performance', kind: 'toggle', def: true, label: 'Bloom (glow)' },
  { key: 'reflections', cat: 'performance', kind: 'select', def: 'auto', label: 'Reflections', options: opt(['auto', 'Auto'], ['off', 'Environment only'], ['low', 'Real-time (low)'], ['high', 'Real-time (high)']) },
  { key: 'water', cat: 'performance', kind: 'select', def: 'auto', label: 'Water quality', options: opt(['auto', 'Auto'], ['low', 'Low'], ['high', 'High (reflective)']) },
  { key: 'grass', cat: 'performance', kind: 'range', def: 1, min: 0, max: 1.5, step: 0.05, label: 'Grass density', fmt: v => Math.round(v * 100) + '%' },
  { key: 'trees', cat: 'performance', kind: 'range', def: 1, min: 0.2, max: 1.5, step: 0.05, label: 'Tree density', fmt: v => Math.round(v * 100) + '%' },
  { key: 'drawDistance', cat: 'performance', kind: 'range', def: 1500, min: 300, max: 4000, step: 100, label: 'Draw distance', fmt: v => v + ' m' },
  { key: 'antialias', cat: 'performance', kind: 'select', def: 'auto', label: 'Anti-aliasing', options: opt(['auto', 'Auto'], ['off', 'Off'], ['smaa', 'SMAA'], ['msaa', 'MSAA 4×']) },
  { key: 'anisotropy', cat: 'performance', kind: 'select', def: '8', label: 'Texture filtering', options: opt(['1', 'Off'], ['4', '4×'], ['8', '8×'], ['16', '16×']) },
  { key: 'particles', cat: 'performance', kind: 'toggle', def: true, label: 'Weather & particles' },
  { key: 'showFps', cat: 'performance', kind: 'toggle', def: false, label: 'Show FPS counter' },
  // Graphics
  { key: 'webgpu', cat: 'graphics', kind: 'toggle', def: false, label: 'WebGPU', desc: 'Draws games with WebGPU, the newer and faster graphics system, instead of WebGL. Some games need it on (or off) to join.', needs: 'webgpu' },
  { key: 'exposure', cat: 'graphics', kind: 'range', def: 1, min: 0.5, max: 1.8, step: 0.05, label: 'Brightness', fmt: v => Math.round(v * 100) + '%' },
  { key: 'fov', cat: 'graphics', kind: 'range', def: 70, min: 55, max: 100, step: 1, label: 'Field of view', fmt: v => v + '°' },
  { key: 'toneMap', cat: 'graphics', kind: 'select', def: 'aces', label: 'Colour style', options: opt(['aces', 'Cinematic (ACES)'], ['agx', 'Natural (AgX)'], ['reinhard', 'Soft (Reinhard)']) },
  { key: 'timeOverride', cat: 'graphics', kind: 'select', def: 'world', label: 'Time of day', desc: 'Override the time each world sets.', options: opt(['world', 'Use the world’s time'], ['8', 'Morning'], ['13', 'Midday'], ['18.4', 'Sunset'], ['22', 'Night']) },
  { key: 'scanTextures', cat: 'graphics', kind: 'toggle', def: true, label: 'Photo-scanned textures', desc: 'Real photographed brick, plaster, wood, stone and metal on buildings.' },
  { key: 'clouds', cat: 'graphics', kind: 'toggle', def: true, label: 'Clouds' },
  { key: 'shaders', cat: 'graphics', kind: 'toggle', def: true, label: 'Shader effects', desc: 'Master switch for volumetric light, sun rays and colour grading. Turn off if the game looks wrong or runs slowly.' },
  { key: 'volumetric', cat: 'graphics', kind: 'toggle', def: true, label: 'Volumetric light', desc: 'Beams of sunlight you can see in the air, through trees and windows.' },
  { key: 'sunRays', cat: 'graphics', kind: 'toggle', def: true, label: 'Sun rays', desc: 'Light beams streaming from the sun through trees, windows and clouds.' },
  { key: 'grading', cat: 'graphics', kind: 'toggle', def: true, label: 'Cinematic colour grading', desc: 'Film-like colour that changes with the time of day.' },
  { key: 'sharpShadows', cat: 'graphics', kind: 'toggle', def: true, label: 'Sharp close-up shadows', desc: 'Focuses shadow detail around you; zoomed out, shadows reach further.' },
  { key: 'fog', cat: 'graphics', kind: 'toggle', def: true, label: 'Atmospheric fog' },
  { key: 'vignette', cat: 'graphics', kind: 'toggle', def: true, label: 'Vignette' },
  { key: 'grain', cat: 'graphics', kind: 'toggle', def: false, label: 'Film grain' },
  { key: 'camSmooth', cat: 'graphics', kind: 'range', def: 0.5, min: 0, max: 1, step: 0.05, label: 'Camera smoothing', fmt: v => Math.round(v * 100) + '%' },
  // Controls
  { key: 'device', cat: 'controls', kind: 'select', def: 'auto', label: 'Device layout', desc: 'Auto detects touch screens.', options: opt(['auto', 'Auto-detect'], ['desktop', 'Computer'], ['mobile', 'Phone / tablet']) },
  { key: 'sensitivity', cat: 'controls', kind: 'range', def: 1, min: 0.2, max: 3, step: 0.05, label: 'Camera sensitivity', fmt: v => v.toFixed(2) + '×' },
  { key: 'invertY', cat: 'controls', kind: 'toggle', def: false, label: 'Invert camera Y' },
  { key: 'sprintMode', cat: 'controls', kind: 'select', def: 'hold', label: 'Sprint', options: opt(['hold', 'Hold Shift'], ['toggle', 'Press Shift to toggle']) },
  { key: 'shiftLock', cat: 'controls', kind: 'toggle', def: false, label: 'Shift lock (Ctrl)', desc: 'Ctrl locks the mouse so the camera follows it.' },
  { key: 'camDistance', cat: 'controls', kind: 'range', def: 7, min: 2, max: 20, step: 0.5, label: 'Default camera distance', fmt: v => v + ' m' },
  { key: 'joySize', cat: 'controls', kind: 'range', def: 1, min: 0.7, max: 1.5, step: 0.05, label: 'Joystick size', fmt: v => Math.round(v * 100) + '%' },
  { key: 'joySide', cat: 'controls', kind: 'select', def: 'left', label: 'Joystick side', options: opt(['left', 'Left'], ['right', 'Right']) },
  { key: 'jumpSize', cat: 'controls', kind: 'range', def: 1, min: 0.7, max: 1.5, step: 0.05, label: 'Jump button size', fmt: v => Math.round(v * 100) + '%' },
  { key: 'touchSens', cat: 'controls', kind: 'range', def: 1, min: 0.3, max: 3, step: 0.05, label: 'Touch camera sensitivity', fmt: v => v.toFixed(2) + '×' },
  { key: 'vibration', cat: 'controls', kind: 'toggle', def: true, label: 'Vibration (phones)' },
  // Audio
  { key: 'volMaster', cat: 'audio', kind: 'range', def: 0.8, min: 0, max: 1, step: 0.05, label: 'Master volume', fmt: v => Math.round(v * 100) + '%' },
  { key: 'volMusic', cat: 'audio', kind: 'range', def: 0.35, min: 0, max: 1, step: 0.05, label: 'Music', fmt: v => Math.round(v * 100) + '%' },
  { key: 'volSfx', cat: 'audio', kind: 'range', def: 0.8, min: 0, max: 1, step: 0.05, label: 'Sound effects', fmt: v => Math.round(v * 100) + '%' },
  { key: 'volAmbient', cat: 'audio', kind: 'range', def: 0.7, min: 0, max: 1, step: 0.05, label: 'Ambience (wind, waves, rain)', fmt: v => Math.round(v * 100) + '%' },
  { key: 'footsteps', cat: 'audio', kind: 'toggle', def: true, label: 'Footsteps' },
  { key: 'muteHidden', cat: 'audio', kind: 'toggle', def: true, label: 'Mute when the tab is hidden' },
  // Privacy & Social
  { key: 'friendReqs', cat: 'social', kind: 'select', def: 'everyone', label: 'Who can send me friend requests', public: true, options: opt(['everyone', 'Everyone'], ['nobody', 'Nobody']) },
  { key: 'showOnline', cat: 'social', kind: 'toggle', def: true, label: 'Show when I’m online', public: true },
  { key: 'showRoom', cat: 'social', kind: 'toggle', def: true, label: 'Let friends see what I’m playing', public: true },
  { key: 'chat', cat: 'social', kind: 'toggle', def: true, label: 'In-game chat' },
  { key: 'chatFilter', cat: 'social', kind: 'toggle', def: true, label: 'Filter bad language' },
  { key: 'bubbles', cat: 'social', kind: 'toggle', def: true, label: 'Chat bubbles above players' },
  { key: 'names', cat: 'social', kind: 'toggle', def: true, label: 'Show player names' },
  { key: 'notifySound', cat: 'social', kind: 'toggle', def: true, label: 'Sound for friend requests' },
  // Accessibility
  { key: 'uiScale', cat: 'accessibility', kind: 'range', def: 1, min: 0.8, max: 1.4, step: 0.05, label: 'Interface size', fmt: v => Math.round(v * 100) + '%' },
  { key: 'reduceMotion', cat: 'accessibility', kind: 'toggle', def: false, label: 'Reduce motion' },
  { key: 'highContrast', cat: 'accessibility', kind: 'toggle', def: false, label: 'High-contrast interface' },
  { key: 'colorblind', cat: 'accessibility', kind: 'select', def: 'none', label: 'Colour-blind filter', options: opt(['none', 'Off'], ['protan', 'Protanopia'], ['deutan', 'Deuteranopia'], ['tritan', 'Tritanopia']) },
  { key: 'crosshair', cat: 'accessibility', kind: 'toggle', def: false, label: 'Centre dot in shift lock / first person' },
  // Studio
  { key: 'snap', cat: 'studio', kind: 'select', def: '1', label: 'Move snap', options: opt(['0', 'Off'], ['0.25', '0.25 m'], ['0.5', '0.5 m'], ['1', '1 m'], ['2', '2 m']) },
  { key: 'rotSnap', cat: 'studio', kind: 'select', def: '15', label: 'Rotate snap', options: opt(['0', 'Off'], ['5', '5°'], ['15', '15°'], ['45', '45°'], ['90', '90°']) },
  { key: 'autosave', cat: 'studio', kind: 'toggle', def: true, label: 'Autosave drafts every minute' },
  { key: 'grid', cat: 'studio', kind: 'toggle', def: true, label: 'Show grid' },
  { key: 'codeSize', cat: 'studio', kind: 'range', def: 13, min: 11, max: 20, step: 1, label: 'Script editor text size', fmt: v => v + ' px' },
];

const LS_KEY = 'playerr.settings';
const listeners = new Set();
let cache = null;
export function defaults() { return Object.fromEntries(SETTINGS.map(s => [s.key, s.def])); }
export function load() {
  if (cache) return cache;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(LS_KEY)) || {}; } catch {}
  cache = { ...defaults(), ...saved };
  return cache;
}
export const get = key => load()[key];
// my avatar as the game shares it: character, tint, height and the equipped shop avatar (skin)
export const myAvatar = () => { const v = load(); return { m: v.avatarModel, c: v.avatarTint, h: v.avatarHeight, ...(v.avatarSkin ? { s: v.avatarSkin } : {}) }; };
export function setMany(obj, { silent } = {}) {
  load(); Object.assign(cache, obj);
  try { localStorage.setItem(LS_KEY, JSON.stringify(cache)); } catch {}
  if (!silent) listeners.forEach(fn => fn(obj, cache));
  applyDocument();
}
export const set = (key, v) => setMany({ [key]: v });
export const onChange = fn => (listeners.add(fn), () => listeners.delete(fn));
export const publicPrefs = () => Object.fromEntries(SETTINGS.filter(s => s.public).map(s => [s.key, load()[s.key]]));

// Page-wide visual settings (interface size, contrast, colour-blind filter, motion)
export function applyDocument() {
  const s = load(), h = document.documentElement;
  h.style.setProperty('--ui-scale', s.uiScale);
  h.classList.toggle('hc', !!s.highContrast);
  h.classList.toggle('reduce-motion', !!s.reduceMotion);
  h.dataset.cb = s.colorblind;
  if (s.colorblind !== 'none' && document.body && !document.getElementById('cbFilters')) {
    const m = { protan: '0.567 0.433 0 0 0 0.558 0.442 0 0 0 0 0.242 0.758 0 0 0 0 0 1 0', deutan: '0.625 0.375 0 0 0 0.7 0.3 0 0 0 0 0.3 0.7 0 0 0 0 0 1 0', tritan: '0.95 0.05 0 0 0 0 0.433 0.567 0 0 0 0.475 0.525 0 0 0 0 0 1 0' };
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.id = 'cbFilters'; svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.style.position = 'absolute';
    svg.innerHTML = Object.entries(m).map(([k, v]) => `<filter id="cb-${k}"><feColorMatrix type="matrix" values="${v}"/></filter>`).join('');
    document.body.append(svg);
  }
}
