import { smoothstep, mix, clamp } from './mathUtil';

/**
 * Stateless breaking-wave height function. MUST stay identical to BREAKER_GLSL in
 * src/shaders/waveGLSL.ts (verified by tests/wave.test.ts + the in-browser ?verify=surface check).
 *
 * Per-wave packed params (12 floats):
 *  0 zc   crest z        1 xb   break-point x     2 amp  crest amplitude   3 brokenLen
 *  4 sigma pre-break steepness  5 Lb back width   6 slopeMax   7 D dissipation
 *  8 xPeak  9 celerity  10 peelDir  11 unused
 */
export const WAVE_STRIDE = 12;
export const MAX_BREAKERS = 6;

export interface BreakerGlobals {
  peelLen: number; behindLen: number; shoulderLen: number; pocketLen: number; slopeMin: number; boreSlope: number;
  /** length (m) down the line over which the curl/lip is thrown ahead of the break point */
  lipLen: number;
}

export function breakerEta(P: Float32Array, o: number, g: BreakerGlobals, x: number, z: number): number {
  const amp0 = P[o + 2] * P[o + 7];
  if (amp0 < 1e-4) return 0;
  const u = z - P[o];
  const Lb = P[o + 5];
  if (u < -3.5 * Lb || u > 45) return 0;
  const pd = P[o + 10];
  const along = (x - P[o + 8]) * pd;
  const s = (x - P[o + 1]) * pd;
  const bl = P[o + 3];
  const xF = smoothstep(-g.behindLen, 0, along) * (1 - smoothstep(g.peelLen - 40, g.peelLen + 10, along));
  if (xF <= 0) return 0;
  const brk = smoothstep(0, 4, bl);
  const b = (1 - smoothstep(-3, 0.5, s)) * smoothstep(-2, 1, along) * smoothstep(0, 3, bl);
  const sp = Math.max(s, 0);
  const pk = Math.exp(-sp / g.pocketLen);
  const sigPre = P[o + 4] * (0.85 + 0.15 * Math.exp(-(along / 15) * (along / 15)));
  const sigma = mix(sigPre, mix(0.55, 1, pk), brk);
  let slope = mix(g.slopeMin, P[o + 6], sigma);
  slope = mix(slope, g.boreSlope, b);
  let A = amp0 * xF * (1 - 0.25 * smoothstep(0, g.shoulderLen, sp) * brk);
  A = mix(A, A * (0.45 + 0.2 * Math.exp(Math.min(s, 0) / 15)), b);
  const Lf = Math.max(0.25, (0.742 * A) / slope);
  const tq = (u - 2.2 * Lf - 1.5) / (0.4 * Lb);
  const trough = 0.1 * Math.exp(-tq * tq);
  const f = u >= 0 ? Math.exp(-Math.pow(u / Lf, 1.25)) : Math.exp(-(u / Lb) * (u / Lb));
  return A * (f - trough);
}

export interface BreakerFields {
  breaking: number; whitewater: number; lip: number; u: number; s: number; Lf: number; A: number; inBroken: number;
}

/** Extra per-point fields for one wave (CPU side; shader mirrors breaking/whitewater for foam). */
export function breakerFields(P: Float32Array, o: number, g: BreakerGlobals, x: number, z: number, out: BreakerFields) {
  const amp0 = P[o + 2] * P[o + 7];
  const u = z - P[o];
  const pd = P[o + 10];
  const along = (x - P[o + 8]) * pd;
  const s = (x - P[o + 1]) * pd;
  const bl = P[o + 3];
  const xF = smoothstep(-g.behindLen, 0, along) * (1 - smoothstep(g.peelLen - 40, g.peelLen + 10, along));
  const brk = smoothstep(0, 4, bl);
  const b = (1 - smoothstep(-3, 0.5, s)) * smoothstep(-2, 1, along) * smoothstep(0, 3, bl);
  const sp = Math.max(s, 0);
  const pk = Math.exp(-sp / g.pocketLen);
  const sigPre = P[o + 4] * (0.85 + 0.15 * Math.exp(-(along / 15) * (along / 15)));
  const sigma = mix(sigPre, mix(0.55, 1, pk), brk);
  let slope = mix(g.slopeMin, P[o + 6], sigma);
  slope = mix(slope, g.boreSlope, b);
  let A = amp0 * xF * (1 - 0.25 * smoothstep(0, g.shoulderLen, sp) * brk);
  A = mix(A, A * (0.45 + 0.2 * Math.exp(Math.min(s, 0) / 15)), b);
  const Lf = Math.max(0.25, (0.742 * A) / slope);
  const D = P[o + 7];
  const qa = (u + 0.2) / (Lf + 0.5);
  const breaking = brk * xF * D * Math.exp(-(s / 3.5) * (s / 3.5)) * Math.exp(-qa * qa) + b * 0.5 * D * xF * Math.exp(-(u / 1.5) * (u / 1.5));
  const ww = b * xF * D * (u < 0 ? Math.exp(u / 8) : Math.exp(-u / 2)) * (0.5 + 0.5 * Math.exp(Math.min(s, 0) / 25));
  out.breaking = clamp(breaking, 0, 1);
  out.whitewater = clamp(ww, 0, 1);
  const ul = (u - 0.3 * Lf) / (0.8 * Lf + 0.3);
  out.lip = brk * clamp(1 - sp / g.lipLen, 0, 1) * smoothstep(-1.5, 0, s) * Math.exp(-ul * ul) * D * xF * (amp0 > 1e-4 ? 1 : 0);
  out.u = u; out.s = s; out.Lf = Lf; out.A = A; out.inBroken = b;
}
