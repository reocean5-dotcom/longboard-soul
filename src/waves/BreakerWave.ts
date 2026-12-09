import { GRAVITY, smoothstep, clamp } from './mathUtil';
import type { SpotConfig } from '../config/spots';

/** Lifecycle phases (spec 7.4). Reforming is not modelled for Batukaras (continuous point). */
export type WavePhase = 'forming' | 'approaching' | 'steepening' | 'breaking' | 'peeling' | 'reforming' | 'dissipating' | 'dead';

export interface BreakerSpec {
  id: string;
  spawnT: number;
  /** face height (m) */
  face: number;
  period: number;
  xPeak: number;
  peelDir: number; // -1 = right-hander in world coords (rider faces +z), +1 = left
  peelRatio: number;
  sectionAmp: number;
  sectionLen: number;
  sectionPhase: number;
  slopeMax: number;
  /** per-wave seaward/shoreward offset of the crest for variety */
  zJitter: number;
}

export function depthAt(spot: SpotConfig, z: number): number {
  const d = spot.depth;
  return clamp(d.dShelf + d.slope * (d.zShelf - z), d.dShelf, d.dDeep);
}

const DT = 0.05;

/**
 * One breaking wave. Its whole life is pre-integrated into tables at construction
 * (crest position via shallow-water celerity c = sqrt(g (d + A)), shoaling via Green's law,
 * break onset when H/d >= 0.78, peel progress along the point). State is therefore a pure
 * function of time: identical for render and physics, and identical for a given seed.
 */
export class BreakerWave {
  readonly spec: BreakerSpec;
  readonly spot: SpotConfig;
  readonly tBreak: number; // absolute time, Infinity if never
  readonly tEnd: number; // absolute time the peel finished
  readonly tDeath: number;
  private zc: Float32Array;
  private peel: Float32Array;
  private amp: Float32Array;
  private sigma: Float32Array;
  private diss: Float32Array;
  private cel: Float32Array;
  readonly Lb: number;
  readonly aBreak: number;

  constructor(spec: BreakerSpec, spot: SpotConfig) {
    this.spec = spec;
    this.spot = spot;
    const aB = 0.75 * spec.face;
    this.aBreak = aB;
    // breaking depth (H/d = 0.78); waves too small to reach it break on the shelf edge, which trips them
    const dB = Math.max(spec.face / 0.78, spot.depth.dShelf + 0.02);
    const zs: number[] = [], ps: number[] = [], as: number[] = [], ss: number[] = [], ds: number[] = [], cs: number[] = [];
    let z = spot.zSpawn + spec.zJitter;
    let t = 0;
    let broken = false;
    let tBreakRel = Infinity;
    let tEndRel = Infinity;
    let peel = 0;
    let A = 0;
    for (let i = 0; i < 4000; i++) {
      const d = depthAt(spot, z);
      const shoal = Math.min(1, Math.pow(dB / d, 0.25));
      const form = smoothstep(0, 8, t);
      let sigma: number;
      if (!broken) {
        A = aB * shoal * form;
        sigma = 0.85 * smoothstep(dB * 2.2, dB, d);
        if (d <= dB) { broken = true; tBreakRel = t; }
      } else {
        sigma = 1;
        // slow energy loss while the wave keeps peeling over the shelf
        A = aB * (1 - 0.18 * Math.min(1, (t - tBreakRel) / 45));
      }
      const c = Math.sqrt(GRAVITY * (d + A));
      if (broken && tEndRel === Infinity) {
        const vPeel = spec.peelRatio * c * (1 + spec.sectionAmp * Math.sin((2 * Math.PI * peel) / spec.sectionLen + spec.sectionPhase));
        peel += vPeel * DT;
        if (peel >= spot.peelLen) tEndRel = t;
      }
      let D = 1;
      if (tEndRel !== Infinity) D = Math.exp(-(t - tEndRel) / 3);
      D *= 1 - smoothstep(spot.zShore - 40, spot.zShore, z);
      zs.push(z); ps.push(peel); as.push(A); ss.push(sigma); ds.push(D); cs.push(c);
      if (D < 0.01) break;
      z += c * DT;
      t += DT;
    }
    this.zc = Float32Array.from(zs);
    this.peel = Float32Array.from(ps);
    this.amp = Float32Array.from(as);
    this.sigma = Float32Array.from(ss);
    this.diss = Float32Array.from(ds);
    this.cel = Float32Array.from(cs);
    this.tBreak = spec.spawnT + tBreakRel;
    this.tEnd = spec.spawnT + tEndRel;
    this.tDeath = spec.spawnT + (zs.length - 1) * DT;
    this.Lb = Math.max(4, 0.12 * spec.period * Math.sqrt(GRAVITY * (dB + aB)));
  }

  alive(t: number) { return t >= this.spec.spawnT && t < this.tDeath; }

  private sample(arr: Float32Array, t: number): number {
    const f = (t - this.spec.spawnT) / DT;
    if (f <= 0) return arr[0];
    const i = Math.floor(f);
    if (i >= arr.length - 1) return arr[arr.length - 1];
    const a = f - i;
    return arr[i] * (1 - a) + arr[i + 1] * a;
  }

  /** Pack the 12 floats the shader and CPU evaluator consume. */
  pack(t: number, out: Float32Array, o: number) {
    const peel = this.sample(this.peel, t);
    out[o] = this.sample(this.zc, t);
    out[o + 1] = this.spec.xPeak + this.spec.peelDir * peel;
    out[o + 2] = this.sample(this.amp, t);
    out[o + 3] = peel; // brokenLen
    out[o + 4] = this.sample(this.sigma, t);
    out[o + 5] = this.Lb;
    out[o + 6] = this.spec.slopeMax;
    out[o + 7] = this.sample(this.diss, t);
    out[o + 8] = this.spec.xPeak;
    out[o + 9] = this.sample(this.cel, t);
    out[o + 10] = this.spec.peelDir;
    out[o + 11] = 0;
  }

  celerity(t: number) { return this.sample(this.cel, t); }
  peelSpeed(t: number) {
    const a = this.sample(this.peel, t), b = this.sample(this.peel, t - 0.1);
    return (a - b) / 0.1;
  }
  breakPointX(t: number) { return this.spec.xPeak + this.spec.peelDir * this.sample(this.peel, t); }

  phase(t: number): WavePhase {
    const rel = t - this.spec.spawnT;
    if (t < this.spec.spawnT || t >= this.tDeath) return 'dead';
    if (t >= this.tEnd || this.sample(this.diss, t) < 0.98) return 'dissipating';
    if (t >= this.tBreak) return t - this.tBreak < 1.5 ? 'breaking' : 'peeling';
    if (this.sample(this.sigma, t) > 0.1) return 'steepening';
    return rel < 8 ? 'forming' : 'approaching';
  }
}
