// Coins. Every player has a wallet (wallet/<pid>): 100 coins to start, then
//   · Playerr pays 5 coins for every 2 minutes you spend playing, and a 50-coin daily bonus.
//     (Rooms can't hand out coins: only these two ways create them.)
//   · Coins buy avatars in the shop (they go back to Playerr) and game passes in rooms:
//     the room's creator gets 90%, the other 10% is deleted.
//   · You can gift coins to other players, but never your 100 starter coins: you must keep at least 100.
//   · A pass bought for more than 500 coins can be refunded within 30 days if the game is deleted,
//     made private, or the pass's perks are removed.
// The database rules check every change (how much, how often, matching purchase records), so the numbers
// can't be edited from the browser. Changes use atomic increments.
import { r, val, update, onValue, increment, serverTimestamp } from './firebase.js';
import { ME } from './auth.js';
import { isAdmin } from './moderation.js';
import { toast } from './ui.js';

export const START = 100, EARN = 5, EARN_EVERY = 120000, DAILY = 50, DAILY_EVERY = 20 * 3600e3;
export const REFUND_MIN = 500, REFUND_DAYS = 30;
export const creatorShare = price => price / 10 * 9;          // prices are whole tens, so this is exact
const TS = serverTimestamp();

let wallet = null;                    // latest copy of my wallet
const subs = new Set();
let started = false;
export function watchWallet(cb) {
  subs.add(cb); if (wallet) cb(wallet);
  if (!started && ME && !ME.offline) {
    started = true;
    onValue(r(`wallet/${ME.pid}`), s => {
      wallet = s.val();
      if (!wallet) { createWallet(); return; }
      // someone gifted me coins (shown once)
      const g = wallet.gift, seen = Number(localStorage.getItem('playerr.giftSeen')) || 0;
      if (g?.at > seen && Date.now() - g.at < 7 * 864e5) {
        localStorage.setItem('playerr.giftSeen', String(g.at));
        val(`profiles/${g.from}/username`).then(n => toast(`🎁 ${n || 'Someone'} gifted you 🪙 ${fmtCoins(g.price)}!`, { kind: 'good' })).catch(() => {});
      }
      subs.forEach(f => f(wallet));
    }, () => {});
  }
  return () => subs.delete(cb);
}
export const walletNow = () => wallet;
export const balance = () => wallet?.bal ?? 0;
const createWallet = () => update(r(''), { [`wallet/${ME.pid}/bal`]: START }).catch(e => console.warn('[Playerr] wallet', e.message));

// Playerr's pay for playing (called by the game every 2 minutes)
export async function earnForPlaying() {
  if (!wallet || (wallet.earnAt && Date.now() - wallet.earnAt < EARN_EVERY - 5000)) return 0;
  await update(r(`wallet/${ME.pid}`), { bal: increment(EARN), earnAt: TS });
  return EARN;
}
// sync (the admin) has no wait between daily bonuses — the database rules allow it too
export const dailyReady = () => !!wallet && (isAdmin() || !wallet.dailyAt || Date.now() - wallet.dailyAt >= DAILY_EVERY);
export const dailyIn = () => (!isAdmin() && wallet?.dailyAt ? Math.max(0, wallet.dailyAt + DAILY_EVERY - Date.now()) : 0);
export async function claimDaily() {
  if (!dailyReady()) throw new Error('Your daily bonus isn’t ready yet.');
  await update(r(`wallet/${ME.pid}`), { bal: increment(DAILY), dailyAt: TS });
  return DAILY;
}

// shop: buy an avatar from Playerr
export async function buyAvatar(item, price) {
  if (balance() < price) throw new Error('You don’t have enough coins.');
  await update(r(''), {
    [`wallet/${ME.pid}/bal`]: increment(-price),
    [`wallet/${ME.pid}/last`]: { kind: 'shop', item, price, at: TS },
    [`ownedAvatars/${ME.pid}/${item}`]: true,
  });
}
export const ownedAvatars = async () => (await val(`ownedAvatars/${ME.pid}`).catch(() => null)) || {};

// game passes
export const passKey = (rid, pass) => `${rid}~${pass}`;
export async function buyPass(rid, passId, pass, creator) {
  if (creator === ME.pid) throw new Error('You made this pass, so you already have it.');
  if (balance() < pass.price) throw new Error('You don’t have enough coins.');
  await update(r(''), {
    [`wallet/${ME.pid}/bal`]: increment(-pass.price),
    [`wallet/${ME.pid}/last`]: { kind: 'buy', rid, pass: passId, price: pass.price, at: TS },
    [`wallet/${creator}/bal`]: increment(creatorShare(pass.price)),
    [`wallet/${creator}/sale`]: { buyer: ME.pid, rid, pass: passId, price: pass.price, at: TS },
    [`owned/${ME.pid}/${passKey(rid, passId)}`]: { rid, pass: passId, price: pass.price, creator, name: String(pass.name || '').slice(0, 40), at: TS },
  });
}
export const ownedPasses = async () => (await val(`owned/${ME.pid}`).catch(() => null)) || {};
// can this purchase be refunded right now? → reason text, or null
export async function refundReason(o) {
  if (o.refunded || o.price <= REFUND_MIN || Date.now() - o.at > REFUND_DAYS * 864e5) return null;
  const room = await val(`rooms/${o.rid}`).catch(() => null);
  if (!room) return 'The game was deleted';
  if (room.public === false) return 'The game was made private';
  const p = await val(`passes/${o.rid}/${o.pass}`).catch(() => null);
  if (!p || p.removed) return 'The pass’s perks were removed';
  return null;
}
export async function refund(o) {
  await update(r(''), {
    [`wallet/${ME.pid}/bal`]: increment(o.price),
    [`wallet/${ME.pid}/last`]: { kind: 'refund', rid: o.rid, pass: o.pass, price: o.price, at: TS },
    [`wallet/${o.creator}/bal`]: increment(-creatorShare(o.price)),
    [`wallet/${o.creator}/claw`]: { buyer: ME.pid, rid: o.rid, pass: o.pass, price: o.price, at: TS },
    [`owned/${ME.pid}/${passKey(o.rid, o.pass)}/refunded`]: true,
  });
}
export const fmtCoins = n => (Math.round(n) || 0).toLocaleString();

// Gifting: send coins to another player. Your 100 starter coins can't be gifted (you always keep at least
// START), and the database rules check that too.
export const giftable = () => Math.max(0, Math.floor(balance() - START));
export async function giftCoins(to, amount) {
  amount = Math.floor(Number(amount));
  if (!to || to === ME.pid) throw new Error('You can’t gift coins to yourself.');
  if (!(amount > 0)) throw new Error('Choose how many coins to gift.');
  if (amount > 100000) throw new Error('You can gift at most 🪙 100,000 at once.');
  if (amount > giftable()) throw new Error(balance() <= START
    ? `You can’t gift your ${START} starter coins. Earn more coins by playing first, then you can gift those.`
    : `You can only gift 🪙 ${fmtCoins(giftable())}: your ${START} starter coins can’t be gifted.`);
  if (!(await val(`wallet/${to}/bal`).catch(() => null) >= 0)) throw new Error('That player can’t receive coins yet (they need to open Playerr once).');
  await update(r(''), {
    [`wallet/${ME.pid}/bal`]: increment(-amount),
    [`wallet/${ME.pid}/last`]: { kind: 'gift', to, price: amount, at: TS },
    [`wallet/${to}/bal`]: increment(amount),
    [`wallet/${to}/gift`]: { from: ME.pid, price: amount, at: TS },
  });
}
