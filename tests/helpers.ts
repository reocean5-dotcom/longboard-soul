import { Vector3 } from 'three';
import { WaveSystem } from '../src/waves/WaveSystem';
import { SurfboardPhysics } from '../src/surfboard/SurfboardPhysics';
import { LOG_9_6 } from '../src/config/board';
import { DEFAULT_SESSION } from '../src/config/session';
import { TUNING } from '../src/config/physicsTuning';

/** Board alone on (almost) flat glassy water far outside the surf zone, with a scripted rider load. */
export function flatWaterBoard(load: Partial<SurfboardPhysics['load']> = {}) {
  const ws = new WaveSystem({ ...DEFAULT_SESSION, condition: 'glassy' });
  const b = new SurfboardPhysics(LOG_9_6);
  ws.update(5);
  const z = -420; // far outside: no breakers reach here before t≈60
  b.reset(new Vector3(0, ws.heightAt(0, z), z), 0);
  Object.assign(b.load, { posture: 'standing', mass: TUNING.riderMass, comX: -0.15, comZ: 0, comHeight: 0.92, railTorque: 0, yawTorque: 0, thrust: 0 }, load);
  return { ws, b, t: 5 };
}

export function stepFor(env: { ws: WaveSystem; b: SurfboardPhysics; t: number }, seconds: number, dt = 1 / 120, each?: () => void) {
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) { env.ws.update(env.t); each?.(); env.b.step(dt, env.ws); env.t += dt; }
}
