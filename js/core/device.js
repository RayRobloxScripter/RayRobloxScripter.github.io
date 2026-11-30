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
