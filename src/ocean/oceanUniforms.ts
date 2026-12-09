import { Vector2, Vector3, Vector4, Color } from 'three';
import { MAX_BREAKERS, WAVE_STRIDE } from '../waves/breakerEval';
import { MAX_GERSTNER } from '../waves/gerstner';
import type { WaveSystem } from '../waves/WaveSystem';

export function makeWaveUniforms() {
  return {
    uG: { value: Array.from({ length: MAX_GERSTNER * 2 }, () => new Vector4()) },
    uB: { value: Array.from({ length: MAX_BREAKERS * 3 }, () => new Vector4()) },
    uBG0: { value: new Vector4() },
    uBG1: { value: new Vector4() },
    uTime: { value: 0 },
  };
}
export type WaveUniforms = ReturnType<typeof makeWaveUniforms>;

/** Copy the exact CPU wave state (same Float32Arrays the physics reads) into shader uniforms. */
export function syncWaveUniforms(u: WaveUniforms, ws: WaveSystem) {
  const G = ws.gerstner;
  for (let i = 0; i < MAX_GERSTNER * 2; i++) u.uG.value[i].set(G[i * 4], G[i * 4 + 1], G[i * 4 + 2], G[i * 4 + 3]);
  const P = ws.packed;
  for (let i = 0; i < MAX_BREAKERS * 3; i++) u.uB.value[i].set(P[i * 4], P[i * 4 + 1], P[i * 4 + 2], P[i * 4 + 3]);
  const g = ws.globals;
  u.uBG0.value.set(g.peelLen, g.behindLen, g.shoulderLen, g.pocketLen);
  u.uBG1.value.set(g.slopeMin, g.boreSlope, g.lipLen, 0);
  u.uTime.value = ws.time;
  void WAVE_STRIDE;
}

export interface LookPreset {
  sunDir: Vector3; sunColor: Color; skyTop: Color; skyHorizon: Color; fog: Color; deep: Color; shallow: Color; exposure: number;
}

export function lookFor(timeOfDay: 'sunrise' | 'midday' | 'sunset', sky: 'clear' | 'cloudy', deep: string, shallow: string): LookPreset {
  // Sun is placed seaward (-z) & slightly along the point so the wave face is back/side lit.
  let p: LookPreset;
  if (timeOfDay === 'sunrise') p = { sunDir: new Vector3(0.75, 0.16, -0.62), sunColor: new Color('#ffd2a6'), skyTop: new Color('#5d86a6'), skyHorizon: new Color('#f3c9a3'), fog: new Color('#e8c9ae'), deep: new Color(deep), shallow: new Color(shallow), exposure: 0.95 };
  else if (timeOfDay === 'sunset') p = { sunDir: new Vector3(-0.7, 0.1, -0.7), sunColor: new Color('#ffb07a'), skyTop: new Color('#3f5f86'), skyHorizon: new Color('#e5a477'), fog: new Color('#d9a88a'), deep: new Color(deep), shallow: new Color(shallow), exposure: 0.9 };
  else p = { sunDir: new Vector3(0.35, 0.82, -0.45), sunColor: new Color('#fff6e8'), skyTop: new Color('#3f86c0'), skyHorizon: new Color('#cfe6ee'), fog: new Color('#cfe3ea'), deep: new Color(deep), shallow: new Color(shallow), exposure: 1.0 };
  p.sunDir.normalize();
  if (sky === 'cloudy') {
    p.skyTop.lerp(new Color('#8d9aa3'), 0.6); p.skyHorizon.lerp(new Color('#c9cfd2'), 0.6); p.fog.lerp(new Color('#c3c9cc'), 0.6);
    p.sunColor.multiplyScalar(0.55);
  }
  return p;
}
export const v2 = (x = 0, y = 0) => new Vector2(x, y);
