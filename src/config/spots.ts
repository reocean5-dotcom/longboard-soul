// Spot definitions. These are GAME MODELS inspired by the real breaks, not forecasts or safety info.
export type SpotId = 'batukaras' | 'bali' | 'noosa' | 'waikiki';

export interface SpotConfig {
  id: SpotId;
  name: string;
  country: string;
  blurb: string;
  available: boolean; // only Batukaras is implemented in v0.1
  defaultDirection: 'right' | 'left';
  /** x position where the peak first breaks */
  xPeak: number;
  /** length (m) the break peels before running into the channel */
  peelLen: number;
  /** distance behind the peak over which the swell fades (wraps around the point) */
  behindLen: number;
  /** distance down the line over which the shoulder flattens */
  shoulderLen: number;
  /** e-folding length (m) of the steep pocket ahead of the break point */
  pocketLen: number;
  /** peel speed as a ratio of local wave celerity */
  peelRatio: number;
  /** amplitude of along-the-line speed variation (sections) */
  sectionAmp: number;
  sectionLen: number;
  /** cross-shore bathymetry: depth = clamp(dShelf + slope*(zShelf - z), dShelf, dDeep) */
  depth: { dShelf: number; zShelf: number; slope: number; dDeep: number };
  /** max face slope (rise/run) in the pocket for a waist-high wave */
  slopeMax: number;
  slopeMin: number;
  /** curl length down the line (m): how far ahead of the break point the lip still covers the tail */
  lipLen: number;
  boreSlope: number;
  zSpawn: number;
  zShore: number;
  waterDeep: string;
  waterShallow: string;
}

export const SPOTS: Record<SpotId, SpotConfig> = {
  batukaras: {
    id: 'batukaras', name: 'BATUKARAS', country: 'INDONESIA',
    blurb: '열대 정글과 야자수, 완만하게 길게 이어지는 라이트 포인트 브레이크',
    available: true, defaultDirection: 'right',
    xPeak: 0, peelLen: 230, behindLen: 30, shoulderLen: 70, pocketLen: 9,
    peelRatio: 1.0, sectionAmp: 0.12, sectionLen: 55,
    depth: { dShelf: 0.55, zShelf: 10, slope: 0.05, dDeep: 8 },
    slopeMax: 0.62, slopeMin: 0.1, lipLen: 11, boreSlope: 0.3,
    zSpawn: -170, zShore: 190,
    waterDeep: '#123D49', waterShallow: '#3f9e8c',
  },
  bali: {
    id: 'bali', name: 'BALI', country: 'INDONESIA — BATU BOLONG',
    blurb: '발리 전통 건축과 석양, 변화가 많은 좌우 파도 (준비 중)',
    available: false, defaultDirection: 'left',
    xPeak: 0, peelLen: 120, behindLen: 40, shoulderLen: 45, pocketLen: 6,
    peelRatio: 1.4, sectionAmp: 0.3, sectionLen: 30,
    depth: { dShelf: 0.6, zShelf: 10, slope: 0.06, dDeep: 8 },
    slopeMax: 0.68, slopeMin: 0.1, lipLen: 11, boreSlope: 0.32, zSpawn: -170, zShore: 150,
    waterDeep: '#15485a', waterShallow: '#46a9a0',
  },
  noosa: {
    id: 'noosa', name: 'NOOSA', country: 'AUSTRALIA — FIRST POINT',
    blurb: '국립공원과 에메랄드빛 바다, 길게 이어지는 라이트 포인트 (준비 중)',
    available: false, defaultDirection: 'right',
    xPeak: 0, peelLen: 260, behindLen: 30, shoulderLen: 80, pocketLen: 10,
    peelRatio: 1.2, sectionAmp: 0.1, sectionLen: 60,
    depth: { dShelf: 0.55, zShelf: 10, slope: 0.045, dDeep: 8 },
    slopeMax: 0.6, slopeMin: 0.1, lipLen: 11, boreSlope: 0.3, zSpawn: -170, zShore: 190,
    waterDeep: '#0f4a52', waterShallow: '#3fb3a0',
  },
  waikiki: {
    id: 'waikiki', name: 'WAIKIKI', country: 'HAWAII — DIAMOND HEAD',
    blurb: '다이아몬드 헤드, 완만하고 넓은 클래식 하와이안 롱보드 파도 (준비 중)',
    available: false, defaultDirection: 'right',
    xPeak: 0, peelLen: 150, behindLen: 40, shoulderLen: 90, pocketLen: 12,
    peelRatio: 1.1, sectionAmp: 0.1, sectionLen: 70,
    depth: { dShelf: 0.6, zShelf: 10, slope: 0.035, dDeep: 8 },
    slopeMax: 0.5, slopeMin: 0.1, lipLen: 11, boreSlope: 0.28, zSpawn: -170, zShore: 190,
    waterDeep: '#105466', waterShallow: '#4fc0b8',
  },
};
