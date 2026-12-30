// 참석자 휴대폰 화면(/). 참여만 하는 화면이라 결과 · 순위 · 당첨은 보여 주지 않습니다.
// 파티 경품추첨 버전에서는 누를 것이 없는 동안 휴대폰에서도 중계를 봅니다(live/ — 내 선수 · 내 기록이 가운데).
import { Component, lazy, Suspense, useCallback, useEffect, useState, type ReactNode } from 'react';
import type { PlayerAction, PlayerView } from '../../shared/types.ts';
import { useRealtime } from '../lib/realtime.ts';
import { joinCode, storage } from '../lib/storage.ts';
import { session, TOKEN_KEY, type Note, type Send } from './act.ts';
import { DoorPanel } from './DoorPanel.tsx';
import { EnterScreen } from './EnterScreen.tsx';
import { JoinScreen } from './JoinScreen.tsx';
import { LobbyScreen } from './LobbyScreen.tsx';
import { LupiPanel } from './LupiPanel.tsx';
import { NsecDone, NsecPanel } from './NsecPanel.tsx';
import { PlanePanel } from './PlanePanel.tsx';
import { splitDone, StatusScreen } from './ui.tsx';
import { useLive, type Live } from './useLive.ts';
import { useWakeLock } from './wakeLock.ts';
import { useEdition } from '../lib/theme.ts';
import './player.css';

// 중계 화면은 파티 버전에서만 내려받습니다.
const loadLive = () => import('./live/LiveScreen.tsx');
const LiveScreen = lazy(loadLive);

// 새로고침 뒤에도 “무효” 안내가 이어지도록 탭 저장소에도 둡니다
const NOTE_KEY = 'lucky.nsec.note';

function savedNote(): Note | null {
  try {
    const raw = session.get(NOTE_KEY);
    return raw ? (JSON.parse(raw) as Note) : null;
  } catch {
    return null;
  }
}

export default function PlayerApp() {
  const { view, status, request, socket } = useRealtime<PlayerView>(() => ({ role: 'player', token: storage.get(TOKEN_KEY), code: joinCode() }));
  const send = useCallback(<T,>(action: PlayerAction) => request<T>('act', action), [request]);
  const [note, setNoteState] = useState<Note | null>(savedNote);
  const setNote = useCallback((next: Note | null) => {
    if (next) session.set(NOTE_KEY, JSON.stringify(next));
    else session.remove(NOTE_KEY);
    setNoteState(next);
  }, []);
  useWakeLock();
  const live = useLive(socket);
  const party = view?.edition === 'party';
  useEffect(() => {
    // 게임이 시작될 때 기다리지 않게 미리 받아 둡니다(게임별 장면은 LiveScreen이 이어서 받음).
    if (party) void loadLive().then((m) => m.preload(), () => undefined);
  }, [party]);

  useEffect(() => {
    if (!view) return;
    // 토큰을 들고 접속했는데 입장 화면이 왔다면 전체 초기화로 토큰이 무효가 된 것.
    // 다만 서버가 텅 빈 새 상태(fresh)면 재시작으로 기록이 사라졌을 수 있어, 진행자가 백업을 복원하면 그대로 돌아오도록 토큰을 남겨 둡니다.
    if (view.kind === 'enter' && !view.fresh && storage.get(TOKEN_KEY) !== null) storage.remove(TOKEN_KEY);
    if (view.kind !== 'nsec' && view.kind !== 'done' && note) setNote(null);
  }, [view, note, setNote]);

  const me = view && view.kind !== 'enter' ? view.me : null;
  const brand = view?.brand;
  useEffect(() => {
    if (brand) document.title = brand;
  }, [brand]);
  useEdition(view?.edition);

  return (
    <div className="pl-app respect-reduced-motion">
      <header className="pl-top">
        <span className="pl-brand">
          <i className="pl-brand-mark" aria-hidden="true" />
          {view?.brand ?? '경품 추첨'}
        </span>
        {me && <span className="pl-me">{me.name} 님</span>}
      </header>
      {status === 'offline' && (
        <div className="pl-offline" role="status">
          <i className="pl-spinner" aria-hidden="true" />
          연결이 끊겼어요. 다시 연결하는 중…
        </div>
      )}
      <main className="pl-main">
        {status === 'denied' ? (
          <StatusScreen icon="lock" tone="muted" title="QR로 들어와 주세요" sub="행사장 앞 화면의 QR 코드를 휴대폰 카메라로 찍으면 입장할 수 있어요" />
        ) : view ? (
          <Screen view={view} live={live} send={send} online={status === 'online'} note={note} onNote={setNote} />
        ) : (
          <section className="pl-screen pl-screen--center" aria-busy="true">
            <i className="pl-spinner pl-spinner--lg" aria-hidden="true" />
            <p className="pl-status-sub">연결하는 중…</p>
          </section>
        )}
      </main>
    </div>
  );
}

/** 서버가 다시 시작돼 기록이 비어 있을 때: 진행자가 백업을 복원하면 이 휴대폰은 저절로 원래 참가자로 돌아갑니다 */
function WaitRestore({ send }: { send: Send }) {
  const [enterNow, setEnterNow] = useState(false);
  if (enterNow) return <EnterScreen send={send} />;
  return (
    <StatusScreen icon="clock" tone="muted" title="잠시만 기다려 주세요" sub="서버가 다시 연결돼 기록을 되살리는 중이에요. 복구되면 이 화면이 저절로 바뀌어요.">
      <button type="button" className="pl-btn pl-btn--quiet" onClick={() => setEnterNow(true)}>
        오래 걸리면 새로 입장하기
      </button>
    </StatusScreen>
  );
}

interface ScreenProps {
  view: PlayerView;
  live: Live;
  send: Send;
  online: boolean;
  note: Note | null;
  onNote: (note: Note) => void;
}

/** 중계 화면을 불러오지 못하거나 그리다 오류가 나도 참여는 계속할 수 있게, 원래 안내 화면으로 대신합니다(장면이 바뀌면 다시 그려 봄) */
class LiveBoundary extends Component<{ scene: string; fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    console.error('[휴대폰 중계 오류]', error);
  }
  componentDidUpdate(prev: { scene: string }) {
    if (this.state.failed && prev.scene !== this.props.scene) this.setState({ failed: false });
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** 지금 휴대폰에서 누를 것이 없는 화면(파티 버전에서는 이때 중계를 보여 줌) */
const WATCHING = new Set<PlayerView['kind']>(['lobby', 'done', 'playing', 'closed']);

function Screen(props: ScreenProps) {
  const { view, live, send } = props;
  if (view.mine && live.live && view.kind !== 'enter' && WATCHING.has(view.kind)) {
    const plain = <PlainScreen {...props} />;
    const { show, round } = live.live;
    return (
      <LiveBoundary scene={`${show}-${round?.no ?? 0}-${round?.stage ?? ''}`} fallback={plain}>
        <Suspense fallback={plain}>
          <LiveScreen me={view.me} mine={view.mine} live={live.live} tally={live.tally} send={send} />
        </Suspense>
      </LiveBoundary>
    );
  }
  return <PlainScreen {...props} />;
}

function PlainScreen({ view, send, online, note, onNote }: ScreenProps) {
  switch (view.kind) {
    case 'enter':
      return view.fresh && storage.get(TOKEN_KEY) !== null ? <WaitRestore send={send} /> : <EnterScreen send={send} />;
    case 'lobby':
      return <LobbyScreen me={view.me} send={send} />;
    case 'join':
      return <JoinScreen key={`join-${view.roundNo}`} view={view} send={send} />;
    case 'done': {
      if (note) return <StatusScreen key="note" icon={note.icon} tone={note.icon === 'alert' ? 'warn' : 'muted'} title={note.title} sub="앞 화면을 봐 주세요" />;
      if (view.nsec) return <NsecDone key="nsec-done" record={view.nsec} />;
      const { title, sub } = splitDone(view.text);
      return <StatusScreen key="done" icon="check" title={title} sub={sub} />;
    }
    case 'playing':
      return <StatusScreen key="playing" icon="screen" tone="live" title="게임 진행 중" sub="앞 화면을 봐 주세요" />;
    case 'closed':
      return <StatusScreen key="closed" icon="lock" tone="muted" title="참가가 마감되었습니다" sub="앞 화면을 봐 주세요" />;
    case 'door':
      return <DoorPanel key={`door-${view.roundNo}-${view.q}`} view={view} send={send} />;
    case 'nsec':
      return <NsecPanel key={`nsec-${view.roundNo}-${view.startedAt}`} view={view} send={send} online={online} onNote={onNote} />;
    case 'lupi':
      return <LupiPanel key={`lupi-${view.roundNo}-${view.sub}`} view={view} send={send} />;
    case 'plane':
      return <PlanePanel key={`plane-${view.roundNo}`} view={view} send={send} />;
  }
}
