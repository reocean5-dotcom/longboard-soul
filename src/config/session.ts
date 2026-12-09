import type { SpotId } from './spots';

export type WaveSize = 'knee' | 'waist' | 'chest' | 'head' | 'overhead';
export type WaveCondition = 'glassy' | 'offshore' | 'onshore';
export type TimeOfDay = 'sunrise' | 'midday' | 'sunset';
export type Sky = 'clear' | 'cloudy';

export interface SessionConfig {
  spot: SpotId;
  size: WaveSize;
  condition: WaveCondition;
  timeOfDay: TimeOfDay;
  sky: Sky;
  direction: 'default' | 'right' | 'left';
  /** swell period in seconds */
  period: number;
  /** seconds between the start of consecutive sets */
  setInterval: number;
  /** 0 = very irregular, 1 = perfectly regular */
  regularity: number;
  seed: number;
}

export const WAVE_SIZES: Record<WaveSize, { label: string; ko: string; face: number; index: number }> = {
  knee: { label: 'Knee High', ko: '무릎', face: 0.45, index: 0 },
  waist: { label: 'Waist High', ko: '허리', face: 0.9, index: 1 },
  chest: { label: 'Chest High', ko: '가슴', face: 1.25, index: 2 },
  head: { label: 'Head High', ko: '머리', face: 1.65, index: 3 },
  overhead: { label: 'Overhead', ko: '오버헤드', face: 2.2, index: 4 },
};

export const DEFAULT_SESSION: SessionConfig = {
  spot: 'batukaras',
  size: 'waist',
  condition: 'glassy',
  timeOfDay: 'midday',
  sky: 'clear',
  direction: 'default',
  period: 12,
  setInterval: 75,
  regularity: 0.8,
  seed: 20261209,
};
