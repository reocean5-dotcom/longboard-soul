import { useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { BufferAttribute, BufferGeometry, Color, ShaderMaterial, Vector2, Vector3, Vector4, type Mesh } from 'three';
import { OCEAN_FRAG, OCEAN_VERT } from '../shaders/oceanShader';
import { makeWaveUniforms, syncWaveUniforms } from './oceanUniforms';
import { runtime } from '../render/runtime';

/** Grid in [-1,1]^2; the vertex shader warps it radially (dense near the camera) and displaces it
 *  with exactly the same Gerstner + breaker functions the physics samples. */
function makeGrid(n: number) {
  const g = new BufferGeometry();
  const pos = new Float32Array((n + 1) * (n + 1) * 3);
  let k = 0;
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { pos[k++] = (i / n) * 2 - 1; pos[k++] = 0; pos[k++] = (j / n) * 2 - 1; }
  const idx = new Uint32Array(n * n * 6);
  k = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
    idx[k++] = a; idx[k++] = c; idx[k++] = b; idx[k++] = b; idx[k++] = c; idx[k++] = d;
  }
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setIndex(new BufferAttribute(idx, 1));
  return g;
}

export function Ocean({ grid = 320, extent = 900, foam = 1 }: { grid?: number; extent?: number; foam?: number }) {
  const mesh = useRef<Mesh>(null);
  const camera = useThree((s) => s.camera);
  const geo = useMemo(() => makeGrid(grid), [grid]);
  const mat = useMemo(() => {
    const u = {
      ...makeWaveUniforms(),
      uCenter: { value: new Vector2() }, uExtent: { value: extent },
      uSunDir: { value: new Vector3(0, 1, 0) }, uSunColor: { value: new Color() }, uSkyTop: { value: new Color() }, uSkyHorizon: { value: new Color() },
      uFog: { value: new Color() }, uDeep: { value: new Color() }, uShallow: { value: new Color() }, uChop: { value: 0 },
      uDepth: { value: new Vector4() }, uFoamAmount: { value: foam }, uDetail: { value: 1 },
    };
    return new ShaderMaterial({ uniforms: u, vertexShader: OCEAN_VERT, fragmentShader: OCEAN_FRAG });
  }, [extent, foam]);

  useFrame(() => {
    const sim = runtime.sim, look = runtime.look;
    if (!sim || !look) return;
    const u = mat.uniforms as any;
    // render the wave state at the interpolated render time so water and board stay in sync
    syncWaveUniforms(u, sim.wave);
    // snap the grid centre to a coarse step to avoid vertex swimming
    // densest grid where it matters most: around the board (the camera is always close to it in play)
    const step = (extent * 2) / grid * 0.04;
    const fx = runtime.demo ? camera.position.x : runtime.boardPos.x, fz = runtime.demo ? camera.position.z : runtime.boardPos.z;
    u.uCenter.value.set(Math.round(fx / step) * step, Math.round(fz / step) * step);
    u.uSunDir.value.copy(look.sunDir); u.uSunColor.value.copy(look.sunColor);
    u.uSkyTop.value.copy(look.skyTop); u.uSkyHorizon.value.copy(look.skyHorizon); u.uFog.value.copy(look.fog);
    u.uDeep.value.copy(look.deep); u.uShallow.value.copy(look.shallow);
    const c = sim.wave.session.condition;
    u.uChop.value = c === 'glassy' ? 0.05 : c === 'offshore' ? 0.25 : 0.7;
    const d = sim.wave.spot.depth;
    u.uDepth.value.set(d.dShelf, d.zShelf, d.slope, d.dDeep);
  });

  return <mesh ref={mesh} geometry={geo} material={mat} frustumCulled={false} renderOrder={0} />;
}
