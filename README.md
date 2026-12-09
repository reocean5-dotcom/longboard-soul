# LONGBOARD SOUL

A 3D longboard surf simulator for the web (PC first). You ride a 9'6" single-fin log at Batukaras. Every
noseride comes from the physics: hang five and hang ten are judged from where the feet actually are, and
from whether the wave and the board can hold the rider up. Nothing is triggered by a button.

React + TypeScript + Three.js (React Three Fiber) + GLSL + Web Audio + Vite. No login. Settings and ride
records are kept in localStorage.

## Run

```bash
npm install
npm run dev          # http://localhost:5173
npm run build        # type-check + production build → dist/ (deploys to Vercel as-is, see vercel.json)
npm run preview      # serve dist/ on :4173
npm test             # vitest: waves, board physics, noseride reference scenario, takeoff rate
```

To run the browser end-to-end check (Playwright + Chrome), start `npm run preview` first, then run:

```bash
node tests/browser/e2e.mjs http://localhost:4173 test-results
```

## Controls (remappable in SETTINGS)

| Key | Action |
| --- | --- |
| Space | paddle (hold). Press again while the wave lifts you to take off |
| W / S | crossstep toward the nose / tail |
| A / D | heading and rail |
| Q / E | weight shift |
| Shift | tail weight / stall |
| F | toes over the nose |
| X / R | soul arch / drop knee |
| C | camera (Follow → Side Film → POV → Drone) |
| V | show/hide the UI |
| Esc | pause |
| F2 | debug overlay and tuning panel |

Click the canvas to look around with the mouse (pointer lock).

## URL switches (debug and test)

| Switch | What it does |
| --- | --- |
| `?verify=surface` | Renders the GPU-displaced ocean into a float target and compares it with the CPU `heightAt()`. The result is shown on screen and stored in `window.__verifySurface`. |
| `?screen=surf&scenario=pocket` | Starts in the spec-23 reference scenario: trimming in the pocket. |
| `&autopilot=1` | The test rider drives. It produces nothing but `InputState`. |
| `&capture=1` | Advances the simulation a fixed 1/30 s per rendered frame, for deterministic screenshots. |
| `&t=…` | Starts the session at a given wave time. |

## Structure

```
src/
  waves/       WaveSystem (CPU sampling), BreakerWave (per-wave life cycle), breakerEval, gerstner
  shaders/     waveGLSL (GPU port of the same functions), ocean + sky shaders
  ocean/       Ocean grid, LipMesh, Spray, SkyDome, uniforms
  surfboard/   BoardGeometry (analytic outline/rocker/thickness), SurfboardPhysics (rigid body, hull samples)
  rider/       RiderController (states, failures), FootPlacementSystem (crossstep), BalanceSystem
  physics/     SurfSimulation (fixed 120 Hz step), NoserideSystem, TrickDetector
  character/   RiderPose (IK pose solver), RiderModel (temporary primitive mesh)
  board/       board mesh lofted from the physics shape
  camera/ environment/ audio/ ui/ state/ controls/ config/ debug/
tests/         vitest suites + browser/e2e.mjs
```

## Temporary assets

- **Rider:** a primitive capsule character posed by procedural IK. It is not a skinned model.
- **Batukaras surroundings:** procedural terrain, palms and jungle.
- **Sounds:** synthesised Web Audio noise, not recordings.

All of these are marked in the code and are meant to be replaced.
