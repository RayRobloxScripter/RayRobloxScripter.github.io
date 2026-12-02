// Daily tasks: eight new ones every day (the same all day), worth up to 🪙 500 in total. They count while you play and
// pay out by themselves. The database rules keep the score too: each task once a day, never more than 500 a day, and
// only for someone who has been playing in the last few minutes.
import { el, esc } from './ui.js';
import { ME } from './auth.js';
import { OFFLINE } from './config.js';
import { r, update, increment, serverTimestamp } from './firebase.js';
import { walletNow } from './wallet.js';

export const DAILY_MAX = 500;
const PAY = { e: 40, m: 60, h: 100 }, KM = m => (m >= 1000 ? (m / 1000).toFixed(m % 1000 ? 1 : 0) + ' km' : Math.round(m) + ' m'), N = n => String(Math.floor(n)), MIN = s => Math.floor(s / 60) + ' min';
// id (first letter: e = easy 40, m = medium 60, h = hard 100), icon, text, goal, how to show the progress
const T = (id, icon, text, goal, show = N) => ({ id, icon, text, goal, show, pay: PAY[id[0]] });
export const TASKS = [
  T('e_walk', '👟', 'Walk or run 800 m', 800, KM), T('e_swim', '🏊', 'Swim 120 m', 120, KM), T('e_emote', '💃', 'Use 2 emotes', 2), T('e_chat', '💬', 'Say 3 things in chat', 3), T('e_jump', '🦘', 'Jump 40 times', 40), T('e_worlds', '🌍', 'Play 2 different games', 2), T('e_sit', '🪑', 'Sit in 3 different seats', 3),
  T('m_drive', '🚗', 'Drive 2.5 km in a car', 2500, KM), T('m_play', '⏱️', 'Play for 20 minutes', 1200, MIN), T('m_sail', '🛥️', 'Sail a yacht for 1.5 km', 1500, KM), T('m_fast', '🏁', 'Reach 120 km/h in a car', 120, v => N(v) + ' km/h'), T('m_friends', '👥', 'Play with other people for 8 minutes', 480, MIN), T('m_home', '🛋️', 'Place 3 things in your house', 3), T('m_fly', '🚁', 'Fly a helicopter for 1.5 km', 1500, KM),
  T('h_fly', '🚁', 'Fly a helicopter for 4 km', 4000, KM), T('h_land', '🎯', 'Make 3 soft landings away from the start pad', 3), T('h_high', '⛰️', 'Fly 250 m above the ground', 250, KM), T('h_play', '⏳', 'Play for 45 minutes', 2700, MIN), T('h_drive', '🛣️', 'Drive 7 km in a car', 7000, KM), T('h_sail', '⚓', 'Sail a yacht for 4 km', 4000, KM),
];
export const today = () => Math.floor(Date.now() / 864e5);
const hash = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
export function todays(day = today()) {
  const pick = (k, n) => TASKS.filter(t => t.id[0] === k).sort((a, b) => hash(day + a.id + (ME?.pid || '')) - hash(day + b.id + (ME?.pid || ''))).slice(0, n);
  return [...pick('e', 3), ...pick('m', 3), ...pick('h', 2)];                    // 3×40 + 3×60 + 2×100 = 500
}
// progress lives in this browser; what's been paid lives in the wallet
const key = () => `playerr.daily.${ME?.pid || 'x'}`;
let P = null;
function prog() { const d = today(); if (!P || P.day !== d) { try { P = JSON.parse(localStorage.getItem(key())); } catch {} if (P?.day !== d) P = { day: d, v: {}, set: {} }; } return P; }
let saveT = 0; const save = () => { if (!saveT) saveT = setTimeout(() => { saveT = 0; try { localStorage.setItem(key(), JSON.stringify(P)); } catch {} }, 1500); };
export const paid = id => { const t = walletNow()?.tk; return t?.day === today() && !!t.done?.[id] || !!prog().paid?.[id]; };
export const earnedToday = () => { const t = walletNow()?.tk; return t?.day === today() ? t.sum || 0 : 0; };
const value = t => Math.min(t.goal, prog().v[t.id] || 0);
const subs = new Set(); export const onDaily = f => (subs.add(f), () => subs.delete(f));
let queue = [], busy = false, notify = () => {};
const changed = (id, full) => { save(); if (full) subs.forEach(f => f(id)); };
function bump(id, fn) { const t = todays().find(x => x.id === id); if (!t) return; const p = prog(), was = p.v[id] || 0; if (was >= t.goal) return; const v = p.v[id] = fn(was); const done = v >= t.goal; if (done) { notify(`✅ Daily task done: ${t.text}`, 4); if (!queue.includes(id)) queue.push(id); pay(); } changed(id, done); }
export const add = (id, n = 1) => bump(id, v => v + n), best = (id, n) => bump(id, v => Math.max(v, n));
export function once(id, what) { const p = prog(), s = p.set[id] ??= []; if (s.includes(what)) return; s.push(what); add(id); }
async function pay() {
  if (busy || OFFLINE || !ME || ME.offline) return; busy = true;
  try {
    while (queue.length) {
      const id = queue[0], t = TASKS.find(x => x.id === id), w = walletNow(), day = today(), same = w?.tk?.day === day, sum = same ? w.tk.sum || 0 : 0;
      if (!t || paid(id) || sum + t.pay > DAILY_MAX) { queue.shift(); continue; }
      if (!w || !w.earnAt || Date.now() - w.earnAt > 11e5 || Date.now() - (w.tk?.at || 0) < 21e3) { setTimeout(pay, 15e3); return; }      // paid once you've been playing for a couple of minutes
      await update(r(`wallet/${ME.pid}`), { bal: increment(t.pay), tk: { day, id, at: serverTimestamp(), sum: sum + t.pay, done: { ...(same ? w.tk.done : {}), [id]: true } } });
      (prog().paid ??= {})[id] = true; queue.shift(); notify(`🪙 +${t.pay} for “${t.text}”`, 4); changed(id, true);
    }
  } catch (e) { console.warn('[Playerr] daily task', e.message); setTimeout(pay, 60e3); } finally { busy = false; }
}
export function startDaily(say) { notify = say; queue = todays().filter(t => value(t) >= t.goal && !paid(t.id)).map(t => t.id); pay(); }
// the list, for the game and the menu pages
export function dailyList() {
  const box = el('div', { class: 'daily' }), paint = () => {
    const list = todays(), got = Math.max(earnedToday(), list.filter(t => paid(t.id)).reduce((a, t) => a + t.pay, 0)), left = 864e5 - Date.now() % 864e5;
    box.innerHTML = `<div class="daily-top"><b>🪙 ${got} / ${DAILY_MAX}</b><span class="dim small">New tasks in ${Math.floor(left / 36e5)}h ${Math.floor(left % 36e5 / 6e4)}m</span></div><div class="daily-bar"><i style="width:${got / DAILY_MAX * 100}%"></i></div>` + list.map(t => { const v = value(t), done = v >= t.goal, ok = paid(t.id); return `<div class="daily-row ${done ? 'done' : ''}"><span class="di">${t.icon}</span><div class="grow"><div class="dt">${esc(t.text)}</div><div class="daily-bar sm"><i style="width:${v / t.goal * 100}%"></i></div></div><div class="dp">${ok ? '<b class="good">Paid ✓</b>' : done ? '<span class="dim small">Paying…</span>' : `<b>🪙 ${t.pay}</b><span class="dim small">${t.show(v)} / ${t.show(t.goal)}</span>`}</div></div>`; }).join('');
  };
  paint(); const t = setInterval(() => { if (!box.isConnected && box.seen) return clearInterval(t); box.seen = box.isConnected; paint(); }, 1500); return box;
}
