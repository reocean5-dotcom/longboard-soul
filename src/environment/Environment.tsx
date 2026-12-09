import { useMemo, useEffect, useRef } from 'react';
import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, InstancedMesh, MeshStandardMaterial, Object3D, PlaneGeometry, IcosahedronGeometry, DoubleSide } from 'three';
import { makeLand, scatter, fbm } from './terrain';
import type { SpotConfig } from '../config/spots';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** TEMPORARY ASSET: procedural Batukaras-like surroundings (beach, jungle hills, headland, palms). */
export function Environment({ spot, peelDir, palms = 200 }: { spot: SpotConfig; peelDir: number; palms?: number }) {
  const land = useMemo(() => makeLand(spot, peelDir), [spot, peelDir]);
  const terrain = useMemo(() => {
    const W = 1800, D = 1100, nx = 300, nz = 180;
    const g = new PlaneGeometry(W, D, nx, nz);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, spot.zShore - 120 + D / 2);
    const pos = g.attributes.position as BufferAttribute;
    const col = new Float32Array(pos.count * 3);
    const sand = new Color('#E8DCC5'), wetSand = new Color('#b9a586'), green = new Color('#3d6b34'), dark = new Color('#24452a'), rock = new Color('#6c6a62'), c = new Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const h = land(x, z);
      pos.setY(i, h);
      if (h < 0.4) c.copy(wetSand);
      else if (h < 2.2) c.copy(sand);
      else c.copy(green).lerp(dark, fbm(x * 0.05, z * 0.05));
      // rocky point edges
      const steep = Math.abs(land(x + 1, z) - h) + Math.abs(land(x, z + 1) - h);
      if (steep > 0.9 && h < 12) c.lerp(rock, 0.8);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new BufferAttribute(col, 3));
    g.computeVertexNormals();
    return g;
  }, [land, spot]);

  const palmData = useMemo(() => scatter(palms, 99, (r) => {
    const x = (r() - 0.5) * 900, z = spot.zShore + 8 + r() * 160;
    const h = land(x, z);
    if (h < 1.6 || h > 26) return null;
    return [x, z];
  }), [land, palms, spot]);
  const treeData = useMemo(() => scatter(palms * 3, 7, (r) => {
    const x = (r() - 0.5) * 1300, z = spot.zShore - 60 + r() * 560;
    const h = land(x, z);
    if (h < 6) return null;
    return [x, z];
  }), [land, palms, spot]);

  const { trunkGeo, frondGeo } = useMemo(() => {
    // curved trunk from stacked tapered cylinders
    const parts: BufferGeometry[] = [];
    for (let i = 0; i < 6; i++) {
      const c = new CylinderGeometry(0.16 - i * 0.012, 0.18 - i * 0.012, 1.6, 7);
      c.translate(Math.pow(i / 5, 2) * 1.6, 0.8 + i * 1.55, 0);
      c.rotateZ(-0.03 * i);
      parts.push(c);
    }
    const trunk = mergeGeometries(parts)!;
    const fr: BufferGeometry[] = [];
    for (let k = 0; k < 9; k++) {
      const leaf = new PlaneGeometry(3.2, 0.55, 6, 1);
      const p = leaf.attributes.position as BufferAttribute;
      for (let i = 0; i < p.count; i++) { const x = p.getX(i) + 1.6, w = p.getY(i) * (1 - x / 3.4); p.setXYZ(i, x, -0.11 * x * x, w); }
      leaf.rotateY((k / 9) * Math.PI * 2);
      leaf.translate(1.6, 9.4, 0);
      fr.push(leaf);
    }
    return { trunkGeo: trunk, frondGeo: mergeGeometries(fr)! };
  }, []);

  const trunkRef = useRef<InstancedMesh>(null);
  const frondRef = useRef<InstancedMesh>(null);
  const treeRef = useRef<InstancedMesh>(null);
  useEffect(() => {
    const o = new Object3D();
    palmData.forEach(([x, z], i) => {
      o.position.set(x, land(x, z) - 0.2, z);
      o.rotation.set(0, (i * 2.399) % (Math.PI * 2), 0);
      o.scale.setScalar(0.8 + ((i * 0.618) % 1) * 0.5);
      o.updateMatrix();
      trunkRef.current?.setMatrixAt(i, o.matrix);
      frondRef.current?.setMatrixAt(i, o.matrix);
    });
    treeData.forEach(([x, z], i) => {
      o.position.set(x, land(x, z) + 2, z);
      o.rotation.set(0, i, 0);
      const s = 3 + ((i * 0.37) % 1) * 5;
      o.scale.set(s, s * 0.8, s);
      o.updateMatrix();
      treeRef.current?.setMatrixAt(i, o.matrix);
    });
    for (const r of [trunkRef, frondRef, treeRef]) if (r.current) r.current.instanceMatrix.needsUpdate = true;
  }, [palmData, treeData, land]);

  const mats = useMemo(() => ({
    ground: new MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }),
    trunk: new MeshStandardMaterial({ color: '#7d6a55', roughness: 0.9 }),
    frond: new MeshStandardMaterial({ color: '#4f7f3a', roughness: 0.8, side: DoubleSide }),
    tree: new MeshStandardMaterial({ color: '#2f5a2c', roughness: 0.95, flatShading: true }),
  }), []);
  const blob = useMemo(() => new IcosahedronGeometry(1, 1), []);

  return (
    <group>
      <mesh geometry={terrain} material={mats.ground} receiveShadow />
      <instancedMesh ref={trunkRef} args={[trunkGeo, mats.trunk, palmData.length]} castShadow />
      <instancedMesh ref={frondRef} args={[frondGeo, mats.frond, palmData.length]} castShadow />
      <instancedMesh ref={treeRef} args={[blob, mats.tree, treeData.length]} />
    </group>
  );
}
