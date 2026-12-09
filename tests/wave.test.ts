import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { WaveSystem, makeSample } from '../src/waves/WaveSystem';
import { DEFAULT_SESSION } from '../src/config/session';
import { makeWaveUniforms, syncWaveUniforms } from '../src/ocean/oceanUniforms';
import { WAVE_GLSL } from '../src/shaders/waveGLSL';

const pts = Array.from({ length: 200 }, (_, i) => [((i * 37) % 120) - 60, ((i * 53) % 90) - 60] as const);

describe('wave system (spec 7)', () => {
  it('is deterministic for a seed and time', () => {
    const a = new WaveSystem(DEFAULT_SESSION), b = new WaveSystem(DEFAULT_SESSION);
    for (const t of [10, 33.3, 120]) {
      a.update(t); b.update(t);
      for (const [x, z] of pts) expect(a.heightAt(x, z)).toBe(b.heightAt(x, z));
    }
    const c = new WaveSystem({ ...DEFAULT_SESSION, seed: 7 });
    a.update(40); c.update(40);
    expect(pts.some(([x, z]) => Math.abs(a.heightAt(x, z) - c.heightAt(x, z)) > 1e-3)).toBe(true);
  });

  it('feeds the shader the exact CPU parameter arrays and time base (CPU half of the GPU/CPU check)', () => {
    const ws = new WaveSystem(DEFAULT_SESSION);
    ws.update(41.7);
    const u = makeWaveUniforms();
    syncWaveUniforms(u as any, ws);
    u.uB.value.forEach((v, i) => expect([v.x, v.y, v.z, v.w]).toEqual(Array.from(ws.packed.slice(i * 4, i * 4 + 4))));
    u.uG.value.forEach((v, i) => expect([v.x, v.y, v.z, v.w]).toEqual(Array.from(ws.gerstner.slice(i * 4, i * 4 + 4))));
    expect(u.uTime.value).toBe(ws.time);
    // the GLSL port contains the same shape constants as breakerEval.ts
    const cpu = readFileSync(new URL('../src/waves/breakerEval.ts', import.meta.url), 'utf8');
    for (const k of ['0.742', '1.25', '2.2', '0.4', '0.45', '0.2', '0.55', '0.85', '0.15', '15']) {
      expect(cpu.includes(k)).toBe(true);
      expect(WAVE_GLSL.includes(k)).toBe(true);
    }
  });

  it('peels continuously: the break point moves smoothly along the line', () => {
    const ws = new WaveSystem(DEFAULT_SESSION);
    const w = ws.setWaves(1)[0];
    let prev = w.breakPointX(w.tBreak);
    let maxJump = 0;
    for (let t = w.tBreak; t < w.tBreak + 40; t += 1 / 60) {
      const x = w.breakPointX(t);
      maxJump = Math.max(maxJump, Math.abs(x - prev));
      prev = x;
    }
    expect(maxJump).toBeLessThan(0.2); // < 12 m/s at 60 Hz
    expect(Math.abs(w.breakPointX(w.tBreak + 40) - w.breakPointX(w.tBreak))).toBeGreaterThan(60); // it really peels
  });

  it('bigger swell → more energy and steeper faces', () => {
    const sample = (size: any) => {
      const ws = new WaveSystem({ ...DEFAULT_SESSION, size });
      const w = ws.setWaves(1)[0];
      const t = w.tBreak + 4; ws.update(t);
      const P = new Float32Array(12); w.pack(t, P, 0);
      return ws.sample(P[1] + ws.peelDir * 2, P[0] + 0.3, makeSample());
    };
    const knee = sample('knee'), waist = sample('waist'), head = sample('head');
    expect(waist.waveEnergy).toBeGreaterThan(knee.waveEnergy * 2);
    expect(head.waveEnergy).toBeGreaterThan(waist.waveEnergy * 2);
    expect(head.waveHeight).toBeGreaterThan(waist.waveHeight);
    expect(head.waveSlope).toBeGreaterThan(knee.waveSlope * 0.9);
  });

  it('every size breaks (small waves trip on the shelf edge)', () => {
    for (const size of ['knee', 'waist', 'chest', 'head', 'overhead'] as const) {
      const ws = new WaveSystem({ ...DEFAULT_SESSION, size });
      for (let n = 0; n < 4; n++) for (const w of ws.setWaves(n)) expect(Number.isFinite(w.tBreak)).toBe(true);
    }
  });

  it('sets vary: 3–5 waves per set with different sizes, and waves go through their life cycle', () => {
    const ws = new WaveSystem({ ...DEFAULT_SESSION, regularity: 0.5 });
    const amps = new Set<string>();
    for (let n = 0; n < 6; n++) {
      const set = ws.setWaves(n);
      expect(set.length).toBeGreaterThanOrEqual(3);
      expect(set.length).toBeLessThanOrEqual(5);
      for (const w of set) amps.add(w.spec.face.toFixed(3));
    }
    expect(amps.size).toBeGreaterThan(5);
    const w = ws.setWaves(2)[1];
    const seen: string[] = [];
    for (let t = w.spec.spawnT; t < w.tDeath; t += 0.25) { const p = w.phase(t); if (seen[seen.length - 1] !== p) seen.push(p); }
    expect(seen[0]).toBe('forming');
    for (const p of ['steepening', 'breaking', 'peeling']) expect(seen).toContain(p);
  });
});
