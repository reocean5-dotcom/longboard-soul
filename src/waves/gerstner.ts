import { GRAVITY } from './mathUtil';
import { mulberry32 } from './rng';
import type { WaveCondition } from '../config/session';

/** Packed as 8 floats per component: dirX, dirZ, k, amp, omega, phase, Q, unused */
export const MAX_GERSTNER = 6;

export function buildGerstner(condition: WaveCondition, face: number, period: number, seed: number): Float32Array {
  const rnd = mulberry32(seed ^ 0x9e3779b9);
  const out = new Float32Array(MAX_GERSTNER * 8);
  const comps: Array<[number, number, number]> = []; // [angleDeg (0 = +z), wavelength, amp]
  // long background swell (small, so it never fights the breaker shape)
  const Ls = (GRAVITY * period * period) / (2 * Math.PI);
  comps.push([-6 + rnd() * 4, Ls * 0.9, 0.05 + 0.03 * face]);
  comps.push([8 + rnd() * 6, Ls * 0.55, 0.03 + 0.02 * face]);
  if (condition === 'glassy') {
    comps.push([20 + rnd() * 20, 7.5, 0.012], [-35 - rnd() * 20, 4.2, 0.008], [70, 2.6, 0.004], [-80, 1.9, 0.003]);
  } else if (condition === 'offshore') {
    // wind blowing seaward (-z): fine ripples travelling against the swell
    comps.push([180 + rnd() * 20 - 10, 5.5, 0.022], [160 + rnd() * 10, 3.2, 0.016], [200, 2.0, 0.009], [90, 2.8, 0.005]);
  } else {
    // onshore: bumpy, choppy wind swell travelling shoreward
    comps.push([10 + rnd() * 20, 11, 0.075], [-25 - rnd() * 15, 6.5, 0.055], [40, 3.8, 0.035], [-60, 2.4, 0.02]);
  }
  let sumQKA = 0;
  for (let i = 0; i < comps.length; i++) {
    const [ang, L, a] = comps[i];
    const k = (2 * Math.PI) / L;
    sumQKA += k * a;
  }
  const qScale = Math.min(1, 0.75 / Math.max(sumQKA, 1e-6));
  for (let i = 0; i < MAX_GERSTNER; i++) {
    const o = i * 8;
    if (i >= comps.length) continue;
    const [ang, L, a] = comps[i];
    const rad = (ang * Math.PI) / 180;
    const k = (2 * Math.PI) / L;
    out[o] = Math.sin(rad);
    out[o + 1] = Math.cos(rad);
    out[o + 2] = k;
    out[o + 3] = a;
    out[o + 4] = Math.sqrt(GRAVITY * k);
    out[o + 5] = rnd() * Math.PI * 2;
    out[o + 6] = qScale * 0.9;
  }
  return out;
}

/** Forward Gerstner displacement of grid point (x0,z0). Writes [dx, y, dz] into out. */
export function gerstnerDisplace(G: Float32Array, x0: number, z0: number, t: number, out: Float64Array | number[]) {
  let dx = 0, dy = 0, dz = 0;
  for (let i = 0; i < MAX_GERSTNER; i++) {
    const o = i * 8;
    const a = G[o + 3];
    if (a === 0) continue;
    const th = G[o + 2] * (G[o] * x0 + G[o + 1] * z0) - G[o + 4] * t + G[o + 5];
    const c = Math.cos(th), s = Math.sin(th);
    const qa = G[o + 6] * a;
    dx += qa * G[o] * c;
    dz += qa * G[o + 1] * c;
    dy += a * s;
  }
  out[0] = dx; out[1] = dy; out[2] = dz;
}
