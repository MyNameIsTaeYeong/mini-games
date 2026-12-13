// 휴대폰 정확히 N초: 내 기록과 오차를 크게, 그 아래로 누른 인원 · 순위 공개(앞 화면과 같은 순간에 한 줄씩)
import { useEffect, useMemo, useRef, type CSSProperties } from 'react';
import type { LiveNsec, MyRound, NsecRow } from '../../../shared/types.ts';
import { formatError, formatSec, formatTarget } from '../../../shared/format.ts';
import { NSEC } from '../../../shared/timing.ts';
import { serverNow, useServerTime } from '../../lib/realtime.ts';
import { NSEC_NOTES } from '../NsecPanel.tsx';
import type { GameProps } from './LiveScreen.tsx';
import { AwardCard, LiveTop, usePast, Watching } from './parts.tsx';

type My = Extract<MyRound, { game: 'nsec' }>;
type Props = GameProps<LiveNsec, My>;

const STAGES: Record<string, string> = { entry: '참가 완료', ready: '곧 시작', running: '측정 중', closed: '마감', reveal: '순위 공개' };
const GAUGE_MS = 1500; // 오차 눈금 양 끝

export default function NsecLive({ live, tally, round, my }: Props) {
  const waiting = round.stage === 'entry' || round.stage === 'ready';
  const title = (
    <>
      정확히 {formatTarget(round.targetMs)}초<small> {round.practice ? '연습' : round.realTotal > 1 ? `실전 ${round.realNo}/${round.realTotal}` : '실전'}</small>
    </>
  );
  return (
    <section className="lv-nsec">
      <LiveTop title={title} stage={STAGES[round.stage] ?? ''} on={round.stage === 'running' || round.stage === 'reveal'} />
      {waiting ? (
        <Waiting round={round} joined={my.joined} count={tally?.n ?? 0} />
      ) : (
        <>
          {round.stage === 'reveal' && <RevealAward round={round} my={my} prize={live.prize?.name ?? '상품'} />}
          <MyRecordCard round={round} my={my} />
          {round.stage === 'running' && !my.joined && <Clock round={round} />}
          {round.stage === 'reveal' ? <Board round={round} my={my} /> : <Pressed n={tally?.n ?? 0} of={tally?.of ?? 0} closed={round.stage === 'closed'} />}
        </>
      )}
    </section>
  );
}

function Waiting({ round, joined, count }: { round: LiveNsec; joined: boolean; count: number }) {
  return (
    <div className="lv-nsec-wait">
      <p className="lv-nsec-goal">
        <b>{formatTarget(round.targetMs)}</b>초
      </p>
      <p className="lv-lead">{joined ? '시작 신호가 오면 이 화면에 버튼이 나타나요. 마음속으로 재다가 딱 한 번 누르세요.' : '참가가 마감되었어요. 구경하며 함께 재 보세요.'}</p>
      <p className="lv-count-line">
        <b>{count}</b>명 참가
      </p>
      {joined && <p className="lv-note">{round.stage === 'ready' ? '곧 시작합니다. 화면을 켠 채로 기다려 주세요' : '다른 앱으로 나가면 기록이 무효가 돼요'}</p>}
    </div>
  );
}

// ───────────── 내 기록 ─────────────

function MyRecordCard({ round, my }: { round: LiveNsec; my: My }) {
  if (!my.joined) return <Watching />;
  const rec = my.record;
  const ok = rec?.status === 'ok' && rec.ms !== null;
  if (!ok) {
    const why = !rec ? (round.stage === 'running' ? '버튼을 누르면 기록이 여기에 나와요' : '시간 안에 누르지 않았어요') : rec.status === 'hidden' || rec.status === 'reload' ? NSEC_NOTES[rec.status].title : '기록을 확인하지 못해 이번 기록은 무효예요';
    return (
      <section className="lv-nsec-mine is-none">
        <p className="lv-rank-k">내 기록</p>
        <p className="lv-nsec-why">{why}</p>
      </section>
    );
  }
  const error = rec.ms! - round.targetMs;
  const near = Math.abs(error) <= 50;
  const errorText = error === 0 ? '오차 없음! 완벽해요' : `${formatSec(Math.abs(error))}초 ${error > 0 ? '늦었어요' : '빨랐어요'}`;
  if (round.stage === 'reveal') {
    // 순위 공개 때는 아래 순위표가 한 화면에 보이게 얇게 접습니다.
    return (
      <section className={`lv-nsec-slim${near ? ' is-near' : ''}`}>
        <div>
          <p className="lv-rank-k">내 기록</p>
          <p className="lv-nsec-ms">
            {formatSec(rec.ms!)}
            <small>초</small>
          </p>
          <p className="lv-nsec-slim-err">{errorText}</p>
        </div>
        <MyPlace my={my} />
      </section>
    );
  }
  return (
    <section className={`lv-nsec-mine${near ? ' is-near' : ''}`}>
      <p className="lv-rank-k">내 기록</p>
      <p className="lv-nsec-ms">
        {formatSec(rec.ms!)}
        <small>초</small>
      </p>
      <Gauge error={error} />
      <p className="lv-nsec-err">
        {errorText}
        {near && error !== 0 && <em>거의 정확!</em>}
      </p>
    </section>
  );
}

/** 목표를 가운데 두고 내가 어디쯤에서 눌렀는지 */
function Gauge({ error }: { error: number }) {
  const at = 50 + (Math.max(-GAUGE_MS, Math.min(GAUGE_MS, error)) / GAUGE_MS) * 47;
  return (
    <div className="lv-gauge" aria-hidden="true">
      <span>빠름</span>
      <div>
        <i className="lv-gauge-goal" />
        <i className="lv-gauge-me" style={{ '--at': `${at}%` } as CSSProperties} />
      </div>
      <span>늦음</span>
    </div>
  );
}

/** 내 순위. 앞 화면 순위표에 들었으면 그 줄이 공개될 때까지 두근두근 */
function MyPlace({ my }: { my: My }) {
  if (my.rank > 0) {
    return (
      <p className="lv-nsec-place is-shown" key="shown">
        <span>
          <b>{my.rank}</b>위
        </span>
        <small>{my.ranked}명 중</small>
      </p>
    );
  }
  return (
    <p className="lv-nsec-place is-wait" key="wait">
      {my.ranked > 10 ? '순위표에 들었어요!' : '내 순위는'}
      <small>몇 위일까요…</small>
    </p>
  );
}

function RevealAward({ round, my, prize }: { round: LiveNsec; my: My; prize: string }) {
  if (round.practice || !my.award || !round.reveal) return null;
  return <AwardCard award={my.award} prize={prize} at={round.reveal.doneAt} lose={null} />;
}

// ───────────── 측정 중 구경 · 누른 인원 ─────────────

/** 참가하지 않은 사람에게만: 앞 화면과 같은 카운트다운과 처음 몇 초의 시계 */
function Clock({ round }: { round: LiveNsec }) {
  const goAt = round.startedAt + round.countdownMs;
  const hideAt = goAt + round.visibleMs;
  useServerTime(serverNow() < hideAt + 200, 40);
  const now = serverNow();
  const text = now < goAt ? String(Math.max(1, Math.ceil((goAt - now) / 1000))) : now < hideAt ? ((now - goAt) / 1000).toFixed(2) : '??.??';
  return (
    <div className="lv-nsec-clock">
      <p>{text}</p>
      <small>{now < goAt ? '곧 시작' : now < hideAt ? '시작!' : '이제부터는 감으로!'}</small>
    </div>
  );
}

function Pressed({ n, of, closed }: { n: number; of: number; closed: boolean }) {
  const pct = of ? Math.min(100, (n / of) * 100) : 0;
  return (
    <section className="lv-pressed">
      <p>
        누른 사람 <b>{n}</b> / {of}명
      </p>
      <div className="lv-bar">
        <i style={{ width: `${pct}%` }} />
      </div>
      <p className="lv-note">{closed ? '마감! 곧 순위를 공개합니다' : '모두 누르면 순위를 공개합니다'}</p>
    </section>
  );
}

// ───────────── 순위 공개 ─────────────

function Board({ round, my }: { round: LiveNsec; my: My }) {
  const reveal = round.reveal;
  // 앞 화면처럼 아래 순위부터 한 줄씩. 공개 순서로 표의 자리를 정합니다(0 = 1위).
  const rows = useMemo(() => {
    const total = reveal?.total ?? 0;
    const list: (NsecRow | null)[] = Array.from({ length: total }, () => null);
    [...(reveal?.rows ?? [])]
      .sort((a, b) => a.revealAt - b.revealAt || b.rank - a.rank)
      .forEach((row, i) => {
        if (total - 1 - i >= 0) list[total - 1 - i] = row;
      });
    return list;
  }, [reveal]);
  // 표가 화면보다 길면(수상 인원이 많거나 작은 휴대폰) 막 공개된 줄을 따라갑니다.
  const list = useRef<HTMLOListElement>(null);
  const opened = reveal?.rows.length ?? 0;
  useEffect(() => {
    if (opened > 0) list.current?.querySelector('.is-shown')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [opened]);
  // 당첨 · 제외 표시는 앞 화면과 같은 순간에: 1위가 이미 받은 사람이면 상품이 다음 순위로 넘어갈 때
  const doneAt = reveal?.doneAt ?? 0;
  const passes = rows.length > 0 && rows[0]?.win === false && rows.some((row) => row?.win);
  const wonShown = usePast(doneAt + (passes ? NSEC.passMs : 0));
  const againShown = usePast(doneAt + NSEC.giftMs);
  if (!reveal) return null;
  if (rows.length === 0) return <p className="lv-note">유효한 기록이 없었어요</p>;
  const settled = rows[0] !== null && !round.practice;
  return (
    <section className="lv-board is-tight">
      <h2 className="lv-h2">{rows.length > 1 ? `상위 ${rows.length}명` : '순위'}</h2>
      <ol ref={list}>
        {rows.map((row, pos) =>
          row ? (
            <li key={pos} className={`is-shown${pos === 0 ? ' is-first' : ''}${pos === my.pos ? ' is-me' : ''}${settled && wonShown && row.win ? ' is-win' : ''}`}>
              <span className="lv-near-rank">{row.rank}</span>
              <span className="lv-near-name">
                {row.name}
                {settled && wonShown && row.win && <em className="lv-tag is-win">당첨</em>}
                {settled && againShown && row.again && !row.win && <em className="lv-tag">이미 당첨</em>}
              </span>
              <span className="lv-near-gap">
                {formatSec(row.ms)} <small>{formatError(row.error)}</small>
              </span>
            </li>
          ) : (
            <li key={pos} className="is-hidden">
              <span className="lv-near-rank">{pos + 1}</span>
              <span className="lv-near-name">{pos === 0 ? '과연 1위는…' : '· · ·'}</span>
            </li>
          ),
        )}
      </ol>
    </section>
  );
}
