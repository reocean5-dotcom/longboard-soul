import { MAX_BREAKERS } from '../waves/breakerEval';
import { MAX_GERSTNER } from '../waves/gerstner';

/**
 * GLSL port of src/waves/gerstner.ts + src/waves/breakerEval.ts. Same constants, same order of
 * operations, same time base (uTime). Packed uniform layout is identical to the CPU Float32Arrays.
 */
export const WAVE_GLSL = /* glsl */ `
#define MAX_G ${MAX_GERSTNER}
#define MAX_B ${MAX_BREAKERS}
uniform vec4 uG[${MAX_GERSTNER * 2}];
uniform vec4 uB[${MAX_BREAKERS * 3}];
uniform vec4 uBG0; // peelLen, behindLen, shoulderLen, pocketLen
uniform vec4 uBG1; // slopeMin, boreSlope, lipLen, -
uniform float uTime;

vec3 gerstnerDisp(vec2 p0, out vec3 nrm) {
  vec3 d = vec3(0.0);
  vec3 n = vec3(0.0, 1.0, 0.0);
  for (int i = 0; i < MAX_G; i++) {
    vec4 a = uG[i * 2];
    vec4 b = uG[i * 2 + 1];
    if (a.w == 0.0) continue;
    float th = a.z * (a.x * p0.x + a.y * p0.y) - b.x * uTime + b.y;
    float c = cos(th), s = sin(th);
    float qa = b.z * a.w;
    d.x += qa * a.x * c;
    d.z += qa * a.y * c;
    d.y += a.w * s;
    float wa = a.z * a.w;
    n.x -= a.x * wa * c;
    n.z -= a.y * wa * c;
    n.y -= b.z * wa * s;
  }
  nrm = n;
  return d;
}

float breakerEta(int i, vec2 p) {
  vec4 A = uB[i * 3];
  vec4 B = uB[i * 3 + 1];
  vec4 C = uB[i * 3 + 2];
  float amp0 = A.z * B.w;
  if (amp0 < 1e-4) return 0.0;
  float u = p.y - A.x;
  float Lb = B.y;
  if (u < -3.5 * Lb || u > 45.0) return 0.0;
  float pd = C.z;
  float along = (p.x - C.x) * pd;
  float s = (p.x - A.y) * pd;
  float bl = A.w;
  float xF = smoothstep(-uBG0.y, 0.0, along) * (1.0 - smoothstep(uBG0.x - 40.0, uBG0.x + 10.0, along));
  if (xF <= 0.0) return 0.0;
  float brk = smoothstep(0.0, 4.0, bl);
  float b = (1.0 - smoothstep(-3.0, 0.5, s)) * smoothstep(-2.0, 1.0, along) * smoothstep(0.0, 3.0, bl);
  float sp = max(s, 0.0);
  float pk = exp(-sp / uBG0.w);
  float sigPre = B.x * (0.85 + 0.15 * exp(-(along / 15.0) * (along / 15.0)));
  float sigma = mix(sigPre, mix(0.55, 1.0, pk), brk);
  float slope = mix(uBG1.x, B.z, sigma);
  slope = mix(slope, uBG1.y, b);
  float Am = amp0 * xF * (1.0 - 0.25 * smoothstep(0.0, uBG0.z, sp) * brk);
  Am = mix(Am, Am * (0.45 + 0.2 * exp(min(s, 0.0) / 15.0)), b);
  float Lf = max(0.25, (0.742 * Am) / slope);
  float tq = (u - 2.2 * Lf - 1.5) / (0.4 * Lb);
  float trough = 0.1 * exp(-tq * tq);
  float f = u >= 0.0 ? exp(-pow(u / Lf, 1.25)) : exp(-(u / Lb) * (u / Lb));
  return Am * (f - trough);
}

// x = whitewater, y = breaking, z = lip
vec3 breakerFoam(int i, vec2 p) {
  vec4 A = uB[i * 3];
  vec4 B = uB[i * 3 + 1];
  vec4 C = uB[i * 3 + 2];
  float amp0 = A.z * B.w;
  if (amp0 < 1e-4) return vec3(0.0);
  float u = p.y - A.x;
  float pd = C.z;
  float along = (p.x - C.x) * pd;
  float s = (p.x - A.y) * pd;
  float bl = A.w;
  float xF = smoothstep(-uBG0.y, 0.0, along) * (1.0 - smoothstep(uBG0.x - 40.0, uBG0.x + 10.0, along));
  float brk = smoothstep(0.0, 4.0, bl);
  float b = (1.0 - smoothstep(-3.0, 0.5, s)) * smoothstep(-2.0, 1.0, along) * smoothstep(0.0, 3.0, bl);
  float sp = max(s, 0.0);
  float D = B.w;
  float Lf = max(0.25, 0.742 * amp0 * xF / max(0.05, mix(uBG1.x, B.z, mix(0.55, 1.0, exp(-sp / uBG0.w)))));
  float qa = (u + 0.2) / (Lf + 0.5);
  float breaking = brk * xF * D * exp(-(s / 3.5) * (s / 3.5)) * exp(-qa * qa) + b * 0.5 * D * xF * exp(-(u / 1.5) * (u / 1.5));
  float ww = b * xF * D * (u < 0.0 ? exp(u / 8.0) : exp(-u / 2.0)) * (0.5 + 0.5 * exp(min(s, 0.0) / 25.0));
  float ul = (u - 0.3 * Lf) / (0.8 * Lf + 0.3);
  float lip = brk * clamp(1.0 - sp / uBG1.z, 0.0, 1.0) * smoothstep(-1.5, 0.0, s) * exp(-ul * ul) * D * xF;
  return vec3(clamp(ww, 0.0, 1.0), clamp(breaking, 0.0, 1.0), lip);
}

float breakersAt(vec2 p) {
  float h = 0.0;
  for (int i = 0; i < MAX_B; i++) h += breakerEta(i, p);
  return h;
}
`;
