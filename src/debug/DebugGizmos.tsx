import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments, Points, PointsMaterial, Color } from 'three';
import { runtime } from '../render/runtime';

const KIND_COLOR: Record<string, string> = { buoy: '#4aa3ff', hydro: '#ffd34a', fin: '#ff6ad5', tail: '#ff5a3c', rider: '#7dff7a', gravity: '#ffffff' };
const MAX = 256;

/** F2 overlay in 3D: force vectors (1 cm per 20 N) and wave sample points coloured by submersion. */
export function DebugGizmos() {
  const { lines, pts } = useMemo(() => {
    const lg = new BufferGeometry();
    lg.setAttribute('position', new BufferAttribute(new Float32Array(MAX * 6), 3));
    lg.setAttribute('color', new BufferAttribute(new Float32Array(MAX * 6), 3));
    const lines = new LineSegments(lg, new LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true }));
    lines.frustumCulled = false; lines.renderOrder = 10;
    const pg = new BufferGeometry();
    pg.setAttribute('position', new BufferAttribute(new Float32Array(64 * 3), 3));
    pg.setAttribute('color', new BufferAttribute(new Float32Array(64 * 3), 3));
    const pts = new Points(pg, new PointsMaterial({ size: 0.07, vertexColors: true, depthTest: false }));
    pts.frustumCulled = false; pts.renderOrder = 10;
    return { lines, pts };
  }, []);
  const c = useMemo(() => new Color(), []);
  useFrame(() => {
    const sim = runtime.sim; if (!sim) return;
    sim.board.collectDebug = true;
    const P = lines.geometry.attributes.position.array as Float32Array;
    const C = lines.geometry.attributes.color.array as Float32Array;
    const F = sim.board.debugForces;
    let n = 0;
    for (const f of F) {
      if (n >= MAX) break;
      const len = f.force.length();
      if (len < 2) continue;
      const s = Math.min(2.5, len / 2000) / len;
      P.set([f.point.x, f.point.y, f.point.z, f.point.x + f.force.x * s, f.point.y + f.force.y * s, f.point.z + f.force.z * s], n * 6);
      c.set(KIND_COLOR[f.kind] ?? '#fff');
      C.set([c.r, c.g, c.b, c.r, c.g, c.b], n * 6);
      n++;
    }
    lines.geometry.setDrawRange(0, n * 2);
    lines.geometry.attributes.position.needsUpdate = true; lines.geometry.attributes.color.needsUpdate = true;
    const PP = pts.geometry.attributes.position.array as Float32Array;
    const PC = pts.geometry.attributes.color.array as Float32Array;
    const S = sim.board.sampleWorld;
    for (let i = 0; i < S.length && i < 64; i++) {
      PP.set([S[i].x, S[i].y, S[i].z], i * 3);
      const sub = sim.board.sampleSub[i];
      c.setRGB(sub > 0 ? 0.2 : 1, sub > 0 ? 0.6 : 1, 1);
      PC.set([c.r, c.g, c.b], i * 3);
    }
    pts.geometry.setDrawRange(0, Math.min(64, S.length));
    pts.geometry.attributes.position.needsUpdate = true; pts.geometry.attributes.color.needsUpdate = true;
  });
  return <group><primitive object={lines} /><primitive object={pts} /></group>;
}
