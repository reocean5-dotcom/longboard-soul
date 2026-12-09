import { useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { BufferAttribute, BufferGeometry, Color, DoubleSide, ShaderMaterial, Vector3 } from 'three';
import { runtime } from '../render/runtime';
import { MAX_BREAKERS, WAVE_STRIDE, breakerFields, type BreakerFields } from '../waves/breakerEval';
import { smoothstep, clamp } from '../waves/mathUtil';

/**
 * Visual pitching lip. The physics heightfield cannot overhang, so the throwing lip is drawn as a
 * CPU-built ribbon that starts on the crest of the *same* heightfield and is driven by the same
 * per-wave state (break point, amplitude, Lf, dissipation). Physics feels the lip through
 * lipIntensity / breakingIntensity (tail-stabilisation, whitewater impact), not through this mesh.
 */
const NS = 44; // along the line
const NT = 16; // across the curl
const S0 = -3, S1 = 9;

export interface LipTip { x: number; y: number; z: number; k: number; vz: number }
export const lipTips: LipTip[] = []; // consumed by Spray

function bez(a: number, b: number, c: number, d: number, t: number) {
  const it = 1 - t; return it * it * it * a + 3 * it * it * t * b + 3 * it * t * t * c + t * t * t * d;
}

export function LipMesh() {
  const { geo, mat } = useMemo(() => {
    const g = new BufferGeometry();
    const nv = MAX_BREAKERS * NS * NT;
    g.setAttribute('position', new BufferAttribute(new Float32Array(nv * 3), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(nv * 3), 3));
    g.setAttribute('aData', new BufferAttribute(new Float32Array(nv * 3), 3)); // tau, alpha, curl k
    const idx: number[] = [];
    for (let w = 0; w < MAX_BREAKERS; w++) for (let i = 0; i < NS - 1; i++) for (let j = 0; j < NT - 1; j++) {
      const a = w * NS * NT + i * NT + j, b = a + 1, c = a + NT, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    g.setIndex(idx);
    const m = new ShaderMaterial({
      side: DoubleSide, transparent: true, depthWrite: true,
      uniforms: { uSunDir: { value: new Vector3() }, uSunColor: { value: new Color() }, uSkyTop: { value: new Color() }, uSkyHorizon: { value: new Color() }, uDeep: { value: new Color() }, uShallow: { value: new Color() }, uFog: { value: new Color() }, uTime: { value: 0 } },
      vertexShader: /* glsl */`
        attribute vec3 aData; varying vec3 vData; varying vec3 vN; varying vec3 vW;
        void main(){ vData = aData; vN = normal; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */`
        uniform vec3 uSunDir, uSunColor, uSkyTop, uSkyHorizon, uDeep, uShallow, uFog; uniform float uTime;
        varying vec3 vData; varying vec3 vN; varying vec3 vW;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
        float vn(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x),u.y); }
        void main(){
          vec3 V = normalize(cameraPosition - vW);
          vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
          float fres = 0.02 + 0.98 * pow(1.0 - abs(dot(N, V)), 5.0);
          vec3 R = reflect(-V, N); R.y = abs(R.y);
          vec3 sky = mix(uSkyHorizon, uSkyTop, clamp(R.y * 1.4, 0.0, 1.0));
          float tau = vData.x, k = vData.z;
          // thin water: light shines through the lip (green-blue translucency)
          float back = pow(max(dot(-V, uSunDir), 0.0), 2.0);
          vec3 body = mix(uDeep, uShallow, 0.55 + 0.35 * tau) * (0.6 + 0.4 * max(dot(N, uSunDir), 0.0));
          body += vec3(0.35, 0.8, 0.68) * uSunColor * (0.35 + 0.9 * back) * (0.4 + 0.6 * tau);
          vec3 col = mix(body, sky, fres * 0.8);
          col += uSunColor * pow(max(dot(R, uSunDir), 0.0), 400.0) * 2.0;
          // aeration at the leading edge, more when the lip is pitching hard
          float n = vn(vW.xz * 3.0 + vec2(0.0, uTime * 1.5)) * 0.6 + vn(vW.xy * 7.0 - uTime) * 0.4;
          float foam = smoothstep(0.55, 1.0, tau + n * 0.35 + k * 0.15) * (0.3 + 0.7 * k);
          col = mix(col, vec3(0.97, 0.97, 0.94) * (0.8 + 0.3 * max(uSunDir.y, 0.0)), clamp(foam, 0.0, 1.0));
          float dist = length(cameraPosition - vW);
          col = mix(col, uFog, clamp(1.0 - exp(-dist * 0.0022), 0.0, 1.0));
          float a = vData.y * mix(0.92, 1.0, foam);
          gl_FragColor = vec4(col, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    return { geo: g, mat: m };
  }, []);

  const fields = useMemo<BreakerFields>(() => ({ breaking: 0, whitewater: 0, lip: 0, u: 0, s: 0, Lf: 1, A: 0, inBroken: 0 }), []);
  const ptsZ = useMemo(() => new Float32Array(NT), []);
  const ptsY = useMemo(() => new Float32Array(NT), []);

  useFrame((_, dt) => {
    const sim = runtime.sim, look = runtime.look;
    if (!sim || !look) return;
    const u = mat.uniforms;
    u.uSunDir.value.copy(look.sunDir); u.uSunColor.value.copy(look.sunColor); u.uSkyTop.value.copy(look.skyTop); u.uSkyHorizon.value.copy(look.skyHorizon);
    u.uDeep.value.copy(look.deep); u.uShallow.value.copy(look.shallow); u.uFog.value.copy(look.fog); u.uTime.value += dt;
    const ws = sim.wave, P = ws.packed, g = ws.globals;
    const pos = geo.attributes.position.array as Float32Array;
    const nor = geo.attributes.normal.array as Float32Array;
    const dat = geo.attributes.aData.array as Float32Array;
    lipTips.length = 0;
    for (let w = 0; w < MAX_BREAKERS; w++) {
      const o = w * WAVE_STRIDE;
      const bl = P[o + 3], D = P[o + 7], pd = P[o + 10], xb = P[o + 1], zc = P[o];
      const active = w < ws.activeCount && bl > 0.3 && D > 0.05;
      for (let i = 0; i < NS; i++) {
        const s = S0 + ((S1 - S0) * i) / (NS - 1);
        const x = xb + s * pd;
        let alpha = 0, k = 0, h = 0, Lf = 1, hz = 0;
        if (active) {
          breakerFields(P, o, g, x, zc, fields);
          const brk = smoothstep(0, 4, bl);
          alpha = brk * D * smoothstep(S0, -0.4, s) * (1 - smoothstep(S1 - 3, S1, s)) * clamp(fields.A / 0.12, 0, 1);
          // curl progress: feathering on the shoulder (s large) → fully pitched at the peel front
          k = 1 - smoothstep(-0.5, 7.5, s);
          // collapse behind the peel point
          const collapse = smoothstep(0, -3, s);
          h = ws.heightAt(x, zc);
          hz = ws.heightAt(x, zc - 0.05 * fields.Lf);
          Lf = fields.Lf;
          const A = Math.max(0.05, fields.A);
          const throwD = (0.35 + 1.5 * k) * Lf * (1 - 0.5 * collapse);
          const face = (uu: number) => A * Math.exp(-Math.pow(Math.max(uu, 0) / Lf, 1.25));
          const tipU = throwD;
          const tipY = Math.max(face(tipU) + 0.03 - h + A, A * (1 - 1.05 * k)) - A + h - collapse * 0.4 * A;
          // cubic bezier in (u, y): root on the back of the crest, up and over, down to the tip
          const p0u = -0.2 * Lf, p0y = hz - 0.02;
          const p1u = 0.15 * Lf, p1y = h + A * (0.12 + 0.18 * k);
          const p2u = throwD * 1.05, p2y = h + A * (0.08 + 0.05 * k) - k * k * A * 0.3;
          for (let j = 0; j < NT; j++) {
            const t = j / (NT - 1);
            ptsZ[j] = zc + bez(p0u, p1u, p2u, tipU, t);
            ptsY[j] = bez(p0y, p1y, p2y, tipY, t);
          }
          if (alpha > 0.15 && k > 0.55 && (i & 1) === 0) lipTips.push({ x, y: ptsY[NT - 1], z: ptsZ[NT - 1], k: k * alpha, vz: P[o + 9] });
        }
        for (let j = 0; j < NT; j++) {
          const vi = (w * NS * NT + i * NT + j);
          const t = j / (NT - 1);
          if (!active || alpha < 0.01) { pos[vi * 3] = 0; pos[vi * 3 + 1] = -50; pos[vi * 3 + 2] = 0; dat[vi * 3 + 1] = 0; continue; }
          pos[vi * 3] = x; pos[vi * 3 + 1] = ptsY[j]; pos[vi * 3 + 2] = ptsZ[j];
          // 2D normal of the curve in (z,y)
          const ja = Math.max(0, j - 1), jb = Math.min(NT - 1, j + 1);
          const dz = ptsZ[jb] - ptsZ[ja], dy = ptsY[jb] - ptsY[ja];
          const l = Math.hypot(dz, dy) || 1;
          nor[vi * 3] = 0; nor[vi * 3 + 1] = dz / l; nor[vi * 3 + 2] = -dy / l;
          dat[vi * 3] = t; dat[vi * 3 + 1] = alpha * smoothstep(0, 0.25, t); dat[vi * 3 + 2] = k;
          void h; void Lf;
        }
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.normal.needsUpdate = true;
    geo.attributes.aData.needsUpdate = true;
    geo.computeBoundingSphere();
  });

  return <mesh geometry={geo} material={mat} frustumCulled={false} renderOrder={2} />;
}
