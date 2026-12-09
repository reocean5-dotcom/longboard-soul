import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { CylinderGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Quaternion, SphereGeometry, Vector3 } from 'three';
import { runtime } from '../render/runtime';
import { useStore } from '../state/store';
import { makeKeyPose, makeSkeleton, lerpPose, pronePose, sittingPose, standingPose, solveSkeleton, wipeoutMatrix, type Skeleton } from './RiderPose';
import { smoothstep, clamp } from '../waves/mathUtil';

/**
 * TEMPORARY ASSET: primitive-based female longboarder (capsules/ellipsoids), posed procedurally from
 * the physics state. Replace with a skinned glTF character later; the pose solver stays.
 */
const SKIN = '#b97f5c', SUIT = '#1d5560', SUIT2 = '#E5A477', HAIR = '#2b1a12';

const UP = new Vector3(0, 1, 0);
const tq = new Quaternion(), tv = new Vector3(), tv2 = new Vector3();

function placeSeg(m: Mesh, a: Vector3, b: Vector3, r0: number) {
  tv.subVectors(b, a);
  const len = tv.length();
  m.position.copy(a).addScaledVector(tv, 0.5);
  if (len > 1e-5) m.quaternion.setFromUnitVectors(UP, tv.multiplyScalar(1 / len));
  m.scale.set(r0, Math.max(len, 1e-3), r0);
}
function placeJoint(m: Mesh, p: Vector3, r: number) { m.position.copy(p); m.scale.setScalar(r); }

export function RiderModel() {
  const root = useRef<Group>(null);
  const parts = useMemo(() => {
    const cyl = new CylinderGeometry(1, 1, 1, 12, 1, true);
    const taper = new CylinderGeometry(0.72, 1, 1, 12, 1, true);
    const sph = new SphereGeometry(1, 16, 12);
    const skin = new MeshStandardMaterial({ color: SKIN, roughness: 0.55 });
    const suit = new MeshStandardMaterial({ color: SUIT, roughness: 0.7 });
    const suit2 = new MeshStandardMaterial({ color: SUIT2, roughness: 0.7 });
    const hair = new MeshStandardMaterial({ color: HAIR, roughness: 0.8 });
    const mk = (g: any, m: any) => { const x = new Mesh(g, m); x.castShadow = true; return x; };
    return {
      thighL: mk(taper, skin), thighR: mk(taper, skin), shinL: mk(taper, skin), shinR: mk(taper, skin),
      upperL: mk(taper, skin), upperR: mk(taper, skin), foreL: mk(taper, skin), foreR: mk(taper, skin),
      footL: mk(cyl, skin), footR: mk(cyl, skin),
      kneeL: mk(sph, skin), kneeR: mk(sph, skin), elbowL: mk(sph, skin), elbowR: mk(sph, skin),
      handL: mk(sph, skin), handR: mk(sph, skin), ankleL: mk(sph, skin), ankleR: mk(sph, skin), hipJL: mk(sph, suit), hipJR: mk(sph, suit),
      shoulderL: mk(sph, suit), shoulderR: mk(sph, suit),
      hips: mk(sph, suit), waist: mk(cyl, suit2), chest: mk(sph, suit), neck: mk(cyl, skin), head: mk(sph, skin), hairCap: mk(sph, hair),
      tail: [mk(sph, hair), mk(sph, hair), mk(sph, hair), mk(sph, hair)],
    };
  }, []);

  const state = useMemo(() => ({
    kA: makeKeyPose(), kB: makeKeyPose(), k: makeKeyPose(), sk: makeSkeleton() as Skeleton,
    world: new Matrix4(), tailP: [new Vector3(), new Vector3(), new Vector3(), new Vector3()], tailPrev: [new Vector3(), new Vector3(), new Vector3(), new Vector3()], tailInit: false,
    t: 0,
  }), []);

  useFrame((_, dtRaw) => {
    const sim = runtime.sim, g = root.current;
    if (!sim || !g) return;
    const dt = Math.min(dtRaw, 0.05);
    state.t += dt;
    const r = sim.rider, st = r.state, T = state.t;
    let world = runtime.boardMatrix;
    // ---- key pose by state
    const { kA, kB, k } = state;
    switch (st) {
      case 'sitting': sittingPose(sim, k, T); break;
      case 'prone': pronePose(sim, k, T, sim.input.paddle); break;
      case 'popup': {
        pronePose(sim, kA, T, false); standingPose(sim, kB, T);
        lerpPose(kA, kB, smoothstep(0, 1, clamp(r.stateT / 0.55, 0, 1)), k); break;
      }
      case 'riding': standingPose(sim, k, T); break;
      case 'kickout': {
        standingPose(sim, kA, T); sittingPose(sim, kB, T);
        lerpPose(kA, kB, smoothstep(0.6, 1.6, r.stateT), k); break;
      }
      case 'recovering': {
        sittingPose(sim, kA, T); pronePose(sim, kB, T, false);
        lerpPose(kA, kB, smoothstep(0.2, 1.0, r.stateT), k); break;
      }
      case 'wipeout': {
        pronePose(sim, k, T * 1.7, true);
        // centre the body on its own origin
        const c = k.pelvis.clone();
        for (const key of Object.keys(k) as (keyof typeof k)[]) if (key !== 'side' && key !== 'face') k[key].sub(c);
        world = wipeoutMatrix(sim, T, state.world);
        break;
      }
    }
    // POV: the camera sits at the eyes, so hide the head and hair
    const pov = useStore.getState().camera === 'pov' && useStore.getState().screen === 'surf';
    for (const m of [parts.head, parts.hairCap, parts.neck, ...parts.tail]) m.visible = !pov;
    g.matrixAutoUpdate = false;
    g.matrix.copy(world);
    g.matrixWorldNeedsUpdate = true;
    const s = solveSkeleton(k, state.sk, r.stance);
    const P = parts;
    // legs
    placeSeg(P.thighL, s.kneeL, s.hipL, 0.075); placeSeg(P.thighR, s.kneeR, s.hipR, 0.075);
    placeSeg(P.shinL, s.ankleL, s.kneeL, 0.055); placeSeg(P.shinR, s.ankleR, s.kneeR, 0.055);
    placeJoint(P.kneeL, s.kneeL, 0.055); placeJoint(P.kneeR, s.kneeR, 0.055);
    placeJoint(P.ankleL, s.ankleL, 0.04); placeJoint(P.ankleR, s.ankleR, 0.04);
    placeSeg(P.footL, s.ankleL, s.toeL, 0.038); placeSeg(P.footR, s.ankleR, s.toeR, 0.038);
    placeJoint(P.hipJL, s.hipL, 0.075); placeJoint(P.hipJR, s.hipR, 0.075);
    // arms
    placeSeg(P.upperL, s.elbowL, s.shoulderL, 0.042); placeSeg(P.upperR, s.elbowR, s.shoulderR, 0.042);
    placeSeg(P.foreL, s.handL, s.elbowL, 0.034); placeSeg(P.foreR, s.handR, s.elbowR, 0.034);
    placeJoint(P.elbowL, s.elbowL, 0.034); placeJoint(P.elbowR, s.elbowR, 0.034);
    placeJoint(P.handL, s.handL, 0.042); placeJoint(P.handR, s.handR, 0.042);
    placeJoint(P.shoulderL, s.shoulderL, 0.05); placeJoint(P.shoulderR, s.shoulderR, 0.05);
    // torso: ellipsoids oriented in the body frame
    const left = tv2.crossVectors(s.spineUp, s.face).normalize();
    const fwd = new Vector3().crossVectors(left, s.spineUp).normalize();
    const basis = new Matrix4().makeBasis(left, s.spineUp, fwd);
    tq.setFromRotationMatrix(basis);
    P.hips.position.copy(s.pelvis).addScaledVector(s.spineUp, 0.02); P.hips.quaternion.copy(tq); P.hips.scale.set(0.175, 0.13, 0.12);
    P.chest.position.copy(s.pelvis).addScaledVector(s.spineUp, BODY_CHEST); P.chest.quaternion.copy(tq); P.chest.scale.set(0.165, 0.19, 0.11);
    placeSeg(P.waist, s.pelvis.clone().addScaledVector(s.spineUp, 0.05), s.pelvis.clone().addScaledVector(s.spineUp, 0.24), 0.115);
    P.waist.scale.set(0.135, P.waist.scale.y, 0.1);
    P.waist.quaternion.copy(tq);
    placeSeg(P.neck, s.chest, s.head, 0.042);
    P.head.position.copy(s.head); P.head.quaternion.copy(tq); P.head.scale.set(0.088, 0.112, 0.098);
    P.hairCap.position.copy(s.head).addScaledVector(s.spineUp, 0.018).addScaledVector(fwd, -0.012); P.hairCap.quaternion.copy(tq); P.hairCap.scale.set(0.095, 0.11, 0.1);
    // world head position for POV camera / audio listener
    runtime.head.copy(s.head).applyMatrix4(world);
    // ponytail: verlet chain in world space, anchored at the back of the head
    const anchor = s.head.clone().addScaledVector(fwd, -0.09).addScaledVector(s.spineUp, 0.04).applyMatrix4(world);
    const tp = state.tailP, pp = state.tailPrev;
    if (!state.tailInit || st === 'wipeout' && r.stateT < 0.05) { for (let i = 0; i < 4; i++) { tp[i].copy(anchor).y -= i * 0.07; pp[i].copy(tp[i]); } state.tailInit = true; }
    tp[0].copy(anchor); pp[0].copy(anchor);
    const bv = sim.board.linearVelocity;
    for (let i = 1; i < 4; i++) {
      const p = tp[i], q = pp[i];
      const vx = (p.x - q.x) * 0.96, vy = (p.y - q.y) * 0.96, vz = (p.z - q.z) * 0.96;
      q.copy(p);
      // gravity + apparent wind from board speed
      p.x += vx - bv.x * 0.0009; p.y += vy - 9.81 * dt * dt; p.z += vz - bv.z * 0.0009;
    }
    for (let it = 0; it < 3; it++) for (let i = 1; i < 4; i++) {
      const a = tp[i - 1], b = tp[i];
      tv.subVectors(b, a); const l = tv.length() || 1; const target = 0.075;
      b.copy(a).addScaledVector(tv, target / l);
    }
    // convert to group-local
    const inv = new Matrix4().copy(world).invert();
    for (let i = 0; i < 4; i++) { P.tail[i].position.copy(tp[i]).applyMatrix4(inv); P.tail[i].scale.setScalar(0.038 - i * 0.005); }
  });

  const all = useMemo(() => [
    parts.thighL, parts.thighR, parts.shinL, parts.shinR, parts.upperL, parts.upperR, parts.foreL, parts.foreR, parts.footL, parts.footR,
    parts.kneeL, parts.kneeR, parts.elbowL, parts.elbowR, parts.handL, parts.handR, parts.ankleL, parts.ankleR, parts.hipJL, parts.hipJR,
    parts.shoulderL, parts.shoulderR, parts.hips, parts.waist, parts.chest, parts.neck, parts.head, parts.hairCap, ...parts.tail,
  ], [parts]);
  return <group ref={root}>{all.map((m, i) => <primitive key={i} object={m} />)}</group>;
}
const BODY_CHEST = 0.33;
