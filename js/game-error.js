/* "Something's not right here" — the screen shown when a game can't launch (a 503 from a server, a file
   that won't download, a timeout…). Plain JavaScript and loaded before the game, so it still works when
   the game's own code is what failed to load. The game calls window.PLAYERR_FAIL({ code, message }). */
(function () {
  var NAMES = { 400: 'Bad Request', 401: 'Not Signed In', 403: 'Forbidden', 404: 'Not Found', 408: 'Request Timeout', 409: 'Conflict', 429: 'Too Many Requests',
    500: 'Internal Server Error', 502: 'Bad Gateway', 503: 'Service Unavailable', 504: 'Gateway Timeout' };
  var WHY = {
    400: 'The game asked a server for something in a way it didn’t understand.',
    401: 'Your sign-in has expired. Sign in again and the game should open.',
    403: 'A server refused to let the game load something it needs.',
    404: 'A file the game needs is missing. It may have just been updated — try again in a minute.',
    408: 'A server took too long to answer.',
    429: 'Too many requests in a short time. Wait a moment, then try again.',
    500: 'Something went wrong on the server while starting the game.',
    502: 'A server Playerr uses gave a bad answer. This usually fixes itself quickly.',
    503: 'Playerr (or a service it uses) is busy or briefly down for maintenance. Please try again in a minute.',
    504: 'A server Playerr uses didn’t answer in time. This usually fixes itself quickly.',
    net: 'Playerr couldn’t reach its servers. Check your internet connection, then try again.',
    timeout: 'The game is taking much longer than it should to start.',
    code: 'Part of the game couldn’t be loaded, so it can’t start.',
    other: 'The game hit a problem while starting.'
  };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var shown = false;

  window.PLAYERR_FAIL = function (o) {
    o = o || {};
    var msg = String(o.message || '');
    var code = o.code || (/\b(4\d\d|5\d\d)\b/.exec(msg) || [])[1];
    code = code ? parseInt(code, 10) : (o.kind || (/network|failed to fetch|load failed|offline/i.test(msg) ? 'net' : 'other'));
    var errLine = typeof code === 'number' ? 'Error ' + code + (NAMES[code] ? ' · ' + NAMES[code] : '') : code === 'net' ? 'Connection error' : code === 'timeout' ? 'Timed out' : code === 'code' ? 'Couldn’t load the game' : 'Error';
    var why = o.description || WHY[code] || (typeof code === 'number' && code >= 500 ? WHY[500] : WHY.other);
    var box = document.getElementById('loading');
    if (!box) { box = document.createElement('div'); box.id = 'loading'; box.className = 'loading'; document.body.appendChild(box); }
    box.className = 'loading'; box.style.zIndex = 99;
    box.innerHTML = '<div class="load-card err-card">' +
      '<div class="err-badge">!</div>' +
      '<h1>Something’s not right here</h1>' +
      '<div class="err-code">' + esc(errLine) + '</div>' +
      '<p>' + esc(why) + '</p>' +
      (msg && msg !== why ? '<details class="err-more"><summary>Details</summary><code>' + esc(msg) + (o.url ? '<br>' + esc(o.url) : '') + '</code></details>' : '') +
      '<div class="err-btns"><button class="btn primary" onclick="location.reload()">Try again</button><a class="btn ghost" href="' + esc(o.back || '/index.html') + '">Back to Home</a></div>' +
      '</div>';
    shown = true;
  };

  // the game's code itself failed to download: find out which server failed, and how
  window.PLAYERR_CODE_FAILED = function () {
    if (shown) return;
    var urls = ['/js/pages/play.js', 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js'];
    var i = 0;
    var next = function () {
      if (i >= urls.length) return window.PLAYERR_FAIL({ kind: navigator.onLine === false ? 'net' : 'code', message: 'The game’s code didn’t load.' });
      var u = urls[i++];
      fetch(u, { method: 'HEAD', cache: 'no-store' }).then(function (r) {
        if (!r.ok) window.PLAYERR_FAIL({ code: r.status, message: 'Loading ' + u.split('/').slice(-1)[0] + ' failed with ' + r.status + (r.statusText ? ' ' + r.statusText : ''), url: u });
        else next();
      }, function () { window.PLAYERR_FAIL({ kind: 'net', message: 'Couldn’t download ' + u.split('/').slice(-1)[0], url: u }); });
    };
    next();
  };

  // still on the loading screen after 2 minutes: something is stuck
  setTimeout(function () {
    var l = document.getElementById('loading');
    if (!shown && l && !/\bout\b/.test(l.className) && document.getElementById('loadBar')) window.PLAYERR_FAIL({ kind: 'timeout', message: 'Still loading after 2 minutes (' + (document.getElementById('loadStep') || {}).textContent + ')' });
  }, 120000);
})();
