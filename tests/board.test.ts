import { describe, it, expect } from 'vitest';
import { Vector3 } from 'three';
import { flatWaterBoard, stepFor } from './helpers';
import { SurfSimulation } from '../src/physics/SurfSimulation';
import { DEFAULT_SESSION } from '../src/config/session';
import { TUNING } from '../src/config/physicsTuning';
import { pocketTrimScenario } from '../src/debug/scenarios';
import { Autopilot } from '../src/debug/Autopilot';
import { emptyInput } from '../src/controls/InputState';
import { RHO_WATER, GRAVITY } from '../src/waves/mathUtil';

describe("9'6\" log physics (spec 8)", () => {
  it('floats on flat water: buoyancy carries board + rider, deck just above the surface', () => {
    const env = flatWaterBoard({ posture: 'prone', comHeight: 0.18, comX: -0.2 });
    stepFor(env, 6);
    const b = env.b;
    expect(b.isFinite()).toBe(true);
    expect(Math.abs(b.linearVelocity.y)).toBeLessThan(0.05);
    // displaced volume ≈ total mass / rho  (Archimedes) within 15 %
    const mass = TUNING.riderMass + b.spec.mass;
    expect(b.buoyancy / GRAVITY / RHO_WATER).toBeGreaterThan((mass / RHO_WATER) * 0.85);
    expect(b.buoyancy / GRAVITY / RHO_WATER).toBeLessThan((mass / RHO_WATER) * 1.15);
    expect(b.noseClearance).toBeGreaterThan(-0.03);
    expect(Math.abs(b.pitch)).toBeLessThan(0.08);
  });

  it('weight shift changes pitch (COM forward → nose down)', () => {
    const pitchFor = (comX: number) => { const env = flatWaterBoard({ comX }); stepFor(env, 5); return env.b.pitch; };
    const back = pitchFor(-0.6), mid = pitchFor(-0.15), front = pitchFor(0.5);
    expect(back).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(front);
  });

  it('rail input rolls the board and the rails/fin turn it (no instant rotation)', () => {
    const env = flatWaterBoard({});
    env.b.linearVelocity.set(4, 0, 0); // planing straight along +x
    let maxYawRate = 0, firstYaw = 0;
    stepFor(env, 1.5, 1 / 120, () => {
      // rider presses the right rail: a limited torque, like RiderController's rail PD
      env.b.load.railTorque = Math.max(-TUNING.railTorque, Math.min(TUNING.railTorque, 650 * (0.35 - env.b.roll)));
      maxYawRate = Math.max(maxYawRate, Math.abs(env.b.angularVelocity.y));
      if (!firstYaw) firstYaw = Math.abs(env.b.angularVelocity.y);
    });
    expect(Math.abs(env.b.roll)).toBeGreaterThan(0.1);
    expect(maxYawRate).toBeGreaterThan(0.05);
    expect(firstYaw).toBeLessThan(0.02); // builds up over time
  });

  it('weight on the tail pivots the board more than weight in the middle', () => {
    const yawWith = (comX: number, pivotScale: number) => {
      const env = flatWaterBoard({ comX });
      env.b.linearVelocity.set(2.5, 0, 0);
      stepFor(env, 1.0, 1 / 120, () => { env.b.load.yawTorque = TUNING.pivotTorque * pivotScale; });
      return Math.abs(env.b.yaw);
    };
    // RiderController scales pivot authority by how far back the feet are; tail stance = full authority
    expect(yawWith(-0.9, 1)).toBeGreaterThan(yawWith(-0.15, 0.35));
  });

  it('a board on the wave face is accelerated by the wave (gravity along the face)', () => {
    const sim = pocketTrimScenario({ sAhead: 2, uFrac: 1.0 });
    // drop the speed to 60 % and let it ride straight: the face must give speed back
    sim.board.linearVelocity.multiplyScalar(0.6);
    const v0 = sim.board.speed;
    for (let i = 0; i < 60; i++) sim.step({ ...emptyInput() });
    expect(sim.board.speed).toBeGreaterThan(v0 + 0.3);
  });

  it('fixed step: results do not depend on the render frame rate', () => {
    const run = (fps: number) => {
      const sim = new SurfSimulation(DEFAULT_SESSION);
      const ap = new Autopilot({ noseride: 'hang10' });
      const frames = Math.round(20 * fps);
      for (let i = 0; i < frames; i++) sim.advance(1 / fps, ap.input(sim));
      return { steps: sim.steps, p: sim.board.position.clone() };
    };
    const a = run(30), b = run(60), c = run(120);
    expect(Math.abs(a.steps - c.steps)).toBeLessThanOrEqual(1);
    // autopilot reads state once per frame, so trajectories differ slightly, but the integrator itself is identical
    const sim1 = new SurfSimulation(DEFAULT_SESSION), sim2 = new SurfSimulation(DEFAULT_SESSION);
    const inp = { ...emptyInput(), paddle: true };
    for (let i = 0; i < 30 * 10; i++) sim1.advance(1 / 30, inp);
    for (let i = 0; i < 144 * 10; i++) sim2.advance(1 / 144, inp);
    const d = Math.abs(sim1.steps - sim2.steps);
    expect(d).toBeLessThanOrEqual(1);
    if (sim1.steps === sim2.steps) expect(sim1.board.position.distanceTo(sim2.board.position)).toBeLessThan(1e-9);
    void b;
  });

  it('long session (10 simulated minutes) stays finite with no NaN recoveries', () => {
    const sim = new SurfSimulation(DEFAULT_SESSION);
    const ap = new Autopilot({ noseride: 'hang10' });
    for (let i = 0; i < 120 * 600; i++) {
      sim.step(ap.input(sim));
      if ((sim.rider.state === 'prone' || sim.rider.state === 'sitting') && Math.abs(sim.board.position.z - sim.lineupZ()) > 25) sim.placeInLineup();
    }
    expect(sim.board.isFinite()).toBe(true);
    expect(sim.board.nanResets).toBe(0);
    expect(sim.stats.takeoffs).toBeGreaterThan(3);
    expect(Number.isFinite(sim.board.position.length())).toBe(true);
    void Vector3;
  });
});
