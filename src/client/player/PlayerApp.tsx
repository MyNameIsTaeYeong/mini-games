// 참석자 휴대폰 화면(/). 참여만 하는 화면이라 결과 · 순위 · 당첨은 보여 주지 않습니다.
import { useCallback, useEffect, useState } from 'react';
import type { PlayerAction, PlayerView } from '../../shared/types.ts';
import { useRealtime } from '../lib/realtime.ts';
import { storage } from '../lib/storage.ts';
import { session, TOKEN_KEY, type Note, type Send } from './act.ts';
import { DoorPanel } from './DoorPanel.tsx';
import { EnterScreen } from './EnterScreen.tsx';
import { JoinScreen } from './JoinScreen.tsx';
import { LobbyScreen } from './LobbyScreen.tsx';
import { LupiPanel } from './LupiPanel.tsx';
import { NsecDone, NsecPanel } from './NsecPanel.tsx';
import { PlanePanel } from './PlanePanel.tsx';
import { splitDone, StatusScreen } from './ui.tsx';
import { useWakeLock } from './wakeLock.ts';
import { useEdition } from '../lib/theme.ts';
import './player.css';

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
  const { view, status, request } = useRealtime<PlayerView>(() => ({ role: 'player', token: storage.get(TOKEN_KEY) }));
  const send = useCallback(<T,>(action: PlayerAction) => request<T>('act', action), [request]);
  const [note, setNoteState] = useState<Note | null>(savedNote);
  const setNote = useCallback((next: Note | null) => {
    if (next) session.set(NOTE_KEY, JSON.stringify(next));
    else session.remove(NOTE_KEY);
    setNoteState(next);
  }, []);
  useWakeLock();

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
      {(status === 'offline' || status === 'denied') && (
        <div className="pl-offline" role="status">
          <i className="pl-spinner" aria-hidden="true" />
          연결이 끊겼어요. 다시 연결하는 중…
        </div>
      )}
      <main className="pl-main">
        {view ? (
          <Screen view={view} send={send} online={status === 'online'} note={note} onNote={setNote} />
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
  send: Send;
  online: boolean;
  note: Note | null;
  onNote: (note: Note) => void;
}

function Screen({ view, send, online, note, onNote }: ScreenProps) {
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
