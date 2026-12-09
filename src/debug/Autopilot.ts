import { Vector3 } from 'three';
import type { SurfSimulation } from '../physics/SurfSimulation';
import { emptyInput, type InputState } from '../controls/InputState';
import { clamp } from '../waves/mathUtil';
import { WAVE_STRIDE } from '../waves/breakerEval';

export interface AutopilotOptions {
  noseride: 'none' | 'hang5' | 'hang10';
  pocketTarget: number; // metres ahead of the break point
  faceTarget: number; // fraction of the face width below the crest
  aggressive?: boolean; // walk forward regardless of conditions (for failure tests)
  log?: boolean;
  takeoffPsi?: number;
  paddleStart?: number; // start paddling when the crest is this close (m)
  bottomU?: number; bottomPsi?: number; dropPsi?: number; dropMax?: number;
  noseWarn?: number; driftWarn?: number;
  catchU?: number; catchUMax?: number; catchHold?: number; lineupAlong?: number;
}

/**
 * A scripted test rider that only uses the same InputState a human has (no direct physics access
 * beyond reading state). Used by automated tests and the "demo" mode.
 */
export class Autopilot {
  opts: AutopilotOptions;
  private lastPsi = 0;
  private trimT = 0;
  private stepT = 0;
  private toesSent = 0;
  private catchT = 0;
  private rideT = 0;
  phase = 'wait';

  constructor(opts: Partial<AutopilotOptions> = {}) {
    this.opts = { noseride: 'hang10', pocketTarget: 2.5, faceTarget: 0.9, takeoffPsi: 0.9, bottomU: 0.6, dropPsi: 0.75, ...opts };
  }

  /** heading angle from the peel direction toward the shore (rad) */
  psi(sim: SurfSimulation) {
    const f = sim.board.forward(new Vector3());
    return Math.atan2(f.z, f.x * sim.wave.peelDir);
  }

  input(sim: SurfSimulation): InputState {
    const inp = emptyInput();
    const r = sim.rider, b = sim.board, cw = b.centerWave, pd = sim.wave.peelDir;
    const dt = sim.dt;
    const psi = this.psi(sim);
    const psiRate = (psi - this.lastPsi) / dt;
    this.lastPsi = psi;
    if (r.state === 'sitting') { inp.paddle = true; return inp; }
    if (r.state === 'prone') {
      const lx = sim.wave.spot.xPeak - pd * (this.opts.lineupAlong ?? 3), lz = sim.lineupZ();
      const dx = lx - b.position.x, dz = lz - b.position.z;
      const dist = Math.hypot(dx, dz);
      // pick the next wave: crest approaching AND actually standing up at this x (not a fading swell)
      let target = -1, best = 1e9;
      for (let i = 0; i < sim.wave.activeCount; i++) {
        const zc = sim.wave.packed[i * WAVE_STRIDE];
        const u = b.position.z - zc;
        if (u > -1 && u < 16 && u < best && sim.wave.heightAt(b.position.x, zc) > 0.35 * sim.wave.face) { best = u; target = i; }
      }
      const wantPsi = this.opts.takeoffPsi ?? 0.8;
      if (r.catchable()) this.catchT += dt; else this.catchT = 0;
      if (target >= 0 && best < (this.opts.paddleStart ?? 12) && (dist < 9 || this.phase === 'paddle')) {
        // point toward shore, angled toward the peel direction, and paddle hard
        const err = wantPsi - psi;
        inp.turn = clamp(pd * 2.0 * err - pd * 0.5 * psiRate, -1, 1);
        this.phase = 'paddle';
        const c = sim.wave.active[target].celerity(sim.time);
        const u = cw.crestDistance, Lf = cw.faceWidth;
        const onFace = cw.dominantWave === target && u > 0;
        // outrunning the face: ease off so the steep part catches up
        inp.paddle = !(onFace && u > (this.opts.catchUMax ?? 1.1) * Lf && b.linearVelocity.z > 0.95 * c);
        inp.paddlePressed = this.catchT > (this.opts.catchHold ?? 0.15) && u > (this.opts.catchU ?? 0.4) * Lf && u < (this.opts.catchUMax ?? 1.1) * Lf;
      } else {
        // between waves: paddle back to the lineup spot, then turn and wait facing the beach
        const far = dist > 3;
        const wantH = far ? Math.atan2(dz, dx * pd) : wantPsi;
        let err = wantH - psi;
        err = Math.atan2(Math.sin(err), Math.cos(err));
        inp.turn = clamp(pd * 2.0 * err - pd * 0.5 * psiRate, -1, 1);
        inp.paddle = far && Math.abs(err) < 1.2;
        this.phase = far ? 'return' : 'wait';
      }
      return inp;
    }
    if (r.state !== 'riding' && r.state !== 'popup') return inp;
    if (this.phase !== 'ride' && this.phase !== 'drop') { this.phase = 'drop'; this.rideT = 0; }
    this.rideT += dt;
    // --- takeoff transition: drop down the face, then bottom-turn onto the trim line
    if (this.phase === 'drop') {
      const u0 = cw.crestDistance / Math.max(0.5, cw.faceWidth);
      const bottom = u0 > (this.opts.bottomU ?? 0.85) || b.noseClearance < 0.0;
      const wantPsi = bottom ? (this.opts.bottomPsi ?? 0.45) : (this.opts.dropPsi ?? 1.0);
      const e = wantPsi - psi;
      inp.turn = clamp(pd * (3.0 * e - 0.5 * psiRate), -1, 1);
      inp.tail = bottom && b.noseClearance < 0.05;
      if ((bottom && Math.abs(e) < 0.2) || this.rideT > (this.opts.dropMax ?? 2.5)) this.phase = 'ride';
      return inp;
    }
    // --- trim line control (cascade): face position -> required shoreward speed -> heading
    const u = cw.crestDistance, s = cw.pocketDistance, Lf = Math.max(0.5, cw.faceWidth);
    const dom = cw.dominantWave >= 0 ? sim.wave.active[cw.dominantWave] : null;
    const c = dom ? dom.celerity(sim.time) : 3.5;
    // stay higher on the face when ahead of the pocket (slower), lower when behind (faster)
    const noseGain = r.feet.lead().x > 0.9 ? 0.07 : 0.025;
    const uT = clamp((this.opts.faceTarget - noseGain * (s - this.opts.pocketTarget)) * Lf, 0.2 * Lf, 1.2 * Lf);
    const duDes = clamp(-1.6 * (u - uT), -1.8, 1.8);
    const vh = Math.max(2.5, Math.hypot(b.linearVelocity.x, b.linearVelocity.z));
    const psiT = Math.asin(clamp((c + duDes) / vh, -0.95, 0.95));
    const err = psiT - psi;
    inp.turn = clamp(pd * (2.6 * err - 0.5 * psiRate), -1, 1);
    // speed control: stall when far ahead of the pocket
    inp.tail = s > this.opts.pocketTarget + 6 && r.feet.lead().x < 0.6;
    // --- noseriding
    const feet = r.feet;
    const stable = r.balance.margin < 0.35 && Math.abs(err) < 0.35;
    if (stable && s > 0.5 && s < this.opts.pocketTarget + 3 && b.speed > 4) this.trimT += dt; else this.trimT = Math.max(0, this.trimT - dt * 2);
    this.stepT -= dt;
    const nr = this.opts.noseride;
    const atNose = feet.lead().x > 1.0;
    // a noserider feels the tail loosen and the nose start to dip before it buries: back off early
    const noseWarn = atNose && (b.noseClearance < (this.opts.noseWarn ?? 0.028) || s > this.opts.pocketTarget + (this.opts.driftWarn ?? 99));
    const danger = !this.opts.aggressive && (r.balance.margin > 0.55 || b.noseClearance < -0.015 || noseWarn || s > this.opts.pocketTarget + 12);
    if (nr !== 'none' && this.stepT <= 0) {
      if (danger && feet.lead().x > 0.2) {
        inp.stepBack = true; this.stepT = 0.45;
      } else if (this.trimT > 1.2 || this.opts.aggressive) {
        const lead = feet.lead(), trail = feet.trail();
        if (lead.x < 1.05) { inp.stepFwd = true; this.stepT = 0.5; }
        else if (nr === 'hang5' && lead.toesTarget < 0.5) { inp.toesPressed = true; this.stepT = 0.5; }
        else if (nr === 'hang10' && trail.x < 1.0) { inp.stepFwd = true; this.stepT = 0.5; }
        else if (nr === 'hang10' && (lead.toesTarget < 0.5 || trail.toesTarget < 0.5)) { inp.toesPressed = true; this.stepT = 0.5; }
      }
    }
    return inp;
  }
}
