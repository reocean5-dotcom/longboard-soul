import { create } from 'zustand';
import { DEFAULT_SESSION, type SessionConfig } from '../config/session';
import { loadSettings, saveSettings, type Settings } from '../config/settings';
import type { RideRecord } from '../physics/SurfSimulation';

export type Screen = 'title' | 'spots' | 'setup' | 'board' | 'rides' | 'settings' | 'surf';
export type CameraMode = 'follow' | 'side' | 'pov' | 'drone';
export const CAMERA_LABEL: Record<CameraMode, string> = { follow: 'Follow', side: 'Side Film', pov: 'POV', drone: 'Drone' };

export interface StoredRide extends RideRecord { date: string; spot: string; size: string; }

const RIDES_KEY = 'longboard-soul.rides.v1';
function loadRides(): StoredRide[] { try { return JSON.parse(localStorage.getItem(RIDES_KEY) ?? '[]'); } catch { return []; } }

interface Store {
  screen: Screen;
  setScreen: (s: Screen) => void;
  session: SessionConfig;
  setSession: (p: Partial<SessionConfig>) => void;
  settings: Settings;
  setSettings: (p: Partial<Settings>) => void;
  camera: CameraMode;
  cycleCamera: () => void;
  hudVisible: boolean;
  toggleHud: () => void;
  paused: boolean;
  setPaused: (p: boolean) => void;
  debug: boolean;
  toggleDebug: () => void;
  rides: StoredRide[];
  addRide: (r: StoredRide) => void;
  clearRides: () => void;
  sessionKey: number; // bump to restart the simulation
  restart: () => void;
}

export const useStore = create<Store>((set, get) => ({
  screen: 'title',
  setScreen: (screen) => set({ screen, paused: false }),
  session: { ...DEFAULT_SESSION },
  setSession: (p) => set({ session: { ...get().session, ...p } }),
  settings: loadSettings(),
  setSettings: (p) => { const s = { ...get().settings, ...p }; saveSettings(s); set({ settings: s }); },
  camera: 'follow',
  cycleCamera: () => { const order: CameraMode[] = ['follow', 'side', 'pov', 'drone']; set({ camera: order[(order.indexOf(get().camera) + 1) % order.length] }); },
  hudVisible: true,
  toggleHud: () => set({ hudVisible: !get().hudVisible }),
  paused: false,
  setPaused: (paused) => set({ paused }),
  debug: false,
  toggleDebug: () => set({ debug: !get().debug }),
  rides: loadRides(),
  addRide: (r) => { const rides = [...get().rides, r].slice(-200); try { localStorage.setItem(RIDES_KEY, JSON.stringify(rides)); } catch { /* */ } set({ rides }); },
  clearRides: () => { try { localStorage.removeItem(RIDES_KEY); } catch { /* */ } set({ rides: [] }); },
  sessionKey: 0,
  restart: () => set({ sessionKey: get().sessionKey + 1, paused: false }),
}));
