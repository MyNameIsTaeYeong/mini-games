// 캔버스 위에 얹는 글자 요소: 제목, 리더보드, 중계 자막, 카운트다운, 단계별 안내.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { HIGHLIGHT_COLORS } from '../../../../shared/timing.ts';
import { splitCaption } from '../../../../shared/marathon.ts';
import { AgainBadge } from '../../components/AgainBadge.tsx';
import { displayJoinUrl, useJoinInfo, JoinQr } from '../../components/JoinQr.tsx';
import { BOARD, COURSE, FIELD_X1 } from './geometry.ts';
import type { BoardRow, CaptionItem, MarathonEngine } from './engine.ts';
import { useStore } from './store.ts';

type Vars = CSSProperties & Record<`--${string}`, string | number>;

export function Header({ prizeName, count, slots, clock, series = '' }: { prizeName: string | null; count: number; slots: number; clock?: string; series?: string }) {
  return (
    <header className="mara-header">
      <h1 className="mara-title">
        매스 마라톤{series && <span className="mara-series"> {series}</span>}
      </h1>
      <p className="mara-sub">
        <span>
          <b>{count}</b>명 출전
        </span>
        <span className="mara-dot">·</span>
        <span>{slots > 1 ? `1~${slots}위` : '1위'} 수상</span>
        {clock && (
          <>
            <span className="mara-dot">·</span>
            <span className="mara-clock">{clock}</span>
          </>
        )}
      </p>
      {prizeName && <p className="mara-prize-line">{prizeName}</p>}
    </header>
  );
}

export function RaceHeader({ engine, prizeName, count, slots, series }: { engine: MarathonEngine; prizeName: string | null; count: number; slots: number; series: string }) {
  const clock = useStore(engine.clock);
  return <Header prizeName={prizeName} count={count} slots={slots} clock={clock || undefined} series={series} />;
}

// ───────────────────────────── 리더보드 ─────────────────────────────

interface ShownRow extends BoardRow {
  leaving: boolean;
}

/** 상위 rows명. 수상 순위(1~slots위)는 금색 번호, 그 아래는 구분선 뒤에 이어서 보여 줍니다 */
export function Leaderboard({ engine, slots, rows: size }: { engine: MarathonEngine; slots: number; rows: number }) {
  const state = useStore(engine.board);
  const [rows, setRows] = useState<ShownRow[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  // 순위에서 빠진 줄은 잠깐 아래로 미끄러지며 사라지게 남겨 둡니다.
  useEffect(() => {
    const next = state?.rows ?? [];
    setRows((prev) => {
      const keep = new Set(next.map((r) => r.key));
      const out: ShownRow[] = next.map((r) => ({ ...r, leaving: false }));
      for (const r of prev) {
        if (keep.has(r.key)) {
          const t = timers.current.get(r.key);
          if (t) {
            clearTimeout(t);
            timers.current.delete(r.key);
          }
          continue;
        }
        if (!state) continue;
        out.push({ ...r, leaving: true, rank: size + 1 });
        if (!timers.current.has(r.key)) {
          timers.current.set(
            r.key,
            setTimeout(() => {
              timers.current.delete(r.key);
              setRows((cur) => cur.filter((x) => x.key !== r.key || !x.leaving));
            }, 450),
          );
        }
      }
      return out;
    });
  }, [state, size]);

  useEffect(() => {
    const map = timers.current;
    return () => {
      for (const t of map.values()) clearTimeout(t);
      map.clear();
    };
  }, []);

  const final = state?.final ?? false;
  return (
    <section className={`mara-board${final ? ' is-final' : ''}`} style={{ left: BOARD.x, top: BOARD.y, width: BOARD.w, height: BOARD.head + size * BOARD.row + 14 }}>
      <header className="mara-board-head" style={{ height: BOARD.head }}>
        {final ? (
          <span className="mara-board-title">최종 순위</span>
        ) : (
          <span className="mara-board-title">
            <i className="mara-live" />
            실시간 순위
          </span>
        )}
        <span className="mara-board-note">{final ? '결승 기록' : '거리'}</span>
      </header>
      {/* 순위에서 빠지는 줄은 아래로 미끄러지며 판 밖으로 사라집니다(아래 자막 자리를 침범하지 않게 잘라 냄) */}
      <div className="mara-board-rows" style={{ height: size * BOARD.row }}>
        {rows.length === 0 && <div className="mara-board-wait">출발하면 순위가 나타납니다</div>}
        {rows.length > slots && size > slots && <i className="mara-board-cut" style={{ top: slots * BOARD.row - 4 }} aria-hidden />}
        {rows.map((row) => (
          <div
            key={row.key}
            className={`mara-row r${Math.min(row.rank, 4)}${row.rank <= slots ? ' is-prize' : ''}${row.done ? ' is-done' : ''}${row.leaving ? ' is-leaving' : ''}${row.color >= 0 ? ' is-hl' : ''}`}
            style={{ transform: `translateY(${(row.rank - 1) * BOARD.row}px)`, height: BOARD.row - 6, '--hl': row.color >= 0 ? HIGHLIGHT_COLORS[row.color % HIGHLIGHT_COLORS.length] : 'transparent' } as Vars}
          >
            <span className="mara-row-rank">{row.rank <= size ? row.rank : ''}</span>
            <span className="mara-row-name">
              <span className="mara-row-text">{row.name}</span>
              {row.again && <AgainBadge size="sm" />}
            </span>
            <span className="mara-row-meta">
              {row.done && <FlagIcon />}
              {row.text}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function FlagIcon() {
  return (
    <svg className="mara-flag" viewBox="0 0 18 18" aria-hidden>
      <rect x="2" y="1.5" width="1.8" height="15.5" rx="0.9" fill="currentColor" />
      <g>
        <rect x="4.5" y="2" width="12" height="9" rx="1" fill="#f6f1e6" />
        <rect x="4.5" y="2" width="3" height="3" fill="#0b0f1a" />
        <rect x="10.5" y="2" width="3" height="3" fill="#0b0f1a" />
        <rect x="7.5" y="5" width="3" height="3" fill="#0b0f1a" />
        <rect x="13.5" y="5" width="3" height="3" fill="#0b0f1a" />
        <rect x="4.5" y="8" width="3" height="3" fill="#0b0f1a" />
        <rect x="10.5" y="8" width="3" height="3" fill="#0b0f1a" />
      </g>
    </svg>
  );
}

// ───────────────────────────── 중계 자막 ─────────────────────────────

export function CaptionLayer({ engine }: { engine: MarathonEngine }) {
  const items = useStore(engine.captions);
  return (
    <div className="mara-caps" aria-live="off">
      {items.map((item) => (
        <Caption key={item.key} item={item} />
      ))}
    </div>
  );
}

function Caption({ item }: { item: CaptionItem }) {
  const { caption: c, place: p, names } = item;
  // 처음 나타날 때 이미 지난 시간만큼 애니메이션을 건너뜁니다(새로고침해도 같은 모습).
  const [delay] = useState(() => -Math.max(0, Math.round(item.age)));
  const color = HIGHLIGHT_COLORS[c.color % HIGHLIGHT_COLORS.length];
  const parts = splitCaption(c.text, c.r);
  const style: Vars = {
    left: p.x,
    top: p.y,
    width: p.lines > 1 ? p.w : undefined,
    minHeight: p.h,
    '--c': color,
    '--tilt': `${p.tilt}deg`,
    '--tail': `${p.tailAt}px`,
    animationDuration: `${c.dur}ms`,
    animationDelay: `${delay}ms`,
  };
  return (
    <div className={`mara-cap tail-${p.tail}${c.big ? ' is-big' : ''}${p.lines > 1 ? ' is-wrap' : ''}`} style={style}>
      {parts.map((part, i) =>
        part.kind === 'text' ? (
          <span key={i}>{part.text}</span>
        ) : (
          <b key={i} className="mara-cap-name">
            {names[part.index] ?? ''}
          </b>
        ),
      )}
      <i className="mara-cap-tail" />
    </div>
  );
}

// ───────────────────────────── 카운트다운 ─────────────────────────────

export function Countdown({ engine }: { engine: MarathonEngine }) {
  const label = useStore(engine.countdown);
  if (!label) return null;
  const word = label.length > 1;
  return (
    <div className="mara-count" style={{ left: (COURSE.x0 + FIELD_X1) / 2 + 60, top: (COURSE.y0 + COURSE.y1) / 2 }}>
      <span key={label} className={`mara-count-text${word ? ' is-word' : ''}${label === '출발!' ? ' is-go' : ''}`}>
        {label}
      </span>
    </div>
  );
}

// ───────────────────────────── 단계별 안내 ─────────────────────────────

export function EntryPanel({ count }: { count: number }) {
  const info = useJoinInfo();
  return (
    <aside className="mara-entry">
      <p className="mara-entry-kicker">지금 참가하세요</p>
      <JoinQr size={292} showUrl={false} />
      {info && <p className="mara-entry-url">{displayJoinUrl(info.url).replace('/', '\n/')}</p>}
      <div className="mara-entry-count">
        <b key={count}>{count}</b>
        <span>명 출전</span>
      </div>
      <p className="mara-entry-hint">휴대폰에서 [참가]만 누르면 출발선에 내 선수가 섭니다</p>
    </aside>
  );
}

export function ReadyPanel({ count, prizeName, imageUrl, slots }: { count: number; prizeName: string | null; imageUrl: string | null; slots: number }) {
  return (
    <>
      <div className="mara-ready" style={{ left: (COURSE.x0 + FIELD_X1) / 2 + 80, top: (COURSE.y0 + COURSE.y1) / 2 }}>
        <p className="mara-ready-count">
          <b>{count}</b>명 출전
        </p>
        <p className="mara-ready-sub">곧 출발합니다</p>
      </div>
      <aside className="mara-prizecard">
        <p className="mara-entry-kicker">참가 마감</p>
        {imageUrl && <img className="mara-prizecard-img" src={imageUrl} alt="" />}
        {prizeName && <p className="mara-prizecard-name">{prizeName}</p>}
        <p className="mara-prizecard-sub">결승선 통과 순서대로 {slots > 1 ? `1~${slots}위` : '1위'} 수상</p>
      </aside>
    </>
  );
}

export function FinishBanner() {
  return (
    <div className="mara-finish" style={{ left: (COURSE.x0 + 1000) / 2 + 40, top: (COURSE.y0 + COURSE.y1) / 2 }}>
      <p className="mara-finish-title">결승!</p>
      <p className="mara-finish-sub">잠시 후 시상대를 공개합니다</p>
    </div>
  );
}
