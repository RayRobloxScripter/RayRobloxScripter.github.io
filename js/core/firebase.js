// Firebase: anonymous auth (proves "this browser") + Realtime Database.
// Who the person *is* comes from Sync: the browser's anonymous uid is linked to their Playerr account.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, signInAnonymously, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  getDatabase, ref, get as rawGet, set, update, remove, push, onValue, onChildAdded, onChildChanged, onChildRemoved,
  query, orderByChild, startAt, endAt, equalTo, limitToLast, limitToFirst, onDisconnect, serverTimestamp, runTransaction, off, increment,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';
import { CONFIG } from './config.js';

export const app = initializeApp(CONFIG.firebase);
export const auth = getAuth(app);
export const db = getDatabase(app);

let userPromise = null;
export function anonUser() {
  if (userPromise) return userPromise;
  userPromise = new Promise((resolve, reject) => {
    const stop = onAuthStateChanged(auth, u => {
      if (u) { stop(); resolve(u); }
      else signInAnonymously(auth).catch(e => { stop(); userPromise = null; reject(e); });
    });
  });
  return userPromise;
}

// r('') is the database root (ref() rejects an empty path, so leave it out for the root)
export const r = path => (path ? ref(db, path) : ref(db));
// one-off reads are counted by the page loader (it waits for them before showing the page)
const track = p => (globalThis.__plTrack ? globalThis.__plTrack(p) : p);
export const get = (...a) => track(rawGet(...a));
export const val = async path => (await get(ref(db, path))).val();
export {
  set, update, remove, push, onValue, onChildAdded, onChildChanged, onChildRemoved,
  query, orderByChild, startAt, endAt, equalTo, limitToLast, limitToFirst, onDisconnect, serverTimestamp, runTransaction, off, increment,
};
