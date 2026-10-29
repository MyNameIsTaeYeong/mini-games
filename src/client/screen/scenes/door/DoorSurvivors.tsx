// 소수의 문: 생존자 공개 — “이 선택을 한 사람들”. 많으면 여러 열로 한꺼번에, 적으면 한 명씩 등장
import { useEffect } from 'react';
import type { DoorOutcome, ScreenDoor } from '../../../../shared/types.ts';
import { DOOR } from '../../../../shared/timing.ts';
import { serverNow } from '../../../lib/realtime.ts';
import { AgainBadge } from '../../components/AgainBadge.tsx';
import { sfx } from '../../sfx.ts';
import { DoorTop, TopStat } from './parts.tsx';
import { LIVE_SLACK, fitFont, fitNames, survivorAppear, textUnits, useMountTime } from './timeline.ts';

const EVEN_LABEL: Partial<Record<DoorOutcome, string>> = {
  tie: '동률 — 탈락 없음',
  onesided: '모두 같은 선택 — 탈락 없음',
  nobody: '응답 없음 — 없던 문항으로',
};

const NAMES_W = 1760;

export function DoorSurvivors({ round }: { round: ScreenDoor }) {
  const list = round.survivorList ?? [];
  const q = round.question;
  const outcome = round.counts?.outcome ?? null;
  const side = outcome === 'A' || outcome === 'B' ? outcome : null;
  const option = side && q ? (side === 'A' ? q.a : q.b) : null;
  const mountAt = useMountTime();
  const n = list.length;
  const oneByOne = n <= DOOR.oneByOneMax;
  const badge = list.some((p) => p.again);
  const maxUnits = Math.max(2.4, ...list.map((p) => textUnits(p.name)));
  // 이름이 많으면 머리글을 줄여 이름 칸을 넓힙니다.
  const compact = n > 40;
  // 40명 이하는 이름마다 명패를 둘러 시상식 명단처럼 보이게 합니다(명패 여백만큼 글자 폭을 더 잡음).
  const plated = n <= 40;
  const areaH = compact ? 630 : 572;
  const fit = fitNames(n, maxUnits + (plated ? 1.15 : 0), badge, NAMES_W, areaH, oneByOne ? 116 : 96);

  // 효과음: 한 명씩이면 이름마다 종소리, 여러 열이면 한 번
  useEffect(() => {
    const now = serverNow();
    const cue = (offset: number, fn: () => void) => {
      const delay = round.stageAt + offset - now;
      return delay < -LIVE_SLACK ? null : setTimeout(fn, Math.max(0, delay));
    };
    const timers = oneByOne
      ? list.map((_, i) => cue(survivorAppear(i, n, true), () => sfx.play('result', { gain: 0.75 })))
      : [cue(survivorAppear(0, n, false), () => sfx.play('reveal'))];
    return () => timers.forEach((t) => t && clearTimeout(t));
    // 생존자 목록은 이 단계 안에서 바뀌지 않습니다.
  }, [round.stageAt, n, oneByOne]);

  const ending = round.candidates <= round.slots;
  const lastQuestion = round.questionNo >= round.questionTotal;

  return (
    <div className={`door-surv ${compact ? 'is-compact' : ''} ${plated ? 'is-plated' : ''} ${oneByOne ? 'is-few' : 'is-many'}`}>
      <DoorTop round={round} right={<TopStat label="생존" value={round.survivors} unit="명" />} />
      <div className="door-surv-head">
        {q && <p className="door-surv-q">{q.text}</p>}
        {option ? (
          <>
            <p className="door-surv-label">이 선택을 한 사람들</p>
            <h2 className="door-surv-option" style={{ fontSize: fitFont(option, 1400, 1, compact ? 72 : 88, 44) }}>
              <span className="door-surv-letter door-serif">{side}</span>
              <span className="door-surv-quote">{option}</span>
            </h2>
          </>
        ) : (
          <>
            <p className="door-surv-label">{(outcome && EVEN_LABEL[outcome]) ?? ''}</p>
            <h2 className="door-surv-option" style={{ fontSize: compact ? 72 : 88 }}>
              생존자
            </h2>
          </>
        )}
      </div>
      <ul className="door-names" style={{ fontSize: fit.font, height: areaH }}>
        {list.map((p, i) => {
          const delay = round.stageAt + survivorAppear(i, n, oneByOne) - mountAt;
          const fresh = delay > -LIVE_SLACK;
          return (
            <li
              key={p.id}
              className={`door-name ${fresh ? '' : 'is-old'}`}
              style={{ width: fit.cellW - 0.5, height: fit.cellH, animationDelay: `${fresh ? delay : -5000}ms` }}
            >
              <span className="door-name-text">
                {p.name}
                {p.again && (
                  <span className="door-name-badge">
                    <AgainBadge size="md" sound={fresh} delay={fresh ? Math.max(0, delay) + 320 : -5000} />
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      <footer className="door-surv-foot">
        <p className="door-cand">
          <span>상품 후보</span>
          <b>{round.candidates}</b>
          <span>명</span>
          <i>/</i>
          <b>{round.slots}</b>
          <span>개</span>
        </p>
        {(ending || lastQuestion) && <p className="door-surv-next">{ending ? '상품 후보가 상품 수 이하 — 이제 최종 결과' : '문항을 모두 썼어요 — 이제 최종 결과'}</p>}
      </footer>
    </div>
  );
}
