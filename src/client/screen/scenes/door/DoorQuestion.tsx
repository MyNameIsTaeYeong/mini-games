// 소수의 문: 문항(question) → 마감(closed) → 인원 공개(counts). 같은 문항 동안은 두 문이 그대로 이어집니다.
import { useEffect, useRef } from 'react';
import type { Choice, DoorOutcome, ScreenDoor } from '../../../../shared/types.ts';
import { GAME_RULES } from '../../../../shared/games.ts';
import { serverNow, useServerTime } from '../../../lib/realtime.ts';
import { sfx } from '../../sfx.ts';
import { DoorTop, TopStat } from './parts.tsx';
import { COUNTS_LEAD, COUNTS_STOP, countsAt, fitFont, useCue } from './timeline.ts';

type DoorState = 'idle' | 'win' | 'lose' | 'even';

const OUTCOME_TEXT: Partial<Record<DoorOutcome, string>> = {
  tie: '동률 — 탈락 없음',
  onesided: '모두 같은 선택 — 탈락 없음',
  nobody: '응답 없음 — 없던 문항으로',
};

export function DoorQuestion({ round }: { round: ScreenDoor }) {
  const q = round.question;
  const stage = round.stage;
  const counts = stage === 'counts' ? round.counts : null;

  // 인원 공개: 단계 시작부터 막대가 멈출 때까지 매 프레임 다시 그립니다.
  const racing = counts !== null && serverNow() < round.stageAt + COUNTS_STOP + 80;
  useServerTime(racing);
  const race = counts ? countsAt(serverNow() - round.stageAt, counts.a, counts.b) : null;
  const stopped = race?.done ?? false;

  useCue(stage === 'question' && q ? q.openedAt : null, () => sfx.play('chime', { gain: 0.8 }));
  useCue(stage === 'closed' ? round.stageAt : null, () => sfx.play('thud'));
  useCue(counts ? round.stageAt + COUNTS_LEAD : null, () => sfx.play('drumroll', { duration: COUNTS_STOP - COUNTS_LEAD }));
  useCue(counts ? round.stageAt + COUNTS_STOP : null, () => sfx.play('reveal'));

  if (!q) {
    return (
      <div className="door-q">
        <DoorTop round={round} />
        <p className="door-q-missing">문항을 불러오는 중…</p>
      </div>
    );
  }

  const outcome = counts?.outcome ?? null;
  const stateOf = (side: Choice): DoorState => {
    if (!stopped || !outcome) return 'idle';
    if (outcome === 'A' || outcome === 'B') return outcome === side ? 'win' : 'lose';
    return 'even';
  };
  // 막대 높이는 많은 쪽을 기준으로(같은 속도로 차오름)
  const top = counts ? Math.max(1, counts.a, counts.b) : 1;
  const fillOf = (v: number) => (v / top) * 0.8;
  // 막대가 멈추기 전에는 문항에 참여한 인원을 그대로 보여 줘서 결과가 미리 새지 않게 합니다.
  const alive = stage === 'counts' && stopped ? round.survivors : q.total;

  const textSize = fitFont(q.text, 1640, 2, 100, 0) >= 56 ? fitFont(q.text, 1640, 2, 100, 56) : fitFont(q.text, 1640, 3, 56, 40);

  return (
    <div className={`door-q door-q-${stage} ${stopped ? 'is-stopped' : ''}`}>
      <DoorTop round={round} right={<TopStat label="생존" value={alive} unit="명" />} />
      <h2 className="door-q-text" style={{ fontSize: textSize }}>
        {q.text}
      </h2>
      <div className="door-q-doors">
        <Door side="A" text={q.a} state={stateOf('A')} fill={race ? fillOf(race.a) : 0} count={race ? Math.floor(race.a + 1e-6) : null} />
        <div className="door-q-center">
          {stage === 'question' && <Countdown openedAt={q.openedAt} deadline={q.deadline} />}
          {stage === 'question' && (
            <p className="door-answered">
              <span>응답</span>
              <b>
                {q.answered}
                <small> / {q.total}</small>
              </b>
            </p>
          )}
          {stage === 'closed' && (
            <>
              <p className="door-closed-stamp">마감!</p>
              <p className="door-closed-sub">
                집계 중<span className="door-dots" />
              </p>
            </>
          )}
          {stage === 'counts' && <p className="door-counts-hint">적은 쪽이{'\n'}생존</p>}
        </div>
        <Door side="B" text={q.b} state={stateOf('B')} fill={race ? fillOf(race.b) : 0} count={race ? Math.floor(race.b + 1e-6) : null} />
      </div>
      <div className="door-q-bottom">
        {stage !== 'counts' && <p className="door-q-rule">{GAME_RULES.door[0]}</p>}
        {counts && stopped && (
          <div className="door-outcome">
            {OUTCOME_TEXT[counts.outcome] && <p className="door-outcome-main">{OUTCOME_TEXT[counts.outcome]}</p>}
            {counts.none > 0 && counts.outcome !== 'nobody' && <p className="door-outcome-none">시간 초과 {counts.none}명 탈락</p>}
          </div>
        )}
      </div>
    </div>
  );
}

function Door({ side, text, state, fill, count }: { side: Choice; text: string; state: DoorState; fill: number; count: number | null }) {
  const size = fitFont(text, 540, 3, 84, 40);
  return (
    <div className={`door-door door-${side} is-${state} ${count !== null ? 'has-count' : ''}`}>
      <div className="door-door-frame">
        <div className="door-fill" style={{ height: `${fill * 100}%`, opacity: count !== null ? 1 : 0 }} />
        <span className="door-door-letter door-serif">{side}</span>
        <p className="door-door-text" style={{ fontSize: size }}>
          {text}
        </p>
        {count !== null && (
          <p className="door-door-count">
            <b>{count}</b>
            <span>명</span>
          </p>
        )}
      </div>
      <span className="door-spill" />
      {state === 'win' && <span className="door-plaque is-win">생존</span>}
      {state === 'lose' && <span className="door-plaque is-lose">탈락</span>}
    </div>
  );
}

/** 마감까지 남은 시간 고리. 마지막 5초는 삐 소리 */
function Countdown({ openedAt, deadline }: { openedAt: number; deadline: number }) {
  useServerTime(serverNow() < deadline + 120);
  const left = Math.max(0, deadline - serverNow());
  const total = Math.max(1000, deadline - openedAt);
  const sec = Math.ceil(left / 1000);
  const prev = useRef(sec);
  useEffect(() => {
    // 처음 그릴 때(새로고침)는 울리지 않고, 초가 바뀔 때만
    if (sec !== prev.current && sec >= 1 && sec <= 5) sfx.play('countdown');
    prev.current = sec;
  }, [sec]);
  const R = 104;
  const C = 2 * Math.PI * R;
  return (
    <div className={`door-ring ${sec <= 5 ? 'is-hurry' : ''}`}>
      <svg viewBox="0 0 240 240" width="240" height="240" aria-hidden>
        <circle cx="120" cy="120" r={R} className="door-ring-track" />
        <circle cx="120" cy="120" r={R} className="door-ring-bar" strokeDasharray={C} strokeDashoffset={C * (1 - left / total)} transform="rotate(-90 120 120)" />
      </svg>
      <b key={sec} className="door-ring-sec">
        {sec}
      </b>
    </div>
  );
}
