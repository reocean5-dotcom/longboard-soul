import { Vector3, Quaternion, Matrix4 } from 'three';
import type { SurfSimulation } from '../physics/SurfSimulation';
import type { InputManager } from '../controls/InputManager';
import type { LookPreset } from '../ocean/oceanUniforms';

/** Mutable per-frame state shared by scene components (kept out of React state on purpose). */
export const runtime = {
  sim: null as SurfSimulation | null,
  input: null as InputManager | null,
  look: null as LookPreset | null,
  /** interpolated board pose for rendering */
  boardPos: new Vector3(),
  boardRot: new Quaternion(),
  boardMatrix: new Matrix4(),
  /** rider head position (world), for POV camera and audio */
  head: new Vector3(0, 2, 0),
  cameraUnderwater: false,
  frameMs: 16,
  fps: 60,
  stepsLastFrame: 0,
  /** true on the title screen: simulation runs an autopilot demo */
  demo: false,
  /** debug: let the test autopilot drive in a real session (?autopilot=1 or F2 panel) */
  autopilot: new URLSearchParams(typeof location !== 'undefined' ? location.search : '').get('autopilot') === '1',
};
