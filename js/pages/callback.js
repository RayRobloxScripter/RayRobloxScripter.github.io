// Sync sends people back here with ?code=…&state=… after they sign in.
import { service, saveSession, startSignIn, redirectUri } from '../core/auth.js';
import { gate, esc, spinner } from '../core/ui.js';

const LOGO = `<div class="gate-logo"><span class="logo-mark">P</span><span>Playerr</span></div>`;
(async () => {
  const q = new URLSearchParams(location.search);
  const g = gate(LOGO + spinner('Finishing sign-in…'));
  const fail = (title, text) => {
    g.node.querySelector('.gate-card').innerHTML = `${LOGO}<div class="gate-icon">⚠️</div><h1>${esc(title)}</h1><p class="dim">${esc(text)}</p><button class="btn sync-btn" id="again"><span class="sync-mark">S</span>Continue with Sync</button>`;
    g.node.querySelector('#again').onclick = () => startSignIn(sessionStorage.getItem('playerr.return') || location.origin + '/index.html');
  };
  if (q.get('error')) return fail('Sign-in cancelled', 'You cancelled signing in with Sync. Playerr needs a Sync account to play.');
  const code = q.get('code'), state = q.get('state');
  if (!code) return fail('Something went wrong', 'Sync didn’t send a sign-in code back. Please try again.');
  if (!state || state !== sessionStorage.getItem('playerr.state')) return fail('Sign-in expired', 'This sign-in link is out of date or came from somewhere else. Please sign in again.');
  try {
    const s = await service('/session', { code, redirect_uri: redirectUri() });
    saveSession(s);
    sessionStorage.removeItem('playerr.state');
    const back = sessionStorage.getItem('playerr.return') || '/index.html';
    sessionStorage.removeItem('playerr.return');
    location.replace(/\/callback/.test(back) ? '/index.html' : back);
  } catch (e) {
    fail('Couldn’t sign you in', e.message);
  }
})();
