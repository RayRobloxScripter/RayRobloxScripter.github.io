// Moderation (moderators only): reports from players, and the ban list.
import { pageDone, pageFail } from '../core/page-loader.js';
import { requireAccount, ME } from '../core/auth.js';
import { $, el, esc, spinner, toast, timeAgo, modal, confirmBox, avatarColor, initials } from '../core/ui.js';
import { renderNav } from '../core/nav.js';
import { applyDeviceClass } from '../core/device.js';
import { isAdmin, listReports, dismissReport, ban, unban, listBans, hideRoom, deleteMessage, FOREVER } from '../core/moderation.js';
import { getRoom } from '../core/rooms.js';
import { givePanel } from '../core/gift-home.js';

const page = $('#page');
const TYPE = { player: '👤 Player', room: '🏠 Room', chat: '💬 Message' };

async function main() {
  await requireAccount();
  applyDeviceClass(); renderNav('mod');
  if (!isAdmin()) { page.innerHTML = '<div class="empty">This page is for Playerr moderators.</div>'; return; }
  page.innerHTML = `<h1>Moderation</h1><p class="dim">Review what players reported. Bans stop someone from joining games, chatting and publishing rooms.</p>
    <div class="row" style="gap:.4rem;margin:1rem 0"><button class="chip on" data-t="reports">Reports</button><button class="chip" data-t="bans">Bans</button><button class="chip" data-t="gift">Give the Mansion</button></div><div id="body"></div>`;
  page.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { page.querySelectorAll('[data-t]').forEach(x => x.classList.toggle('on', x === b)); ({ bans, gift: () => $('#body').replaceChildren(givePanel('mansion')) }[b.dataset.t] || reports)(); });
  reports();
}

async function reports() {
  const box = $('#body'); box.innerHTML = spinner();
  const list = await listReports().catch(e => { box.innerHTML = `<div class="empty">Couldn’t load reports (${esc(e.message)}). Are the new database rules published?</div>`; return null; });
  if (!list) return;
  box.innerHTML = list.length ? '' : '<div class="empty">No reports. 🎉</div>';
  for (const rp of list) {
    const c = el('div', { class: 'card mod-card' });
    c.innerHTML = `<div class="row" style="justify-content:space-between;align-items:flex-start;gap:1rem">
        <div class="grow"><div class="dim small">${TYPE[rp.type] || rp.type} · ${timeAgo(rp.at)} · reported by ${esc(rp.byName || '?')}</div>
          <h3 style="margin:.2rem 0">${esc(rp.targetName || rp.target)}</h3>
          <div><span class="tag mod-reason">${esc(rp.reason)}</span></div>
          ${rp.context ? `<blockquote class="mod-quote">“${esc(rp.context)}”</blockquote>` : ''}
          ${rp.details ? `<p class="small" style="margin:.4rem 0 0">${esc(rp.details)}</p>` : ''}
          ${rp.room ? `<div class="dim small" style="margin-top:.3rem">Where: ${esc(rp.room)}</div>` : ''}</div></div>
      <div class="row mod-acts" style="margin-top:.8rem;flex-wrap:wrap;gap:.4rem"></div>`;
    const acts = c.querySelector('.mod-acts');
    const btn = (label, cls, fn) => { const b = el('button', { class: 'btn sm ' + cls }, label); b.onclick = async () => { b.disabled = true; try { await fn(); } catch (e) { toast(e.message, { kind: 'bad' }); } b.disabled = false; }; acts.append(b); };
    const playerPid = rp.type === 'room' ? null : rp.target;
    if (playerPid) {
      acts.append(el('a', { class: 'btn sm ghost', href: '/profile.html?u=' + encodeURIComponent(playerPid), target: '_blank' }, 'Profile'));
      btn('⛔ Ban…', 'danger', () => banDialog(playerPid, rp.targetName, rp.reason));
    }
    if (rp.type === 'chat' && rp.chatPath) btn('Delete message', 'ghost', async () => { await deleteMessage(rp.chatPath); toast('Message deleted'); });
    if (rp.type === 'room') {
      acts.append(el('a', { class: 'btn sm ghost', href: '/room.html?id=' + encodeURIComponent(rp.target), target: '_blank' }, 'View room'));
      const room = await getRoom(rp.target).catch(() => null);
      if (room) {
        btn(room.modHidden ? 'Put room back' : 'Take room down', room.modHidden ? 'ghost' : 'danger', async () => { await hideRoom(rp.target, !room.modHidden); room.modHidden = !room.modHidden; toast(room.modHidden ? 'Room taken down' : 'Room is back'); reports(); });
        btn('⛔ Ban the owner…', 'danger', () => banDialog(room.owner, room.ownerName, rp.reason));
      }
    }
    btn('Dismiss', 'ghost', async () => { await dismissReport(rp.id); c.remove(); });
    box.append(c);
  }
}

async function banDialog(pid, name, reason) {
  const body = el('div');
  body.innerHTML = `<p style="margin-top:0">Ban <b>${esc(name || pid)}</b> from Playerr?</p>
    <label class="dim small">How long</label><select class="input" id="bLen"><option value="1">1 day</option><option value="3">3 days</option><option value="7" selected>7 days</option><option value="30">30 days</option><option value="0">Permanent</option></select>
    <label class="dim small" style="display:block;margin-top:.8rem">Reason (they’ll see this)</label><input class="input" id="bReason" maxlength="200" value="${esc(reason || 'Breaking the rules')}">`;
  const ok = await modal({ title: 'Ban player', body, actions: [{ label: 'Cancel', value: false }, { label: 'Ban', primary: true, value: true, onClick: () => ({ days: Number(body.querySelector('#bLen').value), reason: body.querySelector('#bReason').value.trim() }) }] });
  if (!ok) return;
  await ban(pid, { ...ok, name });
  toast(`${name || 'Player'} is banned${ok.days ? ' for ' + ok.days + ' day' + (ok.days > 1 ? 's' : '') : ' permanently'}.`, { kind: 'good' });
}

async function bans() {
  const box = $('#body'); box.innerHTML = spinner();
  const list = await listBans().catch(e => { box.innerHTML = `<div class="empty">Couldn’t load bans (${esc(e.message)}).</div>`; return null; });
  if (!list) return;
  box.innerHTML = list.length ? '' : '<div class="empty">Nobody is banned.</div>';
  for (const b of list) {
    const row = el('div', { class: 'frow card', style: { marginBottom: '.5rem' } });
    row.innerHTML = `<span class="pfp" style="background:${avatarColor(b.pid)}">${esc(initials(b.name || '?'))}</span><div class="grow"><div class="fname">${esc(b.name || b.pid)}</div>
      <div class="fsub">${esc(b.reason)} · ${b.until >= FOREVER - 1 ? 'permanent' : 'until ' + new Date(b.until).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</div></div>`;
    const u = el('button', { class: 'btn sm ghost' }, 'Unban');
    u.onclick = async () => { if (await confirmBox('Unban?', `${b.name || 'This player'} will be able to play again right away.`, 'Unban')) { await unban(b.pid); row.remove(); toast('Unbanned'); } };
    row.append(u); box.append(row);
  }
}

main().then(pageDone).catch(e => { pageFail(e);  page.innerHTML = `<div class="empty">${esc(e.message)}</div>`; });
