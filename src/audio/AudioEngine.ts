import type { SurfSimulation } from '../physics/SurfSimulation';
import { clamp } from '../waves/mathUtil';
import { Vector3 } from 'three';

/**
 * Procedural Web Audio ambience (TEMPORARY: synthesised, no recorded samples yet).
 *  - ocean bed: brown noise, low-passed, slow swell modulation
 *  - breaking roar: band-limited noise per nearest breaking section, distance attenuation + stereo pan
 *  - board water rush: high-passed noise ∝ board speed, rail spray hiss ∝ rail engagement
 *  - paddling splashes: short noise bursts on each stroke
 *  - wind: band-passed noise, stronger for onshore
 *  - underwater: master low-pass when the camera is below the surface
 */
export class AudioEngine {
  ctx: AudioContext;
  master: GainNode; lp: BiquadFilterNode;
  private bed: GainNode; private roar: GainNode; private roarPan: StereoPannerNode; private roarF: BiquadFilterNode;
  private rush: GainNode; private rushF: BiquadFilterNode; private hiss: GainNode; private wind: GainNode; private windF: BiquadFilterNode;
  private noise: AudioBuffer; private brown: AudioBuffer;
  private lastStroke = 0;
  private lastState = '';

  constructor(volume = 0.8) {
    this.ctx = new AudioContext();
    const c = this.ctx;
    this.master = c.createGain(); this.master.gain.value = volume;
    this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 20000;
    this.master.connect(this.lp).connect(c.destination);
    this.noise = this.makeNoise(false); this.brown = this.makeNoise(true);
    const src = (buf: AudioBuffer) => { const s = c.createBufferSource(); s.buffer = buf; s.loop = true; s.start(0, Math.random() * 2); return s; };
    // ocean bed
    const bedF = c.createBiquadFilter(); bedF.type = 'lowpass'; bedF.frequency.value = 500;
    this.bed = c.createGain(); this.bed.gain.value = 0.35;
    src(this.brown).connect(bedF).connect(this.bed).connect(this.master);
    // breaking roar
    this.roarF = c.createBiquadFilter(); this.roarF.type = 'bandpass'; this.roarF.frequency.value = 700; this.roarF.Q.value = 0.5;
    this.roar = c.createGain(); this.roar.gain.value = 0;
    this.roarPan = c.createStereoPanner();
    src(this.noise).connect(this.roarF).connect(this.roar).connect(this.roarPan).connect(this.master);
    const roarLow = c.createBiquadFilter(); roarLow.type = 'lowpass'; roarLow.frequency.value = 200;
    src(this.brown).connect(roarLow).connect(this.roar);
    // board rush
    this.rushF = c.createBiquadFilter(); this.rushF.type = 'bandpass'; this.rushF.frequency.value = 1200; this.rushF.Q.value = 0.7;
    this.rush = c.createGain(); this.rush.gain.value = 0;
    src(this.noise).connect(this.rushF).connect(this.rush).connect(this.master);
    const hf = c.createBiquadFilter(); hf.type = 'highpass'; hf.frequency.value = 3500;
    this.hiss = c.createGain(); this.hiss.gain.value = 0;
    src(this.noise).connect(hf).connect(this.hiss).connect(this.master);
    // wind
    this.windF = c.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.frequency.value = 400; this.windF.Q.value = 0.8;
    this.wind = c.createGain(); this.wind.gain.value = 0.03;
    src(this.noise).connect(this.windF).connect(this.wind).connect(this.master);
  }

  private makeNoise(brown: boolean) {
    const c = this.ctx, n = c.sampleRate * 4;
    const b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      let last = 0;
      for (let i = 0; i < n; i++) {
        const w = Math.random() * 2 - 1;
        if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
      }
    }
    return b;
  }

  private splash(gain: number, freq = 1400, dur = 0.25) {
    const c = this.ctx;
    const s = c.createBufferSource(); s.buffer = this.noise;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
    const g = c.createGain(); const t = c.currentTime;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random() * 3, dur + 0.05);
  }

  setVolume(v: number) { this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.1); }
  resume() { if (this.ctx.state !== 'running') void this.ctx.resume(); }

  update(sim: SurfSimulation, cam: Vector3, camRight: Vector3, underwater: boolean) {
    const c = this.ctx, t = c.currentTime;
    const ws = sim.wave;
    // nearest breaking section (break point of each active wave, its crest)
    let best = 0, pan = 0;
    for (const w of ws.active) {
      if (t < 0) break;
      const tt = ws.time;
      if (tt < w.tBreak || tt > w.tDeath) continue;
      const P = new Float32Array(12); w.pack(tt, P, 0);
      const dx = P[1] - cam.x, dz = P[0] - cam.z;
      const d = Math.hypot(dx, dz);
      const loud = (P[2] * P[7]) * 1.2 / (1 + d / 12);
      if (loud > best) { best = loud; pan = clamp((dx * camRight.x + dz * camRight.z) / Math.max(d, 1), -1, 1); }
      // whitewater behind the break point also roars, quieter
    }
    this.roar.gain.setTargetAtTime(clamp(best, 0, 1.2) * 0.9, t, 0.15);
    this.roarPan.pan.setTargetAtTime(pan * 0.8, t, 0.15);
    this.roarF.frequency.setTargetAtTime(500 + 600 * clamp(best, 0, 1), t, 0.2);
    // bed swell
    this.bed.gain.setTargetAtTime(0.28 + 0.08 * Math.sin(ws.time * 0.5), t, 0.3);
    // board
    const b = sim.board;
    const onWater = sim.rider.state !== 'wipeout';
    const sp = onWater ? b.speed : 0;
    this.rush.gain.setTargetAtTime(clamp((sp - 0.5) / 6, 0, 1) * 0.35, t, 0.08);
    this.rushF.frequency.setTargetAtTime(700 + sp * 180, t, 0.1);
    this.hiss.gain.setTargetAtTime(clamp(b.railEngagementMag * sp / 8, 0, 1) * 0.2, t, 0.05);
    // wind
    const cond = ws.session.condition;
    const wbase = cond === 'onshore' ? 0.12 : cond === 'offshore' ? 0.07 : 0.025;
    this.wind.gain.setTargetAtTime(wbase * (0.7 + 0.3 * Math.sin(ws.time * 0.37)) + clamp(sp / 30, 0, 0.1), t, 0.4);
    this.windF.frequency.setTargetAtTime(300 + 200 * Math.sin(ws.time * 0.23) + sp * 30, t, 0.5);
    // paddling
    if (sim.rider.state === 'prone' && sim.input.paddle) {
      const ph = sim.rider.strokePhase;
      const k = Math.floor(ph * 2);
      if (k !== this.lastStroke) { this.lastStroke = k; this.splash(0.16, 900 + Math.random() * 600, 0.3); }
    }
    if (sim.rider.state !== this.lastState) {
      if (sim.rider.state === 'wipeout') this.splash(0.6, 500, 0.9);
      if (sim.rider.state === 'popup') this.splash(0.12, 2000, 0.2);
      this.lastState = sim.rider.state;
    }
    // underwater muffling
    this.lp.frequency.setTargetAtTime(underwater ? 380 : 20000, t, 0.08);
  }

  dispose() { void this.ctx.close(); }
}
