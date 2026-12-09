export type TrickName = 'takeoff' | 'trim' | 'stall' | 'cutback' | 'dropKneeTurn' | 'crossstep' | 'hang5' | 'hang10' | 'soulArch' | 'kickout';

export interface TrickInput {
  standing: boolean; speed: number; onFace: boolean; yawRate: number; headingAlong: number; // +1 = toward peel dir, -1 = back toward pocket
  tailWeight: boolean; decel: number; dropKnee: boolean; arch: boolean; stability: number; noseState: 'none' | 'hang5' | 'hang10'; crossed: boolean;
}

/** Recognises classic longboard manoeuvres from physical state; never triggers them. */
export class TrickDetector {
  current: TrickName | null = null;
  history: { name: TrickName; t: number }[] = [];
  chain = 0; // distinct trick transitions this ride
  private trimT = 0; private stallT = 0; private archT = 0;
  private reversed = false; private reverseYaw = 0; private dkYaw = 0; private stepsSeen = 0;

  resetRide() { this.current = null; this.history = []; this.chain = 0; this.trimT = this.stallT = this.archT = 0; this.reversed = false; this.reverseYaw = 0; this.dkYaw = 0; this.stepsSeen = 0; }

  private emit(name: TrickName, t: number) {
    const last = this.history[this.history.length - 1];
    if (last && last.name === name && t - last.t < 2) return;
    if (last && last.name !== name && name !== 'trim') this.chain++;
    this.history.push({ name, t });
    if (this.history.length > 50) this.history.shift();
  }

  update(dt: number, t: number, s: TrickInput, steps: number) {
    if (!s.standing) { this.current = null; return; }
    if (steps > this.stepsSeen) { this.stepsSeen = steps; if (s.crossed) this.emit('crossstep', t); }
    if (s.noseState !== 'none') { this.current = s.noseState; this.emit(s.noseState, t); return; }
    // cutback: heading reverses back toward the pocket then returns
    if (!this.reversed && s.headingAlong < -0.3 && s.speed > 2.5) { this.reversed = true; this.reverseYaw = 0; }
    if (this.reversed) {
      this.reverseYaw += Math.abs(s.yawRate) * dt;
      if (s.headingAlong > 0.3) { this.reversed = false; if (this.reverseYaw > 2.2) { this.current = 'cutback'; this.emit('cutback', t); } }
    }
    if (s.dropKnee && Math.abs(s.yawRate) > 0.6) { this.dkYaw += Math.abs(s.yawRate) * dt; if (this.dkYaw > 1.0) { this.current = 'dropKneeTurn'; this.emit('dropKneeTurn', t); this.dkYaw = 0; } }
    else if (!s.dropKnee) this.dkYaw = 0;
    if (s.tailWeight && s.decel > 0.8) { this.stallT += dt; if (this.stallT > 0.35) { this.current = 'stall'; this.emit('stall', t); } } else this.stallT = 0;
    if (s.arch && s.stability > 0.4) { this.archT += dt; if (this.archT > 0.6) { this.current = 'soulArch'; this.emit('soulArch', t); } } else this.archT = 0;
    if (s.onFace && Math.abs(s.yawRate) < 0.35 && s.speed > 3 && !s.tailWeight) { this.trimT += dt; if (this.trimT > 1.0 && !this.current) { this.current = 'trim'; this.emit('trim', t); } } else this.trimT = 0;
    if (this.current && this.current !== 'trim') {
      const last = this.history[this.history.length - 1];
      if (last && t - last.t > 1.5) this.current = null;
    }
  }
}
