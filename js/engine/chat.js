// In-game chat for a room (last 40 messages), with an optional bad-language filter.
import { r, push, set, query, limitToLast, onChildAdded } from '../core/firebase.js';
import * as S from '../core/settings-store.js';

const BAD = ['fuck', 'shit', 'bitch', 'cunt', 'dick', 'pussy', 'bastard', 'asshole', 'slut', 'whore', 'nigger', 'nigga', 'faggot', 'retard'];
const re = new RegExp('\\b(' + BAD.map(w => w.split('').join('[^a-z]?')).join('|') + ')\\w*', 'gi');
export const filter = t => (S.get('chatFilter') ? t.replace(re, m => '#'.repeat(m.length)) : t);

export class Chat {
  constructor(roomId, me, onMessage) {
    this.roomId = roomId; this.me = me; this.started = Date.now() - 120000;
    this.unsub = onChildAdded(query(r(`chat/${roomId}`), limitToLast(40)), s => {
      const m = s.val(); if (!m || m.at < this.started) return;
      onMessage({ id: s.key, ...m, text: filter(String(m.text || '')) });
    });
  }
  async send(text) {
    text = String(text || '').trim().slice(0, 200);
    if (!text) return;
    await set(push(r(`chat/${this.roomId}`)), { by: this.me.pid, n: this.me.profile.username, text, at: Date.now() });
  }
  stop() { this.unsub?.(); }
}
