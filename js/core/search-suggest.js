// Search box helpers: as you type, up to 4 rooms that match slide down under the box, with a
// "✨ Search with AI" button on top (Dash finds rooms from a description). Also the list of rooms the AI
// chooses from, and the streamed AI search itself.
import { el, esc } from './ui.js';
import { OFFLINE, CONFIG } from './config.js';
import { ME } from './auth.js';
import { popular, newest } from './rooms.js';

const MAX = 4;
let indexJob = null;
// every room we know about: Playerr worlds + the most popular and newest player rooms (fetched once per visit)
export function roomIndex() {
  indexJob ??= (async () => {
    const { PREMADE } = await import('../worlds/index.js');       // loaded only when someone searches
    const pre = PREMADE.map(w => ({ id: 'w:' + w.id, name: w.name, desc: w.desc || '', tags: w.tags || [], players: w.players, by: 'Playerr', href: '/play.html?world=' + w.id, premade: true, gradient: w.gradient }));
    if (OFFLINE) return pre;
    const [pop, fresh] = await Promise.all([popular(150).catch(() => []), newest(80).catch(() => [])]);
    const seen = new Set(), rooms = [];
    for (const rm of [...pop, ...fresh]) {
      if (seen.has(rm.id)) continue; seen.add(rm.id);
      rooms.push({ id: rm.id, name: rm.name || 'Untitled', desc: rm.desc || '', tags: [], players: rm.maxPlayers || 20, by: rm.ownerName || '', href: '/room.html?id=' + rm.id, thumb: rm.thumb, visits: rm.visits || 0, likes: rm.likes || 0 });
    }
    return [...pre, ...rooms];
  })();
  return indexJob;
}
// best matches for what's typed: names starting with it first, then a word starting with it, then anywhere
function matches(all, q) {
  q = q.toLowerCase().trim(); if (!q) return [];
  const score = r => {
    const n = r.name.toLowerCase();
    if (n.startsWith(q)) return 3;
    if (n.split(/[\s\-_:]+/).some(w => w.startsWith(q))) return 2;
    if (n.includes(q) || r.tags.some(t => t.toLowerCase().startsWith(q))) return 1;
    return 0;
  };
  return all.map(r => [score(r), r]).filter(([s]) => s).sort((a, b) => b[0] - a[0] || (b[1].visits || 0) - (a[1].visits || 0)).slice(0, MAX).map(([, r]) => r);
}
const mark = (name, q) => { const i = name.toLowerCase().indexOf(q.toLowerCase().trim()); return i < 0 || !q.trim() ? esc(name) : esc(name.slice(0, i)) + '<b>' + esc(name.slice(i, i + q.trim().length)) + '</b>' + esc(name.slice(i + q.trim().length)); };

// add suggestions to a search form (its input is named "q")
export function attachSuggest(form, { onSearch } = {}) {
  const input = form.querySelector('input[name=q]'); if (!input) return;
  form.classList.add('sg-host');
  // the list lives on <body> and is placed under the box, so parts of the page that hide overflow can't cut it off
  const box = el('div', { class: 'sg-box hide', role: 'listbox' });
  document.body.append(box);
  const place = () => { const r = form.getBoundingClientRect(); Object.assign(box.style, { left: r.left + 'px', top: r.bottom + 6 + 'px', width: Math.max(260, r.width) + 'px' }); };
  addEventListener('resize', () => { if (!box.classList.contains('hide')) place(); });
  addEventListener('scroll', () => { if (!box.classList.contains('hide')) place(); }, { passive: true, capture: true });
  let shown = [], active = -1, token = 0;
  const go = q => (onSearch ? onSearch(q) : (location.href = '/index.html?q=' + encodeURIComponent(q)));
  const ai = q => { location.href = '/index.html?ai=' + encodeURIComponent(q); };
  const close = () => { box.classList.add('hide'); active = -1; };
  const paint = async () => {
    const q = input.value, my = ++token;
    if (!q.trim()) { close(); box.innerHTML = ''; shown = []; return; }
    const all = await roomIndex(); if (my !== token) return;
    const list = matches(all, q);
    // keep rows that are still there (so they don't re-animate), slide new ones in
    const before = new Set(shown.map(r => r.id));
    box.innerHTML = `<button type="button" class="sg-ai" data-i="ai"><span>✨</span><span class="grow">Search with AI <em>“${esc(q.trim().slice(0, 60))}”</em></span><kbd>Dash</kbd></button>` +
      list.map((r, i) => `<a class="sg-row ${before.has(r.id) ? '' : 'sg-new'}" href="${esc(r.href)}" data-i="${i}" style="--d:${i * 45}ms"><span class="sg-ic">${r.premade ? '🌍' : '🎮'}</span><span class="grow"><span class="sg-name">${mark(r.name, q)}</span><span class="sg-by">${esc(r.by ? 'by ' + r.by : '')}</span></span><span class="sg-go">↗</span></a>`).join('') +
      (list.length ? '' : `<div class="sg-none">No rooms start with “${esc(q.trim().slice(0, 40))}” — try AI search</div>`);
    shown = list; active = -1;
    place(); box.classList.remove('hide');
    box.querySelector('.sg-ai').onclick = () => ai(input.value.trim());
  };
  input.addEventListener('input', paint);
  input.addEventListener('focus', () => { roomIndex(); if (input.value.trim()) paint(); });
  input.addEventListener('keydown', e => {
    if (box.classList.contains('hide')) return;
    const items = [...box.querySelectorAll('.sg-ai, .sg-row')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); active = Math.max(-1, Math.min(items.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1)));
      items.forEach((x, i) => x.classList.toggle('on', i === active));
    } else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); items[active].click(); }
    else if (e.key === 'Escape') close();
  });
  document.addEventListener('pointerdown', e => { if (!form.contains(e.target) && !box.contains(e.target)) close(); });
  form.addEventListener('submit', e => { e.preventDefault(); close(); const v = input.value.trim(); if (v) go(v); });
}

// ---------- AI search: Dash reads the room list and picks the best matches (streamed) ----------
// onText(intro so far), onPick({ room, why }), resolves when done
export async function aiSearch(query, { onText, onPick, signal } = {}) {
  if (OFFLINE || !ME?.help) throw Object.assign(new Error('Sign in to search with AI.'), { status: 401 });
  const all = await roomIndex();
  const rooms = all.slice(0, 220).map(r => ({ id: r.id, n: r.name.slice(0, 50), d: r.desc.replace(/\s+/g, ' ').slice(0, 160), p: r.players, t: r.tags.join(', ').slice(0, 60) }));
  const res = await fetch(CONFIG.serviceUrl + '/search', { method: 'POST', signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ help: ME.help, query: String(query).slice(0, 300), rooms }) });
  if (!res.ok) {
    let j = {}; try { j = await res.json(); } catch {}
    throw Object.assign(new Error(j.error || (res.status === 404 ? 'AI search isn’t set up on the Playerr service yet.' : 'AI search failed (' + res.status + ')')), { status: res.status });
  }
  const byId = new Map(all.map(r => [r.id, r])), picked = new Set();
  const reader = res.body.getReader(), dec = new TextDecoder();
  let text = '';
  const handle = final => {
    // the intro is everything before the first "#id" line; each complete "#id — why" line is a pick
    const lines = text.split('\n');
    const done = final ? lines : lines.slice(0, -1);
    const intro = [];
    for (const raw of lines) { const l = raw.trim(); if (/^[-*•\s]*#\S/.test(l)) break; intro.push(raw); }
    onText?.(intro.join('\n').trim());
    for (const raw of done) {
      const m = /^[-*•\s]*#\s*([\w-]+(?::[\w-]+)?)\s*(?:[—–:|-]+\s*)?(.*)$/.exec(raw.trim());
      if (!m || picked.has(m[1])) continue;
      const room = byId.get(m[1]); if (!room) continue;
      picked.add(m[1]); onPick?.({ room, why: m[2].trim() });
    }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    text += dec.decode(value, { stream: true }); handle(false);
  }
  text += dec.decode(); handle(true);
  return { picks: picked.size, text };
}
