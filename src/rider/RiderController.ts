import { Vector3 } from 'three';
import { FootPlacementSystem, type Stance } from './FootPlacementSystem';
import { BalanceSystem } from './BalanceSystem';
import type { SurfboardPhysics, RiderLoad } from '../surfboard/SurfboardPhysics';
import type { InputState } from '../controls/InputState';
import { TUNING } from '../config/physicsTuning';
import { clamp, smoothstep } from '../waves/mathUtil';

export type RiderState = 'sitting' | 'prone' | 'popup' | 'riding' | 'wipeout' | 'recovering' | 'kickout';
export type FailureType = 'pearling' | 'outrunning' | 'bogging' | 'railCatch' | 'tailRelease' | 'whitewaterImpact' | 'lateTakeoff' | 'balance';

export const FAILURE_LABEL: Record<FailureType, string> = {
  pearling: 'Pearling — 노즈 침수', outrunning: 'Outrunning — 파도보다 앞서 나감', bogging: 'Bogging — 속도를 잃고 파도를 놓침',
  railCatch: 'Rail Catch — 레일이 걸림', tailRelease: 'Tail Release — 테일 안정성 상실', whitewaterImpact: 'Whitewater Impact — 백워터 충격',
  lateTakeoff: 'Late Takeoff — 늦은 테이크오프', balance: 'Balance — 균형 상실',
};

/**
 * Rider state machine + the forces the rider applies to the board. Animation reads this state;
 * it never moves the board directly.
 */
/** fraction of the wave celerity the board must move shoreward with before a takeoff can succeed */
export const CATCH = {
  speedRatio: 0.72,
  /** HUD cue: start paddling when the crest is this close (m) */
  paddleAt: 10,
  /** HUD cue: ease off when moving faster than this fraction of the wave before it arrives */
  easeRatio: 0.9,
};

export class RiderController {
  state: RiderState = 'prone';
  stateT = 0;
  feet: FootPlacementSystem;
  balance = new BalanceSystem();
  comX = -0.2; comZ = 0; comVX = 0;
  comHeight = 0.3;
  strokePhase = 0;
  stepCooldown = 0;
  catchT = 0;
  lastFailure: FailureType | null = null;
  lastEnd: string | null = null;
  bodyPos = new Vector3(); bodyVel = new Vector3(); // during wipeout
  // flags for failure classification
  pearlT = 0; railCatchT = 0; wwT = 0; tailRelT = 0; buriedT = 0;
  popupFrom = -0.2;
  proneX = -0.22;
  idleT = 0;
  stance: Stance;
  dropKnee = 0; arch = 0; // 0..1 blend
  inputTurn = 0;

  constructor(private board: SurfboardPhysics, stance: Stance = 'regular') {
    this.stance = stance;
    this.feet = new FootPlacementSystem(board.shape, stance);
  }

  setState(s: RiderState) { this.state = s; this.stateT = 0; }

  get standing() { return this.state === 'riding' || this.state === 'popup' || this.state === 'kickout'; }

  /** Can the wave carry the board right now (prone)? */
  catchable(): boolean {
    const b = this.board, cw = b.centerWave;
    if (cw.dominantWave < 0) return false;
    const onFace = cw.crestDistance > 0.3 * cw.faceWidth && cw.crestDistance < 3.2 * cw.faceWidth + 1 && cw.slopeZ < -0.05;
    const vz = b.linearVelocity.z;
    // the face only carries the board if it already moves shoreward at a good fraction of the wave speed
    return onFace && b.speed > 1.6 && vz > CATCH.speedRatio * this.waveCelerity && cw.waveHeight > 0.03;
  }

  /** Takeoff guide for the HUD: where the rider stands relative to the catch conditions. */
  catchInfo() {
    const b = this.board, cw = b.centerWave;
    const has = cw.dominantWave >= 0 && cw.waveHeight > 0.03;
    const onFace = has && cw.crestDistance > 0.3 * cw.faceWidth && cw.crestDistance < 3.2 * cw.faceWidth + 1 && cw.slopeZ < -0.05;
    // the next crest is coming (its height at the board is still ~0 before it arrives)
    const approaching = cw.dominantWave >= 0 && !onFace && cw.crestDistance > 0 && cw.crestDistance < 25;
    const speedRatio = Math.max(0, b.linearVelocity.z) / Math.max(0.5, this.waveCelerity);
    const tooLate = onFace && (cw.breakingIntensity > 0.85 || cw.waveSlope > 1.1);
    const ready = this.catchT > 0.25 && !tooLate;
    const u = cw.crestDistance;
    // what the player should do now: wait for the crest, paddle, ease off when outrunning it, pop up
    const cue: 'none' | 'wait' | 'paddle' | 'ease' | 'go' | 'late' =
      ready ? 'go' : tooLate ? 'late' : onFace ? 'paddle'
        : !approaching ? 'none'
        : u > CATCH.paddleAt ? 'wait'
        : speedRatio > CATCH.easeRatio && u > 3 ? 'ease' : 'paddle';
    return { has, onFace, approaching, speedRatio, need: CATCH.speedRatio, ready, tooLate, catching: this.catchT > 0, crest: u, cue };
  }

  waveCelerity = 4;
  update(dt: number, inp: InputState, load: RiderLoad, ctx: { peelDir: number; celerity: number }) {
    this.waveCelerity = ctx.celerity;
    this.stateT += dt;
    const b = this.board;
    load.mass = TUNING.riderMass;
    load.railTorque = 0; load.yawTorque = 0; load.thrust = 0;
    this.inputTurn = inp.turn;
    switch (this.state) {
      case 'sitting': {
        load.posture = 'sitting';
        load.mass = TUNING.riderMass * 0.55; // legs and hips are in the water
        this.comX += (-0.25 - this.comX) * Math.min(1, dt * 4);
        this.comHeight = 0.55;
        load.yawTorque = inp.turn * 26;
        if (inp.paddle || inp.stepFwd) this.setState('prone');
        break;
      }
      case 'prone': {
        load.posture = 'prone';
        this.comHeight = 0.18;
        this.proneX = clamp(this.proneX + ((inp.stepFwd ? 1 : 0) - (inp.stepBack ? 1 : 0)) * dt * 0.4, -0.45, 0.15);
        this.comX += (this.proneX - this.comX) * Math.min(1, dt * 3);
        if (inp.paddle) {
          this.idleT = 0;
          this.strokePhase += dt / 0.72;
          const s = Math.max(0, Math.sin(this.strokePhase * Math.PI * 2));
          load.thrust = TUNING.paddleForce * (0.35 + 1.3 * s);
        } else this.idleT += dt;
        load.yawTorque = inp.turn * 40;
        load.railTorque = clamp(250 * (this.surfaceRoll() + 0.1 * inp.lean - b.roll) - 30 * this.rollRate(dt), -60, 60);
        if (this.catchable()) this.catchT += dt; else this.catchT = 0;
        if (inp.paddlePressed && this.catchT > 0.25) {
          const cw = b.centerWave;
          if (cw.breakingIntensity > 0.85 || cw.waveSlope > 1.1) { this.fail('lateTakeoff'); break; }
          this.popupFrom = this.comX;
          this.setState('popup');
          this.feet.resetStance();
          this.balance.reset();
        }
        if (this.idleT > 6) this.setState('sitting');
        break;
      }
      case 'popup': {
        load.posture = 'standing';
        const u = clamp(this.stateT / 0.55, 0, 1);
        this.comHeight = 0.18 + (TUNING.comHeight - 0.18) * smoothstep(0, 1, u);
        this.comX = this.popupFrom + (this.feet.comTargetX() - this.popupFrom) * smoothstep(0, 1, u);
        load.yawTorque = inp.turn * TUNING.pivotTorque * 0.6;
        load.railTorque = clamp(500 * (this.surfaceRoll() + 0.5 * inp.turn - b.roll) - 60 * this.rollRate(dt), -TUNING.railTorque * 0.7, TUNING.railTorque * 0.7);
        if (b.centerWave.breakingIntensity > 0.9 && this.stateT > 0.2) { this.fail('whitewaterImpact'); break; }
        if (u >= 1) this.setState('riding');
        break;
      }
      case 'riding': {
        load.posture = 'standing';
        this.ride(dt, inp, load, ctx);
        break;
      }
      case 'kickout': {
        load.posture = this.stateT < 1.2 ? 'standing' : 'sitting';
        if (this.stateT >= 1.2) load.mass = TUNING.riderMass * 0.55;
        this.comX += (-0.5 - this.comX) * Math.min(1, dt * 2);
        if (this.stateT > 2.2) this.setState('prone');
        break;
      }
      case 'wipeout': {
        load.posture = 'none';
        load.mass = 0;
        // rider body: tumbles with the water, then floats up
        const ws = b.centerWave;
        this.bodyVel.x += (ws.waterVelocity[0] - this.bodyVel.x) * Math.min(1, dt * 2);
        this.bodyVel.z += (ws.waterVelocity[2] - this.bodyVel.z) * Math.min(1, dt * 2);
        const surf = b.centerWave.surfacePosition[1];
        const targetY = this.stateT < 1.6 ? surf - 0.9 : surf - 0.2;
        this.bodyVel.y += ((targetY - this.bodyPos.y) * 6 - this.bodyVel.y * 3) * dt;
        this.bodyPos.addScaledVector(this.bodyVel, dt);
        // leash pulls the rider toward the board
        const tb = new Vector3().subVectors(b.position, this.bodyPos); tb.y = 0;
        if (tb.length() > 2.5) this.bodyPos.addScaledVector(tb.normalize(), (tb.length() - 2.5) * Math.min(1, dt * 3));
        if (this.stateT > 2.8) this.setState('recovering');
        break;
      }
      case 'recovering': {
        load.posture = this.stateT > 0.6 ? 'prone' : 'none';
        if (load.posture === 'none') load.mass = 0;
        this.comX = -0.12; this.comHeight = 0.18;
        if (this.stateT > 1.1) { this.setState('prone'); this.idleT = 0; }
        break;
      }
    }
    load.comX = this.comX;
    load.comZ = this.comZ;
    load.comHeight = this.comHeight;
  }

  private ride(dt: number, inp: InputState, load: RiderLoad, ctx: { peelDir: number; celerity: number }) {
    const b = this.board;
    const feet = this.feet;
    // style postures
    this.dropKnee += ((inp.dropKnee ? 1 : 0) - this.dropKnee) * Math.min(1, dt * 5);
    this.arch += ((inp.arch ? 1 : 0) - this.arch) * Math.min(1, dt * 3);
    // step interruption when unstable (spec 10.3)
    feet.blocked = this.balance.margin > 0.55;
    this.stepCooldown -= dt;
    if (this.stepCooldown <= 0 && !feet.swinging()) {
      const sf = 1 - 0.4 * clamp(this.balance.margin, 0, 1);
      if (inp.stepFwd && feet.step(1, sf)) this.stepCooldown = 0.12;
      else if (inp.stepBack && feet.step(-1, sf)) this.stepCooldown = 0.12;
    }
    if (inp.toesPressed) feet.toggleToes();
    feet.update(dt, inp.tail, this.arch);
    // COM follows the feet with a critically damped spring (no teleport)
    const target = feet.comTargetX() - 0.07 * this.arch - 0.06 * this.dropKnee;
    const w = 11;
    const acc = w * w * (target - this.comX) - 2 * w * this.comVX;
    this.comVX += acc * dt;
    this.comX += this.comVX * dt;
    const h = TUNING.comHeight * (1 - 0.22 * this.dropKnee) * (1 - 0.06 * this.arch) * (feet.swinging() ? 0.97 : 1);
    this.comHeight = h;
    // balance
    this.balance.leanLat = 0.1 * inp.lean + 0.04 * inp.turn;
    this.balance.leanLong = -0.05 * this.arch + (inp.tail ? -0.04 : 0);
    const sup = feet.support();
    this.balance.update(dt, b.specificForce, h, sup);
    // lateral COM offset from lean + balance error
    this.comZ = clamp(h * Math.sin(this.balance.eLat) + 0.12 * inp.lean, -0.25, 0.25);
    // rail + pivot. Pivot authority depends on how far back the feet are (tail = pivot, nose = none)
    const backX = feet.trail().x;
    const pivot = smoothstep(0.3, -0.9, backX) * (1 + (TUNING.dropKneePivotBoost - 1) * this.dropKnee);
    const railAuth = 1 - 0.75 * smoothstep(0.6, 1.25, feet.lead().x) * smoothstep(0.4, 1.1, feet.trail().x);
    // feet press the board toward a roll angle (ankles/knees), limited torque
    const rollT = (0.62 * inp.turn + 0.12 * inp.lean) * (0.4 + 0.6 * railAuth);
    const rollRate = this.rollRate(dt);
    load.railTorque = clamp(650 * (this.surfaceRoll() + rollT - b.roll) - 70 * rollRate, -TUNING.railTorque, TUNING.railTorque);
    load.yawTorque = inp.turn * TUNING.pivotTorque * pivot;

    // --- failure flags
    if (b.noseSubmersion > 0.02 && b.speed > 1) this.pearlT = 0.7; else this.pearlT = Math.max(0, this.pearlT - dt);
    if (Math.abs(b.roll) > 0.5 && b.railEngagementMag > 0.45 && Math.abs(b.lateralAccel) > 7) {
      if (this.railCatchT <= 0) this.balance.kick(0, -Math.sign(b.roll) * 2.2);
      this.railCatchT = 0.7;
    } else this.railCatchT = Math.max(0, this.railCatchT - dt);
    const cw = b.centerWave;
    if (cw.whitewaterIntensity > 0.4) {
      const rel = Math.hypot(cw.waterVelocity[0] - b.linearVelocity.x, cw.waterVelocity[2] - b.linearVelocity.z);
      const push = cw.whitewaterIntensity * rel * rel * 0.045 * dt * 60;
      // whitewater shoves the body toward its flow direction (board frame)
      const flow = new Vector3(cw.waterVelocity[0] - b.linearVelocity.x, 0, cw.waterVelocity[2] - b.linearVelocity.z).applyQuaternion(b.rotation.clone().invert());
      this.balance.kick(clamp(flow.x, -1, 1) * push * 0.2, clamp(flow.z, -1, 1) * push * 0.2);
      this.wwT = 0.8;
    } else this.wwT = Math.max(0, this.wwT - dt);
    const noseriding = feet.lead().x > 1.0;
    if (noseriding && b.tailSubmersion < 0.12) this.tailRelT = 0.7; else this.tailRelT = Math.max(0, this.tailRelT - dt);

    // deck buried at the nose: the rider cannot stay on (physical pearling)
    if (b.noseClearance < -0.2) this.buriedT += dt; else this.buriedT = Math.max(0, this.buriedT - dt);
    if (this.buriedT > 0.45) { this.fail('pearling'); return; }
    if (this.balance.fallen) {
      let f: FailureType = 'balance';
      if (this.pearlT > 0) f = 'pearling';
      else if (this.railCatchT > 0) f = 'railCatch';
      else if (this.wwT > 0) f = 'whitewaterImpact';
      else if (this.tailRelT > 0) f = 'tailRelease';
      this.fail(f);
    }
  }

  private prevRoll = 0;
  /** roll angle that lays the board flat on the local water surface (+ = right rail down) */
  surfaceRoll(): number {
    const b = this.board, N = b.centerWave.surfaceNormal;
    const r = b.right(new Vector3()); r.y = 0; r.normalize();
    return Math.atan2(N[0] * r.x + N[2] * r.z, N[1]);
  }
  rollRate(dt: number) { const r = (this.board.roll - this.prevRoll) / dt; this.prevRoll = this.board.roll; return clamp(r, -20, 20); }

  fail(f: FailureType) {
    this.lastFailure = f;
    this.lastEnd = FAILURE_LABEL[f];
    const b = this.board;
    this.bodyPos.copy(b.riderCenterOfMass.lengthSq() > 0 ? b.riderCenterOfMass : b.position);
    this.bodyVel.copy(b.linearVelocity).multiplyScalar(0.6);
    this.setState('wipeout');
    this.buriedT = 0;
    this.feet.resetStance();
    this.balance.reset();
  }

  endRide(reason: string, kick = true) {
    this.lastEnd = reason;
    this.lastFailure = null;
    if (kick) this.setState('kickout'); else this.setState('prone');
  }
}
