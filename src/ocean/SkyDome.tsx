import { useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { BackSide, Color, ShaderMaterial, SphereGeometry, Vector3 } from 'three';
import { SKY_FRAG, SKY_VERT } from '../shaders/oceanShader';
import { runtime } from '../render/runtime';

export function SkyDome() {
  const camera = useThree((s) => s.camera);
  const geo = useMemo(() => new SphereGeometry(1500, 48, 24), []);
  const mat = useMemo(() => new ShaderMaterial({
    uniforms: { uSunDir: { value: new Vector3() }, uSunColor: { value: new Color() }, uSkyTop: { value: new Color() }, uSkyHorizon: { value: new Color() }, uCloud: { value: 0 }, uTime: { value: 0 } },
    vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: BackSide, depthWrite: false,
  }), []);
  useFrame((_, dt) => {
    const look = runtime.look; if (!look) return;
    const u = mat.uniforms;
    u.uSunDir.value.copy(look.sunDir); u.uSunColor.value.copy(look.sunColor); u.uSkyTop.value.copy(look.skyTop); u.uSkyHorizon.value.copy(look.skyHorizon);
    u.uCloud.value = runtime.sim?.wave.session.sky === 'cloudy' ? 1 : 0.15;
    u.uTime.value += dt;
  });
  return <mesh geometry={geo} material={mat} position={camera.position} renderOrder={-1} frustumCulled={false} />;
}
