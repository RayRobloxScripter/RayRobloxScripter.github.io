// Houses that can't be bought (gift: true in js/worlds/homes.js): only a moderator (sync) can give them, for free, by username.
//   ownedAvatars/<pid>/house_<id> = true    gifts/<id>/<pid> = { n, at } (the moderators' list of who has it)
import { r, val, update } from './firebase.js';
import { isAdmin } from './moderation.js';
import { HOMES, homeKey } from '../worlds/homes.js';
import { el, esc, toast, confirmBox } from './ui.js';

export const giveHome = (id, pid, name) => update(r(''), { [`ownedAvatars/${pid}/${homeKey(id)}`]: true, [`gifts/${id}/${pid}`]: { n: String(name || '').slice(0, 20), at: Date.now() } });
export const takeHome = (id, pid) => update(r(''), { [`ownedAvatars/${pid}/${homeKey(id)}`]: null, [`gifts/${id}/${pid}`]: null });

// type a username → they get the house; below it, everyone who has it
export function givePanel(id = 'mansion') {
  const box = el('div', { class: 'give-home' }); if (!isAdmin()) return box; const H = HOMES[id];
  box.innerHTML = `<p class="dim small" style="margin:0 0 .5rem">Only you can see this. Type a username to give them the ${esc(H.name)} for free.</p><form class="row" style="gap:.5rem"><input class="input grow" maxlength="20" placeholder="Username" autocomplete="off" spellcheck="false" aria-label="Username"><button class="btn primary">Give</button></form><div class="give-list" style="margin-top:.7rem"></div>`;
  const form = box.querySelector('form'), input = box.querySelector('input'), btn = box.querySelector('button'), listBox = box.querySelector('.give-list');
  const list = async () => {
    const all = Object.entries((await val('gifts/' + id).catch(() => null)) || {}).sort((a, b) => b[1].at - a[1].at); listBox.replaceChildren();
    for (const [pid, g] of all) {
      const row = el('div', { class: 'row', style: { gap: '.5rem', margin: '.3rem 0' }, html: `<span class="grow">🏛️ ${esc(g.n || pid)}</span>` }), x = el('button', { class: 'btn sm ghost' }, 'Take back');
      x.onclick = async () => { if (!(await confirmBox('Take it back?', `${g.n || 'This player'} will lose the ${H.name} and go back to the Sea Villa.`, 'Take back', true))) return; try { await takeHome(id, pid); } catch (e) { toast('Couldn’t take it back: ' + e.message, { kind: 'bad' }); } list(); };
      row.append(x); listBox.append(row);
    }
  };
  form.onsubmit = async e => {
    e.preventDefault(); const name = input.value.trim().replace(/^@/, ''); if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) return toast('Type a username.', { kind: 'bad' });
    btn.disabled = true;
    try {
      const pid = await val('usernames/' + name.toLowerCase()); if (!pid) throw new Error(`There’s no player called ${name}.`);
      const real = (await val(`profiles/${pid}/username`).catch(() => null)) || name; await giveHome(id, pid, real); input.value = ''; toast(`${real} now has the ${H.name}!`, { kind: 'good' }); await list();
    } catch (err) { toast(/permission/i.test(err.message) ? 'Couldn’t give it. Are the new database rules published?' : err.message, { kind: 'bad' }); }
    btn.disabled = false;
  };
  list(); return box;
}
