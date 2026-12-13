// 발표용 화면(/screen). 서버가 보내는 ScreenView에 맞는 장면을 1920×1080 무대에 그립니다.
// 장면은 각각 따로 불러와서(lazy) 한 장면에 문제가 생겨도 다른 장면은 영향을 받지 않습니다.
import { Component, lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import type { ScreenView } from '../../shared/types.ts';
import { useRealtime, type ConnStatus } from '../lib/realtime.ts';
import { forgetAdminKey, takeAdminKey } from '../lib/storage.ts';
import { sfx } from './sfx.ts';
import { Stage } from './Stage.tsx';
import { EditionContext } from './edition.ts';
import { useEdition } from '../lib/theme.ts';

import './screen.css';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 장면 파일을 받다가 잠깐 실패해도(순간 끊김 등) 몇 번 더 시도합니다 */
function retrying<T>(load: () => Promise<T>): () => Promise<T> {
  return async () => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await load();
      } catch (err) {
        if (attempt >= 3) throw err;
        await wait(700 * attempt);
      }
    }
  };
}

const loaders = {
  idle: retrying(() => import('./scenes/IdleScene.tsx')),
  prize: retrying(() => import('./scenes/PrizeScene.tsx')),
  finale: retrying(() => import('./scenes/FinaleScene.tsx')),
  credits: retrying(() => import('./scenes/CreditsScene.tsx')),
  marathon: retrying(() => import('./scenes/marathon/MarathonScene.tsx')),
  door: retrying(() => import('./scenes/door/DoorScene.tsx')),
  nsec: retrying(() => import('./scenes/nsec/NsecScene.tsx')),
  lupi: retrying(() => import('./scenes/lupi/LupiScene.tsx')),
  plane: retrying(() => import('./scenes/plane/PlaneScene.tsx')),
};

const IdleScene = lazy(loaders.idle);
const PrizeScene = lazy(loaders.prize);
const FinaleScene = lazy(loaders.finale);
const CreditsScene = lazy(loaders.credits);
const MarathonScene = lazy(loaders.marathon);
const DoorScene = lazy(loaders.door);
const NsecScene = lazy(loaders.nsec);
const LupiScene = lazy(loaders.lupi);
const PlaneScene = lazy(loaders.plane);

export default function ScreenApp() {
  const [key] = useState(takeAdminKey);
  const rt = useRealtime<ScreenView>(() => ({ role: 'screen', key }));
  const [audioOn, setAudioOn] = useState(false);
  const cursorOn = useCursorActive(2500);
  const offline = useDelayed(rt.status === 'offline', 1200);
  const view = rt.view;
  const brand = view?.brand;
  useEffect(() => {
    if (brand) document.title = `발표 · ${brand}`;
  }, [brand]);
  useEdition(view?.edition);

  // 관리자 화면의 음량 · 음소거를 그대로 따릅니다.
  const volume = view?.sound.volume;
  const muted = view?.sound.muted;
  useEffect(() => {
    if (volume !== undefined && muted !== undefined) sfx.configure({ volume, muted });
  }, [volume, muted]);

  // 관리자가 “시험 재생”을 누르면 숫자가 1씩 올라옵니다.
  const soundTest = view?.soundTest;
  const lastTest = useRef<number | null>(null);
  useEffect(() => {
    if (soundTest === undefined) return;
    if (lastTest.current !== null && soundTest > lastTest.current) sfx.play('chime');
    lastTest.current = soundTest;
  }, [soundTest]);

  // 첫 화면을 받은 뒤 나머지 장면 파일도 미리 받아 둡니다(행사 중 장면이 바뀔 때 바로 뜨게).
  // 개발 모드에서는 고치는 중인 다른 장면의 오류 창이 뜨지 않게 미리 받지 않습니다.
  const ready = Boolean(view);
  useEffect(() => {
    if (!ready || !import.meta.env.PROD) return;
    const timer = setTimeout(() => {
      for (const load of Object.values(loaders)) load().catch(() => undefined);
    }, 2500);
    return () => clearTimeout(timer);
  }, [ready]);

  // F 키: 전체화면 켜고 끄기(한글 입력 상태에서도 되게 키 위치로 확인)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.code === 'KeyF' || e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (rt.status === 'denied') return <KeyError />;

  const start = (fullscreen: boolean) => {
    // 전체화면은 누른 순간 안에서 요청해야 브라우저가 허락합니다.
    if (fullscreen) toggleFullscreen(true);
    void sfx.unlock();
    setAudioOn(true);
  };

  return (
    <div className={cursorOn ? 'sc-root sc-cursor' : 'sc-root'}>
      <Stage>
        {view ? (
          <EditionContext.Provider value={view.edition}>
            <SceneSwitch view={view} />
          </EditionContext.Provider>
        ) : (
          <div className="sc-connecting">연결하는 중…</div>
        )}
      </Stage>
      <Stage overlay>
        {offline && (
          <div className="sc-offline" role="status">
            <span className="sc-offline-dot" />
            서버와 다시 연결하는 중…
          </div>
        )}
        {cursorOn && audioOn && <OperatorBar />}
      </Stage>
      {!audioOn && <AudioGate title={view?.title ?? null} brand={view?.brand ?? null} status={rt.status} onStart={start} />}
    </div>
  );
}

function SceneSwitch({ view }: { view: ScreenView }) {
  let scene: ReactNode;
  let key: string = view.view;
  switch (view.view) {
    case 'idle':
      scene = <IdleScene view={view} round={null} />;
      break;
    case 'prize':
      key = `prize-${view.prize?.id}`;
      scene = <PrizeScene view={view} round={null} />;
      break;
    case 'finale':
      scene = <FinaleScene view={view} round={null} />;
      break;
    case 'credits':
      scene = <CreditsScene view={view} round={null} />;
      break;
    case 'round': {
      const r = view.round;
      if (!r) {
        scene = <IdleScene view={view} round={null} />;
        break;
      }
      key = `${r.game}-${r.no}`;
      scene =
        r.game === 'marathon' ? <MarathonScene view={view} round={r} />
        : r.game === 'door' ? <DoorScene view={view} round={r} />
        : r.game === 'nsec' ? <NsecScene view={view} round={r} />
        : r.game === 'lupi' ? <LupiScene view={view} round={r} />
        : <PlaneScene view={view} round={r} />;
      break;
    }
  }
  return (
    <SceneBoundary key={key} view={view}>
      <Suspense fallback={<SceneLoading />}>
        <div className="sc-scene">{scene}</div>
      </Suspense>
    </SceneBoundary>
  );
}

interface BoundaryState {
  error: Error | null;
  tries: number;
}

/** 장면 하나가 오류를 내면 그 장면만 잠시 대기 화면으로 바꾸고, 새 상태가 오거나 몇 초 뒤 다시 그려 봅니다 */
class SceneBoundary extends Component<{ children: ReactNode; view: ScreenView }, BoundaryState> {
  state: BoundaryState = { error: null, tries: 0 };
  private timer: ReturnType<typeof setTimeout> | undefined;

  static getDerivedStateFromError(error: Error): Partial<BoundaryState> {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('[장면 오류]', error);
    clearTimeout(this.timer);
    this.timer = setTimeout(this.retry, Math.min(15_000, 3000 * 2 ** this.state.tries));
  }

  componentDidUpdate(prev: { view: ScreenView }) {
    if (this.state.error && prev.view !== this.props.view) this.retry();
  }

  componentWillUnmount() {
    clearTimeout(this.timer);
  }

  retry = () => {
    clearTimeout(this.timer);
    this.setState((s) => ({ error: null, tries: s.tries + 1 }));
  };

  render() {
    if (this.state.error) {
      return (
        <div className="sc-fallback">
          <p className="sc-fallback-title">잠시만 기다려 주세요</p>
          <p className="sc-fallback-text">화면을 다시 그리고 있어요</p>
          <button type="button" className="sc-retry" onClick={this.retry}>
            지금 다시 그리기
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

/** 장면 파일을 받는 동안: 금방 끝나면 아무것도 보이지 않고, 오래 걸릴 때만 은은하게 표시 */
function SceneLoading() {
  return (
    <div className="sc-loading" aria-label="불러오는 중">
      <span />
      <span />
      <span />
    </div>
  );
}

function AudioGate({ title, brand, status, onStart }: { title: string | null; brand: string | null; status: ConnStatus; onStart: (fullscreen: boolean) => void }) {
  const statusText = status === 'online' ? '서버에 연결됐어요' : status === 'offline' ? '서버에 다시 연결하는 중…' : '서버에 연결하는 중…';
  return (
    <div className="sc-gate">
      <Stage overlay>
        <div className="sc-gate-card" role="dialog" aria-label="발표용 화면 시작">
          <p className="sc-gate-kicker">발표용 화면</p>
          <p className="sc-gate-title">{title || brand || '경품 추첨'}</p>
          <p className="sc-gate-text">프로젝터 화면으로 창을 옮긴 다음 시작해 주세요.</p>
          <button type="button" className="sc-gate-main" autoFocus onClick={() => onStart(true)}>
            음향 켜고 전체화면으로 시작
          </button>
          <button type="button" className="sc-gate-sub" onClick={() => onStart(false)}>
            음향만 켜기
          </button>
          <p className="sc-gate-hint">전체화면은 언제든 F 키로 켜고 끌 수 있어요.</p>
          <p className={`sc-gate-status is-${status}`}>
            <span className="sc-gate-dot" />
            {statusText}
          </p>
        </div>
      </Stage>
    </div>
  );
}

/** 마우스를 움직였을 때만 잠깐 보이는 진행자용 단추 */
function OperatorBar() {
  const full = Boolean(document.fullscreenElement);
  const soundOk = sfx.unlocked;
  return (
    <div className="sc-opbar">
      <button type="button" onClick={() => toggleFullscreen()}>
        {full ? '전체화면 끄기' : '전체화면'} <kbd>F</kbd>
      </button>
      {!soundOk && (
        <button type="button" className="is-warn" onClick={() => void sfx.unlock()}>
          음향 다시 켜기
        </button>
      )}
    </div>
  );
}

function KeyError() {
  return (
    <div className="sc-root sc-cursor">
      <Stage>
        <div className="sc-keyerror">
          <h1>관리자 키가 맞지 않아요</h1>
          <p>
            서버 로그의 “발표용 화면:” 줄에 있는 주소(…/screen?key=…)로
            <br />
            다시 열어 주세요.
          </p>
          <button
            type="button"
            onClick={() => {
              forgetAdminKey();
              location.reload();
            }}
          >
            저장된 키 지우고 새로고침
          </button>
        </div>
      </Stage>
    </div>
  );
}

/** 마우스를 움직이면 잠깐 커서를 보여 주고, 가만히 있으면 숨깁니다(프로젝터 화면에 커서가 남지 않게) */
function useCursorActive(ms: number): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wake = () => {
      setOn(true);
      clearTimeout(timer);
      timer = setTimeout(() => setOn(false), ms);
    };
    window.addEventListener('mousemove', wake);
    window.addEventListener('mousedown', wake);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('mousemove', wake);
      window.removeEventListener('mousedown', wake);
    };
  }, [ms]);
  return on;
}

/** 짧게 깜빡이는 끊김은 무시하고, 일정 시간 이어질 때만 true */
function useDelayed(flag: boolean, ms: number): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!flag) {
      setOn(false);
      return;
    }
    const timer = setTimeout(() => setOn(true), ms);
    return () => clearTimeout(timer);
  }, [flag, ms]);
  return on;
}

function toggleFullscreen(on?: boolean) {
  const el = document.documentElement;
  const isOn = Boolean(document.fullscreenElement);
  const want = on ?? !isOn;
  if (want && !isOn) el.requestFullscreen?.().catch(() => undefined);
  else if (!want && isOn) document.exitFullscreen?.().catch(() => undefined);
}
