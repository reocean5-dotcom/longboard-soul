import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { BufferAttribute, BufferGeometry, FloatType, NearestFilter, OrthographicCamera, Points, RGBAFormat, Scene, ShaderMaterial, WebGLRenderTarget } from 'three';
import { WAVE_GLSL } from '../shaders/waveGLSL';
import { makeWaveUniforms, syncWaveUniforms } from '../ocean/oceanUniforms';
import { runtime } from '../render/runtime';
import { mulberry32 } from '../waves/rng';

export interface VerifyResult { samples: number; maxErr: number; meanErr: number; rmsErr: number; times: number[]; ok: boolean; maxHeight: number; breakingSamples: number }

/**
 * ?verify=surface — renders the *GPU* displaced ocean surface (same GLSL as the ocean vertex shader)
 * for N grid points into a float render target, reads it back and compares each displaced point's
 * height with the CPU WaveSystem.heightAt() at the same (x,z,t). Result → window.__verifySurface.
 */
export function VerifySurface({ onResult }: { onResult: (r: VerifyResult) => void }) {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    const sim = runtime.sim; if (!sim) return;
    const N = 1024;
    const rt = new WebGLRenderTarget(N, 1, { type: FloatType, format: RGBAFormat, minFilter: NearestFilter, magFilter: NearestFilter, depthBuffer: false });
    const u = makeWaveUniforms();
    const mat = new ShaderMaterial({
      uniforms: u,
      vertexShader: `${WAVE_GLSL}
        attribute vec2 aP0; attribute float aIdx; varying vec3 vOut;
        void main(){ vec3 gn; vec3 d = gerstnerDisp(aP0, gn); vec2 P = aP0 + d.xz; float h = d.y + breakersAt(P);
          vOut = vec3(P.x, h, P.y); gl_PointSize = 1.0; gl_Position = vec4((aIdx + 0.5) / ${N}.0 * 2.0 - 1.0, 0.0, 0.0, 1.0); }`,
      fragmentShader: `varying vec3 vOut; void main(){ gl_FragColor = vec4(vOut, 1.0); }`,
    });
    const geo = new BufferGeometry();
    const p0 = new Float32Array(N * 2), idx = new Float32Array(N);
    const rnd = mulberry32(42);
    const ws = sim.wave;
    // pick a time when a wave is breaking so the breaker is exercised, then sample around the peak / pocket
    const w0 = ws.setWaves(1)[0];
    const times = [w0.tBreak - 3, w0.tBreak + 4, w0.tBreak + 12];
    geo.setAttribute('position', new BufferAttribute(new Float32Array(N * 3), 3));
    geo.setAttribute('aP0', new BufferAttribute(p0, 2));
    geo.setAttribute('aIdx', new BufferAttribute(idx, 1));
    const pts = new Points(geo, mat); pts.frustumCulled = false;
    const scene = new Scene(); scene.add(pts);
    const cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const out = new Float32Array(N * 4);
    let maxErr = 0, sum = 0, sum2 = 0, n = 0, maxH = 0, brk = 0;
    const savedT = sim.time;
    for (const t of times) {
      ws.update(t);
      const bpx = w0.breakPointX(t);
      const P = new Float32Array(12); w0.pack(t, P, 0);
      for (let i = 0; i < N; i++) {
        idx[i] = i;
        p0[i * 2] = bpx + (rnd() - 0.5) * 60;
        p0[i * 2 + 1] = P[0] + (rnd() - 0.6) * 30;
      }
      geo.attributes.aP0.needsUpdate = true; geo.attributes.aIdx.needsUpdate = true;
      syncWaveUniforms(u as any, ws);
      const prevRT = gl.getRenderTarget();
      gl.setRenderTarget(rt);
      gl.clear();
      gl.render(scene, cam);
      gl.readRenderTargetPixels(rt, 0, 0, N, 1, out);
      gl.setRenderTarget(prevRT);
      for (let i = 0; i < N; i++) {
        const x = out[i * 4], hG = out[i * 4 + 1], z = out[i * 4 + 2];
        if (out[i * 4 + 3] !== 1) continue;
        const hC = ws.heightAt(x, z);
        const e = Math.abs(hG - hC);
        maxErr = Math.max(maxErr, e); sum += e; sum2 += e * e; n++;
        maxH = Math.max(maxH, hC);
        if (hC > 0.3) brk++;
      }
    }
    ws.update(savedT);
    const r: VerifyResult = { samples: n, maxErr, meanErr: sum / Math.max(1, n), rmsErr: Math.sqrt(sum2 / Math.max(1, n)), times, ok: n > N * 2 && maxErr < 0.01, maxHeight: maxH, breakingSamples: brk };
    (window as any).__verifySurface = r;
    console.log('[verify-surface]', JSON.stringify(r));
    onResult(r);
    rt.dispose(); geo.dispose(); mat.dispose();
  }, [gl, onResult]);
  return null;
}
