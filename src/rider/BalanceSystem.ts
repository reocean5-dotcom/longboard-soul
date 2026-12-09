import { clamp } from '../waves/mathUtil';
import { TUNING } from '../config/physicsTuning';

/**
 * Rider balance as two inverted pendulums (along the board and across it) standing on the deck.
 * The "apparent vertical" comes from the specific force the board feels (gravity + accelerations).
 * The rider's reflex controller has limited authority set by the base of support (feet), so
 * fast disturbances (pearling deceleration, rail catch, whitewater) or a narrow stance
 * (crossed feet, hang ten) can exceed it → stumble → wipeout.
 */
export class BalanceSystem {
  eLong = 0; eLat = 0; // body angle error vs apparent vertical (rad), + = toward nose / right rail
  vLong = 0; vLat = 0;
  eqLong = 0; eqLat = 0; // filtered apparent vertical angles
  private eqLongPrev = 0; private eqLatPrev = 0; private eqLongVel = 0; private eqLatVel = 0;
  marginLong = 0; marginLat = 0; margin = 0; // 0 = perfectly balanced, 1 = edge of support
  stability = 1;
  overTime = 0;
  stumbling = false;
  fallen = false;
  fallAxis: 'long' | 'lat' | null = null;
  fallDir = 0;
  /** extra lean the player asks for (Q/E, soul arch...) */
  leanLat = 0; leanLong = 0;
  initialised = false;
  private sfx = 0; private sfy = 9.81; private sfz = 0;

  reset() {
    this.eLong = this.eLat = this.vLong = this.vLat = 0;
    this.overTime = 0; this.stumbling = false; this.fallen = false; this.fallAxis = null; this.initialised = false; this.sfx = 0; this.sfy = 9.81; this.sfz = 0;
  }

  /** impulse to the body angular velocity (rad/s), e.g. whitewater hit or rail catch */
  kick(long: number, lat: number) { this.vLong += long; this.vLat += lat; }

  update(dt: number, sf: { x: number; y: number; z: number }, h: number, support: { long: number; lat: number }, skill = 1) {
    // legs act as suspension: low-pass the specific force before the body feels it
    this.sfx += (sf.x - this.sfx) * Math.min(1, dt * 9); this.sfy += (sf.y - this.sfy) * Math.min(1, dt * 9); this.sfz += (sf.z - this.sfz) * Math.min(1, dt * 9);
    const g = Math.max(6.5, Math.hypot(this.sfx, this.sfy, this.sfz));
    // legs filter the board motion (knees absorb), body follows the filtered apparent vertical
    const eqL = Math.atan2(this.sfx, Math.max(4, this.sfy));
    const eqT = Math.atan2(this.sfz, Math.max(4, this.sfy));
    if (!this.initialised) { this.eqLong = eqL; this.eqLat = eqT; this.eqLongPrev = eqL; this.eqLatPrev = eqT; this.initialised = true; }
    const a = Math.min(1, dt * 10);
    this.eqLong += (eqL - this.eqLong) * a;
    this.eqLat += (eqT - this.eqLat) * a;
    const vL = (this.eqLong - this.eqLongPrev) / dt, vT = (this.eqLat - this.eqLatPrev) / dt;
    const accL = (vL - this.eqLongVel) / dt, accT = (vT - this.eqLatVel) / dt;
    this.eqLongVel = vL; this.eqLatVel = vT; this.eqLongPrev = this.eqLong; this.eqLatPrev = this.eqLat;

    const crit = (s: number) => Math.atan(s / h);
    const cL = crit(support.long), cT = crit(support.lat);
    const T = TUNING;
    const step = (e: number, v: number, c: number, distAcc: number, lean: number) => {
      const target = clamp(lean, -0.8 * c, 0.8 * c);
      const err = e - target;
      // reflex authority: ankle + hip + arm strategy, scaled by base of support and skill
      const umax = (g / h) * Math.sin(c) * 5.5 * skill;
      const u = clamp(T.riderReflexKp * err + T.riderReflexKd * v, -umax, umax);
      const acc = (g / h) * Math.sin(e) - u - clamp(distAcc, -40, 40) * 0.35;
      v += acc * dt;
      v *= 1 - Math.min(0.9, dt * 0.8);
      e += v * dt;
      return [clamp(e, -1.2, 1.2), clamp(v, -8, 8)];
    };
    [this.eLong, this.vLong] = step(this.eLong, this.vLong, cL, accL, this.leanLong);
    [this.eLat, this.vLat] = step(this.eLat, this.vLat, cT, accT, this.leanLat);
    this.marginLong = Math.abs(this.eLong - clamp(this.leanLong, -0.8 * cL, 0.8 * cL)) / cL;
    this.marginLat = Math.abs(this.eLat - clamp(this.leanLat, -0.8 * cT, 0.8 * cT)) / cT;
    this.margin = Math.max(this.marginLong, this.marginLat);
    this.stability = clamp(1 - this.margin, 0, 1);
    this.stumbling = this.margin > 0.6;
    if (this.margin > 1) this.overTime += dt; else this.overTime = Math.max(0, this.overTime - dt * 2);
    if (!this.fallen && (this.overTime > 0.3 || this.margin > 1.8)) {
      this.fallen = true;
      this.fallAxis = this.marginLong > this.marginLat ? 'long' : 'lat';
      this.fallDir = Math.sign(this.fallAxis === 'long' ? this.eLong : this.eLat);
    }
  }
}
