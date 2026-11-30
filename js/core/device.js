// Computer or phone? Auto-detected (touch screen + coarse pointer), or forced in Settings → Controls.
import * as S from './settings-store.js';

export function detectedMobile() {
  const coarse = matchMedia('(pointer: coarse)').matches;
  const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  const small = Math.min(screen.width, screen.height) < 820;
  return coarse && touch && (small || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent));
}
export function isMobile() {
  const m = S.get('device');
  return m === 'mobile' ? true : m === 'desktop' ? false : detectedMobile();
}
export function applyDeviceClass() {
  document.documentElement.classList.toggle('is-mobile', isMobile());
  document.documentElement.classList.toggle('is-desktop', !isMobile());
}
// GPU tier guess used by "Auto" quality.
export function gpuTier() {
  try {
    const c = document.createElement('canvas'), gl = c.getContext('webgl2');
    if (!gl) return 0;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = (ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '') + '';
    if (/RTX|Radeon RX|Apple M[2-9]|Apple M1 (Pro|Max|Ultra)|GeForce GTX 1[6-9]|Arc A/i.test(name)) return 3;
    if (/Apple M1|Apple GPU|Iris Xe|GeForce|Radeon|Adreno \(TM\) [7-9]/i.test(name)) return 2;
    return 1;
  } catch { return 1; }
}

// Devices too old for Playerr: Android 8 or older, iOS / iPadOS 14 or older.
export function outdatedDevice(ua = navigator.userAgent) {
  const a = /Android (\d+)/i.exec(ua);
  if (a && Number(a[1]) <= 8) return true;
  const i = /(?:iPhone|iPad|iPod)[^)]*? OS (\d+)[_.]/i.exec(ua);
  if (i && Number(i[1]) <= 14) return true;
  return false;
}
// shows a full-screen message and returns true when the device is too old
export function blockOutdatedDevice() {
  if (window.PLAYERR_OUTDATED) return true;               // legacy-check.js is already showing the update screen
  if (!outdatedDevice()) return false;
  document.title = 'Please update · Playerr';
  document.body.innerHTML = `<div style="position:fixed;inset:0;display:grid;place-items:center;padding:24px;background:#0b0d12;color:#fff;font:600 1.15rem/1.5 system-ui,sans-serif;text-align:center;z-index:9999">
    <div style="max-width:420px"><div style="font-size:3rem;margin-bottom:.6rem">📱</div>Hey There! Please update your software or device to continue playing Playerr. Thanks!</div></div>`;
  return true;
}
