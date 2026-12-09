import { Vector3, Quaternion } from 'three';
import { WaveSystem } from '../waves/WaveSystem';
import { SurfboardPhysics } from '../surfboard/SurfboardPhysics';
import { RiderController } from '../rider/RiderController';
import { NoserideSystem } from './NoserideSystem';
import { TrickDetector } from './TrickDetector';
import { LOG_9_6, type BoardSpec } from '../config/board';
import type { SessionConfig } from '../config/session';
import type { Stance } from '../rider/FootPlacementSystem';
import { emptyInput, type InputState } from '../controls/InputState';
import { clamp } from '../waves/mathUtil';

export interface RideRecord {
  start: number; duration: number; hang5: number; hang10: number; bestHang10: number; chain: number; end: string; maxSpeed: number; tricks: string[];
}

export interface SessionStats {
  totalRideTime: number; longestRide: number; hang5Time: number; hang10Time: number; takeoffs: number; trickChains: number; rides: RideRecord[];
}

/**
 * Fixed-step orchestrator (spec 20). Order per step:
 * wave → input → feet/COM → (board samples, buoyancy, drag, planing, fin, rail, sum, integrate)
 * → balance → noseride → tricks → ride bookkeeping. Rendering interpolates prev/current.
 */
export class SurfSimulation {
  readonly wave: WaveSystem;
  readonly board: SurfboardPhysics;
  readonly rider: RiderController;
  readonly noseride = new NoserideSystem();
  readonly tricks = new TrickDetector();
  time: number;
  hz: number;
  dt: number;
  accumulator = 0;
  steps = 0;
  alpha = 0; // render interpolation factor
  prevPos = new Vector3(); prevRot = new Quaternion();
  input: InputState = emptyInput();
  stats: SessionStats = { totalRideTime: 0, longestRide: 0, hang5Time: 0, hang10Time: 0, takeoffs: 0, trickChains: 0, rides: [] };
  ride: { start: number; maxSpeed: number } | null = null;
  lostT = 0; outrunT = 0; slowT = 0;
  events: { t: number; text: string }[] = [];
  onRideEnd?: (r: RideRecord) => void;
  maxSubSteps = 12;

  constructor(session: SessionConfig, opts: { hz?: number; stance?: Stance; board?: BoardSpec; startTime?: number } = {}) {
    this.wave = new WaveSystem(session);
    this.board = new SurfboardPhysics(opts.board ?? LOG_9_6);
    this.rider = new RiderController(this.board, opts.stance ?? 'regular');
    this.hz = opts.hz ?? 120;
    this.dt = 1 / this.hz;
    this.time = opts.startTime ?? 14;
    this.wave.update(this.time);
    // start in the lineup, a little outside and down the line from the peak, facing the horizon
    this.placeInLineup();
  }

  /** Put the rider back in the lineup, sitting on the board facing the horizon (also used by "return to lineup"). */
  placeInLineup() {
    if (this.ride) this.finishRide('Session reset');
    const p = new Vector3(this.wave.spot.xPeak - this.wave.peelDir * 4, 0, this.lineupZ());
    p.y = this.wave.heightAt(p.x, p.z) - 0.05;
    this.board.reset(p, -Math.PI / 2 + 0.25);
    this.rider.setState('sitting');
    this.rider.balance.reset();
    this.rider.feet.resetStance();
    this.prevPos.copy(this.board.position); this.prevRot.copy(this.board.rotation);
  }

  /** z where the average wave of this session starts breaking */
  /** metres outside the average break line where the rider waits (log surfers sit wide and early) */
  lineupOffset = 13;
  lineupZ(): number {
    const d = this.wave.spot.depth;
    const dB = this.wave.face / 0.78;
    return d.zShelf - (dB - d.dShelf) / d.slope - this.lineupOffset;
  }

  setHz(hz: number) { this.hz = hz; this.dt = 1 / hz; }

  /** advance by real frame time; runs N fixed steps (clamped) */
  advance(frameDt: number, input: InputState | ((sim: SurfSimulation) => InputState)) {
    this.accumulator += Math.min(frameDt, 0.25);
    let n = 0;
    let first = true;
    while (this.accumulator >= this.dt && n < this.maxSubSteps) {
      // a function input (test autopilot) is sampled every fixed step; device input once per frame
      const inp = typeof input === 'function' ? input(this) : first ? input : { ...input, paddlePressed: false, toesPressed: false };
      this.step(inp);
      first = false;
      this.accumulator -= this.dt;
      n++;
    }
    if (n >= this.maxSubSteps) this.accumulator = 0; // drop time instead of spiralling
    this.alpha = this.accumulator / this.dt;
    return n;
  }

  step(input: InputState) {
    const dt = this.dt;
    this.prevPos.copy(this.board.position); this.prevRot.copy(this.board.rotation);
    this.input = input;
    // 1. waves
    this.wave.update(this.time);
    const dom = this.board.centerWave.dominantWave;
    const w = dom >= 0 ? this.wave.active[dom] : null;
    const cel = w ? w.celerity(this.time) : 4;
    const peelSpeed = w ? w.peelSpeed(this.time) : 0;
    // 2-3. input, feet, COM → rider load
    const prevState = this.rider.state;
    this.rider.update(dt, input, this.board.load, { peelDir: this.wave.peelDir, celerity: cel });
    if (prevState === 'popup' && this.rider.state === 'riding') this.startRide();
    if (prevState === 'prone' && this.rider.state === 'popup') this.events.push({ t: this.time, text: 'Takeoff' });
    // 4-9. board physics
    this.board.step(dt, this.wave);
    // 10-11. balance (inside rider.update for riding) + noseride
    const riding = this.rider.state === 'riding';
    this.noseride.update(dt, this.board, this.rider.feet, this.rider.balance, peelSpeed, this.wave.peelDir, riding);
    this.board.stability = this.rider.balance.stability;
    // tricks
    const fwd = this.board.forward(new Vector3());
    const headingAlong = fwd.x * this.wave.peelDir;
    const cw = this.board.centerWave;
    const yawRate = this.board.angularVelocity.y;
    const decel = -(this.board.linearVelocity.dot(fwd) - (this._lastFwdSpeed ?? 0)) / dt;
    this._lastFwdSpeed = this.board.linearVelocity.dot(fwd);
    this.tricks.update(dt, this.time, {
      standing: riding, speed: this.board.speed, onFace: cw.crestDistance > -0.5 && cw.crestDistance < 4 * cw.faceWidth, yawRate, headingAlong,
      tailWeight: input.tail, decel, dropKnee: input.dropKnee, arch: input.arch, stability: this.rider.balance.stability,
      noseState: this.noseride.state, crossed: this.rider.feet.crossed(),
    }, this.rider.feet.stepCount);
    // ride bookkeeping + ride end conditions
    if (this.ride) {
      this.ride.maxSpeed = Math.max(this.ride.maxSpeed, this.board.speed);
      if (this.rider.state === 'wipeout') this.finishRide(this.rider.lastEnd ?? 'Wipeout');
      else if (riding) this.checkRideEnd(dt, cel);
    }
    this.time += dt;
    this.steps++;
  }
  private _lastFwdSpeed?: number;

  private startRide() {
    this.ride = { start: this.time, maxSpeed: 0 };
    this.stats.takeoffs++;
    this.noseride.resetRide();
    this.tricks.resetRide();
    this.lostT = this.outrunT = this.slowT = 0;
  }

  private checkRideEnd(dt: number, cel: number) {
    const b = this.board, cw = b.centerWave;
    const noseriding = this.rider.feet.lead().x > 1.0;
    // wave passed under the board (behind the crest)
    if (cw.crestDistance < -1.2 || cw.dominantWave < 0) this.lostT += dt; else this.lostT = 0;
    if (this.lostT > 0.5) {
      const turning = Math.abs(b.angularVelocity.y) > 0.6 || this.rider.feet.trail().x < -0.5;
      if (turning && !noseriding) { this.rider.endRide('Kickout'); this.tricks.update(0, this.time, { standing: true, speed: 0, onFace: false, yawRate: 0, headingAlong: 0, tailWeight: false, decel: 0, dropKnee: false, arch: false, stability: 1, noseState: 'none', crossed: false }, 0); }
      else this.rider.endRide('Bogging — 속도를 잃고 파도를 놓침');
      this.finishRide(this.rider.lastEnd!);
      return;
    }
    // outran the wave onto the flats
    if (cw.pocketDistance > 45 || (cw.waveHeight < 0.1 && cw.crestDistance > 3 * cw.faceWidth + 2)) this.outrunT += dt; else this.outrunT = 0;
    if (this.outrunT > 1.5) { this.rider.endRide('Outrunning — 파도보다 앞서 나감'); this.finishRide(this.rider.lastEnd!); return; }
    if (b.speed < 0.9) this.slowT += dt; else this.slowT = 0;
    if (this.slowT > 1.5) { this.rider.endRide('Ride over — 속도 소진'); this.finishRide(this.rider.lastEnd!); }
  }

  private finishRide(end: string) {
    if (!this.ride) return;
    const d = this.time - this.ride.start;
    const r: RideRecord = {
      start: this.ride.start, duration: d, hang5: this.noseride.hang5Time, hang10: this.noseride.hang10Time, bestHang10: this.noseride.bestHang10,
      chain: this.tricks.chain, end, maxSpeed: this.ride.maxSpeed, tricks: this.tricks.history.map((h) => h.name),
    };
    this.stats.totalRideTime += d;
    this.stats.longestRide = Math.max(this.stats.longestRide, d);
    this.stats.hang5Time += r.hang5;
    this.stats.hang10Time += r.hang10;
    this.stats.trickChains += r.chain;
    this.stats.rides.push(r);
    this.events.push({ t: this.time, text: end });
    this.ride = null;
    this.onRideEnd?.(r);
  }

  /** helpers for bots/tests */
  get riding() { return this.rider.state === 'riding'; }
  relPocket() { return clamp(this.board.centerWave.pocketDistance, -50, 50); }
}
