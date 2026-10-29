// 왼쪽 고정 칸: 큰 “다음 동작” 버튼, 다른 동작, 상품별 진행
import type { AdminAction } from '../../shared/types.ts';
import { GAME_NAMES } from '../../shared/games.ts';
import { serverNow } from '../lib/realtime.ts';
import { useAdmin } from './context.ts';
import { BUSY_TEXT, formatWhen } from './labels.ts';
import { Meter, useAfter } from './ui.tsx';

export function Dock() {
  return (
    <aside className="ad-dock" aria-label="진행 조작">
      <NextAction />
      <OtherActions />
      <PrizeProgress />
      <BackupNote />
    </aside>
  );
}

function NextAction() {
  const { view, readOnly, online, send, pending } = useAdmin();
  const primary = view.actions.find((a) => a.primary) ?? null;
  const settled = useAfter(view.busyUntil);
  const sending = pending('flow');

  let reason: string | undefined;
  if (!primary) reason = '지금 누를 수 있는 동작이 없어요';
  else if (readOnly) reason = '보기 전용 화면이에요';
  else if (!online) reason = '서버와 연결이 끊겨 있어요';
  else if (!settled) reason = BUSY_TEXT;
  else if (primary.disabled === BUSY_TEXT) reason = '연출이 끝났어요. 잠시만요…';
  else reason = primary.disabled;
  const blocked = Boolean(reason) || sending;

  return (
    <section className="ad-next-wrap">
      <div className="ad-kicker">다음 동작</div>
      <button
        type="button"
        className={`ad-next${primary?.danger ? ' is-danger' : ''}${sending ? ' is-sending' : ''}`}
        disabled={blocked}
        onClick={() => primary && void send(primary.cmd, { confirm: primary.confirm })}
      >
        <span className="ad-next-label">{sending ? '보내는 중…' : (primary?.label ?? '없음')}</span>
        {!settled && (
          <span
            key={view.busyUntil}
            className="ad-next-busy"
            style={{ animationDuration: `${Math.max(0, view.busyUntil - serverNow())}ms` }}
            aria-hidden
          />
        )}
      </button>
      {reason && primary && <p className={`ad-next-reason${!settled ? ' is-busy' : ''}`}>{reason}</p>}
    </section>
  );
}

function OtherActions() {
  const { view, readOnly, online, send, pending } = useAdmin();
  const others = view.actions.filter((a) => !a.primary);
  if (others.length === 0) return null;
  const normal = others.filter((a) => !a.danger);
  const danger = others.filter((a) => a.danger);
  const button = (a: AdminAction) => (
    <button
      key={`${a.label}|${JSON.stringify(a.cmd)}`}
      type="button"
      className={`ad-btn ad-act${a.danger ? ' ad-btn--danger' : ''}`}
      disabled={readOnly || !online || Boolean(a.disabled) || pending('flow')}
      title={a.disabled}
      onClick={() => void send(a.cmd, { confirm: a.confirm })}
    >
      {a.label}
    </button>
  );
  return (
    <section className="ad-dock-sec">
      <div className="ad-kicker">다른 동작</div>
      <div className="ad-acts">{normal.map(button)}</div>
      {danger.length > 0 && <div className="ad-acts ad-acts--danger">{danger.map(button)}</div>}
    </section>
  );
}

function PrizeProgress() {
  const { view } = useAdmin();
  const total = view.prizes.reduce((n, p) => n + p.quantity, 0);
  const given = view.prizes.reduce((n, p) => n + (p.quantity - p.remaining), 0);
  const current = view.round?.prizeId ?? null;
  const shown = view.show.view === 'prize' ? view.show.prizeId : null;
  return (
    <section className="ad-dock-sec">
      <div className="ad-kicker">
        상품 진행
        <span className="ad-kicker-meta">
          당첨 {given}/{total}
          {view.gifts.length > 0 && ` · 작은 선물 ${view.gifts.length}`}
        </span>
      </div>
      <ul className="ad-pp">
        {view.prizes.map((p) => (
          <li key={p.id} className={`ad-pp-item${p.id === current ? ' is-current' : ''}${p.id === shown ? ' is-shown' : ''}${p.remaining === 0 ? ' is-done' : ''}`}>
            <div className="ad-pp-row">
              <span className="ad-pp-name" title={p.name}>
                {p.name}
              </span>
              <span className="ad-pp-count" title="남은 수량 / 전체 수량">
                남은 <b>{p.remaining}</b>/{p.quantity}
              </span>
            </div>
            <Meter value={p.quantity ? (p.quantity - p.remaining) / p.quantity : 0} tone={p.remaining === 0 ? 'green' : 'gold'} />
            <div className="ad-pp-game">
              {GAME_NAMES[p.game]}
              {p.id === shown && <span className="ad-pp-flag">소개 중</span>}
              {p.id === current && p.id !== shown && <span className="ad-pp-flag">게임</span>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function BackupNote() {
  const { backup, goTab } = useAdmin();
  return (
    <button type="button" className="ad-dock-backup" onClick={() => goTab('data')} title="기록 · 데이터 탭에서 내보내기 · 복원">
      {backup.error ? (
        <span className="ad-dock-backup-err">자동 백업 실패 — {backup.error}</span>
      ) : backup.last ? (
        <>이 노트북에 자동 백업 {formatWhen(backup.last.savedAt)}</>
      ) : (
        <>자동 백업 대기 중</>
      )}
    </button>
  );
}
