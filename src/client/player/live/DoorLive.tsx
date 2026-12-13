// 휴대폰 소수의 문: 내가 고른 쪽과 생존 여부를 가운데 두고, 집계 · 생존자 · 카드 뒤집기 · 최종 결과를 앞 화면과 함께 봅니다.
// 문항에 답하는 화면은 DoorPanel(생존자만). 여기는 답할 것이 없는 동안과 탈락한 뒤의 중계입니다.
import type { CSSProperties } from 'react';
import type { LiveDoor, MyRound } from '../../../shared/types.ts';
import { GAME_NAMES } from '../../../shared/games.ts';
import { DOOR } from '../../../shared/timing.ts';
import { useServerTime } from '../../lib/realtime.ts';
import { Remaining } from '../ui.tsx';
import type { GameProps } from './LiveScreen.tsx';
import { AwardCard, LiveTop, usePast, Watching } from './parts.tsx';

type My = Extract<MyRound, { game: 'door' }>;
type Props = GameProps<LiveDoor, My>;

const STAGES: Record<string, string> = {
  entry: '참가 완료',
  ready: '곧 시작',
  question: '응답 중',
  closed: '응답 마감',
  counts: '집계 공개',
  survivors: '생존자',
  cards: '카드 뒤집기',
  final: '최종 결과',
};

export default function DoorLive(props: Props) {
  const { round, my, tally, live, me } = props;
  // 앞 화면의 막대가 다 차오른 뒤에 내 생존 여부를 알립니다.
  const counted = usePast(round.stageAt + DOOR.countsMs);
  const told = round.stage !== 'counts' || counted;
  const asking = round.stage === 'question' || round.stage === 'closed' || round.stage === 'counts' || round.stage === 'survivors';
  return (
    <section className="lv-door">
      <LiveTop title={GAME_NAMES.door} stage={STAGES[round.stage] ?? ''} on={round.stage !== 'entry' && round.stage !== 'ready'} />
      {my.award && round.stage === 'final' && <AwardCard award={my.award} prize={live.prize?.name ?? '상품'} at={round.stageAt} lose={null} />}
      <Fate round={round} my={my} told={told} />
      {(round.stage === 'entry' || round.stage === 'ready') && (
        <p className="lv-count-line">
          <b>{tally?.n ?? 0}</b>명 참가 · {round.slots}명 수상
        </p>
      )}
      {asking && round.question && <Question round={round} my={my} answered={tally?.n ?? 0} total={tally?.of ?? 0} told={told} />}
      {round.stage === 'survivors' && round.survivorList && <Names title={`생존자 ${round.survivorList.length}명`} people={round.survivorList} me={me.id} />}
      {round.stage === 'cards' && round.cards && <Cards cards={round.cards} mine={my.card} myName={me.name} award={my.award === 'win'} />}
      {round.stage === 'final' && round.final && <Names title={`수상자 ${round.final.filter((a) => a.kind === 'win').length}명`} people={round.final.filter((a) => a.kind === 'win')} me={me.id} gold />}
    </section>
  );
}

/** 지금 나는 살아남았는지 */
function Fate({ round, my, told }: { round: LiveDoor; my: My; told: boolean }) {
  if (!my.joined) return <Watching />;
  if (round.stage === 'final' && my.award) return null;
  // 집계가 차오르는 동안에는 아직 모르는 것으로
  const alive = told ? my.alive : my.alive || my.outQ === round.questionNo;
  const text = !alive
    ? `${my.outQ}번째 문항에서 탈락했어요`
    : round.stage === 'counts' && !told
      ? '살아남았을까요…'
      : round.stage === 'closed'
        ? '어느 쪽이 더 적을까요…'
        : round.stage === 'entry' || round.stage === 'ready'
          ? '더 적은 쪽을 고르면 살아남아요'
          : round.questionNo > 0
            ? `${round.questionNo}번째 문항까지 생존!`
            : '생존 중';
  const tone = !alive ? 'out' : round.stage === 'closed' || (round.stage === 'counts' && !told) ? 'wait' : 'alive';
  return (
    <section className={`lv-fate is-${tone}`} key={`${tone}-${round.questionNo}`}>
      <p className="lv-fate-v">{tone === 'out' ? '탈락' : tone === 'wait' ? '두근두근' : round.questionNo === 0 ? '참가 완료' : '생존'}</p>
      <p className="lv-fate-t">{text}</p>
    </section>
  );
}

function Question({ round, my, answered, total, told }: { round: LiveDoor; my: My; answered: number; total: number; told: boolean }) {
  const now = useServerTime(round.stage === 'question', 250);
  const q = round.question!;
  const c = round.counts;
  const sum = c ? Math.max(1, c.a + c.b) : 1;
  const side = (key: 'A' | 'B', text: string, count: number) => (
    <li className={`${my.choice === key ? 'is-mine' : ''}${c && told && c.outcome === key ? ' is-win' : ''}${c && told && (c.outcome === 'A' || c.outcome === 'B') && c.outcome !== key ? ' is-lose' : ''}`}>
      <span className="lv-side-key">{key}</span>
      <span className="lv-side-text">
        {text}
        {my.choice === key && <em className="lv-tag is-win">내 선택</em>}
      </span>
      {c && (
        <span className="lv-side-count">
          {told ? count : '?'}
          <small>명</small>
        </span>
      )}
      {c && (
        <span className="lv-side-bar" style={{ '--w': `${(count / sum) * 100}%`, '--dur': `${DOOR.countsMs}ms` } as CSSProperties}>
          <i />
        </span>
      )}
    </li>
  );
  return (
    <section className="lv-question">
      <div className="lv-question-head">
        <p className="lv-rank-k">{round.questionNo}번째 문항</p>
        {round.stage === 'question' ? <Remaining ms={q.deadline - now} /> : c && told && <p className="lv-outcome">{outcomeText(c.outcome)}</p>}
      </div>
      <p className="lv-question-text">{q.text}</p>
      <ul className="lv-sides">
        {side('A', q.a, c?.a ?? 0)}
        {side('B', q.b, c?.b ?? 0)}
      </ul>
      {!c && (
        <p className="lv-note">
          {answered} / {total}명이 골랐어요
        </p>
      )}
    </section>
  );
}

function outcomeText(outcome: NonNullable<LiveDoor['counts']>['outcome']): string {
  switch (outcome) {
    case 'A':
    case 'B':
      return `${outcome} 생존`;
    case 'tie':
      return '동점 · 고른 사람 모두 생존';
    case 'onesided':
      return '한쪽 쏠림 · 고른 사람 모두 생존';
    case 'nobody':
      return '아무도 고르지 않았어요';
  }
}

function Names({ title, people, me, gold = false }: { title: string; people: { id: string; name: string }[]; me: string; gold?: boolean }) {
  // 내 이름이 있으면 맨 앞으로
  const list = [...people].sort((a, b) => Number(b.id === me) - Number(a.id === me));
  return (
    <section className={`lv-names${gold ? ' is-gold' : ''}`}>
      <h2 className="lv-h2">{title}</h2>
      <ul>
        {list.map((p) => (
          <li key={p.id} className={p.id === me ? 'is-me' : undefined}>
            {p.name}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Cards({ cards, mine, myName, award }: { cards: NonNullable<LiveDoor['cards']>; mine: boolean; myName: string; award: boolean }) {
  const picked = cards.picks.filter((p) => p.name !== null);
  const opening = cards.picks.some((p) => p.name === null);
  return (
    <section className="lv-names">
      <h2 className="lv-h2">{cards.reason === 'short' ? '남은 자리를 카드로 정해요' : '카드로 수상자를 정해요'}</h2>
      {mine && <p className={`lv-card-me${award ? ' is-win' : ''}`}>{award ? '내 카드가 뽑혔어요! 당첨!' : '나도 카드 후보예요. 행운을 빌어요!'}</p>}
      <p className="lv-count-line">
        {cards.candidates.length}명 중 {cards.need}명 · {opening ? '카드를 뒤집는 중…' : cards.shuffled ? '고르는 중' : '곧 섞어요'}
      </p>
      {picked.length > 0 && (
        <ul className="lv-picked">
          {picked.map((p) => (
            <li key={p.position} className="is-me">
              <small>{p.position + 1}번</small> {p.name}
            </li>
          ))}
        </ul>
      )}
      <ul>
        {cards.candidates.map((name, i) => (
          <li key={i} className={mine && name === myName ? 'is-mine' : undefined}>
            {name}
          </li>
        ))}
      </ul>
    </section>
  );
}
