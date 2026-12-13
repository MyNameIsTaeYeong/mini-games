// 소수의 문: 현재 문항 · 실시간 A/B 집계 · 생존 후보 · 문항 기록 · 다음 문항 · 카드 뒤집기 · 최종 결과
import type { DoorAsked, DoorOutcome, DoorRound } from '../../../shared/types.ts';
import { formatClock } from '../../../shared/format.ts';
import { useAdmin } from '../context.ts';
import { OUTCOME_LABELS, type Marks } from '../labels.ts';
import { Badge, Card, Countdown, Fold, NameChips, useAfter } from '../ui.tsx';
import { Entrants } from './common.tsx';

const OUTCOME_TEXT: Record<DoorOutcome, string> = {
  A: 'A를 고른 소수가 살아남아요.',
  B: 'B를 고른 소수가 살아남아요.',
  tie: '동률이라 고른 사람은 모두 생존(미응답만 탈락).',
  onesided: '한쪽으로 쏠려 고른 사람은 모두 생존(미응답만 탈락).',
  nobody: '아무도 고르지 않아 없던 문항으로 해요.',
};

function tally(asked: DoorAsked): { a: number; b: number; none: number } {
  if (asked.result) return { a: asked.result.a, b: asked.result.b, none: asked.result.none };
  let a = 0;
  let b = 0;
  for (const id of asked.participants) {
    const c = asked.choices[id];
    if (c === 'A') a++;
    else if (c === 'B') b++;
  }
  return { a, b, none: asked.participants.length - a - b };
}

export function DoorPanel({ r, marks }: { r: DoorRound; marks: Marks }) {
  const { view } = useAdmin();
  const asked = r.asked[r.asked.length - 1];
  const showQuestion = asked && (r.stage === 'question' || r.stage === 'closed' || r.stage === 'counts' || r.stage === 'survivors');
  const nextQ = view.questions.find((q) => !r.asked.some((a) => a.questionId === q.id));
  const playing = r.stage !== 'setup' && r.stage !== 'entry';

  return (
    <>
      {playing && !r.final && <SurvivorStats r={r} marks={marks} />}
      {showQuestion && <QuestionCard asked={asked} no={r.asked.length} total={view.questions.length} live={r.stage === 'question'} />}
      {r.cards && <CardsCard r={r} marks={marks} />}
      {r.final && <FinalCard r={r} marks={marks} />}
      {r.asked.length > 0 && <History r={r} />}
      {playing && !r.final && (
        <Card title={`다음 문항 미리 보기 (Q${r.asked.length + 1})`} className="ad-nextq">
          {nextQ ? (
            <>
              <p className="ad-nextq-text">{nextQ.text}</p>
              <p className="ad-nextq-opts">
                <span>
                  <b>A</b> {nextQ.a}
                </span>
                <span>
                  <b>B</b> {nextQ.b}
                </span>
              </p>
            </>
          ) : (
            <p className="ad-empty-line">남은 문항이 없어요. 생존 후보가 상품보다 많으면 카드 뒤집기로 정해요.</p>
          )}
        </Card>
      )}
      {playing ? (
        <Fold title={r.final ? '끝까지 살아남은 사람' : '생존자'} meta={`${r.survivors.length}명`} defaultOpen={r.survivors.length <= 30}>
          <NameChips ids={r.survivors} marks={marks} empty="생존자가 없어요" />
        </Fold>
      ) : (
        <>
          <Card className="ad-hero">
            <div className="ad-hero-num">
              {r.entrants.length}
              <small>명</small>
            </div>
            <p className="ad-hero-text">
              {r.stage === 'setup' ? '참가를 열면 휴대폰에 참가 버튼이 나타나요.' : '참가 받는 중이에요. 기당첨자도 참가할 수 있어요.'} 문항당 제한 시간 {r.timeLimitSec}초 · 등록된 문항{' '}
              {view.questions.length}개
            </p>
          </Card>
          <Entrants r={r} marks={marks} />
        </>
      )}
    </>
  );
}

function SurvivorStats({ r, marks }: { r: DoorRound; marks: Marks }) {
  const { view } = useAdmin();
  const prize = view.prizes.find((p) => p.id === r.prizeId);
  const slots = prize?.remaining ?? 0;
  const candidates = r.survivors.filter((id) => !marks.before.has(id)).length;
  const inQuestion = r.stage === 'question';
  const ending = candidates <= slots;
  return (
    <div className="ad-stats">
      <div className="ad-stat">
        <span className="ad-stat-k">{inQuestion ? '이 문항 참여(생존자)' : '생존'}</span>
        <span className="ad-stat-v">
          {r.survivors.length}
          <small>명</small>
        </span>
        <span className="ad-stat-sub">처음 참가 {r.entrants.length}명</span>
      </div>
      <div className={`ad-stat${ending ? ' is-hot' : ''}`}>
        <span className="ad-stat-k">생존 상품 후보</span>
        <span className="ad-stat-v">
          {candidates}
          <small>명</small>
        </span>
        <span className="ad-stat-sub">기당첨자 {r.survivors.length - candidates}명 제외</span>
      </div>
      <div className="ad-stat">
        <span className="ad-stat-k">남은 상품</span>
        <span className="ad-stat-v">
          {slots}
          <small>개</small>
        </span>
        <span className="ad-stat-sub">{ending ? '후보가 상품 수 이하 → 최종 결과로' : `후보가 ${slots}명 이하가 되면 끝`}</span>
      </div>
      <div className="ad-stat">
        <span className="ad-stat-k">문항</span>
        <span className="ad-stat-v">
          {r.asked.length}
          <small>/{view.questions.length}</small>
        </span>
        <span className="ad-stat-sub">제한 시간 {r.timeLimitSec}초</span>
      </div>
    </div>
  );
}

function QuestionCard({ asked, no, total, live }: { asked: DoorAsked; no: number; total: number; live: boolean }) {
  const { a, b, none } = tally(asked);
  const answered = a + b;
  const outcome = asked.result?.outcome;
  const max = Math.max(1, asked.participants.length);
  const side = (key: 'A' | 'B', text: string, count: number) => {
    const win = outcome === key;
    const lose = (outcome === 'A' || outcome === 'B') && !win;
    return (
      <div className={`ad-opt${win ? ' is-win' : ''}${lose ? ' is-lose' : ''}`}>
        <div className="ad-opt-top">
          <span className="ad-opt-key">{key}</span>
          <span className="ad-opt-text">{text}</span>
          <span className="ad-opt-count">
            {count}
            <small>명</small>
          </span>
        </div>
        <span className="ad-opt-bar">
          <i style={{ width: `${(count / max) * 100}%` }} />
        </span>
        {win && <span className="ad-opt-flag">생존</span>}
      </div>
    );
  };
  return (
    <Card className={`ad-q${live ? ' is-live' : ''}`}>
      <div className="ad-q-head">
        <span className="ad-q-no">
          Q{no}
          <small>/{total}</small>
        </span>
        {live ? (
          <span className="ad-q-timer">
            남은 시간 <Countdown to={asked.deadline} done="마감 중…" />
          </span>
        ) : (
          <Badge tone="muted">마감</Badge>
        )}
        <span className="ad-q-answered">
          응답 <b>{answered}</b> / {asked.participants.length}
        </span>
      </div>
      <p className="ad-q-text">{asked.text}</p>
      <div className="ad-opts">
        {side('A', asked.a, a)}
        {side('B', asked.b, b)}
        <div className="ad-opt ad-opt--none">
          <div className="ad-opt-top">
            <span className="ad-opt-text">미응답</span>
            <span className="ad-opt-count">
              {none}
              <small>명</small>
            </span>
          </div>
          <span className="ad-opt-note">{live ? '시간 안에 안 고르면 탈락' : '탈락'}</span>
        </div>
      </div>
      {outcome && (
        <p className="ad-q-outcome">
          <b>{OUTCOME_LABELS[outcome]}</b> — {OUTCOME_TEXT[outcome]} 생존 {asked.result!.survivors.length}명
        </p>
      )}
    </Card>
  );
}

function History({ r }: { r: DoorRound }) {
  return (
    <Card title="문항 기록" meta={`${r.asked.length}문항`}>
      <div className="ad-table-wrap">
        <table className="ad-table ad-history">
          <thead>
            <tr>
              <th>Q</th>
              <th>질문</th>
              <th className="ad-num">A</th>
              <th className="ad-num">B</th>
              <th className="ad-num ad-wide-only">미응답</th>
              <th>결과</th>
              <th className="ad-num">생존</th>
            </tr>
          </thead>
          <tbody>
            {r.asked.map((asked, i) => {
              const { a, b, none } = tally(asked);
              const res = asked.result;
              return (
                <tr key={`${asked.questionId}-${i}`} className={res ? '' : 'is-live'}>
                  <td className="ad-mono">Q{i + 1}</td>
                  <td className="ad-history-q" title={`${asked.text} (A ${asked.a} / B ${asked.b}) · ${formatClock(asked.openedAt)}`}>
                    {asked.text}
                  </td>
                  <td className={`ad-num${res?.outcome === 'A' ? ' is-win' : ''}`} title={asked.a}>
                    {a}
                  </td>
                  <td className={`ad-num${res?.outcome === 'B' ? ' is-win' : ''}`} title={asked.b}>
                    {b}
                  </td>
                  <td className="ad-num ad-wide-only">{none}</td>
                  <td>{res ? <Badge tone={res.outcome === 'A' || res.outcome === 'B' ? 'win' : 'muted'}>{OUTCOME_LABELS[res.outcome]}</Badge> : <Badge tone="live">진행 중</Badge>}</td>
                  <td className="ad-num">{res ? res.survivors.length : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function CardsCard({ r, marks }: { r: DoorRound; marks: Marks }) {
  const { view, send, pending, readOnly } = useAdmin();
  const c = r.cards!;
  const settled = useAfter(view.busyUntil);
  const shuffled = c.assignment !== null;
  const full = c.picks.length >= c.need;
  const canPick = r.stage === 'cards' && shuffled && settled && !full && !pending('flow') && !readOnly;
  const picked = new Map(c.picks.map((p, i) => [p.position, { ...p, order: i + 1 }]));
  const fromQ = c.fromQ != null ? c.fromQ + 1 : null;
  const reason =
    c.reason === 'over'
      ? `생존 후보가 상품보다 많아요 — 끝까지 살아남은 후보 ${c.pool.length}명 중 ${c.need}명`
      : `상품이 남아요 — ${fromQ ? `Q${fromQ}에서` : '직전 문항에서'} 탈락한 후보 ${c.pool.length}명 중 ${c.need}명`;
  let hint = '';
  if (r.stage === 'cards') {
    if (!shuffled) hint = '발표용 화면에 후보 이름이 보이게 카드를 펼쳐 두었어요. ‘카드 뒤집어 섞기’를 누르면 엎어서 섞고, 그 순간 카드와 후보가 무작위로 연결돼요.';
    else if (!settled) hint = '연출 중… 끝나면 다음 카드를 고를 수 있어요.';
    else if (!full) hint = `고른 번호를 눌러 한 장씩 뒤집어요(‘카드 고르기’ 번호 또는 아래 카드). ${c.need - c.picks.length}장 남았어요. 더 섞고 싶으면 ‘다시 섞기’.`;
    else hint = '필요한 카드를 모두 뒤집었어요. ‘최종 결과 보기’를 눌러 주세요.';
  }
  return (
    <Card title="카드 뒤집기" meta={`뒤집음 ${c.picks.length} / ${c.need} · 섞은 횟수 ${c.shuffleCount}`} className="ad-cards-card">
      <p className="ad-cards-reason">{reason}</p>
      {hint && <p className={`ad-cards-hint${canPick ? ' is-go' : ''}`}>{hint}</p>}
      <div className="ad-cards">
        {c.pool.map((_, position) => {
          const pick = picked.get(position);
          return (
            <PickCard
              key={position}
              position={position}
              name={pick ? (view.names[pick.participantId] ?? '(알 수 없음)') : null}
              order={pick?.order ?? 0}
              revealAt={pick?.revealAt ?? 0}
              disabled={Boolean(pick) || !canPick}
              onPick={() => void send({ type: 'cards.pick', position })}
            />
          );
        })}
      </div>
      <div className="ad-cards-pool">
        <span className="ad-sub-k">카드 후보(상품 후보만)</span>
        <NameChips ids={c.pool} marks={marks} />
      </div>
    </Card>
  );
}

function PickCard({ position, name, order, revealAt, disabled, onPick }: { position: number; name: string | null; order: number; revealAt: number; disabled: boolean; onPick: () => void }) {
  const revealed = useAfter(revealAt);
  return (
    <button type="button" className={`ad-pick${name ? ' is-picked' : ''}${name && !revealed ? ' is-revealing' : ''}`} disabled={disabled} onClick={onPick}>
      <span className="ad-pick-no">{position + 1}</span>
      {name && (
        <>
          <span className="ad-pick-name">{name}</span>
          <span className="ad-pick-order">{revealed ? `${order}번째 당첨` : '화면 공개 중…'}</span>
        </>
      )}
    </button>
  );
}

function FinalCard({ r, marks }: { r: DoorRound; marks: Marks }) {
  const f = r.final!;
  const cardWinners = (r.cards?.picks ?? []).map((p) => p.participantId);
  return (
    <Card title={r.stage === 'final' ? '최종 결과' : '바로 확정된 결과'} meta={`당첨 ${f.direct.length + cardWinners.length}명 · 작은 선물 ${f.again.length}명`}>
      <div className="ad-final">
        <div>
          <span className="ad-sub-k">바로 당첨(생존 후보)</span>
          <NameChips ids={f.direct} marks={marks} empty="없음" />
        </div>
        {r.cards && (
          <div>
            <span className="ad-sub-k">카드 뒤집기 당첨</span>
            <NameChips ids={cardWinners} marks={marks} empty="아직 없음" />
          </div>
        )}
        <div>
          <span className="ad-sub-k">끝까지 살아남은 기당첨자(작은 선물)</span>
          <NameChips ids={f.again} marks={marks} empty="없음" />
        </div>
        {f.unfilled > 0 && <p className="ad-warn">후보가 모자라 {f.unfilled}자리가 비어요.</p>}
      </div>
    </Card>
  );
}
