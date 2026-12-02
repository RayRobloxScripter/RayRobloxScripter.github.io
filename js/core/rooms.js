// Rooms (player-made worlds). rooms/<id> = the listing (small), roomData/<id> = the world itself.
import { r, val, set, update, remove, push, get, query, orderByChild, startAt, endAt, equalTo, limitToLast, limitToFirst, runTransaction } from './firebase.js';
import { ME } from './auth.js';
import { randomId } from './ui.js';
import { accessOf, isFriendOf, sayWho, useLink } from './access.js';

const visible = rm => rm && rm.public !== false && !rm.hidden && !rm.modHidden;   // modHidden: taken down by a moderator
const list = obj => Object.entries(obj || {}).map(([id, v]) => ({ id, ...v }));

export async function search(text, limit = 40) {
  const q = text.trim().toLowerCase();
  if (!q) return popular(limit);
  const snap = await get(query(r('rooms'), orderByChild('nameLower'), startAt(q), endAt(q + ''), limitToFirst(limit)));
  let rooms = list(snap.val()).filter(visible);
  if (rooms.length < 8) {        // also match words inside the name / description among popular rooms
    const extra = (await popular(200)).filter(rm => !rooms.some(x => x.id === rm.id) && ((rm.nameLower || '').includes(q) || (rm.desc || '').toLowerCase().includes(q) || (rm.ownerName || '').toLowerCase() === q));
    rooms = rooms.concat(extra);
  }
  return rooms.slice(0, limit);
}
export async function popular(limit = 30) {
  const snap = await get(query(r('rooms'), orderByChild('visits'), limitToLast(limit)));
  return list(snap.val()).filter(visible).sort((a, b) => (b.visits || 0) - (a.visits || 0));
}
export async function newest(limit = 30) {
  const snap = await get(query(r('rooms'), orderByChild('createdAt'), limitToLast(limit)));
  return list(snap.val()).filter(visible).sort((a, b) => b.createdAt - a.createdAt);
}
export async function byOwner(pid) {
  const snap = await get(query(r('rooms'), orderByChild('owner'), equalTo(pid)));
  const all = list(snap.val()), friend = pid !== ME?.pid && all.some(rm => accessOf(rm) === 'friends') && await isFriendOf(pid);      // friends see friends-only rooms too
  return all.filter(rm => pid === ME?.pid || visible(rm) || (friend && accessOf(rm) === 'friends' && !rm.hidden && !rm.modHidden)).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}
export const getRoom = async id => { const v = await val(`rooms/${id}`); return v ? { id, ...v } : null; };
// rm, key: for rooms that aren't public, so the database can check who's asking (see access.js)
export async function getRoomData(id, rm = null, key = null) {
  if (rm && accessOf(rm) !== 'public' && rm.owner !== ME.pid) { await sayWho(); if (accessOf(rm) === 'link') await useLink(id, key); }
  const v = await val(`roomData/${id}`);
  if (!v) return null;
  try { return { ...JSON.parse(v.json || '{}'), script: v.script || '' }; } catch { return null; }
}
// Save (create or update) a room. world = { base, env, parts }, script = string, meta = { name, desc, access, thumb }
export async function saveRoom(id, meta, world, script) {
  id = id || randomId(12);
  const existing = await val(`rooms/${id}`);
  const now = Date.now();
  const listing = {
    name: meta.name.slice(0, 50), nameLower: meta.name.toLowerCase().slice(0, 50), desc: (meta.desc || '').slice(0, 1000),
    owner: existing?.owner || ME.pid, ownerName: existing?.ownerName || ME.profile.username, editor: ME.pid, public: (meta.access || 'public') === 'public', access: meta.access || 'public',
    // once the owner uploads photos, the newest one is the thumbnail (Studio's screenshot no longer replaces it)
    thumb: existing?.photoThumb ? existing.thumb : meta.thumb || existing?.thumb || null,
    base: world.base || 'baseplate', updatedAt: now, createdAt: existing?.createdAt || now, visits: existing?.visits || 0, likes: existing?.likes || 0,
    maxPlayers: Math.min(30, Math.max(1, Number(meta.maxPlayers) || 20)),
  };
  if (existing) for (const k of ['visits', 'likes', 'createdAt', ...(existing.owner === ME.pid ? [] : ['public', 'access'])]) delete listing[k];   // only the owner decides who gets in
  await update(r(''), {
    ...Object.fromEntries(Object.entries(listing).map(([k, v]) => [`rooms/${id}/${k}`, v])),
    [`roomData/${id}`]: { owner: existing?.owner || ME.pid, editor: ME.pid, json: JSON.stringify(world), script: script || '', at: now },
  });
  return id;
}
export async function deleteRoom(id) {
  await update(r(''), { [`roomData/${id}`]: null, [`roomPhotos/${id}`]: null, [`chat/${id}`]: null, [`linkKey/${id}`]: null });
  await remove(r(`rooms/${id}`));
}
export const addVisit = id => runTransaction(r(`rooms/${id}/visits`), v => (v || 0) + 1).catch(() => {});
export async function toggleLike(id) {
  const mine = await val(`roomLikes/${id}/${ME.pid}`);
  await update(r(''), { [`roomLikes/${id}/${ME.pid}`]: mine ? null : true });
  await runTransaction(r(`rooms/${id}/likes`), v => Math.max(0, (v || 0) + (mine ? -1 : 1)));
  return !mine;
}
export const liked = async id => !!(await val(`roomLikes/${id}/${ME.pid}`).catch(() => null));

// Photos people upload for a room (already compressed to JPEG by images.js)
export async function photos(id) { return list(await val(`roomPhotos/${id}`)).sort((a, b) => b.at - a.at); }
// Only the room's owner uploads photos; they play as the room's slideshow and the newest is its thumbnail.
export async function addPhoto(id, dataUrl, caption, thumb) {
  const ref = push(r(`roomPhotos/${id}`));
  await set(ref, { by: ME.pid, n: ME.profile.username, data: dataUrl, thumb: thumb || null, cap: (caption || '').slice(0, 140), at: Date.now() });
  if (thumb) await update(r(`rooms/${id}`), { thumb, photoThumb: true }).catch(e => console.warn('[Playerr] thumbnail', e));
  return ref.key;
}
export async function deletePhoto(id, photoId) {
  await remove(r(`roomPhotos/${id}/${photoId}`));
  // the thumbnail moves on to the newest photo that's left (or back to Studio's screenshot when there are none)
  const rest = (await photos(id).catch(() => [])).filter(p => p.thumb);
  await update(r(`rooms/${id}`), rest.length ? { thumb: rest[0].thumb, photoThumb: true } : { photoThumb: null }).catch(() => {});
}
