import { BreakerWave, depthAt, type BreakerSpec, type WavePhase } from './BreakerWave';
import { breakerEta, breakerFields, MAX_BREAKERS, WAVE_STRIDE, type BreakerGlobals, type BreakerFields } from './breakerEval';
import { buildGerstner, gerstnerDisplace, MAX_GERSTNER } from './gerstner';
import { mulberry32, hash2 } from './rng';
import { clamp, RHO_WATER, GRAVITY } from './mathUtil';
import { SPOTS, type SpotConfig } from '../config/spots';
import { WAVE_SIZES, type SessionConfig } from '../config/session';

/** Everything a consumer needs about the water at one point (spec 7.3). */
export interface WaveSample {
  surfacePosition: [number, number, number];
  surfaceNormal: [number, number, number];
  waterVelocity: [number, number, number];
  waveHeight: number; // breaker contribution (m above still water)
  waveSlope: number; // |grad h|
  slopeX: number; slopeZ: number;
  waveEnergy: number; // J/m^2 (rho g A^2 / 8) of the dominant wave
  breakingIntensity: number;
  whitewaterIntensity: number;
  lipIntensity: number;
  pocketDistance: number; // m along the line ahead of the break point (+ = shoulder side, - = whitewater side)
  crestDistance: number; // m cross-shore from the crest (+ = on the face / in front)
  localWaveDirection: [number, number, number];
  faceWidth: number;
  dominantWave: number; // index into active list or -1
  depth: number;
}

export function makeSample(): WaveSample {
  return {
    surfacePosition: [0, 0, 0], surfaceNormal: [0, 1, 0], waterVelocity: [0, 0, 0], waveHeight: 0, waveSlope: 0,
    slopeX: 0, slopeZ: 0, waveEnergy: 0, breakingIntensity: 0, whitewaterIntensity: 0, lipIntensity: 0,
    pocketDistance: 1e3, crestDistance: 1e3, localWaveDirection: [0, 0, 1], faceWidth: 1, dominantWave: -1, depth: 1,
  };
}

const EPS_T = 1 / 240;
export const WAVE_FLOW = { uz: 0.35 };
const T_UZ_REF = WAVE_FLOW;
const EPS_X = 0.05;

export class WaveSystem {
  readonly session: SessionConfig;
  readonly spot: SpotConfig;
  readonly face: number;
  readonly peelDir: number;
  readonly globals: BreakerGlobals;
  readonly gerstner: Float32Array;
  /** packed active-breaker params at current time / at time - EPS_T */
  readonly packed = new Float32Array(MAX_BREAKERS * WAVE_STRIDE);
  readonly packedPrev = new Float32Array(MAX_BREAKERS * WAVE_STRIDE);
  activeCount = 0;
  active: BreakerWave[] = [];
  time = 0;
  private cache = new Map<number, BreakerWave[]>();
  private tmp = new Float64Array(3);
  private fields: BreakerFields = { breaking: 0, whitewater: 0, lip: 0, u: 0, s: 0, Lf: 1, A: 0, inBroken: 0 };

  constructor(session: SessionConfig) {
    this.session = session;
    this.spot = SPOTS[session.spot];
    this.face = WAVE_SIZES[session.size].face;
    const dir = session.direction === 'default' ? this.spot.defaultDirection : session.direction;
    this.peelDir = dir === 'right' ? -1 : 1;
    this.globals = {
      peelLen: this.spot.peelLen, behindLen: this.spot.behindLen, shoulderLen: this.spot.shoulderLen,
      pocketLen: this.spot.pocketLen, slopeMin: this.spot.slopeMin, boreSlope: this.spot.boreSlope, lipLen: this.spot.lipLen,
    };
    this.gerstner = buildGerstner(session.condition, this.face, session.period, session.seed);
  }

  /** Deterministic waves of set n. */
  setWaves(n: number): BreakerWave[] {
    let w = this.cache.get(n);
    if (w) return w;
    const s = this.session;
    const rnd = mulberry32(hash2(s.seed, n + 1));
    const irr = 1 - s.regularity;
    const start = 2 + n * s.setInterval + (rnd() - 0.5) * s.setInterval * 0.4 * irr;
    const count = 3 + Math.floor(rnd() * 3);
    const sizeIdx = WAVE_SIZES[s.size].index;
    const condSlope = s.condition === 'onshore' ? 0.82 : s.condition === 'offshore' ? 1.06 : 1;
    const condSection = s.condition === 'onshore' ? 2.2 : 1;
    w = [];
    let t = start;
    for (let i = 0; i < count; i++) {
      const shape = Math.sin((Math.PI * (i + 0.5)) / count);
      const face = this.face * (0.86 + 0.2 * shape + (rnd() - 0.5) * 0.16 * (0.4 + irr));
      const spec: BreakerSpec = {
        id: `${n}-${i}`,
        spawnT: t,
        face,
        period: s.period * (1 + (rnd() - 0.5) * 0.15 * (0.3 + irr)),
        xPeak: this.spot.xPeak + (rnd() - 0.5) * 8 * (0.3 + irr),
        peelDir: this.peelDir,
        peelRatio: this.spot.peelRatio * (1 + (rnd() - 0.5) * 0.1) * (1 + 0.04 * sizeIdx),
        sectionAmp: this.spot.sectionAmp * condSection * (0.6 + rnd() * 0.8),
        sectionLen: this.spot.sectionLen * (0.8 + rnd() * 0.4),
        sectionPhase: rnd() * Math.PI * 2,
        slopeMax: this.spot.slopeMax * condSlope * (1 + 0.07 * (sizeIdx - 1)) * (1 + (rnd() - 0.5) * 0.1),
        zJitter: (rnd() - 0.5) * 6,
      };
      w.push(new BreakerWave(spec, this.spot));
      t += s.period * (1 + (rnd() - 0.5) * 0.3 * irr);
    }
    this.cache.set(n, w);
    if (this.cache.size > 12) {
      const first = this.cache.keys().next().value as number;
      if (first !== n) this.cache.delete(first);
    }
    return w;
  }

  collectActive(t: number, out: BreakerWave[]) {
    out.length = 0;
    const si = this.session.setInterval;
    const n1 = Math.floor((t - 2) / si) + 1;
    const n0 = Math.max(0, n1 - 3);
    for (let n = n0; n <= n1; n++) for (const w of this.setWaves(n)) if (w.alive(t)) out.push(w);
    out.sort((a, b) => a.spec.spawnT - b.spec.spawnT);
    // keep the youngest MAX_BREAKERS (the oldest are dissipating anyway)
    if (out.length > MAX_BREAKERS) out.splice(0, out.length - MAX_BREAKERS);
  }

  private prevList: BreakerWave[] = [];

  update(t: number) {
    this.time = t;
    this.collectActive(t, this.active);
    this.activeCount = this.active.length;
    this.packed.fill(0);
    this.packedPrev.fill(0);
    for (let i = 0; i < this.activeCount; i++) {
      this.active[i].pack(t, this.packed, i * WAVE_STRIDE);
      this.active[i].pack(t - EPS_T, this.packedPrev, i * WAVE_STRIDE);
    }
  }

  /** Sum of breaker heights at displaced position (x,z). */
  breakersAt(P: Float32Array, x: number, z: number): number {
    let h = 0;
    for (let i = 0; i < MAX_BREAKERS; i++) h += breakerEta(P, i * WAVE_STRIDE, this.globals, x, z);
    return h;
  }

  /**
   * Water height at world (x,z). Inverts the Gerstner horizontal displacement by fixed-point
   * iteration so that the result lies on the same surface the GPU draws (vertex grid point p0 is
   * displaced to p0 + D(p0), height g(p0) + breakers(p0 + D(p0))).
   */
  heightAtTime(x: number, z: number, t: number, P: Float32Array): number {
    let x0 = x, z0 = z;
    const d = this.tmp;
    for (let k = 0; k < 4; k++) {
      gerstnerDisplace(this.gerstner, x0, z0, t, d);
      x0 = x - d[0];
      z0 = z - d[2];
    }
    gerstnerDisplace(this.gerstner, x0, z0, t, d);
    return d[1] + this.breakersAt(P, x, z);
  }

  heightAt(x: number, z: number): number {
    return this.heightAtTime(x, z, this.time, this.packed);
  }

  depthAt(z: number) { return depthAt(this.spot, z); }

  sample(x: number, z: number, out: WaveSample): WaveSample {
    const t = this.time;
    const h = this.heightAt(x, z);
    const hx = this.heightAt(x + EPS_X, z) - this.heightAt(x - EPS_X, z);
    const hz = this.heightAt(x, z + EPS_X) - this.heightAt(x, z - EPS_X);
    const sx = hx / (2 * EPS_X), sz = hz / (2 * EPS_X);
    const inv = 1 / Math.sqrt(1 + sx * sx + sz * sz);
    out.surfacePosition[0] = x; out.surfacePosition[1] = h; out.surfacePosition[2] = z;
    out.surfaceNormal[0] = -sx * inv; out.surfaceNormal[1] = inv; out.surfaceNormal[2] = -sz * inv;
    out.slopeX = sx; out.slopeZ = sz;
    out.waveSlope = Math.sqrt(sx * sx + sz * sz);
    const hPrev = this.heightAtTime(x, z, t - EPS_T, this.packedPrev);
    const dhdt = clamp((h - hPrev) / EPS_T, -8, 8);

    // dominant wave + fields
    let best = -1, bestEta = 0;
    let bTotal = 0;
    for (let i = 0; i < this.activeCount; i++) {
      const e = breakerEta(this.packed, i * WAVE_STRIDE, this.globals, x, z);
      bTotal += e;
      const score = Math.abs(e) + (Math.abs(z - this.packed[i * WAVE_STRIDE]) < 4 ? 1e-3 : 0);
      if (score > bestEta) { bestEta = score; best = i; }
    }
    const depth = depthAt(this.spot, z);
    out.depth = depth;
    out.waveHeight = bTotal;
    out.dominantWave = best;
    let uz = 0, ww = 0, brk = 0, lip = 0;
    if (best >= 0) {
      const o = best * WAVE_STRIDE;
      breakerFields(this.packed, o, this.globals, x, z, this.fields);
      const f = this.fields;
      const c = this.packed[o + 9];
      // shallow-water particle velocity under the crest + bore flow in whitewater
      uz = clamp((T_UZ_REF.uz * c * Math.max(bTotal, 0)) / (depth + Math.max(bTotal, 0)), 0, 0.7 * c) + f.whitewater * 0.55 * c;
      ww = f.whitewater; brk = f.breaking; lip = f.lip;
      out.pocketDistance = f.s;
      out.crestDistance = f.u;
      out.faceWidth = f.Lf;
      out.waveEnergy = 0.125 * RHO_WATER * GRAVITY * f.A * f.A;
    } else {
      out.pocketDistance = 1e3; out.crestDistance = 1e3; out.faceWidth = 1; out.waveEnergy = 0;
    }
    // Gerstner orbital (horizontal) velocity, analytic
    let gvx = 0, gvz = 0;
    const G = this.gerstner;
    for (let i = 0; i < MAX_GERSTNER; i++) {
      const o = i * 8;
      const a = G[o + 3];
      if (a === 0) continue;
      const th = G[o + 2] * (G[o] * x + G[o + 1] * z) - G[o + 4] * t + G[o + 5];
      const v = G[o + 6] * a * G[o + 4] * Math.sin(th);
      gvx += v * G[o]; gvz += v * G[o + 1];
    }
    out.waterVelocity[0] = gvx;
    // surface particle vertical velocity (kinematic surface condition): w = dh/dt + u . grad(h)
    out.waterVelocity[1] = clamp(dhdt + gvx * sx + (gvz + uz) * sz, -8, 8);
    out.waterVelocity[2] = gvz + uz;
    out.breakingIntensity = brk;
    out.whitewaterIntensity = ww;
    out.lipIntensity = lip;
    out.localWaveDirection[0] = 0; out.localWaveDirection[1] = 0; out.localWaveDirection[2] = 1;
    return out;
  }

  /** Info about the most relevant breaking wave near x (for HUD/camera/audio/AI). */
  nearestBreaking(x: number, z: number): BreakerWave | null {
    let best: BreakerWave | null = null, bd = Infinity;
    for (const w of this.active) {
      if (this.time < w.tBreak) continue;
      const P = new Float32Array(WAVE_STRIDE);
      w.pack(this.time, P, 0);
      const d = Math.hypot(P[1] - x, P[0] - z);
      if (d < bd) { bd = d; best = w; }
    }
    return best;
  }

  phaseOf(w: BreakerWave): WavePhase { return w.phase(this.time); }
}
