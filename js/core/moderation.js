// Safety: anyone can report a player, a room or a chat message; moderators (ADMINS) review the reports,
// ban players for a while or for good, hide rooms and delete messages. The database rules enforce bans,
// so a banned player can't join servers, chat or publish rooms.
//   reports/<id>  = { type, target, targetName, reason, details, context, room, chatPath, by, byName, at }
//   bans/<pid>    = { reason, at, until (ms), by, name }
import { r, val, set, update, push, remove, get, query, orderByChild, limitToLast } from './firebase.js';
import { ME } from './auth.js';
import { el, esc, modal, toast } from './ui.js';

export const ADMINS = ['exvq2i2ucwt7h4w2'];               // sync
export const isAdmin = () => !!ME && ADMINS.includes(ME.pid);
export const FOREVER = 9e15;
export const REASONS = ['Bullying or harassment', 'Swearing or rude language', 'Inappropriate content', 'Scamming or asking for personal info', 'Cheating or exploiting', 'Impersonation', 'Something else'];

export function report(o) {
  return set(push(r('reports')), {
    type: o.type, target: String(o.target || '').slice(0, 60), targetName: String(o.targetName || '').slice(0, 60),
    reason: String(o.reason).slice(0, 60), details: String(o.details || '').slice(0, 500), context: String(o.context || '').slice(0, 300),
    room: String(o.room || '').slice(0, 60), chatPath: String(o.chatPath || '').slice(0, 120),
    by: ME.pid, byName: ME.profile.username, at: Date.now(),
  });
}
// the "Report" dialog: what's wrong + optional details
export async function reportDialog(o) {
  const what = { player: 'player', room: 'room', chat: 'message' }[o.type] || 'thing';
  const body = el('div');
  body.innerHTML = `<p class="dim small" style="margin-top:0">Reporting ${esc(what)} <b>${esc(o.targetName || '')}</b>${o.context ? `:<br><i>“${esc(o.context)}”</i>` : ''}. Moderators will review it. Reports are private — they won’t be told who reported them.</p>
    <label class="dim small">What’s wrong?</label><select class="input" id="rReason">${REASONS.map(x => `<option>${esc(x)}</option>`).join('')}</select>
    <label class="dim small" style="display:block;margin-top:.8rem">Anything else? (optional)</label><textarea class="input" id="rDetails" rows="3" maxlength="500" placeholder="What happened?"></textarea>`;
  const ok = await modal({ title: 'Report ' + what, body, actions: [{ label: 'Cancel', value: false }, { label: 'Send report', primary: true, value: true, onClick: () => ({ reason: body.querySelector('#rReason').value, details: body.querySelector('#rDetails').value.trim() }) }] });
  if (!ok) return false;
  try { await report({ ...o, ...ok }); toast('Thanks — your report was sent to the moderators.', { kind: 'good' }); return true; }
  catch (e) { toast('Couldn’t send the report: ' + e.message, { kind: 'bad' }); return false; }
}

// ---------- moderators ----------
export async function listReports(limit = 200) {
  const v = (await get(query(r('reports'), orderByChild('at'), limitToLast(limit)))).val() || {};
  return Object.entries(v).map(([id, x]) => ({ id, ...x })).sort((a, b) => b.at - a.at);
}
export const dismissReport = id => remove(r(`reports/${id}`));
export async function ban(pid, { reason, days, name }) {
  await set(r(`bans/${pid}`), { reason: String(reason || 'Breaking the rules').slice(0, 200), at: Date.now(), until: days ? Date.now() + days * 864e5 : FOREVER, by: ME.pid, name: String(name || '').slice(0, 30) });
}
export const unban = pid => remove(r(`bans/${pid}`));
export async function listBans() { return Object.entries((await val('bans')) || {}).map(([pid, b]) => ({ pid, ...b })).filter(b => b.until > Date.now()).sort((a, b) => b.at - a.at); }
export const hideRoom = (id, hidden) => set(r(`rooms/${id}/modHidden`), hidden ? true : null);
export const deleteMessage = path => (path && /^chat\/[^/]+\/[^/]+$/.test(path) ? remove(r(path)) : Promise.resolve());
// is this player banned on Playerr right now? → the ban, or null
export async function activeBan(pid) {
  const b = await val(`bans/${pid}`).catch(() => null);
  return b && b.until > Date.now() ? b : null;
}
