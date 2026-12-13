// 휴대폰 종이비행기: 내가 보낸 메시지를 위에 두고, 도착하는 메시지 · 추첨을 앞 화면과 함께 봅니다.
import type { LivePlane, MyRound } from '../../../shared/types.ts';
import { PLANE } from '../../../shared/timing.ts';
import { serverNow, useServerTime } from '../../lib/realtime.ts';
import type { GameProps } from './LiveScreen.tsx';
import { AwardCard, LiveTop, Watching } from './parts.tsx';

type Props = GameProps<LivePlane, Extract<MyRound, { game: 'plane' }>>;

const STAGES: Record<string, string> = { open: '메시지 받는 중', closed: '마감', draw: '추첨 중', done: '추첨 완료' };

export default function PlaneLive({ round, my, tally, live }: Props) {
  const drawing = round.stage === 'draw' || round.stage === 'done';
  return (
    <section className="lv-plane">
      <LiveTop title="종이비행기" stage={STAGES[round.stage] ?? ''} on={round.stage === 'open' || round.stage === 'draw'} />
      {my.award && <AwardCard award={my.award} prize={live.prize?.name ?? '상품'} at={round.draw?.nameAt ?? 0} lose={null} />}
      {my.message ? (
        <section className="lv-letter">
          <p className="lv-rank-k">내가 보낸 메시지</p>
          <p className="lv-letter-text">{my.message.text}</p>
          <PlaneIcon />
        </section>
      ) : (
        <Watching>이번에는 메시지를 보내지 않았어요 · 구경하는 중</Watching>
      )}
      {drawing && round.draw ? (
        <DrawCard round={round} mine={my.message?.id ?? null} />
      ) : (
        <>
          <p className="lv-count-line">
            메시지 <b>{tally?.n ?? 0}</b>개 도착
          </p>
          {round.spotlight && (
            <section className="lv-spotlight">
              <p className="lv-rank-k">앞 화면에 띄운 메시지</p>
              <p>{round.spotlight.text}</p>
            </section>
          )}
          <ul className="lv-recent">
            {[...(tally?.recent ?? [])].reverse().map((m) => (
              <li key={m.id} className={m.id === my.message?.id ? 'is-me' : undefined}>
                {m.text}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function DrawCard({ round, mine }: { round: LivePlane; mine: string | null }) {
  const draw = round.draw!;
  useServerTime(serverNow() < draw.nameAt + 300, 200);
  const flying = draw.text === null;
  const pct = Math.min(100, Math.max(0, ((serverNow() - draw.at) / PLANE.revealDelayMs) * 100));
  return (
    <section className={`lv-drawcard${flying ? ' is-flying' : ''}`}>
      {flying ? (
        <>
          <PlaneIcon />
          <p className="lv-draw-name">비행기들이 날고 있어요</p>
          <div className="lv-bar">
            <i style={{ width: `${pct}%` }} />
          </div>
          <p className="lv-note">마지막에 남는 하나가 당첨!</p>
        </>
      ) : (
        <>
          <p className="lv-rank-k">뽑힌 메시지</p>
          <p className="lv-letter-text">{draw.text}</p>
          <p className="lv-drawcard-who">{draw.name ? <b>{draw.name}</b> : draw.messageId === mine ? '어? 내 메시지예요!' : '누구의 메시지일까요…'}</p>
        </>
      )}
    </section>
  );
}

function PlaneIcon() {
  return (
    <svg className="lv-plane-icon" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 23 44 6 31 42l-8-13z" />
      <path d="m23 29 21-23" />
      <path d="M23 29v11l5-6" />
    </svg>
  );
}
