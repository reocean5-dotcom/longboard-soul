import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { AdditiveBlending, BufferAttribute, BufferGeometry, ShaderMaterial, Vector3, NormalBlending } from 'three';
import { runtime } from '../render/runtime';
import { lipTips } from './LipMesh';
import { mulberry32 } from '../waves/rng';
import { clamp } from '../waves/mathUtil';

/**
 * Spray / mist particles driven by physics state: lip impact (pitching lip tips from LipMesh), board
 * rail spray (speed × rail engagement), paddle splashes, and wipeout splash. Ballistic + drag.
 */
export function Spray({ max = 1600 }: { max?: number }) {
  const { geo, mat, P } = useMemo(() => {
    const g = new BufferGeometry();
    const pos = new Float32Array(max * 3), life = new Float32Array(max), size = new Float32Array(max);
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('aLife', new BufferAttribute(life, 1));
    g.setAttribute('aSize', new BufferAttribute(size, 1));
    const m = new ShaderMaterial({
      transparent: true, depthWrite: false, blending: NormalBlending,
      uniforms: { uScale: { value: 600 } },
      vertexShader: `attribute float aLife; attribute float aSize; uniform float uScale; varying float vL;
        void main(){ vL = aLife; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; gl_PointSize = aLife > 0.0 ? clamp(uScale * aSize / -mv.z, 1.0, 64.0) : 0.0; }`,
      fragmentShader: `varying float vL; void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d); if (r > 0.5) discard; float a = smoothstep(0.5, 0.1, r) * clamp(vL, 0.0, 1.0) * 0.75; gl_FragColor = vec4(vec3(0.96,0.97,0.97), a); }`,
    });
    void AdditiveBlending;
    return { geo: g, mat: m, P: { pos, vel: new Float32Array(max * 3), life, size, maxLife: new Float32Array(max), next: 0, rnd: mulberry32(7) } };
  }, [max]);

  const tmp = useMemo(() => new Vector3(), []);
  const emit = (x: number, y: number, z: number, vx: number, vy: number, vz: number, s: number, l: number) => {
    const i = P.next; P.next = (P.next + 1) % max;
    P.pos[i * 3] = x; P.pos[i * 3 + 1] = y; P.pos[i * 3 + 2] = z;
    P.vel[i * 3] = vx; P.vel[i * 3 + 1] = vy; P.vel[i * 3 + 2] = vz;
    P.life[i] = 1; P.maxLife[i] = l; P.size[i] = s;
  };

  useFrame((_, dtRaw) => {
    const sim = runtime.sim; if (!sim) return;
    const dt = Math.min(dtRaw, 0.05);
    const R = P.rnd;
    // lip impact spray
    for (const t of lipTips) {
      if (R() > t.k * 0.6) continue;
      emit(t.x + (R() - 0.5) * 0.4, t.y, t.z, (R() - 0.5) * 1.2, 0.5 + R() * 2.2 * t.k, t.vz * 0.4 + R() * 1.5, 0.08 + R() * 0.12, 0.6 + R() * 0.8);
    }
    // board spray: from the rail that is engaged, in turns and at speed
    const b = sim.board;
    if (sim.rider.standing && b.speed > 2.5) {
      const rate = clamp((b.speed - 2.5) * 0.6 + Math.abs(b.angularVelocity.y) * 4 * b.railEngagementMag, 0, 10);
      const n = Math.floor(rate * dt * 60 * (R() * 0.5 + 0.5));
      const side = b.railEngagement >= 0 ? 1 : -1;
      for (let k = 0; k < n; k++) {
        b.localToWorld(-0.6 - R() * 0.7, 0.02, side * 0.28, tmp);
        const right = new Vector3(0, 0, side).applyQuaternion(b.rotation);
        const v = b.linearVelocity;
        emit(tmp.x, tmp.y, tmp.z, v.x * 0.3 + right.x * (1 + R() * 2) * b.railEngagementMag * 2, 0.6 + R() * 1.6 * clamp(Math.abs(b.angularVelocity.y), 0.2, 1.5), v.z * 0.3 + right.z * (1 + R() * 2) * b.railEngagementMag * 2, 0.04 + R() * 0.05, 0.4 + R() * 0.4);
      }
    }
    // paddle splashes
    if (sim.rider.state === 'prone' && sim.input.paddle) {
      const ph = (sim.rider.strokePhase % 0.5) * 2;
      if (ph < 0.12) for (let k = 0; k < 3; k++) {
        b.localToWorld(0.3, 0, (R() > 0.5 ? 1 : -1) * 0.45, tmp);
        emit(tmp.x, tmp.y, tmp.z, (R() - 0.5) * 0.8, 0.8 + R(), (R() - 0.5) * 0.8, 0.04, 0.35);
      }
    }
    // wipeout splash
    if (sim.rider.state === 'wipeout' && sim.rider.stateT < 0.35) {
      const p = sim.rider.bodyPos;
      for (let k = 0; k < 8; k++) emit(p.x + (R() - 0.5), p.y + 0.3, p.z + (R() - 0.5), (R() - 0.5) * 3, 1 + R() * 3, (R() - 0.5) * 3, 0.1 + R() * 0.1, 0.8);
    }
    // integrate
    for (let i = 0; i < max; i++) {
      if (P.life[i] <= 0) continue;
      P.life[i] -= dt / P.maxLife[i];
      const o = i * 3;
      P.vel[o + 1] -= 9.81 * dt;
      const drag = 1 - Math.min(1, dt * 1.5);
      P.vel[o] *= drag; P.vel[o + 2] *= drag;
      P.pos[o] += P.vel[o] * dt; P.pos[o + 1] += P.vel[o + 1] * dt; P.pos[o + 2] += P.vel[o + 2] * dt;
      P.size[i] *= 1 + dt * 0.9; // mist expands
    }
    geo.attributes.position.needsUpdate = true; geo.attributes.aLife.needsUpdate = true; geo.attributes.aSize.needsUpdate = true;
  });
  return <points geometry={geo} material={mat} frustumCulled={false} renderOrder={3} />;
}
