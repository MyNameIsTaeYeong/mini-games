// 정확히 N초 — 발표용 화면
// 목표 안내 → 참가(QR) → 3·2·1과 처음 몇 초의 진행 시간 → 마감 → 하위 순위부터 한 줄씩, 1위는 마지막에 크게.
// 모든 연출은 서버 시각(startedAt · revealAt · doneAt)에서 계산해서, 새로고침해도 같은 지점부터 이어집니다.
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { NsecRow, ScreenNsec, ScreenPrize } from '../../../../shared/types.ts';
import { formatError, formatSec, formatTarget } from '../../../../shared/format.ts';
import { gameRules } from '../../../../shared/games.ts';
import { useParty } from '../../edition.ts';
import { NSEC } from '../../../../shared/timing.ts';
import { serverNow } from '../../../lib/realtime.ts';
import { AgainBadge, GiftNote } from '../../components/AgainBadge.tsx';
import { Celebrate } from '../../components/Celebrate.tsx';
import { JoinQr } from '../../components/JoinQr.tsx';
import { sfx } from '../../sfx.ts';
import type { SceneProps } from '../types.ts';
import { Fit, Since, useClock, useCues, useSince, type Cue } from './helpers.tsx';
import './nsec.css';

/** 1위 공개 뒤: 1위가 기당첨자면 작은 선물 안내 → 상품이 다음 사람에게 넘어가는 장면(휴대폰 당첨 표시와 같은 시각) */
const GIFT_MS = NSEC.giftMs;
const PASS_MS = NSEC.passMs;
/** 순위표 줄 높이를 정할 때 쓰는 영역 높이(무대 px). 여러 단이면 머리글이 없어 더 높음 */
const ROWS_H = 806;
const ROWS_H_COLS = 870;
const ROW_GAP = 8;
/** 단 수에 따라 이름 칸(이름 · 뱃지 · 안내)이 쓸 수 있는 너비 */
const NAME_W = [0, 560, 300, 178];
/** 한 단 순위표에서 당첨 안내(🏆 상품명)가 쓸 수 있는 너비. 상품명이 길면 “🏆 당첨”으로 줄임(nsec.css와 같은 값) */
const WIN_NOTE_W = 330;

type Reveal = NonNullable<ScreenNsec['reveal']>;

export default function NsecScene({ view, round }: SceneProps<ScreenNsec>) {
  const prize = round.practice ? null : view.prize;
  // 라운드 계획이 있으면(파티 버전) 모두 몇 라운드인지도
  const label = round.practice ? '연습 라운드' : round.realNo > 0 ? `실전 ${round.realNo}${round.realTotal > 1 ? ` / ${round.realTotal}` : ''}라운드` : '실전 라운드';
  let body: ReactNode = null;
  switch (round.stage) {
    case 'setup':
    case 'entry':
    case 'ready':
      body = <Intro round={round} label={label} prize={prize} />;
      break;
    case 'running':
      body = <Running round={round} label={label} />;
      break;
    case 'closed':
      body = <Closed round={round} label={label} />;
      break;
    case 'reveal':
      body = (
        <>
          <TopBar round={round} label={label} />
          {round.reveal ? <Board round={round} reveal={round.reveal} prize={prize} /> : <p className="nsec-empty">결과를 정리하는 중…</p>}
        </>
      );
      break;
  }
  return <div className={`nsec nsec-is-${round.stage}`}>{body}</div>;
}

// ───────────── 공통 조각 ─────────────

function Badge({ round, label, big = false }: { round: ScreenNsec; label: string; big?: boolean }) {
  return <span className={`nsec-badge ${round.practice ? 'is-practice' : 'is-real'}${big ? ' is-big' : ''}`}>{label}</span>;
}

function TopBar({ round, label }: { round: ScreenNsec; label: string }) {
  return (
    <header className="nsec-top">
      <div className="nsec-top-title">
        <span className="nsec-game">정확히 N초</span>
        <Badge round={round} label={label} />
      </div>
      <p className="nsec-top-target">
        목표 <b>{formatTarget(round.targetMs)}</b>초
      </p>
    </header>
  );
}

// ───────────── 안내 · 참가 · 시작 전 ─────────────

function Intro({ round, label, prize }: { round: ScreenNsec; label: string; prize: ScreenPrize | null }) {
  const side = round.stage === 'entry' || round.stage === 'ready';
  const party = useParty();
  return (
    <div className={`nsec-intro${side ? ' has-side' : ''}`}>
      <section className="nsec-intro-main">
        <Badge round={round} label={label} big />
        {/* 목표 초를 바꾸면 다시 등장 */}
        <h1 className="nsec-goal" key={round.targetMs}>
          <span className="nsec-goal-pre">정확히</span>
          <span className="nsec-goal-num">{formatTarget(round.targetMs)}</span>
          <span className="nsec-goal-unit">초!</span>
        </h1>
        {prize ? (
          <div className="nsec-intro-prize">
            {prize.imageUrl && <img src={prize.imageUrl} alt="" />}
            <span>
              🎁 <b>{prize.name}</b>
            </span>
            <small>{round.winners > 1 ? `상위 ${round.winners}명 수상` : '1명 수상'}</small>
          </div>
        ) : (
          <div className="nsec-intro-prize is-practice">연습 라운드 — 상품 없음</div>
        )}
        <ol className="nsec-rules">
          {gameRules('nsec', party).map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ol>
      </section>
      {round.stage === 'entry' && (
        <aside className="nsec-side">
          <JoinQr size={300} />
          <p className="nsec-side-count">
            <b>{round.entrants}</b>명 참가
          </p>
        </aside>
      )}
      {round.stage === 'ready' && (
        <aside className="nsec-side is-ready">
          <p className="nsec-side-count">
            <b>{round.entrants}</b>명 참가
          </p>
          <p className="nsec-side-soon">— 곧 시작 —</p>
        </aside>
      )}
    </div>
  );
}

// ───────────── 진행: 3·2·1 → 시작! → 진행 시간(처음 몇 초만) → ??.??? ─────────────

function Running({ round, label }: { round: ScreenNsec; label: string }) {
  const goAt = round.startedAt + round.countdownMs;
  const hideAt = goAt + round.visibleMs;
  const now = useClock(serverNow() < hideAt + 250); // 숫자가 숨겨지면 더 그릴 필요 없음
  const beats = Math.max(1, Math.round(round.countdownMs / 1000));
  const cues = useMemo<Cue[]>(
    () => [
      ...Array.from({ length: beats }, (_, i) => ({ id: `cd-${i}`, at: goAt - (beats - i) * 1000, play: () => sfx.play('countdown') })),
      { id: 'go', at: goAt, play: () => sfx.play('go') },
    ],
    [goAt, beats],
  );
  useCues(cues);

  let center: ReactNode;
  if (now < goAt) {
    const n = Math.min(beats, Math.max(1, Math.ceil((goAt - now) / 1000)));
    center = (
      <Since key={`n${n}`} at={goAt - n * 1000} className="nsec-count">
        {n}
      </Since>
    );
  } else if (now < hideAt) {
    center = (
      <div className="nsec-clock-wrap">
        <Since at={goAt} className="nsec-go">
          시작!
        </Since>
        <div className="nsec-clock">
          <span>{formatSec(now - goAt)}</span>
          <small>초</small>
        </div>
      </div>
    );
  } else {
    center = (
      <Since at={hideAt} className="nsec-clock-wrap is-hidden">
        <div className="nsec-clock">
          <span>??.???</span>
          <small>초</small>
        </div>
        <p className="nsec-hidden-msg">이제부터는 감으로!</p>
      </Since>
    );
  }
  const pct = round.entrants ? Math.min(100, (round.submitted / round.entrants) * 100) : 0;
  return (
    <>
      <TopBar round={round} label={label} />
      <div className="nsec-run">{center}</div>
      <p className="nsec-run-goal">
        정확히 <b>{formatTarget(round.targetMs)}</b>초에 누르세요
      </p>
      <div className="nsec-pressed">
        <p>
          누른 사람 <b>{round.submitted}</b>
          <span> / {round.entrants}명</span>
        </p>
        <div className="nsec-bar">
          <i style={{ width: `${pct}%` }} />
        </div>
      </div>
    </>
  );
}

// ───────────── 마감 ─────────────

function Closed({ round, label }: { round: ScreenNsec; label: string }) {
  const cues = useMemo<Cue[]>(() => [{ id: 'closed', at: round.stageAt, play: () => sfx.play('finish') }], [round.stageAt]);
  useCues(cues);
  return (
    <>
      <TopBar round={round} label={label} />
      <Since at={round.stageAt} className="nsec-closed">
        <p className="nsec-closed-big">마감!</p>
        <p className="nsec-closed-sub">곧 결과를 공개합니다</p>
        <p className="nsec-closed-stat">
          누른 사람 <b>{round.submitted}</b> / {round.entrants}명
        </p>
      </Since>
    </>
  );
}

// ───────────── 결과: 하위 순위부터 한 줄씩, 1위는 뜸을 들인 뒤 크게 ─────────────

function Board({ round, reveal, prize }: { round: ScreenNsec; reveal: Reveal; prize: ScreenPrize | null }) {
  const { total, doneAt } = reveal;
  // 표의 자리(0 = 1위) → 공개된 줄. 공개는 아래 자리부터라서 공개 순서(revealAt)로 자리를 정합니다.
  const byPos = useMemo(() => {
    const list: (NsecRow | null)[] = Array.from({ length: total }, () => null);
    [...reveal.rows]
      .sort((a, b) => a.revealAt - b.revealAt || b.rank - a.rank)
      .forEach((row, i) => {
        const pos = total - 1 - i;
        if (pos >= 0) list[pos] = row;
      });
    return list;
  }, [reveal.rows, total]);
  const hero = byPos[0];
  const settled = hero !== null; // 1위까지 모두 공개
  const drumAt = doneAt - NSEC.firstDelayMs;
  const now = useClock(serverNow() < doneAt + PASS_MS + 600, 100);
  const drum = total > 1 && !settled && now >= drumAt;
  const practice = round.practice;
  // 당첨 · 작은 선물 표시는 1위 공개 뒤에만(먼저 보이면 1위가 기당첨자라는 걸 미리 알려 줌)
  const winPos = settled && !practice ? byPos.findIndex((row) => row?.win === true) : -1;
  // 여러 명 수상: 마지막 당첨 자리(그 위의 기당첨자는 작은 선물)
  const lastWinPos = settled && !practice ? byPos.reduce((last, row, pos) => (row?.win ? pos : last), -1) : -1;
  const passTo = winPos > 0 ? byPos[winPos] : null; // 1위가 기당첨자 → 상품은 아래 순위로
  const passed = passTo !== null && now >= doneAt + PASS_MS;
  const prizeName = prize?.name ?? '상품';

  const cues = useMemo<Cue[]>(() => {
    const list: Cue[] = [];
    byPos.forEach((row, pos) => {
      if (row && pos > 0) list.push({ id: `row-${pos}`, at: row.revealAt, play: () => sfx.play('result', { gain: pos <= 2 ? 1 : 0.7 }) });
    });
    if (total > 1) list.push({ id: 'drum', at: drumAt, play: () => sfx.play('drumroll', { duration: Math.max(500, doneAt - serverNow()) }) });
    // 당첨 1위는 축하 팡파르(Celebrate)가 대신합니다.
    if (hero && !(hero.win && !practice)) list.push({ id: 'hero', at: hero.revealAt, play: () => sfx.play('reveal') });
    return list;
  }, [byPos, total, drumAt, doneAt, hero, practice]);
  useCues(cues, 800);

  if (total === 0) {
    return (
      <div className="nsec-empty">
        <p>기록이 없습니다</p>
        <small>누른 사람이 없거나 모든 기록이 무효예요</small>
      </div>
    );
  }

  const rest = total - 1; // 1위를 뺀 줄 수
  const cols = rest > 36 ? 3 : rest > 14 ? 2 : 1;
  const perCol = Math.max(1, Math.ceil(rest / cols));
  const rowH = Math.max(30, Math.min(92, Math.floor(((cols > 1 ? ROWS_H_COLS : ROWS_H) - ROW_GAP * (perCol - 1)) / perCol)));
  const tableStyle = { '--row-h': `${rowH}px`, '--per-col': perCol, '--cols': cols } as CSSProperties;

  return (
    <div className={`nsec-board${rest === 0 ? ' is-solo' : ''}${drum ? ' is-drum' : ''}${passed ? ' is-passed' : ''}`}>
      {hero ? (
        <HeroShown row={hero} practice={practice} prizeName={prizeName} passTo={passTo} doneAt={doneAt} now={now} />
      ) : (
        <section className={`nsec-hero is-wait${drum ? ' is-drum' : ''}`}>
          <p className="nsec-hero-rank">1위</p>
          <p className="nsec-hero-q">?</p>
          {drum && <p className="nsec-hero-drum">과연 1위는…</p>}
        </section>
      )}
      {rest > 0 && (
        <section className={`nsec-table${cols > 1 ? ` is-cols is-${cols}` : ''}`} style={tableStyle}>
          <div className="nsec-thead">
            <span>순위</span>
            <span>이름</span>
            <span>기록</span>
            <span>오차</span>
          </div>
          <div className="nsec-rows">
            {byPos.slice(1).map((row, k) => {
              const pos = k + 1;
              return row ? (
                <RankRow
                  key={pos}
                  row={row}
                  cols={cols}
                  size={Math.round(rowH * 0.5)}
                  gift={pos < lastWinPos && row.again}
                  win={row.win && lastWinPos >= 0}
                  giftAt={doneAt + GIFT_MS}
                  winAt={passTo ? doneAt + PASS_MS : doneAt}
                  prizeName={prizeName}
                />
              ) : (
                <div key={pos} className="nsec-row is-wait">
                  <span className="nsec-rank">
                    <span className="nsec-rank-n">{pos + 1}</span>
                  </span>
                  <span className="nsec-wait-bar" />
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

function HeroShown({
  row,
  practice,
  prizeName,
  passTo,
  doneAt,
  now,
}: {
  row: NsecRow;
  practice: boolean;
  prizeName: string;
  passTo: NsecRow | null;
  doneAt: number;
  now: number;
}) {
  const since = useSince(row.revealAt);
  const live = since > -1500;
  const win = row.win && !practice;
  return (
    <section
      className={`nsec-hero is-shown${win ? ' is-win' : ''}${row.again ? ' is-again' : ''}${passTo ? ' is-pass' : ''}${practice ? ' is-practice' : ''}`}
      style={{ '--d': `${since}ms` } as CSSProperties}
    >
      <p className="nsec-hero-rank">
        1위{row.tie && <em className="nsec-tie">동점 → 추첨</em>}
      </p>
      <div className="nsec-hero-name">
        <Fit text={row.name} max={row.again ? 320 : 480} size={passTo ? 120 : 140} />
        {row.again && <AgainBadge size="lg" sound={live} delay={300} />}
      </div>
      <p className="nsec-hero-rec">
        <b>{formatSec(row.ms)}</b>초
      </p>
      <p className="nsec-hero-err">오차 {formatError(row.error)}</p>
      {win && <p className="nsec-hero-prize">🏆 {prizeName}</p>}
      {passTo && (
        <>
          <Since at={doneAt + GIFT_MS} className="nsec-hero-gift">
            <GiftNote />
            <span>상품은 다음 사람에게 →</span>
          </Since>
          <Since at={doneAt + PASS_MS} className="nsec-hero-pass">
            <span>🏆 {prizeName}</span>
            <b>
              <Fit text={`→ ${passTo.rank}위 ${passTo.name}`} max={420} size={54} />
            </b>
          </Since>
        </>
      )}
      {practice && <p className="nsec-hero-note">연습 라운드 — 상품 없음</p>}
      {win && <CelebrateAt at={row.revealAt} now={now} />}
      {passTo && <CelebrateAt at={doneAt + PASS_MS} now={now} originY={82} />}
    </section>
  );
}

function RankRow({
  row,
  cols,
  size,
  gift,
  win,
  giftAt,
  winAt,
  prizeName,
}: {
  row: NsecRow;
  cols: number; // 순위표 단 수. 선물이 많아 여러 단이면 좁으므로 오차를 빼고 안내도 짧게
  size: number;
  gift: boolean;
  win: boolean;
  giftAt: number;
  winAt: number;
  prizeName: string;
}) {
  const since = useSince(row.revealAt);
  const live = since > -1200;
  const narrow = cols > 1;
  const note = narrow ? 2.6 * size * 0.62 + 14 : 0; // 짧은 안내(당첨 · 제외)의 너비
  // 이름 칸 너비(px)에서 뱃지 · 안내가 차지하는 만큼 빼고 이름을 맞춥니다.
  const nameMax = NAME_W[cols] - (row.again ? (narrow ? size * 2.1 + 8 : 92) : 0) - (gift ? (narrow ? (cols > 2 ? 0 : note) : 190) : 0) - (win ? (narrow ? note : WIN_NOTE_W) : 0);
  return (
    <div className={`nsec-row is-shown${row.again ? ' is-again' : ''}${win ? ' is-win' : ''}`} style={{ '--d': `${since}ms` } as CSSProperties}>
      {win && <Since at={winAt} className="nsec-row-glow" />}
      <span className="nsec-rank">
        <span className="nsec-rank-n">
          {row.rank}
          <small>위</small>
        </span>
        {row.tie && <em className="nsec-tie">{narrow ? '동점' : '동점 → 추첨'}</em>}
      </span>
      <span className="nsec-name">
        <Fit text={row.name} max={Math.max(narrow ? 50 : 90, nameMax)} size={size} className="nsec-name-text" />
        {row.again && <AgainBadge size="md" sound={live} delay={250} />}
        {gift && cols < 3 && (
          <Since at={giftAt} className="nsec-row-note">
            <GiftNote short={narrow} />
          </Since>
        )}
        {win && (
          <Since at={winAt} className="nsec-row-note is-win">
            {narrow ? '당첨' : <WinTag prizeName={prizeName} max={WIN_NOTE_W - 36} />}
          </Since>
        )}
      </span>
      <span className="nsec-rec">
        {formatSec(row.ms)}
        <small>초</small>
      </span>
      {!narrow && <span className="nsec-err">{formatError(row.error)}</span>}
    </div>
  );
}

/** 당첨 줄 안내 글자: 자리(max px, 안쪽 여백 뺀 너비)에 들어가면 “🏆 상품명”, 상품명이 길면 “🏆 당첨” */
function WinTag({ prizeName, max }: { prizeName: string; max: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [long, setLong] = useState<string | null>(null); // 자리에 안 들어간다고 잰 상품명
  const short = long === prizeName;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || short) return;
    const check = () => {
      if (el.offsetWidth > max) setLong(prizeName);
    };
    check();
    let alive = true;
    document.fonts?.ready.then(() => alive && check(), () => undefined);
    return () => {
      alive = false;
    };
  }, [prizeName, max, short]);
  return <span ref={ref}>{short ? '🏆 당첨' : `🏆 ${prizeName}`}</span>;
}

/** 정해진 시각에 한 번 터지는 축하. 새로고침으로 한참 지난 뒤 그리면 다시 터뜨리지 않습니다 */
function CelebrateAt({ at, now, originX, originY }: { at: number; now: number; originX?: number; originY?: number }) {
  if (now < at) return null;
  return <CelebrateOnce at={at} originX={originX} originY={originY} />;
}

function CelebrateOnce({ at, originX, originY }: { at: number; originX?: number; originY?: number }) {
  const since = useSince(at);
  if (since < -2500) return null;
  return <Celebrate sound={since > -1200} originX={originX} originY={originY} />;
}
