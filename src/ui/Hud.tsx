import { useEffect, useRef, useState } from 'react';
import { useStore, CAMERA_LABEL } from '../state/store';
import { runtime } from '../render/runtime';
import { TUNING, NOSERIDE_WEIGHTS } from '../config/physicsTuning';
import { SettingsScreen } from './Menus';

const TRICK_KO: Record<string, string> = { takeoff: 'Takeoff', trim: 'Trim', stall: 'Stall', cutback: 'Cutback', dropKneeTurn: 'Drop Knee Turn', crossstep: 'Cross Step', hang5: 'Hang Five', hang10: 'Hang Ten', soulArch: 'Soul Arch', kickout: 'Kickout' };

function useTicker(hz = 12) {
  const [, set] = useState(0);
  useEffect(() => { const id = setInterval(() => set((n) => n + 1), 1000 / hz); return () => clearInterval(id); }, [hz]);
}

function hint(): string {
  const sim = runtime.sim; if (!sim) return '';
  const r = sim.rider, k = useStore.getState().settings.keys;
  const key = (c: string) => c.replace(/^Key/, '').replace('ShiftLeft', 'Shift');
  switch (r.state) {
    case 'sitting':
    case 'prone': {
      const ci = r.catchInfo();
      if (ci.cue === 'go') return `지금 ${key(k.paddle)}! 한 번 떼었다가 다시 누르면 일어섭니다`;
      if (ci.cue === 'late') return '너무 가파릅니다 — 늦은 테이크오프는 실패해요';
      if (ci.cue === 'wait') return `파도를 기다리세요 — 해변 쪽을 보고, 가까워지면 ${key(k.paddle)} 패들`;
      if (ci.cue === 'ease') return `파도보다 빨라요 — ${key(k.paddle)}를 잠깐 떼세요`;
      if (ci.cue === 'paddle') return `${key(k.paddle)} 누르고 계속 패들!`;
      if (r.state === 'sitting') return `${key(k.paddle)} 패들링 시작 · ${key(k.left)}/${key(k.right)} 방향`;
      return `${key(k.paddle)} 패들링 · ${key(k.left)}/${key(k.right)} 방향 · ${key(k.stepFwd)}/${key(k.stepBack)} 몸 위치`;
    }
    case 'popup': return '테이크오프!';
    case 'riding': {
      const lead = r.feet.lead().x;
      if (lead > 1.05) return `${key(k.toes)} 발가락 노즈에 걸기 · ${key(k.stepBack)} 뒤로 크로스스텝`;
      return `${key(k.stepFwd)} 크로스스텝 · ${key(k.left)}/${key(k.right)} 레일 · ${key(k.tail)} 테일 · ${key(k.dropKnee)} 드롭니 · ${key(k.arch)} 소울 아치`;
    }
    case 'wipeout': return '와이프아웃';
    case 'recovering': return '보드로 돌아가는 중…';
    case 'kickout': return '킥아웃';
  }
  return '';
}

export function Hud() {
  useTicker(12);
  const visible = useStore((s) => s.hudVisible);
  const camera = useStore((s) => s.camera);
  const settings = useStore((s) => s.settings);
  const [camFlash, setCamFlash] = useState(0);
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } setCamFlash(Date.now()); }, [camera]);
  const sim = runtime.sim;
  if (!sim) return null;
  const r = sim.rider, nr = sim.noseride;
  const lastTrick = sim.tricks.history[sim.tricks.history.length - 1];
  const showTrick = lastTrick && sim.time - lastTrick.t < 2.2;
  const lastEvent = sim.events[sim.events.length - 1];
  const showEvent = lastEvent && sim.time - lastEvent.t < 3 && !sim.riding;
  const camShow = Date.now() - camFlash < 1500;
  return (
    <>
      {camShow && <div className="toast cam">{CAMERA_LABEL[camera]}</div>}
      {visible && (
        <div className="hud">
          {nr.state !== 'none' && (
            <div className={'nose ' + nr.state}>
              <b>{nr.state === 'hang10' ? 'HANG TEN' : 'HANG FIVE'}</b>
              <span>{nr.currentHold.toFixed(1)}s</span>
              <i style={{ width: `${Math.round(nr.stability * 100)}%` }} />
            </div>
          )}
          {showTrick && <div className="toast trick">{TRICK_KO[lastTrick.name] ?? lastTrick.name}</div>}
          {showEvent && <div className="toast event">{lastEvent.text}</div>}
          {(r.state === 'prone' || r.state === 'sitting') && <TakeoffGuide />}
          <div className="hud-bl">
            <div className="hint">{hint()}</div>
            <div className="meters">
              <span>{(sim.board.speed * 3.6).toFixed(0)} km/h</span>
              {sim.riding && <span className="bal"><i style={{ width: `${Math.round(r.balance.stability * 100)}%`, background: r.balance.stability < 0.35 ? '#E5A477' : '#72B8AD' }} /></span>}
              {settings.showScore && sim.riding && <span>체인 {sim.tricks.chain}</span>}
            </div>
          </div>
          <div className="hud-tr">{CAMERA_LABEL[camera]} · C · V 숨기기 · Esc</div>
        </div>
      )}
    </>
  );
}

function TakeoffGuide() {
  const sim = runtime.sim; if (!sim) return null;
  const ci = sim.rider.catchInfo();
  if (ci.cue === 'none') return null;
  const k = useStore.getState().settings.keys.paddle.replace(/^Key/, '');
  const fill = Math.min(1, ci.speedRatio);
  const label = { go: `지금 ${k}!`, late: '늦었어요', wait: `기다리세요 · ${Math.max(0, Math.round(ci.crest - 10))} m`, ease: '너무 빨라요 — 잠깐 쉬기', paddle: ci.catching ? '잡는 중… 계속 패들' : '지금 패들!', none: '' }[ci.cue];
  const cls = { go: 'go', late: 'late', wait: '', ease: 'near', paddle: 'near', none: '' }[ci.cue];
  return (
    <div className={'takeoff ' + cls}>
      <b>{label}</b>
      <div className="tbar"><i style={{ width: `${Math.round(fill * 100)}%` }} /><em style={{ left: `${Math.round(ci.need * 100)}%` }} /></div>
      <span>보드 속도 {Math.round(ci.speedRatio * 100)}% / 파도 속도 (필요 {Math.round(ci.need * 100)}%)</span>
    </div>
  );
}

export function PauseMenu() {
  const paused = useStore((s) => s.paused);
  const setPaused = useStore((s) => s.setPaused);
  const setScreen = useStore((s) => s.setScreen);
  const restart = useStore((s) => s.restart);
  const [settings, setSettings] = useState(false);
  if (!paused) return null;
  if (settings) return <div className="overlay"><SettingsScreen inGame onClose={() => setSettings(false)} /></div>;
  return (
    <div className="overlay">
      <div className="panel pause">
        <h2>일시정지</h2>
        <button className="primary" onClick={() => setPaused(false)}>계속 타기</button>
        <button onClick={() => { runtime.sim?.placeInLineup(); setPaused(false); }}>라인업으로 돌아가기</button>
        <button onClick={() => { restart(); }}>세션 다시 시작</button>
        <button onClick={() => setSettings(true)}>설정</button>
        <button onClick={() => setScreen('title')}>메인 메뉴</button>
        <div className="controls">
          <div><kbd>Space</kbd> 패들링 / 테이크오프</div><div><kbd>W</kbd><kbd>S</kbd> 크로스스텝 (노즈 / 테일)</div>
          <div><kbd>A</kbd><kbd>D</kbd> 방향 · 레일</div><div><kbd>Q</kbd><kbd>E</kbd> 체중 이동</div>
          <div><kbd>Shift</kbd> 테일 하중 / 스톨</div><div><kbd>F</kbd> 노즈에서 발가락 걸기</div>
          <div><kbd>X</kbd> 소울 아치 · <kbd>R</kbd> 드롭니</div><div><kbd>C</kbd> 카메라 · <kbd>V</kbd> UI</div>
        </div>
      </div>
    </div>
  );
}

const f = (n: number, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : 'NaN');

export function DebugPanel() {
  useTicker(10);
  const debug = useStore((s) => s.debug);
  const [, bump] = useState(0);
  if (!debug) return null;
  const sim = runtime.sim; if (!sim) return null;
  const b = sim.board, cw = b.centerWave, r = sim.rider, nr = sim.noseride, e = nr.eval;
  const dom = cw.dominantWave >= 0 ? sim.wave.active[cw.dominantWave] : null;
  const rows: [string, string][] = [
    ['FPS / 프레임', `${f(runtime.fps, 0)} / ${f(runtime.frameMs, 1)} ms`],
    ['물리 스텝', `${sim.hz} Hz · 이번 프레임 ${runtime.stepsLastFrame}회 · 총 ${sim.steps}`],
    ['시간', f(sim.time, 1)],
    ['상태', `${r.state} (${f(r.stateT, 1)}s)`],
    ['파도 단계', dom ? `${dom.spec.id} ${sim.wave.phaseOf(dom)}` : '-'],
    ['속도', `${f(b.speed)} m/s`],
    ['pitch/roll/yaw', `${f(b.pitch * 57.3, 1)}° / ${f(b.roll * 57.3, 1)}° / ${f(b.yaw * 57.3, 0)}°`],
    ['수면 대비 roll', `${f(b.rollRelSurface * 57.3, 1)}°`],
    ['crest / pocket', `${f(cw.crestDistance)} / ${f(cw.pocketDistance)} m`],
    ['face 폭 · 경사', `${f(cw.faceWidth)} m · ${f(cw.waveSlope)}`],
    ['breaking · lip · ww', `${f(cw.breakingIntensity)} · ${f(cw.lipIntensity)} · ${f(cw.whitewaterIntensity)}`],
    ['노즈 여유 / 테일 침수', `${f(b.noseClearance, 3)} m / ${f(b.tailSubmersion)}`],
    ['테일 안정화 힘', `${f(b.tailStabForce, 0)} N`],
    ['레일 / 핀', `${f(b.railEngagement)} / ${f(b.finEngagement)}`],
    ['발 (앞/뒤)', `${f(r.feet.lead().x)} / ${f(r.feet.trail().x)} m · ${r.feet.crossed() ? 'crossed' : ''}`],
    ['COM x/z/h', `${f(r.comX)} / ${f(r.comZ)} / ${f(r.comHeight)}`],
    ['밸런스 margin', `${f(r.balance.margin)} (stab ${f(r.balance.stability)})`],
    ['NoserideStability', `${f(nr.stability)} = pocket ${f(e.pocket)} tail ${f(e.tail)} nose ${f(e.noseClearance)} rail ${f(e.rail)} rel ${f(e.relativeSpeed)} com ${f(e.com)}`],
    ['노즈 상태', `${nr.state} ${nr.phase} · hold ${f(nr.currentHold, 1)}s · best10 ${f(nr.bestHang10, 1)}s`],
    ['NaN 복구', String(b.nanResets)],
  ];
  const keys = Object.keys(TUNING) as (keyof typeof TUNING)[];
  return (
    <div className="debug">
      <table><tbody>{rows.map(([k, v]) => <tr key={k}><td>{k}</td><td>{v}</td></tr>)}</tbody></table>
      <label className="ap"><input type="checkbox" defaultChecked={runtime.autopilot} onChange={(ev) => { runtime.autopilot = ev.target.checked; }} /> 테스트 오토파일럿 (입력 InputState만 사용)</label>
      <div className="legend"><i style={{ background: '#4aa3ff' }} />부력 <i style={{ background: '#ffd34a' }} />수압/항력 <i style={{ background: '#ff6ad5' }} />핀 <i style={{ background: '#ff5a3c' }} />테일 안정화 <i style={{ background: '#7dff7a' }} />라이더</div>
      <details>
        <summary>물리 튜닝</summary>
        {keys.map((k) => (
          <label key={k}>{k}<input type="number" step="any" defaultValue={TUNING[k]} onChange={(ev) => { const v = Number(ev.target.value); if (Number.isFinite(v)) { (TUNING as any)[k] = v; bump((n) => n + 1); } }} /></label>
        ))}
        <b>Noseride weights</b>
        {(Object.keys(NOSERIDE_WEIGHTS) as (keyof typeof NOSERIDE_WEIGHTS)[]).map((k) => (
          <label key={k}>{k}<input type="number" step="0.01" defaultValue={NOSERIDE_WEIGHTS[k]} onChange={(ev) => { const v = Number(ev.target.value); if (Number.isFinite(v)) NOSERIDE_WEIGHTS[k] = v; }} /></label>
        ))}
      </details>
    </div>
  );
}
