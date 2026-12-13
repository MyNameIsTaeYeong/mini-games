// 매스 마라톤: 참가 인원 → 레이스 진행 막대 → 최종 순위 · 시상
import type { AdminRound } from '../../../shared/types.ts';
import { useServerTime } from '../../lib/realtime.ts';
import { formatDuration, type Marks } from '../labels.ts';
import { Card, Meter, NameTag } from '../ui.tsx';
import { Awards, Entrants } from './common.tsx';

type MarathonAdmin = Extract<AdminRound, { game: 'marathon' }>;

export function MarathonPanel({ r, marks }: { r: MarathonAdmin; marks: Marks }) {
  const done = r.stage === 'finished' || r.stage === 'result';
  const shownTop = Math.max(10, (r.awards ?? []).length, r.places ?? 0);
  return (
    <>
      {(r.stage === 'setup' || r.stage === 'entry' || r.stage === 'ready') && (
        <Card className="ad-hero">
          <div className="ad-hero-num">
            {r.entrants.length}
            <small>명</small>
          </div>
          <p className="ad-hero-text">
            {r.places !== undefined && <b>1~{r.places}위 수상 · </b>}
            {r.stage === 'setup' && '참가를 열면 휴대폰에 참가 버튼이 나타나고, 참가하는 대로 출발선에 선수가 섭니다.'}
            {r.stage === 'entry' && '참가 받는 중이에요. 충분히 모이면 참가를 마감하세요.'}
            {r.stage === 'ready' && '참가를 마감했어요. ‘출발!’을 누르면 3초 카운트다운 뒤 레이스가 시작돼요.'}
          </p>
        </Card>
      )}
      {r.stage === 'racing' && r.race && <RaceProgress startAt={r.race.startAt} endAt={r.race.endAt} />}
      {done && r.race && (
        <Card title="최종 순위" meta={`상위 ${Math.min(shownTop, r.race.order.length)}명 · 전체 ${r.race.order.length}명`}>
          <ol className="ad-order">
            {r.race.order.slice(0, shownTop).map((id, i) => (
              <li key={id} className={marks.won.has(id) ? 'is-win' : marks.gift.has(id) ? 'is-gift' : ''}>
                <span className="ad-order-rank">{i + 1}</span>
                <NameTag id={id} marks={marks} />
              </li>
            ))}
          </ol>
        </Card>
      )}
      {r.stage === 'result' && <Awards slots={r.awards} party={r.edition === 'party'} />}
      <Entrants r={r} marks={marks} />
    </>
  );
}

function RaceProgress({ startAt, endAt }: { startAt: number; endAt: number }) {
  const now = useServerTime(true, 250);
  const before = now < startAt;
  const total = Math.max(1, endAt - startAt);
  const elapsed = Math.min(total, Math.max(0, now - startAt));
  return (
    <Card title="레이스" meta={before ? '출발 카운트다운' : `${formatDuration(elapsed)} / ${formatDuration(total)}`}>
      <div className="ad-race">
        {before ? (
          <p className="ad-race-count">
            출발까지 <b>{Math.ceil((startAt - now) / 1000)}</b>
          </p>
        ) : (
          <p className="ad-race-count">
            {elapsed >= total ? '결승 — 곧 시상대 공개를 누를 수 있어요' : '레이스 진행 중 · 결과는 결승 뒤에 보여요'}
          </p>
        )}
        <Meter value={elapsed / total} tone="gold" />
      </div>
    </Card>
  );
}
