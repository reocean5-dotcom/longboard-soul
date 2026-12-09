import { useEffect, useState } from 'react';
import { useStore, type Screen } from '../state/store';
import { SPOTS, type SpotId } from '../config/spots';
import { WAVE_SIZES, type WaveSize, type SessionConfig } from '../config/session';
import { LOG_9_6 } from '../config/board';
import { BoardShape, boardVolume } from '../surfboard/BoardGeometry';
import { ACTION_LABEL, DEFAULT_KEYS, type Action, type Quality } from '../config/settings';

function Back({ to = 'title' as Screen }) {
  const setScreen = useStore((s) => s.setScreen);
  return <button className="back" onClick={() => setScreen(to)}>← 뒤로</button>;
}

export function TitleScreen() {
  const setScreen = useStore((s) => s.setScreen);
  const items: [string, string, Screen][] = [
    ['FREE SURF', '바투카라스 · 허리 높이 · 글래시', 'setup'],
    ['SURF SPOTS', '스팟 선택', 'spots'],
    ['BOARD ROOM', "9'6\" 싱글핀 로그", 'board'],
    ['MY RIDES', '라이딩 기록', 'rides'],
    ['SETTINGS', '그래픽 · 조작 · 사운드', 'settings'],
  ];
  return (
    <div className="title">
      <div className="logo"><span>LONGBOARD</span><em>SOUL</em></div>
      <div className="tag">파도 위를 걷는 시간</div>
      <nav className="menu">
        {items.map(([t, d, s]) => (
          <button key={t} onClick={() => setScreen(s)}><b>{t}</b><small>{d}</small></button>
        ))}
      </nav>
      <div className="foot">PC · 키보드 권장 · 설정은 이 브라우저에 저장됩니다</div>
    </div>
  );
}

export function SpotsScreen() {
  const setSession = useStore((s) => s.setSession);
  const setScreen = useStore((s) => s.setScreen);
  return (
    <div className="panel wide">
      <Back />
      <h2>SURF SPOTS</h2>
      <div className="spots">
        {(Object.keys(SPOTS) as SpotId[]).map((id) => {
          const s = SPOTS[id];
          return (
            <button key={id} className={'spot' + (s.available ? '' : ' locked')} disabled={!s.available}
              onClick={() => { setSession({ spot: id }); setScreen('setup'); }}>
              <b>{s.name}</b><small>{s.country}</small>
              <p>{s.blurb}</p>
              <span className="badge">{s.available ? (s.defaultDirection === 'right' ? '라이트 · 포인트' : '레프트') : '준비 중'}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Seg<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="field"><label>{label}</label>
      <div className="seg">{options.map(([v, l]) => <button key={String(v)} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>)}</div>
    </div>
  );
}
function Slider({ label, value, min, max, step, unit, onChange }: { label: string; value: number; min: number; max: number; step: number; unit?: string; onChange: (v: number) => void }) {
  return (
    <div className="field"><label>{label} <span className="val">{value}{unit}</span></label>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

export function SetupScreen() {
  const session = useStore((s) => s.session);
  const setSession = useStore((s) => s.setSession);
  const setScreen = useStore((s) => s.setScreen);
  const restart = useStore((s) => s.restart);
  const spot = SPOTS[session.spot];
  const up = (p: Partial<SessionConfig>) => setSession(p);
  return (
    <div className="panel">
      <Back />
      <h2>{spot.name} <small>{spot.country}</small></h2>
      <Seg<WaveSize> label="파도 크기" value={session.size} onChange={(v) => up({ size: v })}
        options={(Object.keys(WAVE_SIZES) as WaveSize[]).map((k) => [k, WAVE_SIZES[k].ko])} />
      <Seg label="바람 / 수면" value={session.condition} onChange={(v) => up({ condition: v })} options={[['glassy', '글래시'], ['offshore', '오프쇼어'], ['onshore', '온쇼어']]} />
      <Seg label="파도 방향" value={session.direction} onChange={(v) => up({ direction: v })} options={[['default', `기본 (${spot.defaultDirection === 'right' ? '라이트' : '레프트'})`], ['right', '라이트'], ['left', '레프트']]} />
      <Slider label="스웰 주기" value={session.period} min={8} max={18} step={1} unit=" 초" onChange={(v) => up({ period: v })} />
      <Slider label="세트 간격" value={session.setInterval} min={40} max={150} step={5} unit=" 초" onChange={(v) => up({ setInterval: v })} />
      <Slider label="파도 규칙성" value={session.regularity} min={0} max={1} step={0.05} onChange={(v) => up({ regularity: v })} />
      <Seg label="시간대" value={session.timeOfDay} onChange={(v) => up({ timeOfDay: v })} options={[['sunrise', '일출'], ['midday', '한낮'], ['sunset', '일몰']]} />
      <Seg label="하늘" value={session.sky} onChange={(v) => up({ sky: v })} options={[['clear', '맑음'], ['cloudy', '흐림']]} />
      <Seg label="모드" value="solo" onChange={() => {}} options={[['solo', '솔로']]} />
      <button className="primary" onClick={() => { restart(); setScreen('surf'); }}>패들 아웃 →</button>
    </div>
  );
}

export function BoardRoom() {
  const b = LOG_9_6;
  const vol = boardVolume(new BoardShape(b)) * 1000;
  const ft = (m: number) => { const inch = m / 0.0254; return `${Math.floor(inch / 12)}'${(inch % 12).toFixed(0)}"`; };
  return (
    <div className="panel">
      <Back />
      <h2>BOARD ROOM</h2>
      <div className="boardcard">
        <h3>Classic Log 9'6" · 싱글핀</h3>
        <table><tbody>
          <tr><td>길이</td><td>{ft(b.length)} ({b.length.toFixed(3)} m)</td></tr>
          <tr><td>폭</td><td>{(b.width / 0.0254).toFixed(1)}" ({(b.width * 100).toFixed(1)} cm)</td></tr>
          <tr><td>두께</td><td>{(b.thickness / 0.0254).toFixed(2)}"</td></tr>
          <tr><td>부피 (메시 적분)</td><td>{vol.toFixed(1)} L</td></tr>
          <tr><td>노즈 로커 / 테일 로커</td><td>{(b.noseRocker * 100).toFixed(1)} cm / {(b.tailRocker * 100).toFixed(1)} cm</td></tr>
          <tr><td>무게</td><td>{b.mass} kg</td></tr>
          <tr><td>핀</td><td>싱글 {(b.finDepth / 0.0254).toFixed(0)}" · 테일에서 {(b.finFromTail * 100).toFixed(0)} cm</td></tr>
          <tr><td>노즈</td><td>노즈 컨케이브 (노즈라이드 양력 보정)</td></tr>
        </tbody></table>
        <p className="note">무겁고 긴 로그는 회전이 느리지만 트림이 안정적이고, 노즈 컨케이브와 테일 안정화가 노즈라이딩을 가능하게 합니다. 다른 보드는 이후 단계에서 추가됩니다.</p>
      </div>
    </div>
  );
}

export function RidesScreen() {
  const rides = useStore((s) => s.rides);
  const clear = useStore((s) => s.clearRides);
  const total = rides.reduce((a, r) => a + r.duration, 0);
  const longest = rides.reduce((a, r) => Math.max(a, r.duration), 0);
  const h5 = rides.reduce((a, r) => a + r.hang5, 0), h10 = rides.reduce((a, r) => a + r.hang10, 0);
  const best10 = rides.reduce((a, r) => Math.max(a, r.bestHang10 ?? 0), 0);
  const chains = rides.reduce((a, r) => a + r.chain, 0);
  const f = (s: number) => `${s.toFixed(1)}초`;
  return (
    <div className="panel wide">
      <Back />
      <h2>MY RIDES</h2>
      <div className="stats">
        <div><b>{f(total)}</b><small>총 라이딩 시간</small></div>
        <div><b>{f(longest)}</b><small>최장 라이딩</small></div>
        <div><b>{f(h5)}</b><small>Hang Five 누적</small></div>
        <div><b>{f(h10)}</b><small>Hang Ten 누적</small></div>
        <div><b>{f(best10)}</b><small>최장 Hang Ten</small></div>
        <div><b>{rides.length}</b><small>테이크오프 성공</small></div>
        <div><b>{chains}</b><small>트릭 체인</small></div>
      </div>
      <div className="ridelist">
        {rides.length === 0 && <p className="note">아직 기록이 없습니다. FREE SURF에서 첫 파도를 잡아보세요.</p>}
        {[...rides].reverse().slice(0, 40).map((r, i) => (
          <div key={i} className="ride">
            <span>{new Date(r.date).toLocaleString('ko-KR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
            <span>{SPOTS[r.spot as SpotId]?.name ?? r.spot} · {WAVE_SIZES[r.size as WaveSize]?.ko ?? r.size}</span>
            <span>{f(r.duration)}</span><span>H5 {f(r.hang5)}</span><span>H10 {f(r.hang10)}</span><span>{r.end}</span>
          </div>
        ))}
      </div>
      {rides.length > 0 && <button className="ghost" onClick={() => { if (window.confirm('기록을 모두 지울까요?')) clear(); }}>기록 지우기</button>}
    </div>
  );
}

const keyName = (c: string) => c.replace(/^Key/, '').replace(/^Digit/, '').replace('ShiftLeft', 'Shift').replace('Escape', 'Esc').replace('Space', 'Space');

export function SettingsScreen({ inGame = false, onClose }: { inGame?: boolean; onClose?: () => void }) {
  const settings = useStore((s) => s.settings);
  const set = useStore((s) => s.setSettings);
  const [listen, setListen] = useState<Action | null>(null);
  useEffect(() => {
    if (!listen) return;
    const h = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation();
      if (listen !== 'pause' && e.code === 'Escape') { setListen(null); return; }
      const keys = { ...settings.keys };
      // swap if the key is already used
      const other = (Object.keys(keys) as Action[]).find((a) => keys[a] === e.code);
      if (other) keys[other] = keys[listen];
      keys[listen] = e.code;
      set({ keys });
      setListen(null);
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [listen, settings.keys, set]);
  return (
    <div className="panel wide">
      {inGame ? <button className="back" onClick={onClose}>← 돌아가기</button> : <Back />}
      <h2>SETTINGS</h2>
      <div className="cols">
        <div>
          <Seg<Quality> label="그래픽 품질" value={settings.quality} onChange={(v) => set({ quality: v })} options={[['low', '낮음'], ['medium', '보통'], ['high', '높음'], ['ultra', '최고']]} />
          <Seg label="스탠스" value={settings.stance} onChange={(v) => set({ stance: v })} options={[['regular', '레귤러 (왼발 앞)'], ['goofy', '구피 (오른발 앞)']]} />
          <Slider label="카메라 흔들림" value={settings.cameraShake} min={0} max={1} step={0.05} onChange={(v) => set({ cameraShake: v })} />
          <Slider label="마우스 감도" value={settings.mouseSensitivity} min={0.2} max={3} step={0.1} onChange={(v) => set({ mouseSensitivity: v })} />
          <Slider label="음량" value={settings.masterVolume} min={0} max={1} step={0.05} onChange={(v) => set({ masterVolume: v })} />
          <Seg label="물리 갱신" value={settings.physicsHz} onChange={(v) => set({ physicsHz: v })} options={[[120, '120 Hz (권장)'], [60, '60 Hz (저사양)']]} />
          <Seg label="점수 표시" value={settings.showScore ? 1 : 0} onChange={(v) => set({ showScore: v === 1 })} options={[[0, '끄기'], [1, '켜기']]} />
        </div>
        <div>
          <label className="sub">키 설정 <small>(항목을 누른 뒤 새 키 입력)</small></label>
          <div className="keys">
            {(Object.keys(ACTION_LABEL) as Action[]).map((a) => (
              <button key={a} className={listen === a ? 'listening' : ''} onClick={() => setListen(a)}>
                <span>{ACTION_LABEL[a]}</span><kbd>{listen === a ? '…' : keyName(settings.keys[a])}</kbd>
              </button>
            ))}
          </div>
          <button className="ghost" onClick={() => set({ keys: { ...DEFAULT_KEYS } })}>기본 키로 되돌리기</button>
          <p className="note">F2: 디버그 화면 · 마우스 클릭: 시점 회전 (Esc 해제)</p>
        </div>
      </div>
    </div>
  );
}
