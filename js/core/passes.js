// Game passes: room creators sell perks for coins (passes/<room>/<pass> = { name, icon, price, perks: [...],
// removed }). Buyers pay; the creator gets 90% and 10% is deleted (see wallet.js). Scripts check who owns
// which pass and give the perks (game.passes.owns('VIP')).
import { r, val, set, update, remove } from './firebase.js';
import { ME } from './auth.js';
import { toast } from './ui.js';
import { buyPass, passKey, watchWallet, fmtCoins } from './wallet.js';
import { confirmPurchase, PASS_NOTE } from './purchase.js';
import { randomId } from './ui.js';

export async function listPasses(rid) {
  const v = (await val(`passes/${rid}`).catch(() => null)) || {};
  return Object.entries(v).map(([id, p]) => ({ id, ...p, perks: Array.isArray(p.perks) ? p.perks : Object.values(p.perks || {}) }));
}
export async function myPassesIn(rid) {
  const v = (await val(`owned/${ME.pid}`).catch(() => null)) || {};
  return new Set(Object.values(v).filter(o => o.rid === rid && !o.refunded).map(o => o.pass));
}
export const cleanPrice = n => Math.max(10, Math.min(100000, Math.round((Number(n) || 10) / 10) * 10));
export function savePass(rid, id, p) {
  id = id || 'p' + randomId(8);
  return set(r(`passes/${rid}/${id}`), {
    name: String(p.name || 'Pass').slice(0, 40), icon: String(p.icon || '🎟️').slice(0, 8), price: cleanPrice(p.price),
    perks: (p.perks || []).map(x => String(x).trim().slice(0, 80)).filter(Boolean).slice(0, 8), at: Date.now(),
  }).then(() => id);
}
// taking the perks away makes recent purchases over 500 coins refundable
export const removePerks = (rid, id) => update(r(`passes/${rid}/${id}`), { removed: true, perks: null });
export const deletePass = (rid, id) => remove(r(`passes/${rid}/${id}`));

// the full buy flow: dialog (perks, price, Buy after 3 s) → pay → true when bought
export async function buyPassFlow(room, pass) {
  watchWallet(() => {});
  await new Promise(res => setTimeout(res, 150));               // let the wallet arrive
  const ok = await confirmPurchase({ title: pass.name, subtitle: `Game pass · ${room.name} · by ${room.ownerName || 'the creator'}`, icon: pass.icon, price: pass.price, perks: pass.perks, note: PASS_NOTE });
  if (!ok) return false;
  try {
    await buyPass(room.id, pass.id, pass, room.owner);
    toast(`You bought ${pass.name}! 🎉`, { kind: 'good' });
    return true;
  } catch (e) {
    toast('Couldn’t buy it: ' + (/permission/i.test(e.message) ? 'the purchase was refused (the price or pass may have just changed — try again).' : e.message), { kind: 'bad' });
    return false;
  }
}
export { passKey, fmtCoins };
