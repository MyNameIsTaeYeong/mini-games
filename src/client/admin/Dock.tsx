// 왼쪽 고정 칸: 큰 “다음 동작” 버튼, 다른 동작, 상품별 진행
// 휴대폰에서는 화면 아래에 붙는 막대가 됩니다: “다음 동작”은 늘 보이고, 나머지는 “더 보기”를 누르면 위로 펼쳐집니다(admin.css 맨 아래).
import { useEffect, useState } from 'react';
import type { AdminAction } from '../../shared/types.ts';
import { GAME_NAMES } from '../../shared/games.ts';
import { serverNow } from '../lib/realtime.ts';
import { useAdmin } from './context.ts';
import { BUSY_TEXT, formatWhen } from './labels.ts';
import { Meter, useAfter } from './ui.tsx';

/** 긴 이름이 두 줄이 될 때 가운뎃점이 줄 맨 앞에 오지 않게 앞말에 붙입니다 */
const tidy = (label: string) => label.replaceAll(' · ', '\u00a0· ');

export function Dock() {
  const [open, setOpen] = useState(false); // 휴대폰에서만 쓰는 펼침 상태(넓은 화면은 늘 펼쳐져 있음)
  const close = () => setOpen(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      {open && <button type="button" className="ad-dock-scrim" aria-label="다른 동작 닫기" onClick={close} />}
      <aside className={`ad-dock${open ? ' is-open' : ''}`} aria-label="진행 조작">
        <NextAction open={open} onToggle={() => setOpen((v) => !v)} onSent={close} />
        <CardPicker />
        <div className="ad-dock-sheet" id="ad-dock-sheet">
          <OtherActions onSent={close} />
          <PrizeProgress />
          <BackupNote onOpen={close} />
        </div>
      </aside>
    </>
  );
}

function NextAction({ open, onToggle, onSent }: { open: boolean; onToggle: () => void; onSent: () => void }) {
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
      <button type="button" className="ad-dock-more" aria-expanded={open} aria-controls="ad-dock-sheet" onClick={onToggle}>
        <span className="ad-dock-more-caret" aria-hidden>
          ▲
        </span>
        {open ? '닫기' : '더 보기'}
      </button>
      <button
        type="button"
        className={`ad-next${primary?.danger ? ' is-danger' : ''}${sending ? ' is-sending' : ''}`}
        disabled={blocked}
        onClick={() => {
          if (!primary) return;
          onSent();
          void send(primary.cmd, { confirm: primary.confirm });
        }}
      >
        <span className="ad-next-label">{sending ? '보내는 중…' : tidy(primary?.label ?? '없음')}</span>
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

/** 카드 뒤집기: 섞은 뒤 남은 카드 번호(누군가 고른 번호를 눌러 뒤집음). 다음 동작 바로 아래에 둡니다 */
function CardPicker() {
  const { view, readOnly, online, send, pending } = useAdmin();
  const settled = useAfter(view.busyUntil);
  const r = view.round;
  if (!r || r.game !== 'door' || r.stage !== 'cards' || !r.cards?.assignment) return null;
  const c = r.cards;
  const left = c.need - c.picks.length;
  if (left <= 0) return null;
  const picked = new Set(c.picks.map((p) => p.position));
  const blocked = readOnly || !online || !settled || pending('flow');
  return (
    <section className="ad-dock-sec ad-picker">
      <div className="ad-kicker">
        카드 고르기
        <span className="ad-kicker-meta">{left}장 남음</span>
      </div>
      <div className="ad-picker-grid">
        {c.pool.map((_, position) =>
          picked.has(position) ? (
            <span key={position} className="ad-picker-no is-taken">
              {position + 1}
            </span>
          ) : (
            <button key={position} type="button" className="ad-picker-no" disabled={blocked} onClick={() => void send({ type: 'cards.pick', position })}>
              {position + 1}
            </button>
          ),
        )}
      </div>
      <p className="ad-picker-note">{!settled ? '연출이 끝나면 고를 수 있어요' : '고른 번호를 누르면 발표용 화면에서 그 카드를 뒤집어요'}</p>
    </section>
  );
}

function OtherActions({ onSent }: { onSent: () => void }) {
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
      onClick={async () => {
        const ack = await send(a.cmd, { confirm: a.confirm });
        if (ack?.ok) onSent();
      }}
    >
      {tidy(a.label)}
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
  // 같은 게임을 여러 번 하면(예: 마라톤 1차 · 2차) 게임 이름 옆에 차수를 붙입니다
  const seriesOf = (p: (typeof view.prizes)[number]) => {
    const same = view.prizes.filter((x) => x.game === p.game);
    return same.length > 1 ? ` ${same.indexOf(p) + 1}차` : '';
  };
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
              {seriesOf(p)}
              {p.id === shown && <span className="ad-pp-flag">소개 중</span>}
              {p.id === current && p.id !== shown && <span className="ad-pp-flag">게임</span>}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function BackupNote({ onOpen }: { onOpen: () => void }) {
  const { backup, goTab } = useAdmin();
  return (
    <button
      type="button"
      className="ad-dock-backup"
      onClick={() => {
        goTab('data');
        onOpen();
      }}
      title="기록 · 데이터 탭에서 내보내기 · 복원"
    >
      {backup.error ? (
        <span className="ad-dock-backup-err">자동 백업 실패 — {backup.error}</span>
      ) : backup.last ? (
        <>이 기기에 자동 백업 {formatWhen(backup.last.savedAt)}</>
      ) : (
        <>자동 백업 대기 중</>
      )}
    </button>
  );
}
