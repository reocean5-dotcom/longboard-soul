import type { Stance } from '../rider/FootPlacementSystem';

export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export type Action = 'paddle' | 'stepFwd' | 'stepBack' | 'left' | 'right' | 'leanLeft' | 'leanRight' | 'tail' | 'toes' | 'arch' | 'dropKnee' | 'camera' | 'toggleUI' | 'pause';

export const ACTION_LABEL: Record<Action, string> = {
  paddle: '패들링 / 테이크오프', stepFwd: '노즈 방향 크로스스텝', stepBack: '테일 방향 크로스스텝', left: '보드 방향·레일 (왼쪽)', right: '보드 방향·레일 (오른쪽)',
  leanLeft: '체중 이동 (왼쪽)', leanRight: '체중 이동 (오른쪽)', tail: '테일 하중 / 스톨', toes: '노즈에서 발 위치 조절', arch: '소울 아치', dropKnee: '드롭니',
  camera: '카메라 전환', toggleUI: 'UI 표시 / 숨기기', pause: '일시정지',
};

export const DEFAULT_KEYS: Record<Action, string> = {
  paddle: 'Space', stepFwd: 'KeyW', stepBack: 'KeyS', left: 'KeyA', right: 'KeyD', leanLeft: 'KeyQ', leanRight: 'KeyE', tail: 'ShiftLeft',
  toes: 'KeyF', arch: 'KeyX', dropKnee: 'KeyR', camera: 'KeyC', toggleUI: 'KeyV', pause: 'Escape',
};

export interface Settings {
  quality: Quality;
  stance: Stance;
  cameraShake: number; // 0..1
  masterVolume: number;
  physicsHz: 120 | 60;
  keys: Record<Action, string>;
  showScore: boolean;
  mouseSensitivity: number;
}

export const DEFAULT_SETTINGS: Settings = {
  quality: 'high', stance: 'regular', cameraShake: 0.4, masterVolume: 0.8, physicsHz: 120, keys: { ...DEFAULT_KEYS }, showScore: false, mouseSensitivity: 1,
};

const KEY = 'longboard-soul.settings.v1';
export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULT_SETTINGS);
    const s = JSON.parse(raw);
    return { ...structuredClone(DEFAULT_SETTINGS), ...s, keys: { ...DEFAULT_KEYS, ...(s.keys ?? {}) } };
  } catch { return structuredClone(DEFAULT_SETTINGS); }
}
export function saveSettings(s: Settings) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* ignore */ } }

export const QUALITY_PRESET: Record<Quality, { grid: number; dpr: number; foam: number; particles: number; palms: number; shadows: boolean }> = {
  low: { grid: 160, dpr: 0.75, foam: 0.8, particles: 400, palms: 60, shadows: false },
  medium: { grid: 256, dpr: 1, foam: 1, particles: 900, palms: 120, shadows: false },
  high: { grid: 360, dpr: 1.25, foam: 1, particles: 1600, palms: 200, shadows: true },
  ultra: { grid: 480, dpr: 2, foam: 1, particles: 2600, palms: 320, shadows: true },
};
