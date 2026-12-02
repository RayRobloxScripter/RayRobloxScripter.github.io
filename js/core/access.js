// Who can get into a room or a house: everyone, anyone with the link, friends, or just the owner.
// Rooms: rooms/<id>/public stays true only for public rooms (so they're the only ones ever listed) and `access` says which
// kind the others are. "Link" uses a secret key (linkKey/<id>, only the owner can read it) that's part of the link: opening
// the link writes the key to linkIn/<id>/<browser>, which the database only accepts if it's right, and the database rules
// then let that browser load the room. A new key cuts off everyone who used the old link. Houses use the id h_<player id>.
import { r, val, set, auth } from './firebase.js';
import { ME } from './auth.js';
import { el, esc, modal, toast, randomId } from './ui.js';

export const ACCESS = {
  public: ['🌍', 'Public', 'Anyone can find it and come in'],
  link: ['🔗', 'Anyone with the link', 'It’s never listed. People need the link you send them'],
  friends: ['👥', 'Friends only', 'Only people on your friends list'],
  private: ['🔒', 'Private', 'Only you'],
};
export const accessOf = rm => rm?.public !== false ? 'public' : ACCESS[rm.access] && rm.access !== 'public' ? rm.access : 'private';
export const accessLabel = a => `${ACCESS[a][0]} ${ACCESS[a][1]}`;
export const accessRows = (now, name = 'acc') => Object.entries(ACCESS).map(([v, [i, t, d]]) => `<label class="access-row"><input type="radio" name="${name}" value="${v}" ${v === now ? 'checked' : ''}><span><b>${i} ${esc(t)}</b><br><span class="dim small">${esc(d)}</span></span></label>`).join('');

const uid = () => auth.currentUser?.uid;
// the database checks friends by player id, so tell it which player this browser is
export const sayWho = () => set(r('pidOf/' + uid()), ME.pid).catch(() => {});
export const isFriendOf = pid => val(`friends/${pid}/${ME.pid}`).then(v => !!v).catch(() => false);
// use a link's key (or the one this browser used before). → true if it still works
export async function useLink(id, key) {
  key ||= await val(`linkIn/${id}/${uid()}`).catch(() => null);
  if (!key || !/^[a-z0-9]{10,40}$/i.test(key)) return false;
  return set(r(`linkIn/${id}/${uid()}`), key).then(() => true, () => false);
}
// the owner's key (made the first time it's needed; fresh = make a new one)
export async function linkKey(id, fresh = false) {
  let k = fresh ? null : await val(`linkKey/${id}`).catch(() => null);
  if (!k) await set(r(`linkKey/${id}`), k = randomId(20));
  return k;
}
// may I open this room's page? (the database checks again when the room itself loads)
export async function canOpen(rm, key) {
  if (rm.owner === ME.pid) return true;
  const a = accessOf(rm); if (a === 'public') return true;
  await sayWho();
  if (await val(`roomCollab/${rm.id}/${ME.pid}`).catch(() => null)) return true;
  return a === 'friends' ? isFriendOf(rm.owner) : a === 'link' ? useLink(rm.id, key) : false;
}
export const copyText = async (text, msg = 'Link copied') => { try { await navigator.clipboard.writeText(text); toast(msg, { kind: 'good' }); } catch { prompt('Copy this link:', text); } };
// the link to give people, with "copy" and "new link" (o = { id, url: key => string })
export function linkBox({ id, url }) {
  const b = el('div', { class: 'link-box', html: '<input class="input" readonly aria-label="Link" value="Loading…"><button class="btn sm primary" data-a="copy">Copy</button><button class="btn sm ghost" data-a="new" title="The old link stops working">New link</button>' }), i = b.querySelector('input');
  const load = f => linkKey(id, f).then(k => { i.value = url(k); }, e => { i.value = ''; i.placeholder = 'Couldn’t make a link: ' + e.message; });
  load(); i.onclick = () => i.select();
  b.querySelector('[data-a=copy]').onclick = e => { e.preventDefault(); if (i.value.startsWith('http')) copyText(i.value); };
  b.querySelector('[data-a=new]').onclick = async e => { e.preventDefault(); await load(true); toast('New link made. The old one doesn’t work any more.'); };
  return b;
}
// the dialog: → the new choice, or null. o = { title, now, id, url }
export async function askAccess({ title, now, id, url }) {
  const body = el('div', { html: accessRows(now) }); let box = null;
  const paint = () => { const on = body.querySelector('input:checked')?.value === 'link'; if (on && !box) { box = linkBox({ id, url }); if (now !== 'link') box.append(el('p', { class: 'dim small', text: 'The link starts working when you press Save.' })); body.append(box); }; if (box) box.style.display = on ? '' : 'none'; };
  body.addEventListener('change', paint); paint();
  return await modal({ title, body, actions: [{ label: 'Cancel', value: null }, { label: 'Save', primary: true, onClick: () => body.querySelector('input[name=acc]:checked')?.value }] }) || null;
}
