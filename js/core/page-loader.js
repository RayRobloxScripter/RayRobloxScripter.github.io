// The page loader: your own avatar dances while a page fetches everything it needs. It only goes away once
// the page's code has finished AND every database request it started has come back. If something fails
// (a request errors, or the page takes far too long) your avatar turns sad, then the error appears.
// Clicking a link fades it back in, so moving between pages feels smooth.
// Ctrl+F while it's up: hold it for 5 more seconds, then show a pretend 404 (for testing the error screen).
import * as S from './settings-store.js';

const loaderEl = () => document.getElementById('pageLoader');
const st = { inflight: 0, mainDone: false, done: false, failed: false, holdUntil: 0, lastBusy: performance.now(), started: performance.now(), avatar: null, fake: false };
const MIN_SHOW = 650, QUIET = 250, TIMEOUT = 20000;

// ---------- the dancing avatar ----------
async function mountAvatar() {
  const host = document.getElementById('plAvatar');
  if (!host || st.avatar || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  try {
    const { avatarPreview } = await import('./avatar-preview.js');
    st.avatar = avatarPreview(host, { m: S.get('avatarModel'), c: S.get('avatarTint'), h: S.get('avatarHeight') }, { spin: false, facing: 0.25 });
    await st.avatar.ready;
    if (st.done) st.avatar.pause(true);              // the page finished first: don't keep drawing it
    if (!st.failed) st.avatar.emote('dance');
    host.classList.add('in');
  } catch (e) { console.warn('[Playerr] loader avatar', e); }
}

// ---------- tracking the page's data ----------
// firebase.js sends every one-off read through here while the loader is up
globalThis.__plTrack = p => {
  if (st.done || st.failed) return p;
  st.inflight++; st.lastBusy = performance.now();
  return p.then(v => { st.inflight--; st.lastBusy = performance.now(); return v; },
    e => { st.inflight--; st.lastBusy = performance.now(); if (!/permission|denied/i.test(e?.message || '')) pageFail(e); throw e; });
};
export function pageDone() { st.mainDone = true; }
export function pageFail(err) {
  if (st.done || st.failed) return;
  st.failed = true;
  const l = loaderEl();
  if (!l) { st.failed = false; return document.addEventListener('DOMContentLoaded', () => pageFail(err), { once: true }); }
  l.classList.remove('pl-out'); document.documentElement.classList.add('pl-wait');
  l.classList.add('pl-sad');
  document.getElementById('plText').textContent = 'Uh oh…';
  st.avatar?.emote('sad');
  setTimeout(() => showError(err), st.avatar ? 1400 : 300);
}
function showError(err) {
  const e = err || {}, code = e.code || e.status, msg = String(e.message || err || 'Something went wrong.');
  const line = code ? `${code} - ${msg}` : msg;
  const why = e.description || (code >= 500 ? 'Playerr (or a service it uses) is having trouble right now. Please try again in a minute.'
    : code === 404 ? 'Part of this page couldn’t be found. It may have just been updated — try again.'
    : /offline|network|fetch|timed? ?out/i.test(msg) ? 'Playerr couldn’t reach its servers. Check your internet connection, then try again.'
    : 'This page couldn’t load everything it needs.');
  const box = document.getElementById('plErr');
  box.innerHTML = `<h2>Something’s not right here</h2><div class="pl-code"></div><p></p>
    <div class="pl-btns"><button class="btn primary" id="plRetry">Try again</button><a class="btn ghost" href="/index.html">Home</a></div>`;
  box.querySelector('.pl-code').textContent = line;
  box.querySelector('p').textContent = why;
  box.hidden = false;
  requestAnimationFrame(() => box.classList.add('in'));
  box.querySelector('#plRetry').onclick = () => location.reload();
}
function finish() {
  if (st.done || st.failed) return;
  st.done = true; window.__plReady = true; clearTimeout(window.__plFallback);
  const l = loaderEl();
  document.documentElement.classList.remove('pl-wait');
  if (l) l.classList.add('pl-out');
  else document.addEventListener('DOMContentLoaded', () => loaderEl()?.classList.add('pl-out'), { once: true });   // finished before the loader was even added
  setTimeout(() => { if (st.done && !l?.classList.contains('pl-leaving')) st.avatar?.pause(true); }, 600);   // stop drawing it while hidden
}
function tick() {
  if (st.done || st.failed) return;
  const now = performance.now(), busy = st.inflight > 0 || !st.mainDone;
  if (!busy && now - st.lastBusy > QUIET && now - st.started > MIN_SHOW && now > st.holdUntil && !st.fake) return finish();
  if (busy && now - st.started > TIMEOUT) return pageFail({ message: 'Timed out loading this page', description: 'This page is taking far too long to load its data. Check your connection and try again.' });
  requestAnimationFrame(tick);
}

// a sign-in / ban / username screen took over: get out of its way
addEventListener('playerr:gate', () => { if (!st.failed) { st.mainDone = true; st.inflight = 0; st.lastBusy = 0; st.holdUntil = 0; finish(); } });

// Ctrl+F while loading: hold 5 more seconds, then a pretend error
addEventListener('keydown', e => {
  if (!(e.ctrlKey && (e.key === 'f' || e.key === 'F'))) return;
  if (st.done || st.failed) return;
  e.preventDefault();
  if (st.fake) return;
  st.fake = true; st.holdUntil = performance.now() + 5000;
  document.getElementById('plText').textContent = 'Holding…';
  setTimeout(() => pageFail({ code: 404, message: 'Resource "graphic.js" not accessible by mainHeader', description: 'A part of this page’s header couldn’t be loaded.' }), 5000);
}, true);

// leaving: fade the loader in (avatar dancing) before the next page appears
document.addEventListener('click', e => {
  const a = e.target.closest?.('a[href]');
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target === '_blank' || a.hasAttribute('download')) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || (url.pathname === location.pathname && url.search === location.search)) return;
  e.preventDefault();
  const l = loaderEl();
  if (l) {
    l.classList.remove('pl-out', 'pl-sad'); document.getElementById('plErr').hidden = true;
    document.getElementById('plText').innerHTML = 'Loading<span class="pl-dots"><i>.</i><i>.</i><i>.</i></span>';
    st.avatar?.pause(false); st.avatar?.emote('dance');
    l.classList.add('pl-leaving');
  }
  setTimeout(() => { location.href = url.href; }, l ? 220 : 0);
});
// back / forward from the browser's cache: don't come back to a loader
addEventListener('pageshow', e => { if (e.persisted) { document.documentElement.classList.remove('pl-wait'); loaderEl()?.classList.add('pl-out'); loaderEl()?.classList.remove('pl-leaving'); } });

// start (the loader element is added when the page's HTML has finished parsing)
const start = () => { mountAvatar(); requestAnimationFrame(tick); };
if (loaderEl()) start(); else if (document.documentElement.classList.contains('pl-wait')) document.addEventListener('DOMContentLoaded', start);
