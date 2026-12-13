// 관리자 화면(/admin). 진행자가 노트북이나 휴대폰에서 상품 소개 · 게임 단계 조작 · 기록 관리를 합니다.
// 큰 “다음 동작” 버튼은 왼쪽 고정 칸(휴대폰은 화면 아래 막대)에 있어 어느 탭에서든, 스크롤해도 같은 자리에 보입니다.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { Ack, AdminCommand, AdminView } from '../../shared/types.ts';
import { serverNow, useRealtime, type Realtime } from '../lib/realtime.ts';
import { forgetAdminKey, randomId, takeAdminKey, windowId } from '../lib/storage.ts';
import { useAutoBackup } from './backup.ts';
import { AdminContext, useAdmin, type AdminApi, type SendOptions, type TabId, type Tone } from './context.ts';
import { Dock } from './Dock.tsx';
import { Header } from './Header.tsx';
import { BUSY_TEXT, formatBytes, formatWhen, isFlow } from './labels.ts';
import LiveTab from './round/LiveTab.tsx';
import DataTab from './tabs/DataTab.tsx';
import ParticipantsTab from './tabs/ParticipantsTab.tsx';
import PrizesTab from './tabs/PrizesTab.tsx';
import QuestionsTab from './tabs/QuestionsTab.tsx';
import SettingsTab from './tabs/SettingsTab.tsx';
import WinsTab from './tabs/WinsTab.tsx';

import { useEdition } from '../lib/theme.ts';
import './admin.css';

// 주소의 ?key=…는 처음 한 번만 읽습니다(StrictMode에서 두 번 불려도 같은 값).
let cachedKey: string | null = null;
const adminKeyOnce = () => (cachedKey ??= takeAdminKey());

export default function AdminApp() {
  const key = adminKeyOnce();
  const rt = useRealtime<AdminView>(() => ({ role: 'admin', key, clientId: windowId() }));
  if (rt.status === 'denied') return <KeyError />;
  if (!rt.view) return <Connecting offline={rt.status === 'offline'} />;
  return <Shell rt={rt} view={rt.view} adminKey={key} />;
}

// ───────────── 접속 전 화면 ─────────────

function KeyError() {
  const [cleared, setCleared] = useState(false);
  return (
    <div className="ad-gate">
      <div className="ad-gate-card">
        <p className="ad-gate-kicker">관리자 화면</p>
        <h1>관리자 키가 맞지 않아요</h1>
        <p>
          서버 로그의 ‘관리자 화면:’ 주소(<code>…/admin?key=…</code>)로 다시 열어 주세요.
        </p>
        <button
          type="button"
          className="ad-btn"
          disabled={cleared}
          onClick={() => {
            forgetAdminKey();
            setCleared(true);
          }}
        >
          {cleared ? '저장된 키를 지웠어요' : '저장된 키 지우기'}
        </button>
      </div>
    </div>
  );
}

function Connecting({ offline }: { offline: boolean }) {
  return (
    <div className="ad-gate">
      <div className="ad-gate-card">
        <p className="ad-gate-kicker">관리자 화면</p>
        <h1>{offline ? '서버에 다시 연결하는 중…' : '서버에 연결하는 중…'}</h1>
        {offline && <p>무료 서버가 잠들어 있었다면 깨어나는 데 30초쯤 걸릴 수 있어요.</p>}
      </div>
    </div>
  );
}

// ───────────── 알림 ─────────────

interface ToastItem {
  id: number;
  text: string;
  tone: Tone;
}

function useToasts() {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const dismiss = useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  const push = useCallback(
    (text: string, tone: Tone = 'error') => {
      const id = ++seq.current;
      setItems((xs) => [...xs.filter((x) => x.text !== text).slice(-3), { id, text, tone }]);
      setTimeout(() => dismiss(id), tone === 'error' ? 8000 : 4000);
    },
    [dismiss],
  );
  return { items, push, dismiss };
}

// ───────────── 본 화면 ─────────────

const TABS: { id: TabId; label: string }[] = [
  { id: 'live', label: '진행' },
  { id: 'prizes', label: '상품' },
  { id: 'people', label: '참가자' },
  { id: 'wins', label: '당첨 · 작은 선물' },
  { id: 'questions', label: '소수의 문 문항' },
  { id: 'settings', label: '설정' },
  { id: 'data', label: '기록 · 데이터' },
];

const TAB_KEY = 'lucky.admin.tab';

function Shell({ rt, view, adminKey }: { rt: Realtime<AdminView>; view: AdminView; adminKey: string }) {
  const [tab, setTab] = useState<TabId>(() => {
    try {
      const saved = sessionStorage.getItem(TAB_KEY) as TabId | null;
      return saved && TABS.some((t) => t.id === saved) ? saved : 'live';
    } catch {
      return 'live';
    }
  });
  const goTab = useCallback((next: TabId) => {
    setTab(next);
    try {
      sessionStorage.setItem(TAB_KEY, next);
    } catch {
      // 기억하지 못해도 괜찮음
    }
  }, []);

  const toasts = useToasts();
  const toast = toasts.push;
  const online = rt.status === 'online';
  const readOnly = !view.control.mine;
  const request = rt.request;

  const viewRef = useRef(view);
  viewRef.current = view;
  const pendingRef = useRef(new Set<string>());
  const [pendingVersion, rerender] = useReducer((n: number) => n + 1, 0);
  const pending = useCallback((key: string) => pendingRef.current.has(key), []);

  const send = useCallback(
    async (cmd: AdminCommand, options: SendOptions = {}): Promise<Ack | null> => {
      const current = viewRef.current;
      if (cmd.type !== 'lock.take' && !current.control.mine) {
        toast('보기 전용 화면이에요. 위의 ‘이 창에서 조작하기’를 먼저 눌러 주세요.', 'error');
        return null;
      }
      const key = options.key ?? (isFlow(cmd) ? 'flow' : cmd.type);
      if (pendingRef.current.has(key)) return null; // 같은 요청을 두 번 보내지 않음
      if (options.confirm && !window.confirm(options.confirm)) return null;
      const rev = current.flowRev; // 누를 때 보고 있던 단계
      pendingRef.current.add(key);
      rerender();
      try {
        let ack = await request('cmd', { id: randomId(), rev, cmd });
        if (!ack.ok && ack.error.startsWith('CONFIRM:')) {
          if (!window.confirm(ack.error.slice('CONFIRM:'.length))) return ack;
          ack = await request('cmd', { id: randomId(), rev, cmd: { ...cmd, force: true } });
        }
        if (!ack.ok && !options.quiet) toast(ack.error, 'error');
        if (ack.ok && options.done) toast(options.done, 'ok');
        return ack;
      } finally {
        pendingRef.current.delete(key);
        rerender();
      }
    },
    [request, toast],
  );

  // 휴대폰에서는 탭 줄이 옆으로 넘어가므로, 고른 탭이 가려져 있으면 보이는 자리로 옮깁니다.
  const tabsRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const bar = tabsRef.current;
    const on = bar?.querySelector<HTMLElement>('.ad-tab.is-on');
    if (!bar || !on || bar.scrollWidth <= bar.clientWidth) return;
    bar.scrollTo({ left: on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2, behavior: 'smooth' });
  }, [tab]);

  useBusyRefresh(view, request);
  const backup = useAutoBackup(view, adminKey, online);

  useEffect(() => {
    document.title = `관리 · ${view.settings.title}`;
  }, [view.settings.title]);
  useEdition(view.settings.edition);

  const api = useMemo<AdminApi>(
    () => ({ view, readOnly, online, adminKey, send, pending, toast, goTab, backup }),
    // 보내는 중인 요청이 바뀌면(pendingVersion) 버튼들이 다시 그려지도록 새 값을 만듭니다.
    [view, readOnly, online, adminKey, send, pending, toast, goTab, backup, pendingVersion],
  );

  return (
    <AdminContext.Provider value={api}>
      <div className={`ad-app${readOnly ? ' is-readonly' : ''}`} data-tab={tab}>
        <Header status={rt.status} />
        {!online && (
          <div className="ad-banner ad-banner--danger" role="alert">
            <strong>서버와 연결이 끊겼어요.</strong> 다시 연결하는 중… 화면은 마지막으로 받은 상태예요.
          </div>
        )}
        {readOnly && <LockBanner />}
        {backup.offer && <RestoreBanner />}
        <div className="ad-body">
          <Dock />
          <main className="ad-main">
            <nav ref={tabsRef} className="ad-tabs" role="tablist" aria-label="관리 메뉴">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.id}
                  className={`ad-tab${tab === t.id ? ' is-on' : ''}`}
                  onClick={() => goTab(t.id)}
                >
                  {t.label}
                  <TabCount tab={t.id} view={view} />
                </button>
              ))}
            </nav>
            <div className="ad-content" key={tab}>
              {tab === 'live' && <LiveTab />}
              {tab === 'prizes' && <PrizesTab />}
              {tab === 'people' && <ParticipantsTab />}
              {tab === 'wins' && <WinsTab />}
              {tab === 'questions' && <QuestionsTab />}
              {tab === 'settings' && <SettingsTab />}
              {tab === 'data' && <DataTab />}
            </div>
          </main>
        </div>
        <div className="ad-toasts" aria-live="polite">
          {toasts.items.map((t) => (
            <button key={t.id} type="button" className={`ad-toast ad-toast--${t.tone}`} onClick={() => toasts.dismiss(t.id)}>
              {t.text}
            </button>
          ))}
        </div>
      </div>
    </AdminContext.Provider>
  );
}

function TabCount({ tab, view }: { tab: TabId; view: AdminView }) {
  let n: string | null = null;
  if (tab === 'prizes') n = String(view.prizes.length);
  if (tab === 'people') n = String(view.participants.length);
  if (tab === 'wins') n = `${view.wins.length}${view.gifts.length ? ` · ${view.gifts.length}` : ''}`;
  if (tab === 'questions') n = String(view.questions.length);
  return n === null ? null : <span className="ad-tab-count">{n}</span>;
}

function LockBanner() {
  const { view, send } = useAdmin();
  return (
    <div className="ad-banner ad-banner--lock" role="status">
      <span>
        <strong>보기 전용 — 다른 창이 조작 중</strong>
        {!view.control.holderOnline && <span className="ad-banner-sub"> (조작하던 창은 지금 닫혀 있어요)</span>}
      </span>
      <button
        type="button"
        className="ad-btn ad-btn--gold"
        onClick={() =>
          void send(
            { type: 'lock.take' },
            {
              key: 'lock',
              confirm: view.control.holderOnline ? '다른 창에서 조작하고 있어요. 이 창으로 조작 권한을 가져올까요? (그 창은 보기 전용이 돼요)' : undefined,
            },
          )
        }
      >
        이 창에서 조작하기
      </button>
    </div>
  );
}

function RestoreBanner() {
  const { view, backup, readOnly, toast } = useAdmin();
  const [busy, setBusy] = useState(false);
  const offer = backup.offer!;
  const joined = view.stats.participants;
  return (
    <div className="ad-banner ad-banner--restore" role="alert">
      <span>
        <strong>서버 기록이 비어 있어요(서버가 다시 시작된 것 같아요).</strong> 이 기기에 저장된 백업({formatWhen(offer.savedAt)}, 참가자{' '}
        {offer.participants}명{offer.rounds ? ` · 게임 ${offer.rounds}회` : ''} · {formatBytes(offer.bytes)})으로 복원할까요?
        {joined > 0 && <span className="ad-banner-sub"> 그사이 새로 입장한 {joined}명은 지워지고 다시 입장해야 해요.</span>}
      </span>
      <span className="ad-banner-actions">
        <button
          type="button"
          className="ad-btn ad-btn--gold"
          disabled={busy || readOnly}
          onClick={async () => {
            setBusy(true);
            const ack = await backup.restoreOffer();
            setBusy(false);
            toast(ack.ok ? '백업으로 복원했어요.' : ack.error, ack.ok ? 'ok' : 'error');
          }}
        >
          {busy ? '복원하는 중…' : '복원'}
        </button>
        <button type="button" className="ad-btn" disabled={busy} onClick={backup.dismiss}>
          무시
        </button>
      </span>
    </div>
  );
}

/**
 * 서버는 연출이 끝나는 순간 관리자 화면을 다시 보내지 않아서, “연출 중…”으로 막힌 동작이 그대로 남을 수 있습니다.
 * 연출이 끝난 뒤에도 그렇게 남아 있으면 아무것도 바꾸지 않는 명령을 보내 새 화면을 받습니다(서버는 명령마다 화면을 다시 보냄).
 */
function useBusyRefresh(view: AdminView, request: Realtime<AdminView>['request']) {
  const stale = view.actions.some((a) => a.disabled === BUSY_TEXT);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => setAttempt(0), [view.busyUntil]);
  useEffect(() => {
    if (!stale || attempt >= 4) return;
    const wait = Math.max(0, view.busyUntil - serverNow()) + 150 + attempt * 600;
    const timer = setTimeout(() => {
      void request('cmd', { id: randomId(), rev: view.flowRev, cmd: { type: 'sound.update' } });
      setAttempt((n) => n + 1);
    }, wait);
    return () => clearTimeout(timer);
  }, [stale, attempt, view.busyUntil, view.flowRev, request]);
}
