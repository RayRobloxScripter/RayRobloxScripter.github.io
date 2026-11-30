// Saved data for room scripts (game.data): each player's values for each game, and leaderboards.
//   gameData/<game>/<player>/<key>   = JSON text (only that player can read / write it)
//   gameBoards/<game>/<board>/<player> = { v: number, n: name }  (everyone can read, sorted by v)
// When testing in Studio (or offline) it's kept on this device instead.
import { r, val, set, get, query, orderByChild, limitToLast, limitToFirst, runTransaction } from './firebase.js';

const clean = k => String(k).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 40) || '_';
const MAX = 4000;
const pack = v => { const j = JSON.stringify(v ?? null); if (j.length >= MAX) throw new Error('That value is too big to save (over 4 KB)'); return j; };
const unpack = j => { if (j == null) return null; try { return JSON.parse(j); } catch { return null; } };

export function gameData(game, me, { local = false } = {}) {
  const g = clean(game), pid = me.pid, name = String(me.profile?.username || 'Player').slice(0, 20);
  if (local) {                                    // Studio test / offline: this device only
    const KEY = 'playerr.data.' + g, read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{"d":{},"b":{}}'); } catch { return { d: {}, b: {} }; } };
    const write = o => { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch {} };
    const boardVal = (o, b) => o.b[clean(b)]?.v ?? null;
    const setBoard = (o, b, v) => { o.b[clean(b)] = { v, n: name }; write(o); return v; };
    return async m => {
      const o = read();
      switch (m.op) {
        case 'load': return o.d[clean(m.key)] ?? null;
        case 'save': pack(m.value); if (m.value === null) delete o.d[clean(m.key)]; else o.d[clean(m.key)] = m.value; write(o); return true;
        case 'inc': { const v = (Number(o.d[clean(m.key)]) || 0) + m.by; o.d[clean(m.key)] = v; write(o); return v; }
        case 'boardSet': return setBoard(o, m.board, m.value);
        case 'boardAdd': return setBoard(o, m.board, (boardVal(o, m.board) || 0) + m.value);
        case 'boardBest': { const c = boardVal(o, m.board); return c == null || m.value > c ? setBoard(o, m.board, m.value) : c; }
        case 'boardLow': { const c = boardVal(o, m.board); return c == null || m.value < c ? setBoard(o, m.board, m.value) : c; }
        case 'boardMine': return boardVal(o, m.board);
        case 'boardTop': { const v = boardVal(o, m.board); return v == null ? [] : [{ name, value: v, id: pid }]; }
      }
      return null;
    };
  }
  const dataRef = k => r(`gameData/${g}/${pid}/${clean(k)}`), boardRef = b => r(`gameBoards/${g}/${clean(b)}/${pid}`);
  const boardTx = (b, fn) => runTransaction(boardRef(b), cur => ({ v: fn(cur ? cur.v : null), n: name, at: Date.now() })).then(res => res.snapshot.val()?.v ?? null);
  return async m => {
    switch (m.op) {
      case 'load': return unpack(await val(`gameData/${g}/${pid}/${clean(m.key)}`));
      case 'save': await set(dataRef(m.key), m.value === null ? null : pack(m.value)); return true;
      case 'inc': { const res = await runTransaction(dataRef(m.key), cur => pack((Number(unpack(cur)) || 0) + m.by)); return unpack(res.snapshot.val()); }
      case 'boardSet': return boardTx(m.board, () => m.value);
      case 'boardAdd': return boardTx(m.board, c => (c || 0) + m.value);
      case 'boardBest': return boardTx(m.board, c => (c == null || m.value > c ? m.value : c));
      case 'boardLow': return boardTx(m.board, c => (c == null || m.value < c ? m.value : c));
      case 'boardMine': return (await val(`gameBoards/${g}/${clean(m.board)}/${pid}`))?.v ?? null;
      case 'boardTop': {
        const q = query(r(`gameBoards/${g}/${clean(m.board)}`), orderByChild('v'), m.low ? limitToFirst(m.n) : limitToLast(m.n));
        const list = Object.entries((await get(q)).val() || {}).map(([id, e]) => ({ id, name: e.n, value: e.v }));
        return list.sort((a, b) => (m.low ? a.value - b.value : b.value - a.value));
      }
    }
    return null;
  };
}
