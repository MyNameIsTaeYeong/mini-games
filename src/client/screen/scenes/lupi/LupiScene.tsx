// 숫자 심리전 — 발표용 화면(긴박하게)
// 규칙 안내 → 제출(마감 카운트다운) → 마감 → 1부터 한 칸씩 공개 → 우승 / 재제출.
// 한 칸 공개: 숫자를 가운데 띄우고 0명 → 0명이면 바로 통과
//   → 아니면 0에서 1로 천천히 → ‘1명’이 점점 커지며 두근두근
//   → 1명이면 효과음과 함께 당첨자, 2명 이상이면 1부터 제출 인원까지 올라가며 쓴 사람 목록 → 탈락
// 두근두근이 끝날 때까지는 1명 칸과 2명 이상 칸이 똑같이 보이고 들려서 결과를 미리 알 수 없습니다.
// 진행 단계(reveal → done/nowinner)는 칸 공개와 동시에 바뀌므로 화면에 쓰지 않습니다.
import { useMemo, type CSSProperties, type ReactNode } from 'react';
import type { ScreenLupi, ScreenLupiCell, ScreenPrize } from '../../../../shared/types.ts';
import { lupiRules } from '../../../../shared/games.ts';
import { formatDecimal } from '../../../../shared/lupi.ts';
import { LUPI, lupiCellTiming, lupiListCell } from '../../../../shared/timing.ts';
import { serverNow } from '../../../lib/realtime.ts';
import { AgainBadge, GiftNote } from '../../components/AgainBadge.tsx';
import { Celebrate } from '../../components/Celebrate.tsx';
import { JoinQr } from '../../components/JoinQr.tsx';
import { sfx } from '../../sfx.ts';
import type { SceneProps } from '../types.ts';
import { Fit, Since, useClock, useCues, useSince, type Cue } from './helpers.tsx';
import { LupiBoard } from './LupiBoard.tsx';
import './lupi.css';

/** sfx 'heartbeat' 박동 간격과 같게 */
const BEAT_MS = 780;
const BEATS = Math.max(1, Math.floor(LUPI.heartMs / BEAT_MS));
/** 두근두근 동안 ‘1명’이 커지는 최대 배율 */
const HEART_GROW = 0.85;
/** 쓴 사람 목록을 한 화면에 보여 줄 최대 인원(넘치면 “외 n명”) */
const NAMES_MAX = 30;

/** 공개 띠(아래쪽 칸 줄) */
const TILE_PITCH = 146;
const TAPE_PAD = 64; // 첫 칸이 왼쪽 가장자리 그림자에 가리지 않게
const FOCUS_SLOT = 5; // 지금 칸을 왼쪽에서 몇 번째 자리에 둘지

const TIMING_VARS = {
  '--beat-ms': `${BEAT_MS}ms`,
} as CSSProperties;

/** 한 칸의 진행: 띄우기(0명) → 통과 | 0→1 → 두근두근 → 이름 | 1→N(쓴 사람 목록) → 탈락 또는 함께 당첨(match) */
type Phase = 'intro' | 'pass' | 'rise' | 'heart' | 'name' | 'climb' | 'dup' | 'match';

export default function LupiScene({ view, round }: SceneProps<ScreenLupi>) {
  let body: ReactNode;
  switch (round.stage) {
    case 'setup':
      body = <Intro prize={view.prize} group={round.group ?? 1} />;
      break;
    case 'entry':
      body = <Entry round={round} />;
      break;
    case 'closed':
      body = <Closed round={round} />;
      break;
    default:
      // reveal · done · nowinner는 같은 화면(단계가 칸 공개와 동시에 바뀌어서 화면이 따로 반응하면 결과가 먼저 드러남).
      // 끝난 뒤 진행자가 전체 숫자를 열면 누가 어떤 숫자를 썼는지 전체 목록
      body = round.board ? <LupiBoard board={round.board} prizeName={view.prize?.name ?? '상품'} group={round.group ?? 1} /> : <Reveal round={round} prizeName={view.prize?.name ?? '상품'} />;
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

const HEART_AT = LUPI.introMs + LUPI.riseMs; // 칸이 시작되고 두근두근이 시작되는 시각

function phaseOf(cell: ScreenLupiCell, t: number): Phase {
  if (t < LUPI.introMs) return 'intro';
  if (cell.count === 0) return 'pass';
  if (t < HEART_AT) return 'rise';
  const tm = lupiCellTiming(cell.count, cell.win, cell.again, cell.group);
  // 결과(이름 · 목록)는 서버가 공개 시각에 보내 줍니다. 도착 전에는 두근두근을 이어 갑니다.
  if (t < tm.nameIn) return 'heart';
  if (!lupiListCell(cell.count, cell.group)) return cell.name ? 'name' : 'heart';
  if (!cell.names) return 'heart';
  if (t < tm.nameIn + (cell.count - 1) * tm.climbStep) return 'climb';
  return cell.win || cell.again ? 'match' : 'dup';
}

/** 카운터 숫자와 0→1 굴림 진행률(0~1) */
function counterOf(cell: ScreenLupiCell, t: number, phase: Phase): { value: number; roll: number } {
  switch (phase) {
    case 'intro':
    case 'pass':
      return { value: 0, roll: 0 };
    case 'rise': {
      const p = Math.min(1, Math.max(0, (t - LUPI.introMs) / LUPI.riseMs));
      return { value: 0, roll: p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2 };
    }
    case 'heart':
    case 'name':
      return { value: 1, roll: 0 };
    case 'climb': {
      const tm = lupiCellTiming(cell.count, cell.win, cell.again, cell.group);
      if (tm.climbStep <= 0) return { value: cell.count, roll: 0 };
      return { value: Math.min(cell.count, 1 + Math.floor((t - tm.nameIn) / tm.climbStep + 1e-6)), roll: 0 };
    }
    case 'dup':
    case 'match':
      return { value: cell.count, roll: 0 };
  }
}

/** 두근두근: 점점 커지면서 박동마다 한 번 더 툭 */
function heartScale(u: number): number {
  const p = Math.min(1, Math.max(0, u / LUPI.heartMs));
  const beat = u % BEAT_MS;
  const bump = beat < 110 ? beat / 110 : beat < 260 ? 1 - (beat - 110) / 150 : beat < 340 ? ((beat - 260) / 80) * 0.55 : beat < 470 ? 0.55 * (1 - (beat - 340) / 130) : 0;
  return (1 + HEART_GROW * p * p) * (1 + 0.09 * bump);
}

// ───────────── 안내 ─────────────

type Example = { n: string; count: number; mark: string; kind: 'dup' | 'zero' | 'win' | 'big' };

/** 안내 화면 예시. group명이 같이 쓴 숫자가 당첨 */
function exampleOf(group: number): Example[] {
  if (group <= 1) {
    return [
      { n: '1', count: 4, mark: '탈락', kind: 'dup' },
      { n: '2', count: 2, mark: '탈락', kind: 'dup' },
      { n: '3', count: 1, mark: '승리!', kind: 'win' },
      { n: '4', count: 0, mark: '', kind: 'zero' },
      { n: '5', count: 1, mark: '', kind: 'big' },
    ];
  }
  return [
    { n: '1', count: group + 2, mark: '탈락', kind: 'dup' },
    { n: '2', count: 1, mark: '탈락', kind: 'dup' },
    { n: '3', count: group, mark: '승리!', kind: 'win' },
    { n: '4', count: 0, mark: '', kind: 'zero' },
    { n: '5', count: group, mark: '', kind: 'big' },
  ];
}

function Intro({ prize, group }: { prize: ScreenPrize | null; group: number }) {
  const example = exampleOf(group);
  return (
    <div className="lupi-intro">
      <p className="lupi-kicker">숫자 심리전</p>
      {group <= 1 ? (
        <>
          <h1 className="lupi-intro-title">
            가장 작은 <em>유일한</em> 숫자
          </h1>
          <p className="lupi-intro-lead">가장 작은 유일한 숫자를 쓴 사람이 승리</p>
        </>
      ) : (
        <>
          <h1 className="lupi-intro-title">
            <em>{group}명</em>이 같이 쓴 가장 작은 숫자
          </h1>
          <p className="lupi-intro-lead">정확히 {group}명이 쓴 숫자 중 가장 작은 숫자를 쓴 {group}명이 함께 승리</p>
        </>
      )}
      <div className="lupi-example">
        <div className="lupi-example-tiles">
          {example.map((e) => (
            <div key={e.n} className={`lupi-ex is-${e.kind}`}>
              <b>{e.n}</b>
              <span>{e.count}명</span>
              <em>{e.mark}</em>
            </div>
          ))}
        </div>
        <p className="lupi-example-note">{group <= 1 ? '3과 5는 혼자 썼지만 더 작은 3이 승리' : `3과 5 모두 ${group}명이 썼지만 더 작은 3이 승리`}</p>
      </div>
      <ol className="lupi-rules">
        {lupiRules(group).map((rule) => (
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
          <b>재제출 {round.sub}회차</b> — {(round.group ?? 1) > 1 ? `${round.group}명이 같이 쓴 숫자가 없었어요` : '유일한 숫자가 없었어요'}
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
            {(round.group ?? 1) > 1 ? (
              <>
                <b>{round.group}명</b>이 같이 쓴 가장 작은 숫자가 승리
              </>
            ) : (
              <>
                가장 작은 <b>유일한</b> 숫자가 승리
              </>
            )}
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
  const list: Cue[] = [{ id: `${key}-in`, at: cell.at, play: () => sfx.play('tick') }];
  if (cell.count === 0) return list;
  const tm = lupiCellTiming(cell.count, cell.win, cell.again, cell.group);
  // 0 → 1이 되는 순간과 두근두근은 1명 칸 · 2명 이상 칸이 똑같습니다.
  list.push({ id: `${key}-one`, at: cell.at + HEART_AT - 140, play: () => sfx.play('count') });
  list.push({ id: `${key}-heart`, at: cell.at + HEART_AT, play: () => sfx.play('heartbeat', { beats: BEATS }) });
  if (!lupiListCell(cell.count, cell.group)) {
    // 당첨자 공개(우승은 축하 효과가 팡파르를, 기당첨자는 “또?” 뱃지가 소리를 더함)
    list.push({ id: `${key}-reveal`, at: cell.at + tm.nameIn, play: () => sfx.play('reveal') });
    return list;
  }
  const every = tm.climbStep > 0 ? Math.max(1, Math.ceil(70 / tm.climbStep)) : 1; // 인원이 아주 많으면 소리는 몇 개씩 건너뜀
  for (let k = 2; k <= cell.count; k++) {
    if (k % every === 0 || k === cell.count) list.push({ id: `${key}-c${k}`, at: cell.at + tm.nameIn + (k - 1) * tm.climbStep, play: () => sfx.play('count') });
  }
  const endAt = cell.at + tm.nameIn + (cell.count - 1) * tm.climbStep + 160;
  // 함께 당첨(우승은 축하 효과가 팡파르를 더함) · 모두 기당첨자 · 탈락
  list.push({ id: `${key}-dup`, at: endAt, play: () => sfx.play(cell.win || cell.again ? 'reveal' : 'eliminate') });
  return list;
}

function Reveal({ round, prizeName }: { round: ScreenLupi; prizeName: string }) {
  const cells = round.cells;
  const idx = cells.length - 1;
  const cur = idx >= 0 ? cells[idx] : null;
  const endAt = cur ? cur.at + lupiCellTiming(cur.count, cur.win, cur.again, cur.group).total : 0;
  const now = useClock(cur !== null && serverNow() < endAt + 300, 16);
  const t = cur ? now - cur.at : 0;
  const phase = cur ? phaseOf(cur, t) : null;
  // 재제출 안내는 마지막 칸 연출이 끝난 뒤에
  const noWinner = round.stage === 'nowinner' && (!cur || now >= endAt);
  const left = Math.max(0, round.totalCells - cells.length);

  const cueKey = cur ? `${round.sub}-${idx}-${cur.at}-${cur.count}-${cur.name ? 1 : 0}` : '';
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
          <p className="lupi-nowinner-big">{(round.group ?? 1) > 1 ? `${round.group}명이 같이 쓴 숫자가 없습니다` : '유일한 숫자가 없습니다'}</p>
          <p className="lupi-nowinner-sub">같은 참가자 재제출!</p>
        </Since>
      )}
    </div>
  );
}

/** 지금 공개 중인 칸: 아주 큰 숫자 + 인원 카운터 + 결과. 칸이 바뀌면 새로 그립니다(key) */
function Spot({ cell, phase, t, prizeName }: { cell: ScreenLupiCell; phase: Phase; t: number; prizeName: string }) {
  const since = useSince(cell.at);
  const range = cell.from !== cell.to;
  const label = cellLabel(cell, range ? 30 : 27);
  const digits = cell.from.length;
  const { value, roll } = counterOf(cell, t, phase);
  const scale = phase === 'heart' ? heartScale(t - HEART_AT) : 1;
  const tense = phase === 'heart' || phase === 'name';
  return (
    <div className={`lupi-spot ph-${phase}${range ? ' is-range' : ''}`} style={{ '--d': `${since}ms` } as CSSProperties}>
      {tense && <div className="lupi-freeze" />}
      <div className="lupi-num">
        <span className="lupi-num-box">
          <Fit text={label} max={range ? 1560 : 1660} size={range ? 210 : 380} className="lupi-num-text" />
          {phase === 'dup' && <i className="lupi-strike" />}
        </span>
        {!range && digits > 15 && <p className="lupi-digits">{digits.toLocaleString()}자리 숫자</p>}
        {range && <p className="lupi-digits">사이의 숫자는 아무도 쓰지 않았어요</p>}
      </div>
      <div className="lupi-meter">
        <p className="lupi-counter" style={{ transform: `scale(${scale})` }}>
          <span className="lupi-roll">
            {phase === 'rise' ? (
              <>
                <b style={{ transform: `translateY(${-roll * 100}%)` }}>0</b>
                <b style={{ transform: `translateY(${(1 - roll) * 100}%)` }}>1</b>
              </>
            ) : (
              <b key={phase === 'climb' ? value : undefined} className={phase === 'climb' ? 'is-step' : undefined}>
                {value}
              </b>
            )}
          </span>
          <span className="lupi-counter-unit">명</span>
        </p>
        {phase === 'pass' && <span className="lupi-pass">통과</span>}
        {phase === 'dup' && <span className="lupi-stamp">탈락</span>}
      </div>
      {(phase === 'climb' || phase === 'dup' || phase === 'match') && cell.names && (
        <Writers names={cell.names} prevs={cell.prevs} shown={value} match={phase === 'match' ? (cell.win ? 'win' : 'again') : null} prizeName={prizeName} at={listDoneAt(cell)} />
      )}
      {phase === 'name' && cell.name && <NameCard cell={cell} name={cell.name} prizeName={prizeName} />}
    </div>
  );
}

/** 목록 칸에서 카운터가 다 올라가 결과(탈락 · 함께 당첨)가 나오는 시각 */
function listDoneAt(cell: ScreenLupiCell): number {
  const tm = lupiCellTiming(cell.count, cell.win, cell.again, cell.group);
  return cell.at + tm.nameIn + (cell.count - 1) * tm.climbStep;
}

/**
 * 목록 칸: 카운터가 올라가는 만큼 이 숫자를 쓴 사람들이 나타납니다.
 * match: 당첨 인원만큼 쓴 칸이면 끝난 뒤 함께 당첨(win) 또는 모두 기당첨자(again)로 보여 줍니다.
 */
function Writers({
  names,
  prevs,
  shown,
  match,
  prizeName,
  at,
}: {
  names: string[];
  prevs: boolean[] | null;
  shown: number;
  match: 'win' | 'again' | null;
  prizeName: string;
  at: number;
}) {
  const since = useSince(at);
  const live = since > -1500;
  const visible = names.slice(0, Math.min(shown, NAMES_MAX));
  const more = names.length - NAMES_MAX;
  const size = match ? (names.length <= 4 ? 64 : names.length <= 8 ? 54 : 44) : names.length <= 6 ? 46 : names.length <= 12 ? 40 : names.length <= 20 ? 34 : 29;
  const title = match === 'win' ? `🏆 ${names.length}명이 같이 쓴 가장 작은 숫자!` : match === 'again' ? '모두 이미 당첨된 사람이에요' : '이 숫자를 쓴 사람';
  return (
    <div className={`lupi-writers${match ? ` is-match is-${match}` : ''}`} style={{ '--chip': `${size}px` } as CSSProperties}>
      <p className="lupi-writers-title">{title}</p>
      <ul className="lupi-writers-list">
        {visible.map((name, i) => {
          const prev = match !== null && prevs?.[i] === true;
          return (
            <li key={i} className={`lupi-chip${match === 'win' && !prev ? ' is-win' : ''}${prev ? ' is-again' : ''}`}>
              {name}
              {prev && ' · 또?'}
            </li>
          );
        })}
        {more > 0 && shown >= names.length && <li className="lupi-chip is-more">외 {more}명</li>}
      </ul>
      {match === 'again' && (
        <p className="lupi-name-gift">
          <GiftNote /> <span>다음 숫자로!</span>
        </p>
      )}
      {match === 'win' && <p className="lupi-name-prize">🏆 {prizeName}</p>}
      {match === 'win' && since > -2500 && <Celebrate sound={live} originY={40} />}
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
  // 지금 칸은 결과가 나온 뒤에만 결과 표시(두근두근이 끝나기 전에는 1명인지 여럿인지 보이지 않게)
  const counting = current && (phase === 'intro' || phase === 'rise' || phase === 'heart');
  const named = !current || phase === 'name';
  let kind: string;
  let result: ReactNode;
  if (counting) {
    kind = 'live';
    result = '…';
  } else if (cell.count === 0) {
    kind = 'zero';
    result = '0명';
  } else if (lupiListCell(cell.count, cell.group)) {
    if (current && phase === 'climb') {
      kind = 'live';
      result = '…';
    } else if (cell.win) {
      kind = 'win';
      result = `🏆 ${cell.count}명`;
    } else if (cell.again) {
      kind = 'again';
      result = `또? ${cell.count}명`;
    } else {
      kind = 'dup';
      result = `${cell.count}명`;
    }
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
