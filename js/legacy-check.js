/* Playerr — "please update" screen for devices that are too old (Android 8 or older, iOS / iPadOS 14
   or older). Old phones can't run the rest of Playerr's code at all, so this file is deliberately written
   in plain old JavaScript and loaded before everything else on every page. */
(function () {
  var ua = navigator.userAgent || '';
  var and = /Android (\d+(?:\.\d+)*)/i.exec(ua);
  var ios = /(iPhone|iPad|iPod)[^)]*? OS (\d+)(?:_(\d+))?(?:_(\d+))?/i.exec(ua);
  var major = and ? parseInt(and[1], 10) : ios ? parseInt(ios[2], 10) : 99;
  var outdated = (and && major <= 8) || (ios && major <= 14);
  if (!outdated) return;
  window.PLAYERR_OUTDATED = true;

  // what we detected
  var device, os, need;
  if (ios) {
    device = ios[1] === 'iPod' ? 'iPod touch' : ios[1];
    os = (ios[1] === 'iPad' && major >= 13 ? 'iPadOS ' : 'iOS ') + ios[2] + (ios[3] ? '.' + ios[3] : '') + (ios[4] ? '.' + ios[4] : '');
    need = (ios[1] === 'iPad' ? 'iPadOS' : 'iOS') + ' 15 or newer';
  } else {
    var model = /Android [\d.]+;\s*([^;)]+?)(?:\s+Build\/[^;)]*)?[;)]/i.exec(ua);
    device = model && !/^(wv|K|Linux|U)$/i.test(model[1]) ? model[1] : 'Android device';
    os = 'Android ' + and[1];
    need = 'Android 9 or newer';
  }
  var browser = /CriOS|Chrome/i.test(ua) ? 'Chrome' : /FxiOS|Firefox/i.test(ua) ? 'Firefox' : /SamsungBrowser/i.test(ua) ? 'Samsung Internet' : /Safari/i.test(ua) ? 'Safari' : 'Browser';
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var row = function (k, v, bad) {
    return '<div style="display:-webkit-box;display:-webkit-flex;display:flex;-webkit-box-pack:justify;-webkit-justify-content:space-between;justify-content:space-between;padding:11px 0;border-top:1px solid rgba(255,255,255,.08);font-size:15px">' +
      '<span style="color:#8b93a7">' + k + '</span><span style="font-weight:700;color:' + (bad ? '#ff8a8a' : '#e9ecf3') + '">' + esc(v) + '</span></div>';
  };
  var help = ios ? 'https://support.apple.com/en-us/118575' : 'https://support.google.com/android/answer/7680439';

  var html =
    '<div style="position:fixed;top:0;left:0;right:0;bottom:0;overflow:auto;-webkit-overflow-scrolling:touch;z-index:2147483647;' +
      'background:#0b0d12;background-image:radial-gradient(circle at 20% 0%,rgba(79,140,255,.28),transparent 55%),radial-gradient(circle at 100% 100%,rgba(124,77,255,.22),transparent 50%);' +
      'color:#e9ecf3;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased">' +
    '<div style="max-width:440px;margin:0 auto;padding:48px 20px 32px;box-sizing:border-box">' +
      // logo
      '<div style="text-align:center;margin-bottom:28px"><span style="display:inline-block;width:44px;height:44px;line-height:44px;border-radius:13px;background:#4f8cff;background-image:linear-gradient(135deg,#4f8cff,#7c4dff);color:#fff;font-weight:800;font-size:22px;vertical-align:middle;box-shadow:0 8px 24px rgba(79,140,255,.45)">P</span>' +
      '<span style="display:inline-block;margin-left:10px;font-size:24px;font-weight:800;letter-spacing:-.02em;vertical-align:middle">Playerr</span></div>' +
      // card
      '<div style="background:rgba(22,26,36,.92);border:1px solid rgba(255,255,255,.09);border-radius:22px;padding:28px 22px 18px;box-shadow:0 20px 60px rgba(0,0,0,.45)">' +
        '<div style="width:64px;height:64px;margin:0 auto 16px;border-radius:50%;background:rgba(255,181,71,.13);text-align:center;line-height:64px;font-size:30px">⚠️</div>' +
        '<div style="text-align:center;font-size:12px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#ffb547;margin-bottom:8px">Update required</div>' +
        '<p style="text-align:center;font-size:19px;line-height:1.45;font-weight:600;margin:0 0 22px">Hey There! Please update your software or device to continue playing Playerr. Thanks!</p>' +
        '<div style="font-size:12px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:#8b93a7;margin-bottom:2px">We detected</div>' +
        row('Device', device) + row('Operating system', os, true) + row('Browser', browser) + row('Playerr needs', need) +
        '<a href="' + help + '" target="_blank" rel="noopener" style="display:block;margin-top:18px;padding:14px;border-radius:14px;background:#4f8cff;background-image:linear-gradient(135deg,#4f8cff,#6a5cff);color:#fff;text-align:center;text-decoration:none;font-weight:700;font-size:16px">How to update ' + (ios ? 'your ' + device : 'your phone') + '</a>' +
      '</div>' +
      '<p style="text-align:center;color:#6b7387;font-size:13px;line-height:1.5;margin:22px 8px 0">Playerr uses modern 3D graphics that older devices can’t run. If this device can’t be updated, you can play on a newer phone, tablet or computer.</p>' +
    '</div></div>';

  var show = function () { document.title = 'Update required · Playerr'; document.body.innerHTML = html; document.body.style.background = '#0b0d12'; };
  if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
})();
