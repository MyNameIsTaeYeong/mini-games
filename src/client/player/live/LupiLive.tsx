// 휴대폰 숫자 심리전: 내가 낸 숫자를 늘 위에 두고, 앞 화면과 같은 순간에 한 칸씩 공개합니다.
// 두근두근이 끝날 때까지는 1명 칸과 여러 명 칸이 똑같이 보입니다(서버도 그 전에는 인원을 보내지 않음).
import type { CSSProperties } from 'react';
import type { LiveLupi, MyRound, ScreenLupiCell } from '../../../shared/types.ts';
import { GAME_NAMES, lupiRuleLine } from '../../../shared/games.ts';
import { compareDecimal, formatDecimal } from '../../../shared/lupi.ts';
import { LUPI, lupiCellTiming } from '../../../shared/timing.ts';
import { serverNow, useServerTime } from '../../lib/realtime.ts';
import { cellLabel, counterOf, HEART_AT, heartScale, phaseOf, type Phase } from '../../screen/scenes/lupi/phase.ts';
import { Remaining } from '../ui.tsx';
import type { GameProps } from './LiveScreen.tsx';
import { AwardCard, LiveTop, usePast, Watching } from './parts.tsx';

type My = Extract<MyRound, { game: 'lupi' }>;
type Props = GameProps<LiveLupi, My>;

export default function LupiLive(props: Props) {
  const { round, my, tally } = props;
  const stage = round.stage === 'entry' ? '제출 중' : round.stage === 'closed' ? '마감' : '숫자 공개';
  return (
    <section className="lv-lupi">
      <LiveTop title={GAME_NAMES.lupi} stage={stage} on={round.stage !== 'entry' && round.stage !== 'closed'} />
      {round.stage === 'entry' || round.stage === 'closed' ? (
        <>
          <MyNumber my={my} note={round.stage === 'entry' ? '제출 완료! 이제 바꿀 수 없어요' : '곧 1부터 공개합니다'} />
          <Waiting round={round} n={tally?.n ?? 0} of={tally?.of ?? null} />
        </>
      ) : round.board ? (
        <Board {...props} />
      ) : (
        <Reveal {...props} />
      )}
    </section>
  );
}

/** 내가 낸 숫자 */
function MyNumber({ my, note, tone = '' }: { my: My; note: string; tone?: string }) {
  if (my.value === null) return <Watching>{my.joined ? '이번 회차에는 숫자를 내지 않았어요' : '이번 게임은 참가하지 않았어요 · 구경하는 중'}</Watching>;
  const text = formatDecimal(my.value, 14);
  return (
    <section className={`lv-num${tone ? ` is-${tone}` : ''}`}>
      <p className="lv-rank-k">내 숫자</p>
      <p className="lv-num-v" style={{ '--len': text.length } as CSSProperties}>
        {text}
      </p>
      <p className="lv-num-note" key={note}>
        {note}
      </p>
    </section>
  );
}

function Waiting({ round, n, of }: { round: LiveLupi; n: number; of: number | null }) {
  const now = useServerTime(round.stage === 'entry', 250);
  return (
    <section className="lv-pressed">
      <p>
        제출한 사람 <b>{n}</b>
        {of !== null ? ` / ${of}명` : '명'}
      </p>
      {round.stage === 'entry' ? <Remaining ms={round.deadline - now} /> : <p className="lv-closed">마감!</p>}
      <p className="lv-note">{lupiRuleLine(round.target, true)}</p>
    </section>
  );
}

// ───────────── 한 칸씩 공개 ─────────────

function Reveal({ round, my, live, mine }: Props) {
  const cells = round.cells;
  const cur = cells.length ? cells[cells.length - 1] : null;
  const total = cur ? lupiCellTiming(cur.count, cur.win, cur.again).total : 0;
  const endAt = cur ? cur.at + total : 0;
  const { draw } = round;
  const drawEnd = draw && draw.at ? draw.at + LUPI.drawSpinMs : 0;
  // 진행 단계(done · draw)는 마지막 칸을 열 때 이미 바뀌므로, 연출이 끝난 뒤에만 화면에 씁니다(앞 화면과 같음).
  const busy = (cur !== null && serverNow() < endAt + 300) || (draw !== null && (draw.at === 0 || serverNow() < drawEnd + 300));
  useServerTime(busy, 33);
  const now = serverNow();
  const t = cur ? now - cur.at : 0;
  const phase = cur ? phaseOf(cur, t) : null;
  const cellDone = !cur || now >= endAt;
  const drawing = draw !== null && cellDone;
  const over = round.stage === 'done' && cellDone && (!draw || (draw.at > 0 && now >= drawEnd));
  const nobody = round.stage === 'nowinner' && cellDone;
  const mineNow = cur !== null && my.value !== null && cur.from === my.value && cur.to === my.value;
  const prize = live.prize?.name ?? '상품';
  const drawnWin = my.award === 'win' && my.result?.kind !== 'win'; // 랜덤 추첨으로 뽑힘
  const had = mine.prizes.length > 0 && my.award !== 'win'; // 이미 받은 사람은 랜덤 추첨에서도 빠짐

  return (
    <>
      {my.award && <AwardCard award={my.award} prize={prize} at={draw?.names ? drawEnd : (cur?.nameAt ?? 0)} lose={null} />}
      <MyNumber my={my} note={drawnWin ? '랜덤 추첨으로 뽑혔어요!' : statusOf(round, my, cur, phase, mineNow, over, drawing, had)} tone={drawnWin ? 'win' : my.result ? (my.result.kind === 'win' ? 'win' : my.result.kind === 'dup' ? 'out' : '') : mineNow ? 'now' : ''} />
      {nobody ? (
        <p className="lv-note">아무도 숫자를 내지 않았어요. 곧 다시 제출을 받아요</p>
      ) : over ? (
        <Winners round={round} />
      ) : drawing ? (
        <Draw round={round} now={now} />
      ) : (
        cur && phase && <Spot key={`${round.sub}-${round.shown}`} cell={cur} phase={phase} t={t} mine={mineNow} />
      )}
      {!over && <Strip cells={cells} shown={round.shown} total={round.totalCells} hideLast={!cellDone && phase !== 'name' && phase !== 'dup' && phase !== 'pass'} mine={my.value} />}
    </>
  );
}

/** 내 숫자의 지금 형편 한 줄 */
function statusOf(round: LiveLupi, my: My, cur: ScreenLupiCell | null, phase: Phase | null, mineNow: boolean, over: boolean, drawing: boolean, had: boolean): string {
  if (my.value === null) return '';
  const r = my.result;
  if (r) {
    if (r.kind === 'win') return '나 혼자 썼어요!';
    if (r.kind === 'again') return '나 혼자 썼지만, 이미 상품을 받아 제외돼요';
    if (r.kind === 'unique') return '나 혼자 쓴 숫자였어요. 아깝다!';
    if (!drawing || over) return `${r.count}명이 같은 숫자를 썼어요`;
    return had ? `${r.count}명이 같은 숫자 · 이미 받아 추첨에선 빠져요` : `${r.count}명이 같은 숫자 · 랜덤 추첨은 아직 남았어요`;
  }
  if (mineNow && phase !== 'intro') return '내 숫자예요! 나 혼자일까요…';
  if (mineNow) return '내 숫자 차례예요!';
  if (drawing && !over) return '랜덤 추첨이 남았어요. 행운을 빌어요!';
  if (over) return '더 작은 숫자에서 당첨이 끝났어요';
  if (round.shown === 0 || !cur) return '곧 1부터 공개합니다';
  return compareDecimal(cur.to, my.value) < 0 ? '아직 내 숫자 차례가 아니에요' : '';
}

function Spot({ cell, phase, t, mine }: { cell: ScreenLupiCell; phase: Phase; t: number; mine: boolean }) {
  const range = cell.from !== cell.to;
  const { value, roll } = counterOf(cell, t, phase);
  const scale = phase === 'heart' ? heartScale(t - HEART_AT) : 1;
  const text = cellLabel(cell, range ? 18 : 14);
  return (
    <section className={`lv-spot is-${phase}${mine ? ' is-mine' : ''}`}>
      <p className="lv-spot-k">{range ? '이 사이의 숫자' : '지금 공개하는 숫자'}</p>
      <p className="lv-spot-num" style={{ '--len': text.length } as CSSProperties}>
        {text}
      </p>
      <p className="lv-spot-count" style={{ transform: `scale(${(1 + (scale - 1) * 0.7).toFixed(3)})` }}>
        <b>{phase === 'rise' ? (roll > 0.5 ? 1 : 0) : value}</b>명
      </p>
      <p className="lv-spot-text">
        {phase === 'pass' && '통과'}
        {phase === 'name' && cell.name && (
          <>
            <b>{cell.name}</b>
            {cell.win ? ' 님 당첨!' : cell.again ? ' 님 · 이미 당첨되어 제외' : ''}
          </>
        )}
        {(phase === 'climb' || phase === 'dup') && cell.names && (
          <span className="lv-spot-names">
            {cell.names.slice(0, Math.min(value, 14)).join(' · ')}
            {cell.names.length > 14 && value > 14 && ` 외 ${cell.names.length - 14}명`}
          </span>
        )}
      </p>
      {phase === 'dup' && <em className="lv-spot-out">탈락</em>}
    </section>
  );
}

/** 지나온 칸의 결과 */
function Strip({ cells, shown, total, hideLast, mine }: { cells: ScreenLupiCell[]; shown: number; total: number; hideLast: boolean; mine: string | null }) {
  if (!cells.length) return null;
  const left = Math.max(0, total - shown);
  return (
    <section className="lv-strip" aria-label="지나온 숫자">
      <ol>
        {cells.map((c, i) => {
          const live = hideLast && i === cells.length - 1;
          const kind = live ? 'live' : c.count === 0 ? 'zero' : c.count > 1 ? 'dup' : c.win ? 'win' : 'one';
          return (
            <li key={c.from} className={`is-${kind}${c.from === mine && c.to === mine ? ' is-me' : ''}`}>
              <b>{cellLabel(c, 8, '~')}</b>
              <span>{live ? '…' : c.win ? '당첨' : c.again ? '제외' : `${c.count}명`}</span>
            </li>
          );
        })}
      </ol>
      <p className="lv-strip-left">남은 칸 {left}</p>
    </section>
  );
}

// ───────────── 랜덤 추첨 · 당첨자 ─────────────

function Draw({ round, now }: { round: LiveLupi; now: number }) {
  const draw = round.draw!;
  const u = draw.at ? now - draw.at : 0;
  // 처음엔 빠르게, 끝으로 갈수록 천천히 이름이 넘어갑니다.
  const step = Math.floor((1 - (1 - Math.min(1, Math.max(0, u / LUPI.drawSpinMs))) ** 2) * 34);
  return (
    <section className="lv-spot lv-draw">
      <p className="lv-spot-k">나머지 {draw.need}명은 랜덤 추첨</p>
      <p className="lv-draw-name" key={draw.at ? step : 'wait'}>
        {draw.at && draw.sample.length ? draw.sample[step % draw.sample.length] : '두근두근'}
      </p>
      <p className="lv-spot-text">{draw.excluded > 0 ? `이미 당첨된 ${draw.excluded}명을 뺀 ${draw.pool}명 중에서 뽑아요` : `숫자를 낸 ${draw.pool}명 중에서 뽑아요`}</p>
    </section>
  );
}

function Winners({ round }: { round: LiveLupi }) {
  return (
    <section className="lv-board">
      <h2 className="lv-h2">당첨자 {round.winners.length}명</h2>
      <ol>
        {round.winners.map((w, i) => (
          <li key={i} className="is-shown is-win">
            <span className="lv-near-rank">{i + 1}</span>
            <span className="lv-near-name">{w.name}</span>
            <span className="lv-near-gap">{w.value !== null ? formatDecimal(w.value, 10) : '랜덤 추첨'}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

// ───────────── 전체 숫자 공개 ─────────────

function Board({ round, my, live }: Props) {
  const board = round.board!;
  const settled = usePast(board.at + 400);
  const r = my.result;
  const note = my.award === 'win' && r?.kind !== 'win' ? '랜덤 추첨으로 당첨됐어요!' : !r ? '' : r.kind === 'win' ? '나 혼자 쓴 당첨 숫자!' : r.kind === 'dup' ? `${r.count}명이 같은 숫자를 썼어요` : r.kind === 'again' ? '나 혼자 썼지만, 이미 상품을 받아 제외됐어요' : '나 혼자 쓴 숫자였어요. 더 작은 숫자가 있었네요. 아까비!';
  return (
    <>
      {my.award && <AwardCard award={my.award} prize={live.prize?.name ?? '상품'} at={0} lose={null} />}
      <MyNumber my={my} note={note} tone={my.award === 'win' ? 'win' : r?.kind === 'dup' ? 'out' : ''} />
      <section className={`lv-all${settled ? ' is-in' : ''}`}>
        <h2 className="lv-h2">
          누가 어떤 숫자를 썼을까? <small>{board.total}명</small>
        </h2>
        <ol>
          {board.rows.map((row) => (
            <li key={row.value} className={`${row.value === my.value ? 'is-me' : ''}${row.win ? ' is-win' : row.count === 1 ? ' is-one' : ''}`}>
              <b>{formatDecimal(row.value, 9)}</b>
              <span>
                {row.names.join(' · ')}
                {row.win && <em className="lv-tag is-win">당첨</em>}
                {row.names.some((n) => board.drawn.includes(n)) && <em className="lv-tag is-win">랜덤 당첨</em>}
                {row.count > 1 && <em className="lv-tag">{row.count}명</em>}
              </span>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
