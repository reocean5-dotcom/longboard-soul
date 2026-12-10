import { useEffect, useState } from 'react';
import type { Action } from '../config/settings';
import { runtime } from '../render/runtime';

const isTouch = () => typeof window !== 'undefined' && ('ontouchstart' in window || window.matchMedia?.('(pointer: coarse)').matches);

/** A held on-screen button that maps to one bound action. */
function Btn({ a, label, cls = '' }: { a: Action; label: string; cls?: string }) {
  const up = () => runtime.input?.virtualUp(a);
  return (
    <button
      className={'tc-btn ' + cls}
      onPointerDown={(e) => { e.preventDefault(); (e.target as HTMLElement).setPointerCapture?.(e.pointerId); runtime.input?.virtualDown(a); }}
      onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}
      onContextMenu={(e) => e.preventDefault()}
    >{label}</button>
  );
}

/** Touch / mouse buttons for devices without a keyboard (phones, tablets), and as a fallback. */
export function TouchControls() {
  const [show, setShow] = useState(isTouch());
  useEffect(() => { const on = () => setShow(true); window.addEventListener('touchstart', on, { once: true }); return () => window.removeEventListener('touchstart', on); }, []);
  if (!show) return null;
  return (
    <div className="tc">
      <div className="tc-left">
        <Btn a="left" label="◀" cls="big" />
        <Btn a="right" label="▶" cls="big" />
      </div>
      <div className="tc-right">
        <div className="tc-row">
          <Btn a="stepFwd" label="앞으로" />
          <Btn a="stepBack" label="뒤로" />
          <Btn a="toes" label="발가락" />
          <Btn a="tail" label="테일" />
        </div>
        <Btn a="paddle" label="패들 / 일어서기" cls="big wide" />
      </div>
      <div className="tc-top">
        <Btn a="camera" label="카메라" />
        <Btn a="pause" label="일시정지" />
      </div>
    </div>
  );
}

/** Keyboard focus helper: inside an embedded frame the keys only arrive after a click on the game. */
export function FocusHint() {
  const [focused, setFocused] = useState(() => document.hasFocus());
  useEffect(() => {
    const id = setInterval(() => setFocused(document.hasFocus()), 400);
    return () => clearInterval(id);
  }, []);
  if (focused || isTouch()) return null;
  return (
    <button className="focus-hint" onClick={() => { window.focus(); setFocused(document.hasFocus()); }}>
      화면을 한 번 클릭하면 키보드 조작이 켜집니다
    </button>
  );
}
