// Turns Settings → Performance into concrete renderer options.
import * as S from '../core/settings-store.js';
import { isMobile, gpuTier } from '../core/device.js';

const PRESETS = {
  low: { pr: 0.75, shadowRes: 1024, ao: false, bloom: false, refl: 'off', water: 'low', grass: 0.25, trees: 0.5, aa: 'off', lights: 2, terrainSeg: 160 },
  medium: { pr: 1.25, shadowRes: 2048, ao: false, bloom: true, refl: 'low', water: 'high', grass: 0.6, trees: 0.8, aa: 'smaa', lights: 4, terrainSeg: 220 },
  high: { pr: 1.75, shadowRes: 2048, ao: true, bloom: true, refl: 'high', water: 'high', grass: 1, trees: 1, aa: 'msaa', lights: 6, terrainSeg: 300 },
  ultra: { pr: 2, shadowRes: 4096, ao: true, bloom: true, refl: 'high', water: 'high', grass: 1.4, trees: 1.3, aa: 'msaa', lights: 8, terrainSeg: 380 },
};
export function autoPreset() {
  const tier = gpuTier(), mobile = isMobile();
  if (mobile) return tier >= 2 ? 'medium' : 'low';
  return tier >= 3 ? 'ultra' : tier >= 2 ? 'high' : 'medium';
}
export function resolveQuality() {
  const s = S.load();
  const name = s.quality === 'auto' ? autoPreset() : s.quality;
  const p = { ...PRESETS[name] || PRESETS.medium, preset: name };
  const dpr = window.devicePixelRatio || 1;
  p.pixelRatio = Math.min(dpr, p.pr) * s.resScale;
  p.shadows = !!s.shadows;
  if (s.shadowRes !== 'auto') p.shadowRes = Number(s.shadowRes);
  if (s.ao !== 'auto') p.ao = s.ao === 'on';
  p.bloom = p.bloom && s.bloom;
  if (s.reflections !== 'auto') p.refl = s.reflections;
  if (s.water !== 'auto') p.water = s.water;
  if (s.antialias !== 'auto') p.aa = s.antialias;
  p.grass *= s.grass; p.trees *= s.trees;
  p.drawDistance = s.drawDistance;
  p.anisotropy = Number(s.anisotropy);
  p.particles = !!s.particles;
  p.maxFps = Number(s.maxFps) || 0;
  p.dynamicRes = !!s.dynamicRes;
  return p;
}
