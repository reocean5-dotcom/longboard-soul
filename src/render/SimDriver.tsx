import { useFrame } from '@react-three/fiber';
import { Vector3 } from 'three';
import { runtime } from './runtime';
import { useStore } from '../state/store';
import { Autopilot } from '../debug/Autopilot';
import { emptyInput, type InputState } from '../controls/InputState';
import type { SurfSimulation } from '../physics/SurfSimulation';

const demoPilot = new Autopilot({ noseride: 'hang10' });
const ONE = new Vector3(1, 1, 1);
const CAPTURE = new URLSearchParams(typeof location !== 'undefined' ? location.search : '').get('capture') === '1';

/** Advances the fixed-step simulation from real frame time and publishes the interpolated board pose. */
export function SimDriver() {
  useFrame((_, dt) => {
    const sim = runtime.sim; if (!sim) return;
    const t0 = performance.now();
    const st = useStore.getState();
    const paused = st.paused || (st.screen !== 'surf' && !runtime.demo);
    if (!paused) {
      let inp: InputState | ((s: SurfSimulation) => InputState) = runtime.input?.poll() ?? emptyInput();
      if (runtime.demo || runtime.autopilot) {
        inp = (s) => demoPilot.input(s);
        // the demo surfer never needs to paddle across the whole bay: reset to the lineup after a ride
        if ((sim.rider.state === 'prone' || sim.rider.state === 'sitting') && Math.abs(sim.board.position.z - sim.lineupZ()) > 25) sim.placeInLineup();
      }
      // ?capture=1: fixed 1/30 s of simulation per rendered frame (deterministic screenshots on slow GPUs)
      runtime.stepsLastFrame = sim.advance(CAPTURE ? 1 / 30 : dt, inp);
    } else runtime.input?.poll();
    // interpolate the board for rendering and evaluate the waves at the same render time
    const a = sim.alpha;
    runtime.boardPos.copy(sim.prevPos).lerp(sim.board.position, a);
    runtime.boardRot.copy(sim.prevRot).slerp(sim.board.rotation, a);
    runtime.boardMatrix.compose(runtime.boardPos, runtime.boardRot, ONE);
    sim.wave.update(sim.time - sim.dt + a * sim.dt);
    runtime.frameMs = runtime.frameMs * 0.95 + (performance.now() - t0) * 0.05;
    runtime.fps = runtime.fps * 0.95 + (1 / Math.max(dt, 1e-3)) * 0.05;
  }, -10);
  return null;
}
