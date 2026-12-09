import { Vector3, Quaternion, Matrix4 } from 'three';
import type { SurfSimulation } from '../physics/SurfSimulation';
import { clamp, smoothstep } from '../waves/mathUtil';
import { FOOT_LEN } from '../rider/FootPlacementSystem';

/**
 * Procedural pose solver for the (temporary, primitive-based) female longboarder.
 * Key targets (pelvis, chest, head, feet, hands) come from the physics/rider state:
 *  - feet: FootPlacementSystem (crossstep swings, toes over), on the deck height of the board shape
 *  - pelvis: rider COM (comX/comZ/comHeight) — the same COM the physics uses
 *  - torso: apparent vertical (BalanceSystem.eqLong/eqLat) + body error (eLong/eLat)
 * Knees and elbows are solved with analytic two-bone IK. All coordinates are board-local
 * (x nose, y up, z right rail) unless the rider is off the board (wipeout).
 */
export const BODY = { thigh: 0.43, shin: 0.42, ankleH: 0.075, upperArm: 0.29, foreArm: 0.27, hipHalf: 0.095, shoulderHalf: 0.17, spine: 0.44, neck: 0.11, head: 0.115 };

export interface KeyPose {
  pelvis: Vector3; chest: Vector3; head: Vector3;
  side: Vector3; // pelvis/shoulder axis: from back hip to front hip (normalised)
  face: Vector3; // facing direction of the chest
  ankleL: Vector3; ankleR: Vector3; toeL: Vector3; toeR: Vector3;
  handL: Vector3; handR: Vector3;
  kneePoleL: Vector3; kneePoleR: Vector3; elbowPole: Vector3;
}
export interface Skeleton extends KeyPose {
  hipL: Vector3; hipR: Vector3; kneeL: Vector3; kneeR: Vector3;
  shoulderL: Vector3; shoulderR: Vector3; elbowL: Vector3; elbowR: Vector3; neck: Vector3;
  spineUp: Vector3;
}

const v = () => new Vector3();
export function makeKeyPose(): KeyPose {
  return { pelvis: v(), chest: v(), head: v(), side: new Vector3(1, 0, 0), face: new Vector3(0, 0, 1), ankleL: v(), ankleR: v(), toeL: v(), toeR: v(), handL: v(), handR: v(), kneePoleL: v(), kneePoleR: v(), elbowPole: v() };
}
export function makeSkeleton(): Skeleton {
  return { ...makeKeyPose(), hipL: v(), hipR: v(), kneeL: v(), kneeR: v(), shoulderL: v(), shoulderR: v(), elbowL: v(), elbowR: v(), neck: v(), spineUp: v() };
}

export function lerpPose(a: KeyPose, b: KeyPose, t: number, out: KeyPose) {
  for (const k of Object.keys(out) as (keyof KeyPose)[]) out[k].copy(a[k]).lerp(b[k], t);
  out.side.normalize(); out.face.normalize();
  return out;
}

/** two-bone IK: root→end with lengths l1,l2, bending toward pole. Writes the middle joint. */
export function solveTwoBone(root: Vector3, end: Vector3, l1: number, l2: number, pole: Vector3, outMid: Vector3, endOut?: Vector3) {
  const d = new Vector3().subVectors(end, root);
  let len = d.length();
  const maxL = (l1 + l2) * 0.999;
  if (len > maxL) { d.multiplyScalar(maxL / len); len = maxL; if (endOut) endOut.copy(root).add(d); }
  len = Math.max(len, Math.abs(l1 - l2) + 1e-3);
  const dir = d.clone().normalize();
  const a = (l1 * l1 - l2 * l2 + len * len) / (2 * len);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const p = pole.clone().sub(root);
  p.addScaledVector(dir, -p.dot(dir));
  if (p.lengthSq() < 1e-8) p.set(0, 0, 1).addScaledVector(dir, -dir.z);
  p.normalize();
  outMid.copy(root).addScaledVector(dir, a).addScaledVector(p, h);
}

const tmp = new Vector3(), tmp2 = new Vector3();

/** Standing (riding / popup end / kickout start) key pose from the simulation state. */
export function standingPose(sim: SurfSimulation, out: KeyPose, time: number) {
  const r = sim.rider, b = sim.board, feet = r.feet, sh = b.shape, bal = r.balance;
  const F = r.stance === 'regular' ? 1 : -1;
  // feet
  const place = (id: 'L' | 'R', ankle: Vector3, toe: Vector3) => {
    const f = feet.feet[id];
    const dir = tmp.set(Math.cos(f.angle), 0, Math.sin(f.angle) * F).normalize();
    const cx = f.x + f.toesOver * 0.09;
    const deck = sh.deckY(clamp(cx, sh.tailX + 0.05, sh.noseTipX - 0.02));
    const lift = f.lift * 0.17;
    ankle.set(cx - dir.x * FOOT_LEN * 0.32, deck + BODY.ankleH + lift, f.z - dir.z * FOOT_LEN * 0.32);
    toe.set(cx + dir.x * FOOT_LEN * 0.5, deck + 0.02 + lift * 0.6 - f.toesOver * 0.03, f.z + dir.z * FOOT_LEN * 0.5);
  };
  place('L', out.ankleL, out.toeL);
  place('R', out.ankleR, out.toeR);
  const midX = (out.ankleL.x + out.ankleR.x) / 2;
  // body yaw: opens toward the nose as the feet angle forward (noseriding stance)
  const meanA = (feet.feet.L.angle + feet.feet.R.angle) / 2;
  const beta = clamp((Math.PI / 2 - meanA) * 0.75, -0.2, 0.75) + 0.08;
  out.face.set(Math.sin(beta), 0, F * Math.cos(beta));
  out.side.set(Math.cos(beta), 0, -F * Math.sin(beta));
  // torso lean: apparent vertical in board frame + body angle error, plus style
  const lx = bal.eqLong + bal.eLong + 0.18 * r.arch;
  const lz = bal.eqLat + bal.eLat;
  const crouch = 0.16 + 0.12 * r.dropKnee + 0.05 * clamp(bal.margin, 0, 1) - 0.08 * r.arch;
  const spine = tmp2.set(Math.sin(lx), Math.cos(lx) * Math.cos(lz), Math.sin(lz)).normalize();
  spine.addScaledVector(out.face, crouch).normalize();
  const hipH = 0.8 - 0.2 * r.dropKnee - 0.04 * clamp(bal.margin, 0, 1) - (feet.swinging() ? 0.03 : 0) - 0.03 * clamp(b.speed / 6, 0, 1);
  const deckAtCom = sh.deckY(clamp(r.comX, sh.tailX + 0.1, sh.noseTipX - 0.1));
  out.pelvis.set(r.comX * 0.7 + midX * 0.3, deckAtCom + hipH, r.comZ * 0.8);
  out.pelvis.addScaledVector(spine, -0.04);
  // keep hips back a bit (facing away), as surfers sit into the stance
  out.pelvis.addScaledVector(out.face, -0.05);
  out.chest.copy(out.pelvis).addScaledVector(spine, BODY.spine);
  // soul arch: chest out, shoulders back
  out.chest.addScaledVector(out.face, -0.09 * r.arch);
  const look = tmp.copy(out.face).multiplyScalar(0.5).add(new Vector3(0.8, 0, 0)).normalize();
  out.head.copy(out.chest).addScaledVector(spine, BODY.neck + BODY.head).addScaledVector(look, 0.03 - 0.05 * r.arch);
  // arms: balance arms, wider and higher when unstable; trailing arm low for noseriding
  const m = clamp(bal.margin, 0, 1.2);
  const nose = smoothstep(0.7, 1.2, feet.lead().x);
  const wob = Math.sin(time * 7.3) * m * 0.12;
  const front = r.stance === 'regular' ? out.handL : out.handR;
  const back = r.stance === 'regular' ? out.handR : out.handL;
  const shF = tmp.copy(out.chest).addScaledVector(out.side, BODY.shoulderHalf);
  front.copy(shF).addScaledVector(out.side, 0.36 - 0.25 * nose).add(new Vector3(0, -0.28 + 0.25 * m + wob - 0.1 * nose, 0)).addScaledVector(out.face, 0.16 + 0.05 * r.inputTurn * F - 0.25 * nose);
  const shB = tmp.copy(out.chest).addScaledVector(out.side, -BODY.shoulderHalf);
  back.copy(shB).addScaledVector(out.side, -0.38 + 0.1 * nose).add(new Vector3(0, -0.3 + 0.22 * m - wob, 0)).addScaledVector(out.face, 0.12 - 0.22 * nose);
  if (r.arch > 0.01) {
    front.lerp(tmp.copy(out.chest).addScaledVector(out.side, 0.25).addScaledVector(out.face, -0.35).add(new Vector3(0, -0.15, 0)), r.arch);
    back.lerp(tmp.copy(out.chest).addScaledVector(out.side, -0.25).addScaledVector(out.face, -0.35).add(new Vector3(0, -0.15, 0)), r.arch);
  }
  // knees bend forward over the toes; in a drop knee the back knee points down toward the deck
  const kp = (ankle: Vector3, isBack: boolean, o: Vector3) => {
    o.copy(ankle).addScaledVector(out.face, 1).add(new Vector3(0, 0.3, 0));
    if (isBack && r.dropKnee > 0.01) o.lerp(tmp.copy(ankle).addScaledVector(out.side, 0.6).add(new Vector3(0, -0.4, 0)), r.dropKnee);
  };
  const backIsL = r.stance === 'regular' ? false : true;
  kp(out.ankleL, backIsL, out.kneePoleL);
  kp(out.ankleR, !backIsL, out.kneePoleR);
  out.elbowPole.copy(out.chest).add(new Vector3(0, -1, 0)).addScaledVector(out.face, -0.5);
  return out;
}

export function pronePose(sim: SurfSimulation, out: KeyPose, time: number, paddling: boolean) {
  const r = sim.rider, sh = sim.board.shape;
  const px = r.comX - 0.1;
  const deck = (x: number) => sh.deckY(clamp(x, sh.tailX + 0.05, sh.noseTipX - 0.05));
  out.face.set(0, -1, 0);
  out.side.set(1, 0, 0);
  out.pelvis.set(px, deck(px) + 0.11, 0);
  out.chest.set(px + BODY.spine, deck(px + BODY.spine) + 0.15, 0);
  out.head.set(px + BODY.spine + 0.2, deck(px + 0.6) + 0.3, 0);
  const kick = Math.sin(time * 5) * 0.04;
  out.ankleL.set(px - 0.82, deck(px - 0.82) + 0.12 + kick, -0.1);
  out.ankleR.set(px - 0.82, deck(px - 0.82) + 0.12 - kick, 0.1);
  out.toeL.copy(out.ankleL).add(new Vector3(-0.15, 0.04, 0));
  out.toeR.copy(out.ankleR).add(new Vector3(-0.15, 0.04, 0));
  const ph = r.strokePhase * Math.PI * 2;
  const stroke = (phase: number, z: number, o: Vector3) => {
    if (!paddling) { o.set(out.chest.x + 0.15, out.chest.y - 0.1, z * 1.6); return; }
    o.set(out.chest.x + 0.12 + Math.cos(phase) * 0.42, out.chest.y - 0.2 + Math.sin(phase) * 0.42, z * 1.7);
  };
  stroke(ph, -0.17, out.handL);
  stroke(ph + Math.PI, 0.17, out.handR);
  out.kneePoleL.set(px - 0.4, -1, -0.1); out.kneePoleR.set(px - 0.4, -1, 0.1);
  out.elbowPole.set(out.chest.x - 0.4, out.chest.y + 0.6, 0);
  return out;
}

export function sittingPose(sim: SurfSimulation, out: KeyPose, time: number) {
  const sh = sim.board.shape;
  const px = -0.3;
  const d = sh.deckY(px);
  out.face.set(1, 0, 0); out.side.set(0, 0, -1);
  const sway = Math.sin(time * 0.9) * 0.02;
  out.pelvis.set(px, d + 0.09, 0);
  out.chest.set(px + 0.06 + sway, d + 0.09 + BODY.spine, 0);
  out.head.set(px + 0.1 + sway, d + 0.09 + BODY.spine + BODY.neck + BODY.head, 0);
  out.ankleL.set(px + 0.05, d - 0.6, -0.3); out.ankleR.set(px + 0.05, d - 0.6, 0.3);
  out.toeL.copy(out.ankleL).add(new Vector3(0.05, -0.12, 0)); out.toeR.copy(out.ankleR).add(new Vector3(0.05, -0.12, 0));
  out.handL.set(px + 0.25, d + 0.02, -0.2); out.handR.set(px + 0.25, d + 0.02, 0.2);
  out.kneePoleL.set(px + 1, d, -0.6); out.kneePoleR.set(px + 1, d, 0.6);
  out.elbowPole.set(px - 0.5, d + 0.3, 0);
  return out;
}

/** finish the skeleton: hips, shoulders, IK knees/elbows */
export function solveSkeleton(k: KeyPose, s: Skeleton, stance: 'regular' | 'goofy') {
  for (const key of Object.keys(k) as (keyof KeyPose)[]) s[key].copy(k[key]);
  void stance;
  s.spineUp.subVectors(s.chest, s.pelvis).normalize();
  // body-left axis = up × facing (works for standing, prone and sitting alike)
  const ha = new Vector3().crossVectors(s.spineUp, s.face).normalize();
  s.hipL.copy(s.pelvis).addScaledVector(ha, BODY.hipHalf);
  s.hipR.copy(s.pelvis).addScaledVector(ha, -BODY.hipHalf);
  s.shoulderL.copy(s.chest).addScaledVector(ha, BODY.shoulderHalf);
  s.shoulderR.copy(s.chest).addScaledVector(ha, -BODY.shoulderHalf);
  s.neck.copy(s.chest).addScaledVector(s.spineUp, BODY.neck * 0.8);
  solveTwoBone(s.hipL, s.ankleL, BODY.thigh, BODY.shin, s.kneePoleL, s.kneeL, s.ankleL);
  solveTwoBone(s.hipR, s.ankleR, BODY.thigh, BODY.shin, s.kneePoleR, s.kneeR, s.ankleR);
  solveTwoBone(s.shoulderL, s.handL, BODY.upperArm, BODY.foreArm, s.elbowPole, s.elbowL, s.handL);
  solveTwoBone(s.shoulderR, s.handR, BODY.upperArm, BODY.foreArm, s.elbowPole, s.elbowR, s.handR);
  return s;
}

/** Wipeout: body tumbling in the water at rider.bodyPos (world). Returns world matrix for a prone-like pose. */
export function wipeoutMatrix(sim: SurfSimulation, t: number, out: Matrix4) {
  const r = sim.rider;
  const spin = Math.max(0, 1.6 - r.stateT) * 4;
  const q = new Quaternion().setFromAxisAngle(new Vector3(0.3, 0.2, 1).normalize(), t * spin + r.stateT * 2);
  const yaw = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(-r.bodyVel.z, r.bodyVel.x));
  return out.compose(r.bodyPos.clone().add(new Vector3(0, -0.05, 0)), yaw.multiply(q), new Vector3(1, 1, 1));
}
