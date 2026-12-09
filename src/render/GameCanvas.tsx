import { useEffect, useMemo, useState, useCallback } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ACESFilmicToneMapping, Vector3 } from 'three';
import { useStore } from '../state/store';
import { runtime } from './runtime';
import { SurfSimulation } from '../physics/SurfSimulation';
import { DEFAULT_SESSION } from '../config/session';
import { pocketTrimScenario } from '../debug/scenarios';
import { lookFor } from '../ocean/oceanUniforms';
import { Ocean } from '../ocean/Ocean';
import { SkyDome } from '../ocean/SkyDome';
import { LipMesh } from '../ocean/LipMesh';
import { Spray } from '../ocean/Spray';
import { Board } from '../board/Board';
import { RiderModel } from '../character/RiderModel';
import { Environment } from '../environment/Environment';
import { CameraRig } from '../camera/CameraRig';
import { SimDriver } from './SimDriver';
import { DebugGizmos } from '../debug/DebugGizmos';
import { VerifySurface, type VerifyResult } from '../debug/VerifySurface';
import { QUALITY_PRESET } from '../config/settings';
import { AudioEngine } from '../audio/AudioEngine';

function Lights() {
  const look = runtime.look!;
  const sun = look.sunDir.clone().multiplyScalar(120);
  return (
    <>
      <fog attach="fog" args={[look.fog, 150, 1300]} />
      <hemisphereLight args={[look.skyTop, '#c9b48f', 0.9]} />
      <directionalLight position={sun} color={look.sunColor} intensity={2.2} />
    </>
  );
}

function AudioUpdater({ engine }: { engine: AudioEngine | null }) {
  const camera = useThree((s) => s.camera);
  const right = useMemo(() => new Vector3(), []);
  useFrame(() => {
    if (!engine || !runtime.sim) return;
    right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    engine.update(runtime.sim, camera.position, right, runtime.cameraUnderwater);
  });
  return null;
}

/** Owns the SurfSimulation for the current screen and renders the 3D world. */
export function GameCanvas({ verify }: { verify: boolean }) {
  const screen = useStore((s) => s.screen);
  const session = useStore((s) => s.session);
  const sessionKey = useStore((s) => s.sessionKey);
  const settings = useStore((s) => s.settings);
  const debug = useStore((s) => s.debug);
  const addRide = useStore((s) => s.addRide);
  const inSurf = screen === 'surf';
  const activeSession = inSurf ? session : { ...DEFAULT_SESSION, timeOfDay: 'sunset' as const };
  const [ready, setReady] = useState(0);
  const [verifyResult, setVerifyResult] = useState<VerifyResult | null>(null);
  const [audio, setAudio] = useState<AudioEngine | null>(null);

  // (re)create the simulation for the session
  useEffect(() => {
    const qp = new URLSearchParams(location.search);
    const t0 = Number(qp.get('t') ?? '') || undefined;
    // ?scenario=pocket: the spec-23 reference scenario (already trimming in the pocket) for demos/tests
    const sim = inSurf && qp.get('scenario') === 'pocket'
      ? pocketTrimScenario({ session: activeSession, sAhead: 1, uFrac: 1.1 })
      : new SurfSimulation(activeSession, { hz: settings.physicsHz, stance: settings.stance, startTime: inSurf ? t0 : undefined });
    sim.onRideEnd = (r) => {
      if (!runtime.demo) addRide({ ...r, date: new Date().toISOString(), spot: activeSession.spot, size: activeSession.size });
    };
    runtime.sim = sim;
    runtime.demo = !inSurf;
    runtime.look = lookFor(activeSession.timeOfDay, activeSession.sky, sim.wave.spot.waterDeep, sim.wave.spot.waterShallow);
    setReady((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inSurf, sessionKey, JSON.stringify(activeSession), settings.stance]);
  useEffect(() => { runtime.sim?.setHz(settings.physicsHz); }, [settings.physicsHz]);

  // audio starts on the first user gesture (browser autoplay policy)
  useEffect(() => {
    let eng: AudioEngine | null = null;
    const start = () => { if (eng) return; try { eng = new AudioEngine(useStore.getState().settings.masterVolume); setAudio(eng); } catch { /* no audio */ } };
    window.addEventListener('pointerdown', start, { once: true });
    window.addEventListener('keydown', start, { once: true });
    return () => { window.removeEventListener('pointerdown', start); window.removeEventListener('keydown', start); eng?.dispose(); };
  }, []);
  useEffect(() => { audio?.setVolume(settings.masterVolume); audio?.resume(); }, [audio, settings.masterVolume]);

  const q = QUALITY_PRESET[settings.quality];
  const onVerify = useCallback((r: VerifyResult) => setVerifyResult(r), []);
  if (!runtime.sim || !runtime.look || ready === 0) return null;
  const sim = runtime.sim;
  return (
    <>
      <Canvas
        dpr={[0.5, q.dpr]}
        gl={{ antialias: settings.quality !== 'low', powerPreference: 'high-performance', toneMapping: ACESFilmicToneMapping, toneMappingExposure: runtime.look.exposure, preserveDrawingBuffer: verify }}
        camera={{ fov: 58, near: 0.05, far: 4000, position: [0, 4, -20] }}
        onPointerDown={(e) => { if (inSurf && !useStore.getState().paused) (e.target as HTMLCanvasElement).requestPointerLock?.(); }}
      >
        <SimDriver />
        <CameraRig />
        <Lights />
        <SkyDome />
        <Ocean grid={q.grid} foam={q.foam} />
        <LipMesh />
        <Spray max={q.particles} />
        <Environment spot={sim.wave.spot} peelDir={sim.wave.peelDir} palms={q.palms} />
        <Board />
        <RiderModel />
        {debug && <DebugGizmos />}
        {verify && <VerifySurface onResult={onVerify} />}
        <AudioUpdater engine={audio} />
      </Canvas>
      {verify && (
        <div className="verify-panel" data-testid="verify">
          <b>GPU ↔ CPU 표면 일치 검증</b><br />
          {verifyResult ? (
            <>샘플 {verifyResult.samples}개 · 최대 오차 {(verifyResult.maxErr * 1000).toFixed(3)} mm · 평균 {(verifyResult.meanErr * 1000).toFixed(3)} mm · 최고 높이 {verifyResult.maxHeight.toFixed(2)} m · 결과 {verifyResult.ok ? 'PASS' : 'FAIL'}</>
          ) : '측정 중…'}
        </div>
      )}
    </>
  );
}
