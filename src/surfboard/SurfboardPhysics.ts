import { Vector3, Quaternion } from 'three';
import { BoardShape, buildHullSamples, type HullSample } from './BoardGeometry';
import type { BoardSpec } from '../config/board';
import { TUNING } from '../config/physicsTuning';
import { makeSample, type WaveSample, type WaveSystem } from '../waves/WaveSystem';
import { GRAVITY, RHO_WATER, clamp, smoothstep } from '../waves/mathUtil';

export type RiderPosture = 'none' | 'prone' | 'sitting' | 'standing';

/** What the rider does to the board this step (computed by RiderController). */
export interface RiderLoad {
  posture: RiderPosture;
  mass: number;
  /** centre-of-mass projection on the deck, board-local metres */
  comX: number;
  comZ: number;
  comHeight: number;
  /** torque about board long axis (+ = right rail down), N m */
  railTorque: number;
  /** yaw torque (+ = turn right), N m */
  yawTorque: number;
  /** forward paddle thrust, N */
  thrust: number;
}

export interface ForceDebug { point: Vector3; force: Vector3; kind: 'buoy' | 'hydro' | 'fin' | 'tail' | 'rider' | 'gravity' }

const tmpA = new Vector3(), tmpB = new Vector3(), tmpC = new Vector3(), tmpD = new Vector3();
const qInv = new Quaternion();

export class SurfboardPhysics {
  readonly shape: BoardShape;
  readonly samples: HullSample[];
  readonly spec: BoardSpec;
  // --- state (spec 8.2)
  position = new Vector3(); // board origin: bottom centre of the board
  rotation = new Quaternion();
  linearVelocity = new Vector3(); // of the origin
  angularVelocity = new Vector3(); // world
  pitch = 0; roll = 0; yaw = 0;
  surfaceRoll = 0; rollRelSurface = 0;
  buoyancy = 0; drag = 0;
  railEngagement = 0; // signed, + = right rail
  railEngagementMag = 0;
  finEngagement = 0;
  noseSubmersion = 0; // m of water over the nose deck (negative = clearance)
  tailSubmersion = 0; // 0..1 wetted fraction of tail stations
  noseClearance = 0; // m nose deck height above water (positive = clear)
  tailDeckWater = 0;
  riderCenterOfMass = new Vector3(); // world
  stability = 1;
  tailStabForce = 0; // N, magnitude of tail stabilisation this step
  lateralAccel = 0; // m/s^2 in board frame
  specificForce = new Vector3(); // specific force felt by rider in board frame (x fwd, y up, z right)
  wetArea = 0;
  speed = 0;
  // per-sample
  sampleWorld: Vector3[];
  sampleSub: Float32Array;
  sampleWave: WaveSample[];
  centerWave: WaveSample = makeSample();
  noseWave: WaveSample = makeSample();
  tailWave: WaveSample = makeSample();
  debugForces: ForceDebug[] = [];
  collectDebug = false;
  load: RiderLoad = { posture: 'none', mass: 0, comX: 0, comZ: 0, comHeight: 0.9, railTorque: 0, yawTorque: 0, thrust: 0 };
  nanResets = 0;
  /** power (W) dissipated per mechanism last step, for tuning */
  dbgPower = { pressure: 0, friction: 0, deck: 0, tailStab: 0, fin: 0 };
  private lastGood = { p: new Vector3(), q: new Quaternion(), v: new Vector3(), w: new Vector3() };
  private prevV = new Vector3();
  private comLocal = new Vector3();
  private force = new Vector3();
  private torque = new Vector3();

  constructor(spec: BoardSpec) {
    this.spec = spec;
    this.shape = new BoardShape(spec);
    this.samples = buildHullSamples(this.shape);
    this.sampleWorld = this.samples.map(() => new Vector3());
    this.sampleSub = new Float32Array(this.samples.length);
    this.sampleWave = this.samples.map(() => makeSample());
  }

  reset(pos: Vector3, yaw: number, vel?: Vector3) {
    this.position.copy(pos);
    this.rotation.setFromAxisAngle(new Vector3(0, 1, 0), yaw);
    this.linearVelocity.set(0, 0, 0);
    if (vel) this.linearVelocity.copy(vel);
    this.angularVelocity.set(0, 0, 0);
    this.prevV.copy(this.linearVelocity);
    this.saveGood();
  }

  private saveGood() {
    this.lastGood.p.copy(this.position); this.lastGood.q.copy(this.rotation);
    this.lastGood.v.copy(this.linearVelocity); this.lastGood.w.copy(this.angularVelocity);
  }

  localToWorld(x: number, y: number, z: number, out: Vector3) {
    return out.set(x, y, z).applyQuaternion(this.rotation).add(this.position);
  }
  forward(out: Vector3) { return out.set(1, 0, 0).applyQuaternion(this.rotation); }
  right(out: Vector3) { return out.set(0, 0, 1).applyQuaternion(this.rotation); }
  up(out: Vector3) { return out.set(0, 1, 0).applyQuaternion(this.rotation); }

  private addForce(F: Vector3, at: Vector3, com: Vector3, kind: ForceDebug['kind']) {
    this.force.add(F);
    tmpD.subVectors(at, com).cross(F);
    this.torque.add(tmpD);
    if (this.collectDebug) this.debugForces.push({ point: at.clone(), force: F.clone(), kind });
  }

  step(dt: number, wave: WaveSystem) {
    const T = TUNING;
    const S = this.shape;
    const load = this.load;
    const mb = this.spec.mass;
    const mr = load.posture === 'none' ? 0 : load.mass;
    const m = mb + mr;
    this.debugForces.length = 0;
    this.force.set(0, 0, 0);
    this.torque.set(0, 0, 0);

    // ---- centre of mass (board CG + rider COM on deck)
    const cgBx = -0.05, cgBy = 0.035;
    const riderY = S.deckY(clamp(load.comX, S.tailX, S.noseTipX));
    const cx = (mb * cgBx + mr * load.comX) / m;
    const cy = (mb * cgBy + mr * riderY) / m;
    const cz = (mr * load.comZ) / m;
    this.comLocal.set(cx, cy, cz);
    const com = this.localToWorld(cx, cy, cz, new Vector3());
    // velocity of COM
    const r0 = tmpA.copy(this.comLocal).applyQuaternion(this.rotation);
    const vCom = new Vector3().copy(this.angularVelocity).cross(r0).add(this.linearVelocity);

    const fwd = this.forward(new Vector3());
    const rightV = this.right(new Vector3());
    const upV = this.up(new Vector3());

    // ---- gravity
    this.addForce(tmpB.set(0, -mb * GRAVITY, 0), this.localToWorld(cgBx, cgBy, 0, tmpC), com, 'gravity');
    if (mr > 0) {
      const rp = this.localToWorld(load.comX, riderY, load.comZ, new Vector3());
      this.riderCenterOfMass.copy(rp).addScaledVector(upV, load.comHeight);
      this.addForce(tmpB.set(0, -mr * GRAVITY, 0), rp, com, 'rider');
    }

    // ---- hull samples
    let buoySum = 0, dragSum = 0, railR = 0, railL = 0, railTot = 0, wet = 0;
    let tailWet = 0, tailCount = 0, tailDeck = 0;
    let tailStab = 0;
    const dp = this.dbgPower; dp.pressure = dp.friction = dp.deck = dp.tailStab = dp.fin = 0;
    const n = this.samples.length;
    const pVel = new Vector3();
    const nW = new Vector3();
    const Fv = new Vector3();
    for (let i = 0; i < n; i++) {
      const s = this.samples[i];
      const pw = this.localToWorld(s.x, s.y, s.z, this.sampleWorld[i]);
      const ws = wave.sample(pw.x, pw.z, this.sampleWave[i]);
      const h = ws.surfacePosition[1];
      const N = tmpC.set(ws.surfaceNormal[0], ws.surfaceNormal[1], ws.surfaceNormal[2]);
      const depth = (h - pw.y) * N.y; // depth along the surface normal (approx)
      // volume-correct submersion: the sample is a small column of height `thick` along the deck normal
      const upY = Math.max(0.25, Math.abs(upV.y));
      const sub = clamp(depth / (upY * s.thick), 0, 1) * s.thick;
      this.sampleSub[i] = depth;
      // point velocity relative to water
      pVel.subVectors(pw, com);
      pVel.crossVectors(this.angularVelocity, pVel).add(vCom);
      const vr = pVel.sub(tmpB.set(ws.waterVelocity[0], ws.waterVelocity[1], ws.waterVelocity[2]));
      if (s.region === 'tail') { tailCount++; tailWet += smoothstep(-0.01, 0.03, depth); tailDeck = Math.max(tailDeck, depth - s.thick); }
      if (depth <= -0.002) continue;
      const wetF = smoothstep(-0.002, 0.025, depth);
      wet += s.area * wetF;
      // hydrostatic buoyancy along the surface normal
      const Fb = RHO_WATER * GRAVITY * s.area * sub;
      buoySum += Fb;
      Fv.copy(N).multiplyScalar(Fb);
      // hydrodynamic pressure on the bottom (planing lift + heave damping + slam)
      nW.set(s.nx, s.ny, s.nz).applyQuaternion(this.rotation); // outward bottom normal (world)
      const vn = vr.dot(nW); // >0: hull moving into the water
      const vmag = vr.length();
      let p: number;
      // classic log nose concave: extra planing lift on the nose stations
      const cpMul = s.region === 'nose' ? T.noseConcave : 1;
      if (vn > 0) p = 0.5 * RHO_WATER * T.planingCp * cpMul * vmag * vn + T.heaveDamping * vn + T.slam * vn * vn;
      else p = 0.5 * RHO_WATER * T.suction * vmag * vn + T.heaveDamping * 0.6 * vn;
      Fv.addScaledVector(nW, -p * s.area * wetF);
      dp.pressure += -p * s.area * wetF * vn;
      // tangential friction
      const vt = tmpA.copy(vr).addScaledVector(nW, -vn);
      const vtm = vt.length();
      const fr = 0.5 * RHO_WATER * T.friction * vtm * s.area * wetF;
      Fv.addScaledVector(vt, -fr);
      dp.friction -= fr * vtm * vtm;
      dragSum += fr * vtm;
      // water over the deck: extra drag (pearling) and, near the curl, tail stabilisation
      const deckSub = depth - s.thick;
      if (deckSub > -0.03) {
        const cover = smoothstep(-0.03, 0.06, deckSub);
        const dd = 0.5 * RHO_WATER * T.deckDrag * vmag * s.area * 0.15 * smoothstep(0, 0.08, deckSub);
        Fv.addScaledVector(vr, -dd);
        dp.deck -= dd * vmag * vmag;
        dragSum += dd * vmag;
      }
      if (s.region === 'tail') {
        // Tail stabilisation (approximation, spec 10.2): in the pocket the curl / lip water falls onto
        // the tail (down and shoreward). Magnitude ~ dynamic pressure of water falling from the crest,
        // scaled continuously by lip/breaking intensity at the tail and by how wet the tail is.
        const near = clamp(0.8 * ws.lipIntensity + 0.4 * ws.breakingIntensity + 0.25 * ws.whitewaterIntensity, 0, 1.2);
        if (near > 0.01) {
          // the curl occupies the space above the face near the lip: a tail raised inside that envelope is still loaded
          const wetT = 1 - smoothstep(0, 0.45 * Math.max(0.15, ws.waveHeight), -depth);
          const vCurl2 = 2 * GRAVITY * Math.max(0.05, ws.waveHeight);
          const q = Math.min(6000, 0.5 * RHO_WATER * vCurl2);
          const Fts = T.tailStab * T.curlCoeff * s.area * near * wetT * q;
          Fv.addScaledVector(tmpA.set(0, -0.97, 0.25).normalize(), Fts);
          tailStab += Fts;
          dp.tailStab -= Fts * vr.y;
        }
      }
      if (s.side !== 0) {
        const r = sub / s.thick;
        railTot += r;
        if (s.side > 0) railR += r; else railL += r;
      }
      this.addForce(Fv, pw, com, s.region === 'tail' && deckSub > -0.03 ? 'tail' : 'hydro');
    }
    this.buoyancy = buoySum;
    this.wetArea = wet;
    this.tailSubmersion = tailCount ? tailWet / tailCount : 0;
    this.tailDeckWater = tailDeck;
    this.tailStabForce = tailStab;
    this.railEngagement = railTot > 0 ? (railR - railL) / (this.samples.length / 3) : 0;
    this.railEngagementMag = railTot / ((this.samples.length / 3) * 2);

    // nose / tail / centre reference samples
    const noseTip = this.localToWorld(S.noseTipX - 0.05, S.deckY(S.noseTipX - 0.05), 0, new Vector3());
    wave.sample(noseTip.x, noseTip.z, this.noseWave);
    this.noseSubmersion = this.noseWave.surfacePosition[1] - noseTip.y;
    this.noseClearance = -this.noseSubmersion;
    const tailP = this.localToWorld(S.tailX + 0.1, 0, 0, new Vector3());
    wave.sample(tailP.x, tailP.z, this.tailWave);
    wave.sample(this.position.x, this.position.z, this.centerWave);

    // ---- velocity in board frame
    qInv.copy(this.rotation).invert();
    const vLoc = tmpA.copy(vCom).applyQuaternion(qInv);
    this.speed = vCom.length();

    // ---- single fin
    const xf = S.tailX + this.spec.finFromTail;
    const finRoot = this.localToWorld(xf, S.rocker(S.xi(xf)), 0, new Vector3());
    const hf = wave.heightAt(finRoot.x, finRoot.z);
    const finSub = clamp((hf - finRoot.y + this.spec.finDepth * 0.9) / this.spec.finDepth, 0, 1);
    const finPt = this.localToWorld(xf, S.rocker(S.xi(xf)) - this.spec.finDepth * 0.45, 0, new Vector3());
    pVel.subVectors(finPt, com);
    pVel.crossVectors(this.angularVelocity, pVel).add(vCom);
    const wv0 = this.centerWave.waterVelocity;
    pVel.x -= wv0[0]; pVel.y -= wv0[1]; pVel.z -= wv0[2];
    const fl = pVel.applyQuaternion(qInv);
    const vfx = fl.x, vfz = fl.z;
    const V2 = vfx * vfx + vfz * vfz;
    this.finEngagement = finSub * smoothstep(0.4, 3.0, Math.sqrt(V2));
    if (finSub > 0 && V2 > 1e-4) {
      const aoa = Math.atan2(vfz, Math.abs(vfx) + 1e-3);
      const st = T.finStall;
      const aEff = Math.abs(aoa) < st ? aoa : Math.sign(aoa) * st * Math.max(0.45, 1 - (Math.abs(aoa) - st) * 1.4);
      const lift = -0.5 * RHO_WATER * this.spec.finArea * T.finLiftSlope * aEff * V2 * finSub;
      const fd = 0.5 * RHO_WATER * this.spec.finArea * (T.finDrag + 0.6 * aEff * aEff) * V2 * finSub;
      const Ff = tmpB.set(-Math.sign(vfx) * fd, 0, lift).applyQuaternion(this.rotation);
      this.addForce(Ff, finPt, com, 'fin');
      dp.fin = Ff.dot(fl.set(vfx, 0, vfz).applyQuaternion(this.rotation));
      dragSum += fd * Math.sqrt(V2);
    }
    this.drag = dragSum;

    // ---- rider: rail torque (roll), pivot (yaw), paddling thrust
    if (mr > 0) {
      this.torque.addScaledVector(fwd, load.railTorque);
      this.torque.addScaledVector(upV, -load.yawTorque);
      if (load.thrust !== 0 && wet > 0.2) {
        const fh = tmpB.set(fwd.x, 0, fwd.z).normalize().multiplyScalar(load.thrust);
        this.force.add(fh);
      }
      if (load.posture === 'sitting') {
        // legs dangling: large drag below the board
        const legV = vCom.clone().sub(tmpB.set(wv0[0], wv0[1], wv0[2]));
        this.force.addScaledVector(legV, -0.5 * RHO_WATER * 0.35 * legV.length() * 0.2);
      }
    }
    // ---- carve: banked rocker/outline line produces yaw (+ = right turn when right rail is down)
    const vfwd = Math.max(0, vLoc.x);
    const rollNow = Math.asin(clamp(-rightV.y, -1, 1));
    // bank relative to the local water surface (a board lying flat on a sloping face is not carving)
    const Nc = this.centerWave.surfaceNormal;
    const rh = tmpC.set(rightV.x, 0, rightV.z).normalize();
    this.surfaceRoll = Math.atan2(Nc[0] * rh.x + Nc[2] * rh.z, Nc[1]);
    this.rollRelSurface = rollNow - this.surfaceRoll;
    const carveYaw = T.carve * RHO_WATER * 0.01 * Math.sin(this.rollRelSurface) * vfwd * vfwd * this.railEngagementMag * 2;
    this.torque.addScaledVector(upV, -carveYaw);

    // ---- air drag on rider+board
    this.force.addScaledVector(vCom, -T.airDrag * vCom.length());

    // ---- integrate (semi-implicit Euler about the COM)
    const a = tmpB.copy(this.force).multiplyScalar(1 / m);
    vCom.addScaledVector(a, dt);
    // inertia (board-local principal axes, about COM)
    const dxr = load.comX - cx, dyr = riderY - cy, dzr = load.comZ - cz;
    const dxb = cgBx - cx, dyb = cgBy - cy, dzb = -cz;
    const L = this.spec.length, W = this.spec.width, Th = this.spec.thickness;
    const hb = mr > 0 && load.posture === 'standing' ? 0.3 * mr * load.comHeight * load.comHeight : 0.1 * mr * 0.1;
    const Ixx = (mb / 12) * (W * W + Th * Th) + mb * (dyb * dyb + dzb * dzb) + mr * (dyr * dyr + dzr * dzr) + hb + 0.2;
    const Iyy = (mb / 12) * (L * L + W * W) + mb * (dxb * dxb + dzb * dzb) + mr * (dxr * dxr + dzr * dzr) + (load.posture === 'prone' ? mr * 0.22 : 1.5);
    const Izz = (mb / 12) * (L * L + Th * Th) + mb * (dxb * dxb + dyb * dyb) + mr * (dxr * dxr + dyr * dyr) + hb + (load.posture === 'prone' ? mr * 0.22 : 0);
    const wb = tmpC.copy(this.angularVelocity).applyQuaternion(qInv);
    const tb = tmpD.copy(this.torque).applyQuaternion(qInv);
    tb.x -= T.angDampRoll * wb.x;
    tb.y -= T.angDampYaw * wb.y;
    tb.z -= T.angDampPitch * wb.z;
    // gyroscopic term
    const gx = (Izz - Iyy) * wb.y * wb.z, gy = (Ixx - Izz) * wb.z * wb.x, gz = (Iyy - Ixx) * wb.x * wb.y;
    wb.x += ((tb.x - gx) / Ixx) * dt;
    wb.y += ((tb.y - gy) / Iyy) * dt;
    wb.z += ((tb.z - gz) / Izz) * dt;
    this.angularVelocity.copy(wb).applyQuaternion(this.rotation);
    if (this.angularVelocity.length() > T.maxAngular) this.angularVelocity.setLength(T.maxAngular);
    if (vCom.length() > T.maxSpeed) vCom.setLength(T.maxSpeed);

    // integrate orientation
    const w = this.angularVelocity;
    const dq = new Quaternion(w.x * dt * 0.5, w.y * dt * 0.5, w.z * dt * 0.5, 0).multiply(this.rotation);
    this.rotation.set(this.rotation.x + dq.x, this.rotation.y + dq.y, this.rotation.z + dq.z, this.rotation.w + dq.w).normalize();
    // COM moves with vCom; origin derived
    const comNew = com.addScaledVector(vCom, dt);
    const rNew = tmpA.copy(this.comLocal).applyQuaternion(this.rotation);
    this.position.copy(comNew).sub(rNew);
    this.linearVelocity.copy(vCom).sub(tmpB.copy(this.angularVelocity).cross(rNew));

    // specific force felt by the rider (board frame): a - g
    const acc = tmpB.copy(vCom).sub(this.prevV).multiplyScalar(1 / dt);
    this.prevV.copy(vCom);
    const sf = acc.sub(tmpC.set(0, -GRAVITY, 0)).applyQuaternion(qInv);
    this.specificForce.lerp(sf, 0.35);
    this.lateralAccel = this.specificForce.z;

    // angles
    this.forward(fwd); this.right(rightV);
    this.pitch = Math.asin(clamp(fwd.y, -1, 1));
    this.roll = Math.asin(clamp(-rightV.y, -1, 1));
    this.yaw = Math.atan2(-fwd.z, fwd.x);

    // ---- numerical safety
    if (!this.isFinite()) {
      this.nanResets++;
      this.position.copy(this.lastGood.p); this.rotation.copy(this.lastGood.q);
      this.linearVelocity.set(0, 0, 0); this.angularVelocity.set(0, 0, 0);
      this.prevV.set(0, 0, 0);
    } else this.saveGood();
  }

  isFinite(): boolean {
    const p = this.position, q = this.rotation, v = this.linearVelocity, w = this.angularVelocity;
    return [p.x, p.y, p.z, q.x, q.y, q.z, q.w, v.x, v.y, v.z, w.x, w.y, w.z].every(Number.isFinite);
  }

  /** board velocity relative to the wave crest frame (+x along the line in peel direction) */
}
