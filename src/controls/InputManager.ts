import { emptyInput, type InputState } from './InputState';
import type { Action, Settings } from '../config/settings';

/** Keyboard (+ optional gamepad) → InputState. Bindings come from Settings (remappable). */
export class InputManager {
  private down = new Set<string>();
  private pressed = new Set<string>();
  private codeToAction = new Map<string, Action>();
  onAction?: (a: Action) => void;
  mouseDX = 0; mouseDY = 0;
  enabled = true;

  constructor(private settings: Settings) { this.rebuild(); }
  setSettings(s: Settings) { this.settings = s; this.rebuild(); }
  private rebuild() {
    this.codeToAction.clear();
    for (const [a, code] of Object.entries(this.settings.keys)) this.codeToAction.set(code, a as Action);
    // both shift keys act as "tail"
    if (this.settings.keys.tail === 'ShiftLeft') this.codeToAction.set('ShiftRight', 'tail');
  }

  attach(target: Window) {
    const kd = (e: KeyboardEvent) => {
      this.sawKey = true;
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const a = this.codeToAction.get(e.code);
      if (!a && e.code !== 'F2') return;
      if (a && ['paddle', 'stepFwd', 'stepBack', 'left', 'right', 'tail'].includes(a)) e.preventDefault();
      if (!this.down.has(e.code)) this.pressed.add(e.code);
      this.down.add(e.code);
      if (a && !e.repeat && ['camera', 'toggleUI', 'pause'].includes(a)) this.onAction?.(a);
    };
    const ku = (e: KeyboardEvent) => { this.down.delete(e.code); };
    const blur = () => { this.down.clear(); };
    const mm = (e: MouseEvent) => { if (document.pointerLockElement) { this.mouseDX += e.movementX; this.mouseDY += e.movementY; } };
    target.addEventListener('keydown', kd);
    target.addEventListener('keyup', ku);
    target.addEventListener('blur', blur);
    target.addEventListener('mousemove', mm);
    return () => { target.removeEventListener('keydown', kd); target.removeEventListener('keyup', ku); target.removeEventListener('blur', blur); target.removeEventListener('mousemove', mm); };
  }

  /** On-screen (touch) buttons press the same bound keys as the keyboard. */
  virtualDown(a: Action) {
    const code = this.settings.keys[a];
    if (!this.down.has(code)) this.pressed.add(code);
    this.down.add(code);
    if (['camera', 'toggleUI', 'pause'].includes(a)) this.onAction?.(a);
  }
  virtualUp(a: Action) { this.down.delete(this.settings.keys[a]); }
  /** true once any key has reached this page (keyboard focus is inside the game) */
  sawKey = false;

  private isDown(a: Action) { const c = this.settings.keys[a]; return this.down.has(c) || (a === 'tail' && this.down.has('ShiftRight')); }
  private wasPressed(a: Action) { return this.pressed.has(this.settings.keys[a]); }

  /** Snapshot for this frame. Edge-triggered flags are consumed. */
  poll(): InputState {
    const s = emptyInput();
    if (!this.enabled) { this.pressed.clear(); return s; }
    s.paddle = this.isDown('paddle');
    s.paddlePressed = this.wasPressed('paddle');
    s.stepFwd = this.isDown('stepFwd');
    s.stepBack = this.isDown('stepBack');
    s.turn = (this.isDown('right') ? 1 : 0) - (this.isDown('left') ? 1 : 0);
    s.lean = (this.isDown('leanRight') ? 1 : 0) - (this.isDown('leanLeft') ? 1 : 0);
    s.tail = this.isDown('tail');
    s.toesPressed = this.wasPressed('toes');
    s.arch = this.isDown('arch');
    s.dropKnee = this.isDown('dropKnee');
    // gamepad (analog weight shift) – optional, first pad only
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
    const p = pads && pads[0];
    if (p) {
      const ax = p.axes[0] ?? 0, ay = p.axes[1] ?? 0, rx = p.axes[2] ?? 0;
      if (Math.abs(ax) > 0.12) s.turn = ax;
      if (Math.abs(rx) > 0.12) s.lean = rx;
      if (ay < -0.6) s.stepFwd = true;
      if (ay > 0.6) s.stepBack = true;
      if (p.buttons[0]?.pressed) { s.paddle = true; }
      if (p.buttons[2]?.pressed) s.toesPressed = true;
      if (p.buttons[6]?.pressed) s.tail = true;
    }
    this.pressed.clear();
    return s;
  }
}
