import { useEffect } from 'react';
import { useStore } from './state/store';
import { runtime } from './render/runtime';
import { InputManager } from './controls/InputManager';
import { GameCanvas } from './render/GameCanvas';
import { TitleScreen, SpotsScreen, SetupScreen, BoardRoom, RidesScreen, SettingsScreen } from './ui/Menus';
import { Hud, PauseMenu, DebugPanel } from './ui/Hud';
import { TouchControls, FocusHint } from './ui/TouchControls';

const params = new URLSearchParams(location.search);
const VERIFY = params.get('verify') === 'surface';

export function App() {
  const screen = useStore((s) => s.screen);
  const settings = useStore((s) => s.settings);

  useEffect(() => {
    const im = new InputManager(useStore.getState().settings);
    runtime.input = im;
    im.onAction = (a) => {
      const st = useStore.getState();
      if (st.screen !== 'surf') return;
      if (a === 'camera') st.cycleCamera();
      if (a === 'toggleUI') st.toggleHud();
      if (a === 'pause') { st.setPaused(!st.paused); if (document.pointerLockElement) document.exitPointerLock(); }
    };
    const detach = im.attach(window);
    const f2 = (e: KeyboardEvent) => { if (e.code === 'F2') { e.preventDefault(); useStore.getState().toggleDebug(); } };
    window.addEventListener('keydown', f2);
    // dev/test hooks
    (window as any).__ls = { runtime, store: useStore };
    if (params.get('screen') === 'surf') useStore.getState().setScreen('surf');
    return () => { detach(); window.removeEventListener('keydown', f2); };
  }, []);
  useEffect(() => { runtime.input?.setSettings(settings); }, [settings]);
  useEffect(() => { if (runtime.input) runtime.input.enabled = screen === 'surf'; }, [screen]);

  return (
    <div className="app">
      <GameCanvas verify={VERIFY} />
      {screen === 'title' && <TitleScreen />}
      {screen === 'spots' && <div className="overlay dim"><SpotsScreen /></div>}
      {screen === 'setup' && <div className="overlay dim"><SetupScreen /></div>}
      {screen === 'board' && <div className="overlay dim"><BoardRoom /></div>}
      {screen === 'rides' && <div className="overlay dim"><RidesScreen /></div>}
      {screen === 'settings' && <div className="overlay dim"><SettingsScreen /></div>}
      {screen === 'surf' && <><Hud /><TouchControls /><FocusHint /><PauseMenu /></>}
      <DebugPanel />
    </div>
  );
}
