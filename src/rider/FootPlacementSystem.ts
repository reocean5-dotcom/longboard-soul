import { clamp, smoothstep } from '../waves/mathUtil';
import type { BoardShape } from '../surfboard/BoardGeometry';

export type FootId = 'L' | 'R';
export type Stance = 'regular' | 'goofy';

export interface Foot {
  id: FootId;
  x: number; // board-local, + toward nose (foot centre)
  z: number; // board-local lateral
  angle: number; // radians between foot direction and board axis (pi/2 = across the board)
  lift: number; // 0..1 swing height factor
  toesOver: number; // 0..1
  toesTarget: number;
  // swing
  swinging: boolean;
  fromX: number; toX: number; fromZ: number; toZ: number; fromA: number; toA: number;
  t: number; dur: number;
}

export const FOOT_LEN = 0.25;
export const STEP_LEN = 0.42;
const TAIL_MIN = -1.18;
const NOSE_STAND = 1.2; // furthest normal foot centre before toes-over
const NOSE_TOES = 1.355; // foot centre when toes are over the nose

/** Named spec stations along the deck (spec 9.2), board-local x. */
export const FOOT_STATIONS = { tail: -1.15, tailFront: -0.8, center: -0.25, centerFront: 0.3, preNose: 0.9, nose: 1.3 };

export class FootPlacementSystem {
  feet: Record<FootId, Foot>;
  stance: Stance;
  /** fraction of weight on the nose-most foot (0..1) */
  frontWeight = 0.5;
  stepCount = 0;
  blocked = false; // set by balance (step interruption)
  lastBlockedAt = -1;

  constructor(readonly shape: BoardShape, stance: Stance = 'regular') {
    this.stance = stance;
    this.feet = { L: this.mk('L'), R: this.mk('R') };
    this.resetStance();
  }
  private mk(id: FootId): Foot {
    return { id, x: 0, z: 0, angle: Math.PI / 2, lift: 0, toesOver: 0, toesTarget: 0, swinging: false, fromX: 0, toX: 0, fromZ: 0, toZ: 0, fromA: 0, toA: 0, t: 0, dur: 0.3 };
  }
  get frontId(): FootId { return this.stance === 'regular' ? 'L' : 'R'; }
  get backId(): FootId { return this.stance === 'regular' ? 'R' : 'L'; }

  resetStance() {
    const f = this.feet[this.frontId], b = this.feet[this.backId];
    for (const ft of [f, b]) { ft.swinging = false; ft.lift = 0; ft.toesOver = 0; ft.toesTarget = 0; ft.z = 0; }
    f.x = 0.0; f.angle = 1.05;
    b.x = -0.6; b.angle = 1.45;
    this.frontWeight = 0.5;
  }

  lead(): Foot { const a = this.feet.L, b = this.feet.R; return a.x >= b.x ? a : b; }
  trail(): Foot { const a = this.feet.L, b = this.feet.R; return a.x >= b.x ? b : a; }
  swinging(): boolean { return this.feet.L.swinging || this.feet.R.swinging; }
  /** true when the original back foot is ahead of the original front foot */
  crossed(): boolean { return this.feet[this.backId].x > this.feet[this.frontId].x + 0.02; }

  toeX(f: Foot): number { return f.x + (FOOT_LEN / 2) * Math.cos(f.angle); }

  private startSwing(f: Foot, x: number, z: number, a: number, dur: number) {
    f.swinging = true; f.fromX = f.x; f.toX = x; f.fromZ = f.z; f.toZ = z; f.fromA = f.angle; f.toA = a; f.t = 0; f.dur = dur;
    this.stepCount++;
  }

  /** One crossstep toward the nose (+1) or tail (-1). Returns false if not possible now. */
  step(dir: 1 | -1, speedFactor = 1): boolean {
    // instability blocks walking forward; stepping back (the recovery move) is still possible
    if (this.swinging() || (this.blocked && dir > 0)) return false;
    const lead = this.lead(), trail = this.trail();
    const dur = 0.3 / speedFactor;
    if (dir > 0) {
      if (lead.toesOver > 0.5 && trail.toesOver > 0.5) return false;
      if (lead.x >= 1.08) {
        if (trail.x >= 1.0) return false; // already together at the nose
        // bring the trailing foot up beside the lead foot (hang ten set-up)
        const side = trail.id === 'L' ? -1 : 1;
        this.startSwing(trail, Math.min(lead.x - 0.02, NOSE_STAND), 0.085 * side, 0.5, dur);
        if (Math.abs(lead.z) < 0.05) lead.z = -0.085 * side;
        return true;
      }
      const tx = Math.min(lead.x + STEP_LEN, NOSE_STAND);
      // feet angle opens toward the nose as the rider walks forward
      const a = tx > 0.9 ? 0.75 : 1.2;
      this.startSwing(trail, tx, 0, a, dur);
      return true;
    }
    // backward
    // toes come off the nose as the foot starts moving back (one motion, not two)
    if (lead.toesOver > 0.05 || trail.toesOver > 0.05) this.setToes(false);
    if (lead.x - trail.x < 0.15) {
      this.startSwing(lead, Math.max(trail.x - STEP_LEN * 0.8, TAIL_MIN), 0, 1.3, dur);
      return true;
    }
    const tx = Math.max(trail.x - STEP_LEN, TAIL_MIN);
    if (tx >= trail.x - 0.05) return false;
    this.startSwing(lead, tx, 0, tx < -0.5 ? 1.45 : 1.2, dur);
    return true;
  }

  /** F: toes over the nose (true) or back on the deck (false). Only feet near the nose respond. */
  setToes(on: boolean) {
    for (const f of [this.feet.L, this.feet.R]) {
      if (on && f.x >= 1.05 && !f.swinging) f.toesTarget = 1;
      if (!on) f.toesTarget = 0;
    }
  }
  toggleToes() {
    const near = [this.feet.L, this.feet.R].filter((f) => f.x >= 1.05);
    const allOver = near.length > 0 && near.every((f) => f.toesTarget > 0.5);
    this.setToes(!allOver);
  }

  update(dt: number, tailWeight: boolean, archOrKnee: number) {
    for (const f of [this.feet.L, this.feet.R]) {
      if (f.swinging) {
        f.t += dt;
        const u = clamp(f.t / f.dur, 0, 1);
        const e = u * u * (3 - 2 * u);
        f.x = f.fromX + (f.toX - f.fromX) * e;
        f.z = f.fromZ + (f.toZ - f.fromZ) * e;
        f.angle = f.fromA + (f.toA - f.fromA) * e;
        f.lift = Math.sin(Math.PI * u);
        if (u >= 1) { f.swinging = false; f.lift = 0; }
      }
      if (f.toesTarget > 0 && f.x < 1.0) f.toesTarget = 0;
      const rate = dt / 0.28;
      f.toesOver = clamp(f.toesOver + Math.sign(f.toesTarget - f.toesOver) * rate, 0, 1);
      if (!f.swinging && f.toesOver > 0) {
        // slide the foot so the toes curl over the nose; orient toward the nose
        const baseX = Math.min(f.x, NOSE_STAND);
        f.x = baseX + (NOSE_TOES - baseX) * smoothstep(0, 1, f.toesOver) * (f.x >= 1.0 ? 1 : 0);
        f.angle = 0.75 + (0.22 - 0.75) * f.toesOver;
      }
    }
    // weight distribution
    const target = tailWeight ? 0.12 : 0.5 + 0.1 * archOrKnee;
    this.frontWeight += (target - this.frontWeight) * Math.min(1, dt * 6);
  }

  /** Target COM x (deck projection) from foot positions and weight. */
  comTargetX(): number {
    const lead = this.lead(), trail = this.trail();
    if (lead.swinging) return trail.x;
    if (trail.swinging) return lead.x;
    return trail.x + (lead.x - trail.x) * this.frontWeight;
  }

  /** half-extent of the base of support along the board and across it */
  support(): { long: number; lat: number } {
    const lead = this.lead(), trail = this.trail();
    const single = lead.swinging || trail.swinging;
    const planted = lead.swinging ? trail : trail.swinging ? lead : null;
    const footLong = (f: Foot) => (FOOT_LEN / 2) * Math.abs(Math.cos(f.angle)) + 0.05;
    const footLat = (f: Foot) => (FOOT_LEN / 2) * Math.abs(Math.sin(f.angle)) + 0.045;
    if (single && planted) return { long: footLong(planted), lat: footLat(planted) };
    const long = (Math.abs(lead.x - trail.x) + footLong(lead) + footLong(trail)) / 2;
    const lat = Math.max(footLat(lead), footLat(trail)) + Math.abs(lead.z - trail.z) / 2;
    const crossPenalty = this.crossed() ? 0.8 : 1;
    return { long, lat: lat * crossPenalty };
  }

  noseTip(): number { return this.shape.noseTipX; }
  /** hang five: one foot's toes past the nose tip, the other foot well behind */
  isHangFive(): boolean {
    const lead = this.lead(), trail = this.trail();
    return !lead.swinging && this.toeX(lead) > this.noseTip() && lead.toesOver > 0.85 && trail.x < this.noseTip() - 0.3;
  }
  isHangTen(): boolean {
    const a = this.feet.L, b = this.feet.R;
    return !a.swinging && !b.swinging && this.toeX(a) > this.noseTip() && this.toeX(b) > this.noseTip() && a.toesOver > 0.85 && b.toesOver > 0.85;
  }
  /** label of the station nearest a foot (spec 9.2) */
  stationOf(x: number): keyof typeof FOOT_STATIONS {
    let best: keyof typeof FOOT_STATIONS = 'center', bd = 1e9;
    for (const k of Object.keys(FOOT_STATIONS) as (keyof typeof FOOT_STATIONS)[]) {
      const d = Math.abs(FOOT_STATIONS[k] - x);
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  }
}
