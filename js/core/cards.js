// Room cards used on Discover, profiles and search results.
import { el, esc, fmtCount } from './ui.js';
import { thumbFor } from '../worlds/index.js';

export function roomCard(rm, { href, premade = false, live } = {}) {
  const c = el('a', { class: 'rcard', href: href || (premade ? '/play.html?world=' + rm.id : '/room.html?id=' + rm.id) });
  const img = premade ? thumbFor(rm.id) : rm.thumb;
  c.innerHTML = `<div class="rthumb" style="background:${img ? `url('${esc(img)}') center/cover, ` : ''}${premade ? rm.gradient : 'linear-gradient(135deg,#1c2230,#2a3346)'}">${live ? `<span class="players">● ${live} playing</span>` : ''}</div>
    <div class="rbody"><div class="rname">${esc(rm.name)}</div>
    <div class="rmeta">${premade ? `<span>by Playerr</span><span>${esc(rm.tags[0])}</span>` : `<span>by ${esc(rm.ownerName || 'someone')}</span><span>👍 ${fmtCount(rm.likes)}</span><span>${fmtCount(rm.visits)} visits</span>`}</div></div>`;
  return c;
}
