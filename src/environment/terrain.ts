import { mulberry32 } from '../waves/rng';
import type { SpotConfig } from '../config/spots';

// small value-noise (deterministic) for terrain
function hash(x: number, y: number) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x: number, y: number) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
export function fbm(x: number, y: number, o = 5) { let s = 0, a = 0.5; for (let i = 0; i < o; i++) { s += a * vnoise(x, y); x *= 2.03; y *= 2.03; a *= 0.5; } return s; }

/**
 * Land around the spot (procedural, TEMPORARY ASSET for Batukaras: beach + jungle hills + a headland on
 * the up-point side). Height in m relative to still water. Kept well away from the surf zone so it
 * never touches the simulated waves.
 */
export function makeLand(spot: SpotConfig, peelDir: number) {
  const shore = spot.zShore; // waterline z
  const side = -peelDir; // headland sits up-point (opposite the peel direction)
  return (x: number, z: number) => {
    // beach: gentle ramp from the waterline, then dunes and jungle hills
    const curve = 0.00018 * x * x; // bay curvature
    const zz = z - shore + curve;
    let h = zz * 0.06 - 0.25;
    const inland = Math.max(0, Math.min(1, (zz - 22) / 180));
    h += inland * inland * (3 - 2 * inland) * (45 + 55 * fbm(x * 0.006 + 3, z * 0.006));
    h += fbm(x * 0.02 + 5, z * 0.02) * Math.max(0, Math.min(1, (zz - 20) / 40)) * 14;
    // headland / point
    const hx = x - side * 130, hz = z - 120;
    const r2 = (hx * hx) / (90 * 90) + (hz * hz) / (110 * 110);
    const head = Math.exp(-r2 * 2.2) * (30 + 14 * fbm(x * 0.03, z * 0.03)) - 2.5;
    h = Math.max(h, head);
    // keep the surf zone clear
    return h;
  };
}

export function scatter(n: number, seed: number, pick: (r: () => number) => [number, number] | null) {
  const r = mulberry32(seed);
  const out: [number, number][] = [];
  let tries = 0;
  while (out.length < n && tries++ < n * 30) { const p = pick(r); if (p) out.push(p); }
  return out;
}
