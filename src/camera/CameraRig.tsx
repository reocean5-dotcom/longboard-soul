import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { PerspectiveCamera, Vector3 } from 'three';
import { runtime } from '../render/runtime';
import { useStore } from '../state/store';
import { clamp } from '../waves/mathUtil';

const tv = new Vector3(), look = new Vector3(), want = new Vector3(), fwd = new Vector3();

/** Follow / Side film / POV / Drone cameras with critically-damped smoothing, mouse look and shake. */
export function CameraRig() {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const st = useRef({ pos: new Vector3(0, 5, -30), look: new Vector3(), yaw: 0, pitch: 0, heading: new Vector3(0, 0, -1), t: 0, init: false, shake: 0, lastVy: 0 });
  useFrame((_, dtRaw) => {
    const sim = runtime.sim; if (!sim) return;
    const dt = Math.min(dtRaw, 0.05);
    const s = st.current;
    s.t += dt;
    const store = useStore.getState();
    const mode = store.screen === 'surf' ? store.camera : 'title';
    const b = runtime.boardPos, pd = sim.wave.peelDir;
    // mouse look (pointer lock)
    const inp = runtime.input;
    if (inp) { s.yaw -= inp.mouseDX * 0.0025 * store.settings.mouseSensitivity; s.pitch -= inp.mouseDY * 0.0022 * store.settings.mouseSensitivity; inp.mouseDX = 0; inp.mouseDY = 0; }
    s.pitch = clamp(s.pitch, -0.9, 0.9);
    if (!document.pointerLockElement) { s.yaw *= 1 - Math.min(1, dt * 1.5); s.pitch *= 1 - Math.min(1, dt * 1.5); }
    // heading: travel direction when moving, board heading otherwise (smoothed)
    const v = sim.board.linearVelocity;
    sim.board.forward(fwd); fwd.y = 0; fwd.normalize();
    if (Math.hypot(v.x, v.z) > 1.5 && sim.rider.standing) tv.set(v.x, 0, v.z).normalize(); else tv.copy(fwd);
    s.heading.lerp(tv, Math.min(1, dt * 1.8)).normalize();
    const hd = s.heading.clone().applyAxisAngle(new Vector3(0, 1, 0), s.yaw);
    let k = 4; // smoothing rate
    switch (mode) {
      case 'title': {
        const a = s.t * 0.03;
        const cx = sim.wave.spot.xPeak + pd * 38, cz = sim.lineupZ();
        want.set(cx + Math.sin(a) * 10, 5.5 + Math.sin(a * 0.7), cz + 26 + Math.cos(a) * 6);
        look.set(sim.wave.spot.xPeak - pd * 10, 1.5, cz - 4);
        k = 1;
        break;
      }
      case 'follow': {
        want.copy(b).addScaledVector(hd, -5.2).add(tv.set(0, 2.1, 0));
        want.z -= 0.8; // a touch seaward so the face is visible
        look.copy(b).addScaledVector(hd, 3).add(tv.set(0, 0.9 + s.pitch * 4, 0));
        k = 5;
        break;
      }
      case 'side': {
        // filmer in the channel/shoulder in front of the wave, looking back at the rider
        want.set(b.x + pd * 8, 0, b.z + 7.5);
        want.applyAxisAngle(new Vector3(0, 1, 0), 0).sub(b).applyAxisAngle(new Vector3(0, 1, 0), s.yaw).add(b);
        want.y = sim.wave.heightAt(want.x, want.z) + 0.9;
        look.copy(b).add(tv.set(0, 1.0 + s.pitch * 3, 0));
        k = 3;
        break;
      }
      case 'pov': {
        want.copy(runtime.head).add(tv.set(0, 0.06, 0));
        const lookDir = s.heading.clone();
        if (sim.rider.standing) lookDir.lerp(fwd, 0.4).normalize();
        lookDir.applyAxisAngle(new Vector3(0, 1, 0), s.yaw);
        look.copy(want).addScaledVector(lookDir, 6).add(tv.set(0, -1.1 + s.pitch * 5, 0));
        k = 30;
        break;
      }
      case 'drone': {
        want.copy(b).add(tv.set(-pd * 9, 16, -14)).sub(b).applyAxisAngle(new Vector3(0, 1, 0), s.yaw).add(b);
        look.copy(b);
        k = 2;
        break;
      }
    }
    if (!s.init) { s.pos.copy(want); s.look.copy(look); s.init = true; }
    const f = 1 - Math.exp(-k * dt);
    s.pos.lerp(want, f);
    s.look.lerp(look, 1 - Math.exp(-k * 1.5 * dt));
    // don't let the camera sink into the water (except POV when the rider is under)
    const wh = sim.wave.heightAt(s.pos.x, s.pos.z);
    if (mode !== 'pov' && s.pos.y < wh + 0.35) s.pos.y = wh + 0.35;
    camera.position.copy(s.pos);
    // shake from board accelerations (setting)
    const vy = sim.board.linearVelocity.y;
    const acc = Math.abs(vy - s.lastVy) / Math.max(dt, 1e-3); s.lastVy = vy;
    s.shake += (clamp(acc / 30 + (sim.rider.standing ? sim.board.speed / 40 : 0), 0, 1) - s.shake) * Math.min(1, dt * 6);
    const amp = store.settings.cameraShake * s.shake * (mode === 'pov' ? 0.03 : 0.06);
    camera.position.x += Math.sin(s.t * 31) * amp; camera.position.y += Math.sin(s.t * 27 + 1) * amp;
    camera.lookAt(s.look);
    camera.fov = mode === 'pov' ? 78 : mode === 'drone' ? 50 : 58;
    camera.updateProjectionMatrix();
    runtime.cameraUnderwater = camera.position.y < wh - 0.02;
  });
  return null;
}
