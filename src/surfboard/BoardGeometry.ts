import type { BoardSpec } from '../config/board';

/** Analytic board shape: outline, rocker, thickness. Shared by the mesh builder and physics. */
export class BoardShape {
  constructor(readonly spec: BoardSpec) {}
  get L() { return this.spec.length; }
  /** xi in [0,1], 0 = tail, 1 = nose */
  halfWidth(xi: number): number {
    const s = this.spec;
    const hw = s.width / 2;
    const xw = 0.52; // wide point slightly forward of centre
    if (xi >= xw) {
      const u = Math.min(1, (xi - xw) / (1 - xw));
      return hw * Math.pow(Math.max(0, 1 - Math.pow(u, s.noseRoundness)), 0.5);
    }
    const u = (xw - xi) / xw;
    return s.tailWidth / 2 + (hw - s.tailWidth / 2) * (1 - Math.pow(u, 2.1));
  }
  /** bottom height above the lowest point (rocker) */
  rocker(xi: number): number {
    const s = this.spec;
    if (xi > 0.55) return s.noseRocker * Math.pow((xi - 0.55) / 0.45, 2.6);
    if (xi < 0.42) return s.tailRocker * Math.pow((0.42 - xi) / 0.42, 2.2);
    return 0;
  }
  rockerSlope(xi: number): number {
    const e = 1e-3;
    return (this.rocker(Math.min(1, xi + e)) - this.rocker(Math.max(0, xi - e))) / (2 * e * this.L);
  }
  thickness(xi: number): number {
    const t = this.spec.thickness;
    return t * (0.5 + 0.5 * Math.pow(Math.sin(Math.PI * Math.min(Math.max(xi, 0), 1)), 0.55));
  }
  /** local x (m from centre, + toward nose) */
  x(xi: number) { return (xi - 0.5) * this.L; }
  xi(x: number) { return x / this.L + 0.5; }
  get noseTipX() { return this.L / 2; }
  get tailX() { return -this.L / 2; }
  deckY(x: number) { const xi = this.xi(x); return this.rocker(xi) + this.thickness(xi); }
}

export interface HullSample {
  x: number; y: number; z: number; // local bottom point
  area: number; // planform area represented (m^2)
  thick: number; // local thickness
  nx: number; ny: number; nz: number; // outward bottom normal (local)
  station: number; // 0..6
  side: -1 | 0 | 1;
  region: 'tail' | 'mid' | 'nose';
}

export const STATIONS = [0.04, 0.16, 0.3, 0.46, 0.62, 0.78, 0.92];
const LATERAL = [-0.68, 0, 0.68];

export function buildHullSamples(shape: BoardShape): HullSample[] {
  const out: HullSample[] = [];
  const L = shape.L;
  for (let k = 0; k < STATIONS.length; k++) {
    const xi = STATIONS[k];
    const prev = k === 0 ? 0 : (STATIONS[k - 1] + xi) / 2;
    const next = k === STATIONS.length - 1 ? 1 : (STATIONS[k + 1] + xi) / 2;
    const len = (next - prev) * L;
    // integrate width over the strip for a better area estimate
    let wsum = 0;
    for (let j = 0; j <= 8; j++) wsum += shape.halfWidth(prev + ((next - prev) * j) / 8);
    const meanHalf = wsum / 9;
    const slopeX = shape.rockerSlope(xi);
    for (const side of [-1, 0, 1] as const) {
      const lat = LATERAL[side + 1] * meanHalf;
      // 50/50 rails: outer samples have a normal tilted outward
      let nx = slopeX, ny = -1, nz = side * 0.38;
      const n = Math.hypot(nx, ny, nz);
      nx /= n; ny /= n; nz /= n;
      out.push({
        x: shape.x(xi), y: shape.rocker(xi) + (side !== 0 ? 0.012 : 0), z: lat,
        area: (len * 2 * meanHalf) / 3, thick: shape.thickness(xi) * (side !== 0 ? 0.8 : 1),
        nx, ny, nz, station: k, side,
        region: xi < 0.25 ? 'tail' : xi > 0.72 ? 'nose' : 'mid',
      });
    }
  }
  return out;
}

export function boardVolume(shape: BoardShape): number {
  let v = 0;
  const N = 200;
  for (let i = 0; i < N; i++) {
    const xi = (i + 0.5) / N;
    v += 2 * shape.halfWidth(xi) * shape.thickness(xi) * 0.82 * (shape.L / N); // 0.82: rail roundness fill
  }
  return v;
}
