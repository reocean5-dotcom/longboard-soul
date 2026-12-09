import { describe, it, expect } from 'vitest';
import { runPocketNoseride, pocketTrimScenario, lineupAttempt, cueTakeoffAttempt } from '../src/debug/scenarios';
import { Autopilot } from '../src/debug/Autopilot';
import { FootPlacementSystem } from '../src/rider/FootPlacementSystem';
import { BoardShape } from '../src/surfboard/BoardGeometry';
import { LOG_9_6 } from '../src/config/board';

/**
 * Reference scenario (spec 23): Batukaras, waist-high, glassy, first wave of the first set, rider
 * already trimming in the pocket 1 m ahead of the break point at 1.1 face-widths below the crest.
 * From there on everything is simulated; the test rider only produces InputState (W/S/F/A/D/Shift).
 */
const REF = { sAhead: 1, uFrac: 1.1 };

describe('noseriding (spec 10)', () => {
  it('hang five / hang ten are judged from the real foot positions', () => {
    const f = new FootPlacementSystem(new BoardShape(LOG_9_6));
    expect(f.isHangFive()).toBe(false);
    expect(f.isHangTen()).toBe(false);
    // walk to the nose with crosssteps (no teleport: each step is a timed swing)
    for (let i = 0; i < 12; i++) { f.step(1); for (let k = 0; k < 60; k++) f.update(1 / 120, false, 0); }
    f.toggleToes();
    for (let k = 0; k < 120; k++) f.update(1 / 120, false, 0);
    expect(f.lead().x).toBeGreaterThan(1.05);
    expect(f.isHangTen() || f.isHangFive()).toBe(true);
  });

  it('enters hang five in the pocket', () => {
    const r = runPocketNoseride('hang5', 14, REF);
    expect(r.best5).toBeGreaterThan(1.0);
  });

  it('holds a hang ten for at least 5 seconds in the reference scenario', () => {
    const r = runPocketNoseride('hang10', 16, REF);
    // printed for the test report
    console.log(`[reference] best hang ten ${r.best10.toFixed(2)} s, hang ten total ${r.hang10.toFixed(2)} s, end: ${r.end}`);
    expect(r.best10).toBeGreaterThanOrEqual(5);
  });

  it('walking forward recklessly ends in pearling', () => {
    const r = runPocketNoseride('hang10', 16, { sAhead: 4, uFrac: 0.7 }, { aggressive: true });
    expect(r.state).toBe('wipeout');
    expect(r.end ?? '').toMatch(/Pearling|Tail Release|Balance/);
  });

  it('stepping back when the nose starts to bury keeps the ride going longer', () => {
    // same start on a less forgiving part of the face: careful rider steps back on danger, reckless one keeps walking
    const sc = { sAhead: 4, uFrac: 0.7 };
    const careful = runPocketNoseride('hang10', 16, sc);
    const reckless = runPocketNoseride('hang10', 16, sc, { aggressive: true });
    console.log(`[recovery] careful rider: t=${careful.sim.time.toFixed(1)} s, state ${careful.state} (${careful.end ?? 'riding'}); reckless: t=${reckless.sim.time.toFixed(1)} s (${reckless.end})`);
    expect(reckless.state).toBe('wipeout');
    expect(careful.state).not.toBe('wipeout');
    expect(careful.sim.time).toBeGreaterThan(reckless.sim.time + 1);
  });

  it('noseride stability drops on the shoulder (away from the pocket)', () => {
    const at = (s: number) => {
      const sim = pocketTrimScenario({ sAhead: s, uFrac: 1.0 });
      const ap = new Autopilot({ noseride: 'none', pocketTarget: s });
      let acc = 0; const n = 240;
      for (let i = 0; i < n; i++) { sim.step(ap.input(sim)); acc += sim.noseride.eval.pocket; }
      return acc / n;
    };
    expect(at(2)).toBeGreaterThan(at(22) + 0.2);
  });

  it('takeoff from the lineup succeeds for most waves of the first sets', () => {
    let n = 0, caught = 0, long = 0;
    for (let set = 0; set < 4; set++) for (let k = 0; k < 5; k++) {
      const r = lineupAttempt(set, k);
      if (!r) continue;
      n++; if (r.caught) caught++; if (r.duration > 5) long++;
    }
    console.log(`[takeoff] ${caught}/${n} caught, ${long}/${n} rides longer than 5 s`);
    expect(caught / n).toBeGreaterThanOrEqual(0.75);
    expect(long / n).toBeGreaterThanOrEqual(0.5);
  });

  it('a player who only follows the HUD takeoff cue catches most waves', () => {
    let n = 0, caught = 0;
    for (let set = 0; set < 4; set++) for (let k = 0; k < 5; k++) {
      const r = cueTakeoffAttempt(set, k);
      if (!r) continue;
      n++; if (r.caught) caught++;
    }
    console.log(`[cue takeoff] ${caught}/${n} caught by following the HUD cue`);
    expect(caught / n).toBeGreaterThanOrEqual(0.75);
  });
});
