import { WAVE_GLSL } from './waveGLSL';

export const OCEAN_VERT = /* glsl */ `
${WAVE_GLSL}
uniform vec2 uCenter;
uniform float uExtent;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vFoam;
varying float vH;
void main() {
  vec2 g = position.xz;
  vec2 ag = abs(g);
  vec2 w = sign(g) * (0.04 * ag + 0.96 * pow(ag, vec2(2.8))) * uExtent;
  vec2 p0 = uCenter + w;
  vec3 gn;
  vec3 d = gerstnerDisp(p0, gn);
  vec2 P = p0 + d.xz;
  float hb = breakersAt(P);
  float e = 0.06;
  float hx = (breakersAt(P + vec2(e, 0.0)) - breakersAt(P - vec2(e, 0.0))) / (2.0 * e);
  float hz = (breakersAt(P + vec2(0.0, e)) - breakersAt(P - vec2(0.0, e))) / (2.0 * e);
  float sx = -gn.x / gn.y + hx;
  float sz = -gn.z / gn.y + hz;
  vNormal = normalize(vec3(-sx, 1.0, -sz));
  vec3 foam = vec3(0.0);
  for (int i = 0; i < MAX_B; i++) foam = max(foam, breakerFoam(i, P));
  vFoam = foam;
  vH = hb;
  vWorld = vec3(P.x, d.y + hb, P.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
}
`;

export const OCEAN_FRAG = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uFog;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform float uTime;
uniform float uChop;
uniform vec4 uDepth; // dShelf, zShelf, slope, dDeep
uniform float uFoamAmount;
uniform float uDetail;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vFoam;
varying float vH;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return s;
}
vec3 skyColor(vec3 d) {
  float t = clamp(d.y * 1.4 + 0.05, 0.0, 1.0);
  vec3 c = mix(uSkyHorizon, uSkyTop, pow(t, 0.7));
  float sd = max(dot(d, uSunDir), 0.0);
  c += uSunColor * (pow(sd, 900.0) * 6.0 + pow(sd, 12.0) * 0.18);
  return c;
}
void main() {
  vec3 V = normalize(cameraPosition - vWorld);
  float dist = length(cameraPosition - vWorld);
  // fine ripples (detail normal), fade with distance
  vec2 q = vWorld.xz;
  float fade = exp(-dist * 0.025) * uDetail;
  vec2 rip = vec2(
    sin(q.x * 3.1 + uTime * 2.3) * 0.5 + sin(q.x * 1.7 - q.y * 2.3 + uTime * 1.7) * 0.5 + (fbm(q * 1.3 + uTime * 0.15) - 0.5),
    cos(q.y * 2.7 - uTime * 2.1) * 0.5 + sin(q.y * 1.3 + q.x * 2.1 + uTime * 1.3) * 0.5 + (fbm(q * 1.3 - uTime * 0.12 + 7.0) - 0.5)
  ) * (0.035 + uChop * 0.12) * fade;
  vec3 N = normalize(vNormal + vec3(rip.x, 0.0, rip.y));
  if (dot(N, V) < 0.0) N = normalize(N + V * (-dot(N, V) + 0.05));
  float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  vec3 R = reflect(-V, N);
  R.y = abs(R.y);
  vec3 refl = skyColor(R);
  // water body: depth-dependent colour, light from the sun penetrating
  float depth = clamp(uDepth.x + uDepth.z * (uDepth.y - vWorld.z), uDepth.x, uDepth.w);
  float shallowF = exp(-depth * 0.35);
  vec3 body = mix(uDeep, uShallow, shallowF * 0.85);
  float diff = max(dot(N, uSunDir), 0.0);
  body *= 0.55 + 0.45 * diff;
  // translucency of the lip / thin crest when looking toward the sun through it
  float thin = clamp(vH / 1.2, 0.0, 1.0);
  float sss = pow(max(dot(V, -uSunDir + N * 0.45), 0.0), 3.0) * thin;
  sss += pow(max(dot(normalize(-V + vec3(0.0, 0.3, 0.0)), uSunDir), 0.0), 4.0) * thin * 0.4;
  body += vec3(0.32, 0.72, 0.64) * sss * 0.9 * uSunColor;
  vec3 col = mix(body, refl, fres);
  // sun glitter
  float spec = pow(max(dot(R, uSunDir), 0.0), 600.0) * 4.0 + pow(max(dot(R, uSunDir), 0.0), 60.0) * 0.12;
  col += uSunColor * spec;
  // foam: whitewater, breaking crest and lip spill, with flowing texture
  vec2 fq = vWorld.xz * vec2(0.9, 1.6) + vec2(0.0, -uTime * 0.6);
  float tex = fbm(fq) * 0.65 + fbm(fq * 3.7 + 3.1) * 0.35;
  float ww = vFoam.x * uFoamAmount;
  float foam = smoothstep(1.0 - ww, 1.0 - ww + 0.35, tex + ww * 0.35);
  foam = max(foam, smoothstep(0.55, 0.95, vFoam.y * (0.6 + tex)) * 0.85);
  foam = max(foam, vFoam.z * smoothstep(0.45, 0.8, tex) * 0.6);
  vec3 foamCol = vec3(0.97, 0.96, 0.93) * (0.75 + 0.35 * diff) + uSunColor * 0.05;
  col = mix(col, foamCol, clamp(foam, 0.0, 1.0));
  // aerial perspective
  float fogF = 1.0 - exp(-dist * 0.0022);
  col = mix(col, uFog, clamp(fogF, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() { vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz); gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }
`;
export const SKY_FRAG = /* glsl */ `
uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uSkyTop; uniform vec3 uSkyHorizon; uniform float uCloud; uniform float uTime;
varying vec3 vDir;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * vnoise(p); p *= 2.05; a *= 0.5; } return s; }
void main() {
  vec3 d = normalize(vDir);
  float t = clamp(d.y * 1.4 + 0.05, 0.0, 1.0);
  vec3 c = mix(uSkyHorizon, uSkyTop, pow(t, 0.7));
  float sd = max(dot(d, uSunDir), 0.0);
  c += uSunColor * (pow(sd, 900.0) * 6.0 + pow(sd, 12.0) * 0.25 + pow(sd, 3.0) * 0.08);
  if (d.y > 0.0) {
    vec2 uv = d.xz / (d.y + 0.15) * 1.2 + vec2(uTime * 0.004, 0.0);
    float cl = smoothstep(0.55 - uCloud * 0.25, 0.85, fbm(uv));
    vec3 cc = mix(vec3(1.0), uSunColor, 0.25) * (0.85 + 0.25 * sd);
    c = mix(c, cc, cl * (0.55 + uCloud * 0.4) * smoothstep(0.0, 0.15, d.y));
  }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
