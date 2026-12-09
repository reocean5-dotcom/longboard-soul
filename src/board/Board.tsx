import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Group, MeshStandardMaterial, MeshPhysicalMaterial } from 'three';
import { runtime } from '../render/runtime';
import { BoardShape } from '../surfboard/BoardGeometry';
import { LOG_9_6 } from '../config/board';
import { buildBoardGeometry, buildFinGeometry, buildStringerGeometry } from './boardMesh';

export function Board() {
  const g = useRef<Group>(null);
  const shape = useMemo(() => new BoardShape(LOG_9_6), []);
  const geo = useMemo(() => buildBoardGeometry(shape), [shape]);
  const str = useMemo(() => buildStringerGeometry(shape), [shape]);
  const fin = useMemo(() => buildFinGeometry(LOG_9_6.finDepth, 0.2), []);
  const mat = useMemo(() => new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.15 }), []);
  const wood = useMemo(() => new MeshStandardMaterial({ color: '#7a4a24', roughness: 0.5 }), []);
  const finMat = useMemo(() => new MeshPhysicalMaterial({ color: '#2f6f6a', roughness: 0.25, transmission: 0, clearcoat: 1 }), []);
  const finX = shape.tailX + LOG_9_6.finFromTail;
  const finY = shape.rocker(shape.xi(finX));
  useFrame(() => {
    if (!g.current) return;
    g.current.matrixAutoUpdate = false;
    g.current.matrix.copy(runtime.boardMatrix);
    g.current.matrixWorldNeedsUpdate = true;
  });
  return (
    <group ref={g}>
      <mesh geometry={geo} material={mat} castShadow receiveShadow />
      <mesh geometry={str} material={wood} />
      <mesh geometry={fin} material={finMat} position={[finX, finY + 0.005, 0]} castShadow />
    </group>
  );
}
