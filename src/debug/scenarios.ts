import { Vector3, Matrix4 } from 'three';
import { SurfSimulation } from '../physics/SurfSimulation';
import { DEFAULT_SESSION, type SessionConfig } from '../config/session';
import { Autopilot, type AutopilotOptions } from './Autopilot';
import { emptyInput } from '../controls/InputState';

/**
 * Reference scenario (spec 23): the rider is already up and trimming in the pocket of the first
 * Batukaras waist-high glassy wave, board laid on the face with the wave's speed.
 * Everything after the first step is pure simulation driven only by InputState.
 */
export function pocketTrimScenario(opts: { session?: Partial<SessionConfig>; sAhead?: number; uFrac?: number; secondsAfterBreak?: number; waveIndex?: number } = {}) {
  const session = { ...DEFAULT_SESSION, ...(opts.session ?? {}) };
  const sim = new SurfSimulation(session, { startTime: 0 });
  const w = sim.wave.setWaves(0)[opts.waveIndex ?? 0];
  const t0 = w.tBreak + (opts.secondsAfterBreak ?? 6);
  sim.time = t0; sim.wave.update(t0);
  const P = new Float32Array(12); w.pack(t0, P, 0);
  const pd = sim.wave.peelDir, c = w.celerity(t0), vp = w.peelSpeed(t0);
  const x = P[1] + pd * (opts.sAhead ?? 2);
  const Lf = sim.wave.sample(x, P[0] + 0.5, sim.board.centerWave).faceWidth;
  const z = P[0] + (opts.uFrac ?? 0.8) * Lf;
  const psi0 = Math.atan2(c, vp);
  const fwd = new Vector3(pd * Math.cos(psi0), 0, Math.sin(psi0));
  sim.board.reset(new Vector3(x, sim.wave.heightAt(x, z) - 0.04, z), 0);
  const N = sim.wave.sample(x, z, sim.board.centerWave).surfaceNormal;
  const n = new Vector3(N[0], N[1], N[2]);
  const f2 = fwd.clone().addScaledVector(n, -fwd.dot(n)).normalize();
  const r = f2.clone().cross(n).normalize();
  sim.board.rotation.setFromRotationMatrix(new Matrix4().makeBasis(f2, n, r));
  const v0 = new Vector3(pd * vp, 0, c); v0.addScaledVector(n, -v0.dot(n));
  sim.board.linearVelocity.copy(v0);
  sim.rider.setState('riding'); sim.rider.feet.resetStance(); sim.rider.comHeight = 0.92; sim.rider.comX = -0.15;
  (sim as any).startRide();
  return sim;
}

export function runPocketNoseride(mode: 'hang5' | 'hang10', seconds = 14, scenario: Parameters<typeof pocketTrimScenario>[0] = {}, ap: Partial<AutopilotOptions> = {}) {
  const sim = pocketTrimScenario(scenario);
  const pilot = new Autopilot({ noseride: mode, ...ap });
  const n = Math.round(seconds / sim.dt);
  for (let i = 0; i < n; i++) {
    sim.step(pilot.input(sim));
    if (!sim.riding) break;
  }
  return { sim, best10: sim.noseride.bestHang10, best5: sim.noseride.bestHang5, hang10: sim.noseride.hang10Time, hang5: sim.noseride.hang5Time, state: sim.rider.state, end: sim.rider.lastEnd };
}

/**
 * Takeoff test from the lineup: rider lies prone in the lineup facing the beach (angled toward the
 * peel) a few seconds before wave (set, k) arrives; the autopilot paddles and pops up using only
 * InputState. Returns whether the takeoff happened and how long the ride lasted.
 */
export function lineupAttempt(set: number, k: number, ap: Partial<AutopilotOptions> = {}, opts: { lineupOffset?: number; session?: Partial<SessionConfig>; seconds?: number } = {}) {
  const session = { ...DEFAULT_SESSION, ...(opts.session ?? {}) };
  const sim = new SurfSimulation(session, { startTime: 0 });
  if (opts.lineupOffset !== undefined) sim.lineupOffset = opts.lineupOffset;
  const w = sim.wave.setWaves(set)[k];
  if (!w) return null;
  const pd = sim.wave.peelDir;
  // start when the crest is ~18 m outside the lineup
  const lz = sim.lineupZ();
  let t0 = w.spec.spawnT;
  const P = new Float32Array(12);
  for (; t0 < w.tDeath; t0 += 0.1) { w.pack(t0, P, 0); if (P[0] > lz - 18) break; }
  sim.time = t0; sim.wave.update(t0);
  const psi = ap.takeoffPsi ?? 0.8;
  sim.placeInLineup();
  const yaw = -Math.atan2(Math.sin(psi), pd * Math.cos(psi));
  sim.board.reset(sim.board.position.clone(), yaw);
  sim.rider.setState('prone');
  const pilot = new Autopilot({ noseride: 'none', ...ap });
  const n = Math.round((opts.seconds ?? 20) / sim.dt);
  let rideStart = -1, rideEnd = -1, end = '';
  sim.onRideEnd = (r) => { rideEnd = r.duration; end = r.end; };
  for (let i = 0; i < n; i++) {
    sim.step(pilot.input(sim));
    if (rideStart < 0 && sim.riding) rideStart = sim.time;
    if (rideEnd >= 0) break;
  }
  const dur = rideEnd >= 0 ? rideEnd : rideStart >= 0 ? sim.time - rideStart : 0;
  return { caught: rideStart >= 0, duration: dur, end: rideEnd >= 0 ? end : rideStart >= 0 ? 'still riding' : sim.rider.lastEnd ?? 'missed', sim };
}

/**
 * A player who only follows the HUD takeoff cue (no autopilot): sits in the lineup pointed at the beach,
 * presses Space only while the cue says paddle, releases and presses Space again on "지금 Space!".
 * Returns whether the pop-up happened.
 */
export function cueTakeoffAttempt(set: number, k: number, psiWant = 1.3) {
  const sim = new SurfSimulation(DEFAULT_SESSION, { startTime: 0 });
  const w = sim.wave.setWaves(set)[k];
  if (!w) return null;
  const lz = sim.lineupZ(); const P = new Float32Array(12); let t0 = w.spec.spawnT;
  for (; t0 < w.tDeath; t0 += 0.1) { w.pack(t0, P, 0); if (P[0] > lz - 30) break; }
  sim.time = t0; sim.wave.update(t0); sim.placeInLineup();
  const pd = sim.wave.peelDir;
  sim.board.reset(sim.board.position.clone(), -Math.atan2(Math.sin(psiWant), pd * Math.cos(psiWant)));
  sim.rider.setState('sitting');
  const f = new Vector3(); let rel = 0;
  for (let i = 0; i < 25 * 120; i++) {
    const inp = emptyInput(), r = sim.rider;
    sim.board.forward(f);
    inp.turn = Math.max(-1, Math.min(1, pd * 2 * (psiWant - Math.atan2(f.z, f.x * pd))));
    const cw = sim.board.centerWave;
    const cue = r.state === 'prone' ? r.catchInfo().cue : cw.dominantWave >= 0 && cw.crestDistance > 0 && cw.crestDistance <= 10 ? 'paddle' : 'wait';
    inp.paddle = cue === 'paddle' || cue === 'go';
    if (cue === 'go' && rel === 0) rel = 0.15;
    if (rel > 0) { inp.paddle = false; rel -= sim.dt; if (rel <= 0) { inp.paddle = inp.paddlePressed = true; rel = -1; } }
    sim.step(inp);
    if (sim.rider.state === 'popup' || sim.rider.state === 'riding') return { caught: true };
    if (sim.rider.state === 'wipeout') return { caught: false };
  }
  return { caught: false };
}
