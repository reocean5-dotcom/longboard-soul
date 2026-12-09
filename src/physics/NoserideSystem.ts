import { NOSERIDE_WEIGHTS } from '../config/physicsTuning';
import { clamp, smoothstep } from '../waves/mathUtil';
import type { SurfboardPhysics } from '../surfboard/SurfboardPhysics';
import type { FootPlacementSystem } from '../rider/FootPlacementSystem';
import type { BalanceSystem } from '../rider/BalanceSystem';

export type NoseState = 'none' | 'hang5' | 'hang10';
export type NosePhase = 'idle' | 'entry' | 'hold' | 'exit';

export interface NoseEval {
  pocket: number; tail: number; noseClearance: number; rail: number; relativeSpeed: number; com: number;
  pocketDistance: number; relSpeed: number; tailWater: number; tailBreaking: number; tailForce: number;
  noseClear: number; pitch: number; roll: number; slope: number;
}

/**
 * Evaluates noseriding every physics step (spec 10.1) and decides hang five / hang ten from the
 * real foot positions + physical state. The stability value is diagnostic only: it never moves
 * the board – the board is moved solely by SurfboardPhysics.
 */
export class NoserideSystem {
  stability = 0;
  eval: NoseEval = { pocket: 0, tail: 0, noseClearance: 0, rail: 0, relativeSpeed: 0, com: 0, pocketDistance: 0, relSpeed: 0, tailWater: 0, tailBreaking: 0, tailForce: 0, noseClear: 0, pitch: 0, roll: 0, slope: 0 };
  state: NoseState = 'none';
  phase: NosePhase = 'idle';
  phaseT = 0;
  hang5Time = 0; hang10Time = 0; // accumulated, valid time only (this ride)
  currentHold = 0; bestHang10 = 0; bestHang5 = 0;

  resetRide() { this.hang5Time = 0; this.hang10Time = 0; this.currentHold = 0; this.bestHang10 = 0; this.bestHang5 = 0; this.state = 'none'; this.phase = 'idle'; }

  update(dt: number, board: SurfboardPhysics, feet: FootPlacementSystem, bal: BalanceSystem, peelSpeed: number, peelDir: number, riding: boolean) {
    const w = NOSERIDE_WEIGHTS;
    const cw = board.centerWave;
    const e = this.eval;
    e.pocketDistance = cw.pocketDistance;
    e.pocket = smoothstep(-4, 0.5, cw.pocketDistance) * (1 - smoothstep(9, 26, cw.pocketDistance)) * smoothstep(-1.2, 0.2, cw.crestDistance);
    const tw = board.tailWave;
    e.tailWater = board.tailSubmersion;
    e.tailBreaking = tw.breakingIntensity + 0.6 * tw.lipIntensity;
    e.tailForce = board.tailStabForce;
    const riderW = 58 * 9.81;
    e.tail = clamp(0.55 * clamp(board.tailStabForce / (0.35 * riderW), 0, 1) + 0.45 * board.tailSubmersion, 0, 1);
    e.noseClear = board.noseClearance;
    e.noseClearance = smoothstep(-0.03, 0.03, board.noseClearance) * (1 - smoothstep(0.28, 0.5, board.noseClearance));
    e.roll = board.roll; e.pitch = board.pitch;
    e.rail = 1 - smoothstep(0.08, 0.4, Math.abs(board.roll));
    const vAlong = board.linearVelocity.x * peelDir;
    e.relSpeed = vAlong - peelSpeed;
    e.relativeSpeed = 1 - smoothstep(1.0, 4.5, Math.abs(e.relSpeed));
    e.com = bal.stability;
    e.slope = cw.waveSlope;
    this.stability = clamp(w.pocket * e.pocket + w.tail * e.tail + w.noseClearance * e.noseClearance + w.rail * e.rail + w.relativeSpeed * e.relativeSpeed + w.com * e.com, 0, 1);

    // --- state detection from feet + physics
    const planing = board.speed > 2.2 && board.noseClearance > -0.04;
    let s: NoseState = 'none';
    if (riding && planing && !bal.fallen) {
      if (feet.isHangTen()) s = 'hang10';
      else if (feet.isHangFive()) s = 'hang5';
    }
    if (s !== this.state) {
      this.phase = s === 'none' ? 'exit' : 'entry';
      this.phaseT = 0;
      if (s === 'none' || this.state !== 'none') this.currentHold = 0;
      this.state = s;
    } else {
      this.phaseT += dt;
      if (this.phase === 'entry' && this.phaseT > 0.4) this.phase = 'hold';
      if (this.phase === 'exit' && this.phaseT > 0.4) this.phase = 'idle';
    }
    if (s === 'hang10') { this.hang10Time += dt; this.currentHold += dt; this.bestHang10 = Math.max(this.bestHang10, this.currentHold); }
    if (s === 'hang5') { this.hang5Time += dt; this.currentHold += dt; this.bestHang5 = Math.max(this.bestHang5, this.currentHold); }
  }
}
