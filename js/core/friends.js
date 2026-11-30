// Friends: requests live at friendReqs/<to>/<from>; friendships at friends/<a>/<b> (both directions).
import { r, val, set, update, remove, onValue } from './firebase.js';
import { ME } from './auth.js';

export async function relation(otherPid) {
  if (!ME || otherPid === ME.pid) return 'self';
  const [f, sent, got] = await Promise.all([
    val(`friends/${ME.pid}/${otherPid}`).catch(() => null),
    val(`friendReqs/${otherPid}/${ME.pid}`).catch(() => null),
    val(`friendReqs/${ME.pid}/${otherPid}`).catch(() => null),
  ]);
  return f ? 'friends' : got ? 'received' : sent ? 'sent' : 'none';
}
export async function sendRequest(toPid) {
  const prefs = await val(`profiles/${toPid}/prefs`);
  if (prefs?.friendReqs === 'nobody') throw new Error('This player isn’t accepting friend requests.');
  if (await val(`friendReqs/${ME.pid}/${toPid}`)) return accept(toPid);     // they already asked you
  await set(r(`friendReqs/${toPid}/${ME.pid}`), { at: Date.now(), n: ME.profile.username });
}
export const cancelRequest = toPid => remove(r(`friendReqs/${toPid}/${ME.pid}`));
export const decline = fromPid => remove(r(`friendReqs/${ME.pid}/${fromPid}`));
export const accept = fromPid => update(r(''), {
  [`friends/${ME.pid}/${fromPid}`]: true, [`friends/${fromPid}/${ME.pid}`]: true, [`friendReqs/${ME.pid}/${fromPid}`]: null,
});
export const unfriend = pid => update(r(''), { [`friends/${ME.pid}/${pid}`]: null, [`friends/${pid}/${ME.pid}`]: null });

// Live incoming requests: cb([{pid, n, at}])
export function watchRequests(cb) {
  return onValue(r(`friendReqs/${ME.pid}`), s => cb(Object.entries(s.val() || {}).map(([pid, v]) => ({ pid, ...v })).sort((a, b) => b.at - a.at)), () => cb([]));
}
export async function listFriends(pid = ME.pid) {
  const ids = Object.keys((await val(`friends/${pid}`)) || {});
  const out = await Promise.all(ids.map(async id => {
    const [p, st] = await Promise.all([val(`profiles/${id}`), val(`status/${id}`).catch(() => null)]);
    return p && !p.deactivated ? { pid: id, ...p, status: st } : null;
  }));
  return out.filter(Boolean).sort((a, b) => (b.status?.online ? 1 : 0) - (a.status?.online ? 1 : 0));
}
