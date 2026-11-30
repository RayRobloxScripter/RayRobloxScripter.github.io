/* Puts the page loader up straight away (before any of the page's code has loaded), so you never see a
   half-built page. js/core/page-loader.js takes over from here: your avatar dances while the page fetches
   its data, then the loader fades away. */
(function () {
  if (window.PLAYERR_OUTDATED) return;
  document.documentElement.classList.add('pl-wait');
  var add = function () {
    if (document.getElementById('pageLoader')) return;
    var d = document.createElement('div');
    d.id = 'pageLoader'; d.className = window.__plReady ? 'pl pl-out' : 'pl';   // the page may already be done (e.g. the sign-in screen)
    d.setAttribute('role', 'status'); d.setAttribute('aria-live', 'polite');
    d.innerHTML = '<div class="pl-glow"></div>' +
      '<div class="pl-stage"><div class="pl-avatar" id="plAvatar"></div><div class="pl-spot"></div><div class="pl-floor"></div></div>' +
      '<div class="pl-brand"><span class="logo-mark">P</span>layerr</div>' +
      '<div class="pl-text" id="plText">Loading<span class="pl-dots"><i>.</i><i>.</i><i>.</i></span></div>' +
      '<div class="pl-bar"><i></i></div>' +
      '<div class="pl-err" id="plErr" hidden></div>';
    document.body.appendChild(d);
  };
  if (document.body) add(); else document.addEventListener('DOMContentLoaded', add);
  // never leave someone stuck behind it if the page's code can't run at all
  window.__plFallback = setTimeout(function () {
    if (!window.__plReady) { document.documentElement.classList.remove('pl-wait'); var l = document.getElementById('pageLoader'); if (l) l.className = 'pl pl-out'; }
  }, 30000);
})();
