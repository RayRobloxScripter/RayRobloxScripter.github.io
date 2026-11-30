// Shrink a photo to a JPEG small enough for the database (photos are stored as data URLs).
import { CONFIG } from './config.js';

export async function compressImage(file, { maxSide = 1600, maxBytes = CONFIG.maxPhotoBytes } = {}) {
  if (!/^image\//.test(file.type)) throw new Error('That isn’t an image.');
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error('Couldn’t read that image.');
  let side = maxSide, q = 0.82, out = '';
  for (let i = 0; i < 8; i++) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    out = c.toDataURL('image/jpeg', q);
    if (out.length * 0.75 <= maxBytes) return out;
    if (q > 0.6) q -= 0.1; else side = Math.round(side * 0.8);
  }
  if (out.length * 0.75 > maxBytes) throw new Error('That image is too detailed to upload — try a smaller one.');
  return out;
}
// Small thumbnail from a canvas (for room cards)
export function canvasThumb(canvas, w = 480, h = 270) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), s = Math.max(w / canvas.width, h / canvas.height);
  g.drawImage(canvas, (w - canvas.width * s) / 2, (h - canvas.height * s) / 2, canvas.width * s, canvas.height * s);
  return c.toDataURL('image/jpeg', 0.78);
}
