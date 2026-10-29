// 맨 위 상태 줄: 행사명 · 발표용 화면에 떠 있는 것 · 지금 게임 · 접속 인원
import type { ConnStatus } from '../lib/realtime.ts';
import { useAdmin } from './context.ts';
import { phaseOf, roundTitle, stageLabel, VIEW_LABELS } from './labels.ts';

const CONN: Record<ConnStatus, string> = { online: '연결됨', connecting: '연결 중…', offline: '연결 끊김', denied: '키 오류' };

export function Header({ status }: { status: ConnStatus }) {
  const { view } = useAdmin();
  const r = view.round;
  const shownPrize = view.prizes.find((p) => p.id === view.show.prizeId);
  let screenDetail = '';
  if (view.show.view === 'prize') screenDetail = shownPrize?.name ?? '';
  if (view.show.view === 'round' && r) screenDetail = roundTitle(r);

  return (
    <header className="ad-top">
      <div className="ad-top-title" title={view.settings.title}>
        <span className="ad-top-mark" aria-hidden>
          ✦
        </span>
        {view.settings.title}
      </div>
      <div className="ad-top-item">
        <span className="ad-top-k">발표용 화면</span>
        <span className="ad-top-v">
          <b>{VIEW_LABELS[view.show.view]}</b>
          {screenDetail && <span className="ad-top-detail">{screenDetail}</span>}
        </span>
      </div>
      <div className="ad-top-item">
        <span className="ad-top-k">지금 게임</span>
        {r ? (
          <span className="ad-top-v">
            <b>{roundTitle(r)}</b>
            <span className={`ad-stage ad-stage--${phaseOf(r)}`}>{stageLabel(r.game, r.stage)}</span>
          </span>
        ) : (
          <span className="ad-top-v ad-muted">없음</span>
        )}
      </div>
      <div className="ad-top-stats" title="휴대폰 접속 중 / 입장한 참가자">
        <span className="ad-top-k">접속 / 참가자</span>
        <span className="ad-top-v">
          <b className="ad-top-num">{view.stats.connected}</b>
          <span className="ad-muted"> / </span>
          <b className="ad-top-num">{view.stats.participants}</b>
          <span className="ad-muted">명</span>
        </span>
      </div>
      <div className={`ad-conn ad-conn--${status}`}>
        <span className="ad-conn-dot" aria-hidden />
        {CONN[status]}
      </div>
    </header>
  );
}
