// 숫자 심리전 — 발표용 화면(긴박하게)
// 규칙 안내 → 제출(마감 카운트다운) → 마감 → 1부터 한 칸씩 공개 → 우승 / 재제출.
// 한 칸 공개: 0명이 아닌 칸은 모두 같은 길이(LUPI.countMs) 동안 같은 속도로 카운터가 올라가다 멈추고, 그다음 결과
//   0명: 빠르게 통과 · 2명 이상: 붉게 지워짐(탈락) · 1명: 화면이 멈추고 심장박동 → 정적 → 이름
// 유일값 앞에서 느려지거나 1명 칸만 다르게 보이면 결과를 미리 알려 주게 되므로, 이름이 나오기 전까지는
// 1명 칸(우승 · 기당첨자)도 똑같이 보이고 들립니다. 진행 단계(reveal → done/nowinner)는 칸 공개와 동시에 바뀌므로 화면에 쓰지 않습니다.
import { useMemo, type CSSProperties, type ReactNode } from 'react';
import type { ScreenLupi, ScreenLupiCell, ScreenPrize } from '../../../../shared/types.ts';
import { GAME_RULES } from '../../../../shared/games.ts';
import { formatDecimal } from '../../../../shared/lupi.ts';
import { LUPI, lupiCellTiming } from '../../../../shared/timing.ts';
import { serverNow } from '../../../lib/realtime.ts';
import { AgainBadge, GiftNote } from '../../components/AgainBadge.tsx';
import { Celebrate } from '../../components/Celebrate.tsx';
import { JoinQr } from '../../components/JoinQr.tsx';
import { sfx } from '../../sfx.ts';
import type { SceneProps } from '../types.ts';
import { Fit, Since, useClock, useCues, useSince, type Cue } from './helpers.tsx';
import './lupi.css';

/** 카운터가 한 명씩 올라가는 간격. 모든 칸이 같고, 인원이 많아 countMs 안에 못 끝날 때만 그 칸이 빨라집니다(1명 칸과는 무관) */
const STEP_MS = 240;
const COUNT_BUDGET_MS = LUPI.countMs - 360;
/** sfx 'heartbeat' 박동 간격과 같게 */
const BEAT_MS = 780;
const BEATS = 3;

/** 공개 띠(아래쪽 칸 줄) */
const TILE_PITCH = 146;
const TAPE_PAD = 64; // 첫 칸이 왼쪽 가장자리 그림자에 가리지 않게
const FOCUS_SLOT = 5; // 지금 칸을 왼쪽에서 몇 번째 자리에 둘지

const TIMING_VARS = {
  '--count-ms': `${LUPI.countMs}ms`,
  '--beat-ms': `${BEAT_MS}ms`,
  '--beats': BEATS,
} as CSSProperties;

type Phase = 'zero' | 'count' | 'dup' | 'heart' | 'name';

export default function LupiScene({ view, round }: SceneProps<ScreenLupi>) {
  let body: ReactNode;
  switch (round.stage) {
    case 'setup':
      body = <Intro prize={view.prize} />;
      break;
    case 'entry':
      body = <Entry round={round} />;
      break;
    case 'closed':
      body = <Closed round={round} />;
      break;
    default:
      // reveal · done · nowinner는 같은 화면(단계가 칸 공개와 동시에 바뀌어서 화면이 따로 반응하면 결과가 먼저 드러남)
      body = <Reveal round={round} prizeName={view.prize?.name ?? '상품'} />;
  }
  return (
    <div className="lupi" style={TIMING_VARS}>
      {body}
    </div>
  );
}

// ───────────── 공통 ─────────────

function TopBar({ round, children }: { round: ScreenLupi; children?: ReactNode }) {
  return (
    <header className="lupi-top">
      <div className="lupi-top-title">
        <span className="lupi-game">숫자 심리전</span>
        {round.sub > 1 && <span className="lupi-sub">재제출 {round.sub}회차</span>}
      </div>
      <div className="lupi-top-side">{children}</div>
    </header>
  );
}

/** 칸 이름: 한 숫자면 "1,234", 묶음이면 "101 ~ 9,999" */
function cellLabel(cell: { from: string; to: string }, maxChars: number, sep = ' ~ '): string {
  if (cell.from === cell.to) return formatDecimal(cell.from, maxChars);
  const half = Math.max(6, Math.floor(maxChars / 2));
  return `${formatDecimal(cell.from, half)}${sep}${formatDecimal(cell.to, half)}`;
}

function stepOf(count: number): number {
  return Math.min(STEP_MS, COUNT_BUDGET_MS / Math.max(1, count));
}

/** 칸이 시작되고 t(ms) 뒤에 카운터가 보여 줄 인원 */
function shownCount(count: number, t: number): number {
  if (count <= 0 || t <= 0) return 0;
  return Math.min(count, Math.floor(t / stepOf(count) + 1e-6));
}

function phaseOf(cell: ScreenLupiCell, t: number): Phase {
  if (cell.count === 0) return 'zero';
  if (t < LUPI.countMs) return 'count';
  if (cell.count >= 2) return 'dup';
  return cell.name ? 'name' : 'heart';
}

// ───────────── 안내 ─────────────

const EXAMPLE: { n: string; count: number; mark: string; kind: 'dup' | 'zero' | 'win' | 'big' }[] = [
  { n: '1', count: 4, mark: '탈락', kind: 'dup' },
  { n: '2', count: 2, mark: '탈락', kind: 'dup' },
  { n: '3', count: 1, mark: '승리!', kind: 'win' },
  { n: '4', count: 0, mark: '', kind: 'zero' },
  { n: '5', count: 1, mark: '', kind: 'big' },
];

function Intro({ prize }: { prize: ScreenPrize | null }) {
  return (
    <div className="lupi-intro">
      <p className="lupi-kicker">숫자 심리전</p>
      <h1 className="lupi-intro-title">
        가장 작은 <em>유일한</em> 숫자
      </h1>
      <p className="lupi-intro-lead">가장 작은 유일한 숫자를 쓴 사람이 승리</p>
      <div className="lupi-example">
        <div className="lupi-example-tiles">
          {EXAMPLE.map((e) => (
            <div key={e.n} className={`lupi-ex is-${e.kind}`}>
              <b>{e.n}</b>
              <span>{e.count}명</span>
              <em>{e.mark}</em>
            </div>
          ))}
        </div>
        <p className="lupi-example-note">3과 5는 혼자 썼지만 더 작은 3이 승리</p>
      </div>
      <ol className="lupi-rules">
        {GAME_RULES.lupi.map((rule) => (
          <li key={rule}>{rule}</li>
        ))}
      </ol>
      {prize && (
        <p className="lupi-intro-prize">
          {prize.imageUrl && <img src={prize.imageUrl} alt="" />}
          <span>
            🎁 <b>{prize.name}</b>
          </span>
        </p>
      )}
    </div>
  );
}

// ───────────── 제출: 마감 카운트다운 ─────────────

function Entry({ round }: { round: ScreenLupi }) {
  const now = useClock(true, 100);
  const left = Math.max(0, round.deadline - now);
  const sec = Math.ceil(left / 1000);
  const urgent = left > 0 && sec <= 10;
  const first = round.sub <= 1;
  const totalMs = Math.max(1000, round.deadline - round.stageAt);
  const cues = useMemo<Cue[]>(
    () =>
      Array.from({ length: 10 }, (_, i) => {
        const k = i + 1;
        return { id: `left-${round.sub}-${k}`, at: round.deadline - k * 1000, play: () => sfx.play(k <= 3 ? 'countdown' : 'tick', { gain: k <= 3 ? 0.8 : 1 }) };
      }),
    [round.deadline, round.sub],
  );
  useCues(cues, 300);
  const clock = sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : String(sec);
  return (
    <>
      <TopBar round={round} />
      {!first && (
        <div className="lupi-banner">
          <b>재제출 {round.sub}회차</b> — 유일한 숫자가 없었어요
          <small>지난 회차에 제출한 사람만 다시 제출합니다</small>
        </div>
      )}
      <div className={`lupi-entry${first ? ' has-qr' : ''}`}>
        {first && (
          <aside className="lupi-qr">
            <JoinQr size={300} />
            <p>휴대폰으로 숫자 하나를 제출하세요</p>
          </aside>
        )}
        <section className={`lupi-timer${urgent ? ' is-urgent' : ''}${left === 0 ? ' is-over' : ''}`}>
          <Since at={round.stageAt} className="lupi-ring" style={{ '--total': `${totalMs}ms` } as CSSProperties}>
            <svg viewBox="0 0 500 500" aria-hidden>
              <circle className="lupi-ring-bg" cx="250" cy="250" r="232" pathLength={100} />
              <circle className="lupi-ring-fg" cx="250" cy="250" r="232" pathLength={100} />
            </svg>
          </Since>
          <p className="lupi-timer-num" key={urgent ? sec : 'calm'}>
            {clock}
          </p>
          <p className="lupi-timer-label">{left === 0 ? '마감!' : urgent ? '곧 마감' : '남은 시간'}</p>
        </section>
        <section className="lupi-tally">
          <p className="lupi-tally-label">제출</p>
          <p className="lupi-tally-num">
            <b>{round.submitted}</b>
            {round.eligible !== null && <span>/ {round.eligible}</span>}
            <small>명</small>
          </p>
          <p className="lupi-tally-rule">
            가장 작은 <b>유일한</b> 숫자가 승리
          </p>
        </section>
      </div>
    </>
  );
}

// ───────────── 마감 ─────────────

function Closed({ round }: { round: ScreenLupi }) {
  const cues = useMemo<Cue[]>(() => [{ id: `closed-${round.sub}`, at: round.stageAt, play: () => sfx.play('finish') }], [round.stageAt, round.sub]);
  useCues(cues);
  return (
    <>
      <TopBar round={round} />
      <Since at={round.stageAt} className="lupi-closed">
        <p className="lupi-closed-big">마감!</p>
        <p className="lupi-closed-sub">
          제출 <b>{round.submitted}</b>명 — 1부터 공개합니다
        </p>
      </Since>
    </>
  );
}

// ───────────── 공개 ─────────────

function cellCues(cell: ScreenLupiCell, key: string): Cue[] {
  if (cell.count === 0) return [{ id: `${key}-zero`, at: cell.at, play: () => sfx.play('tick') }];
  const list: Cue[] = [];
  const step = stepOf(cell.count);
  const every = Math.max(1, Math.ceil(60 / step)); // 인원이 아주 많으면 소리는 몇 개씩 건너뜀
  for (let k = 1; k <= cell.count; k++) {
    if (k % every === 0 || k === cell.count) list.push({ id: `${key}-c${k}`, at: cell.at + k * step, play: () => sfx.play('count') });
  }
  list.push(
    cell.count >= 2
      ? { id: `${key}-dup`, at: cell.at + LUPI.countMs, play: () => sfx.play('eliminate') }
      : { id: `${key}-heart`, at: cell.at + LUPI.countMs, play: () => sfx.play('heartbeat', { beats: BEATS }) },
  );
  return list;
}

function Reveal({ round, prizeName }: { round: ScreenLupi; prizeName: string }) {
  const cells = round.cells;
  const idx = cells.length - 1;
  const cur = idx >= 0 ? cells[idx] : null;
  const endAt = cur ? cur.at + lupiCellTiming(cur.count, cur.win, cur.again).total : 0;
  const now = useClock(cur !== null && serverNow() < endAt + 300, 40);
  const t = cur ? now - cur.at : 0;
  const phase = cur ? phaseOf(cur, t) : null;
  // 재제출 안내는 마지막 칸 연출이 끝난 뒤에
  const noWinner = round.stage === 'nowinner' && (!cur || now >= endAt);
  const left = Math.max(0, round.totalCells - cells.length);

  const cueKey = cur ? `${round.sub}-${idx}-${cur.at}-${cur.count}` : '';
  const cues = useMemo<Cue[]>(() => {
    const list = cur ? cellCues(cur, `${round.sub}-${idx}`) : [];
    if (round.stage === 'nowinner') list.push({ id: `nowin-${round.sub}`, at: cur ? endAt : round.stageAt, play: () => sfx.play('thud') });
    return list;
  }, [cueKey, round.stage, endAt, round.stageAt]); // eslint-disable-line react-hooks/exhaustive-deps
  useCues(cues);

  return (
    <div className={`lupi-reveal${phase ? ` ph-${phase}` : ''}${round.winner ? ' has-winner' : ''}${noWinner ? ' is-nowinner' : ''}`}>
      <TopBar round={round}>
        {round.winner ? (
          <p className="lupi-left is-done">🏆 우승자 결정</p>
        ) : (
          <p className="lupi-left">
            남은 칸 <b>{left}</b>
          </p>
        )}
      </TopBar>
      {cur && phase && <Spot key={`${round.sub}-${idx}`} cell={cur} phase={phase} t={t} prizeName={prizeName} />}
      <Strip cells={cells} total={round.totalCells} phase={phase} />
      {noWinner && (
        <Since at={cur ? endAt : round.stageAt} className="lupi-nowinner">
          <p className="lupi-nowinner-big">유일한 숫자가 없습니다</p>
          <p className="lupi-nowinner-sub">같은 참가자 재제출!</p>
        </Since>
      )}
    </div>
  );
}

/** 지금 공개 중인 칸: 아주 큰 숫자 + 카운터 + 결과. 칸이 바뀌면 새로 그립니다(key) */
function Spot({ cell, phase, t, prizeName }: { cell: ScreenLupiCell; phase: Phase; t: number; prizeName: string }) {
  const since = useSince(cell.at);
  const zero = cell.count === 0;
  const dup = cell.count >= 2;
  const unique = cell.count === 1;
  const range = cell.from !== cell.to;
  const label = cellLabel(cell, range ? 30 : 27);
  const digits = cell.from.length;
  return (
    <div className={`lupi-spot ${zero ? 'is-zero' : dup ? 'is-dup' : 'is-unique'}${range ? ' is-range' : ''}`} style={{ '--d': `${since}ms` } as CSSProperties}>
      {unique && <div className="lupi-freeze" />}
      <div className="lupi-num">
        <div className="lupi-num-beat">
          <span className="lupi-num-box">
            <Fit text={label} max={range ? 1560 : 1660} size={range ? 210 : 380} className="lupi-num-text" />
            {dup && <i className="lupi-strike" />}
          </span>
        </div>
        {!range && digits > 15 && <p className="lupi-digits">{digits.toLocaleString()}자리 숫자</p>}
        {range && <p className="lupi-digits">사이의 숫자는 아무도 쓰지 않았어요</p>}
      </div>
      <div className="lupi-meter">
        <p className="lupi-counter">
          <b>{zero ? 0 : shownCount(cell.count, t)}</b>명
        </p>
        {!zero && <i className="lupi-progress" />}
        {zero && <span className="lupi-pass">통과</span>}
        {dup && <span className="lupi-stamp">탈락</span>}
      </div>
      {phase === 'name' && cell.name && <NameCard cell={cell} name={cell.name} prizeName={prizeName} />}
    </div>
  );
}

function NameCard({ cell, name, prizeName }: { cell: ScreenLupiCell; name: string; prizeName: string }) {
  const since = useSince(cell.nameAt);
  const live = since > -1500;
  return (
    <div className={`lupi-name${cell.win ? ' is-win' : ''}${cell.again ? ' is-again' : ''}`} style={{ '--d': `${since}ms` } as CSSProperties}>
      <p className="lupi-name-kicker">{cell.win ? '유일! 가장 작은 유일한 숫자' : '유일!'}</p>
      <div className="lupi-name-row">
        <Fit text={name} max={cell.again ? 980 : 1300} size={132} className="lupi-name-text" />
        {cell.again && <AgainBadge size="lg" sound={live} delay={250} />}
      </div>
      {cell.again && (
        <p className="lupi-name-gift">
          <GiftNote /> <span>다음 유일한 숫자로!</span>
        </p>
      )}
      {cell.win && <p className="lupi-name-prize">🏆 {prizeName}</p>}
      {cell.win && since > -2500 && <Celebrate sound={live} originY={40} />}
    </div>
  );
}

/** 아래쪽 띠: 지나간 칸은 결과, 지금 칸은 금빛 테두리, 남은 칸은 “?” */
function Strip({ cells, total, phase }: { cells: ScreenLupiCell[]; total: number; phase: Phase | null }) {
  const idx = cells.length - 1;
  const count = Math.max(total, cells.length);
  const shift = Math.max(0, idx - FOCUS_SLOT) * TILE_PITCH;
  // 화면에 보이는 칸 근처만 그립니다(칸이 수백 개여도 가볍게)
  const from = Math.max(0, idx - FOCUS_SLOT - 2);
  const to = Math.min(count, from + 20);
  const tiles: ReactNode[] = [];
  for (let i = from; i < to; i++) {
    tiles.push(<Tile key={i} index={i} cell={cells[i] ?? null} current={i === idx} phase={i === idx ? phase : null} />);
  }
  return (
    <div className="lupi-strip">
      <div className="lupi-tape" style={{ transform: `translateX(${-shift}px)` }}>
        {tiles}
      </div>
    </div>
  );
}

function Tile({ index, cell, current, phase }: { index: number; cell: ScreenLupiCell | null; current: boolean; phase: Phase | null }) {
  const style = { left: TAPE_PAD + index * TILE_PITCH };
  if (!cell) {
    return (
      <div className="lupi-tile is-unknown" style={style}>
        <span className="lupi-tile-q">?</span>
      </div>
    );
  }
  // 지금 칸은 결과가 나온 뒤에만 결과 표시, 1명 칸의 우승 · 기당첨자 구분은 이름이 나온 뒤에만
  const counting = current && phase === 'count';
  const named = !current || phase === 'name';
  let kind: string;
  let result: ReactNode;
  if (counting) {
    kind = 'live';
    result = '…';
  } else if (cell.count === 0) {
    kind = 'zero';
    result = '0명';
  } else if (cell.count >= 2) {
    kind = 'dup';
    result = `${cell.count}명`;
  } else if (!named) {
    kind = 'one';
    result = '1명';
  } else if (cell.win) {
    kind = 'win';
    result = '🏆 1명';
  } else {
    kind = 'again';
    result = '또? 1명';
  }
  return (
    <div className={`lupi-tile is-${kind}${current ? ' is-current' : ''}`} style={style}>
      <span className="lupi-tile-num">
        <Fit text={cellLabel(cell, 9, '~')} max={112} size={50} />
        {kind === 'dup' && <i />}
      </span>
      <span className="lupi-tile-res">{result}</span>
    </div>
  );
}
