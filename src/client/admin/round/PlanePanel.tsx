// 종이비행기: 도착한 메시지(누르면 발표용 화면에 크게) · 추첨 대상 · 추첨 결과
import type { PlaneDraw, PlaneRound } from '../../../shared/types.ts';
import { formatClock } from '../../../shared/format.ts';
import { useAdmin } from '../context.ts';
import type { Marks } from '../labels.ts';
import { Badge, Card, NameTag, useAfter } from '../ui.tsx';

export function PlanePanel({ r, marks }: { r: PlaneRound; marks: Marks }) {
  const { view, send, pending, readOnly } = useAdmin();
  const prize = view.prizes.find((p) => p.id === r.prizeId);
  const drawn = new Set(r.draws.map((d) => d.messageId));
  const prev = new Set(view.prev);
  const eligible = r.messages.filter((m) => !drawn.has(m.id) && !prev.has(m.participantId)).length;
  const spot = r.spotlight ? r.messages.find((m) => m.id === r.spotlight) : undefined;
  const canSpot = r.stage !== 'draw' && !readOnly && !pending('spotlight');
  const spotlight = (messageId: string | null) => void send({ type: 'plane.spotlight', messageId }, { key: 'spotlight' });

  return (
    <>
      <div className="ad-stats">
        <div className={`ad-stat${r.stage === 'open' ? ' is-hot' : ''}`}>
          <span className="ad-stat-k">메시지</span>
          <span className="ad-stat-v">
            {r.messages.length}
            <small>개</small>
          </span>
          <span className="ad-stat-sub">{r.stage === 'open' ? '받는 중 · 전송 즉시 화면에 표시' : r.stage === 'setup' ? '메시지 열기 전' : '마감'}</span>
        </div>
        <div className="ad-stat">
          <span className="ad-stat-k">추첨 대상</span>
          <span className="ad-stat-v">
            {eligible}
            <small>개</small>
          </span>
          <span className="ad-stat-sub">기당첨자 메시지 · 이미 뽑힌 메시지 제외</span>
        </div>
        <div className="ad-stat">
          <span className="ad-stat-k">남은 상품</span>
          <span className="ad-stat-v">
            {prize?.remaining ?? 0}
            <small>/{prize?.quantity ?? 0}</small>
          </span>
          <span className="ad-stat-sub">추첨 {r.draws.length}회</span>
        </div>
      </div>

      {r.draws.length > 0 && (
        <Card title="추첨 결과" meta={`${r.draws.length}회`}>
          <ol className="ad-draws">
            {r.draws.map((d, i) => (
              <DrawRow key={d.messageId} draw={d} index={i} text={r.messages.find((m) => m.id === d.messageId)?.text ?? ''} />
            ))}
          </ol>
        </Card>
      )}

      <Card
        title="메시지 벽"
        meta={r.stage === 'draw' ? '추첨 중에는 띄울 수 없어요' : '누르면 발표용 화면에 크게 띄워요 · 다시 누르면 내려요'}
        actions={
          spot && (
            <button type="button" className="ad-btn ad-btn--sm" disabled={!canSpot} onClick={() => spotlight(null)}>
              내리기
            </button>
          )
        }
      >
        {spot && (
          <div className="ad-spot">
            <span className="ad-spot-k">화면에 띄운 메시지</span>
            <p className="ad-spot-text">{spot.text}</p>
            <span className="ad-spot-who">— {view.names[spot.participantId] ?? '(알 수 없음)'}</span>
          </div>
        )}
        {r.messages.length === 0 ? (
          <p className="ad-empty-line">{r.stage === 'setup' ? '메시지를 열면 휴대폰에서 보낼 수 있어요.' : '아직 도착한 메시지가 없어요.'}</p>
        ) : (
          <ul className="ad-msgs">
            {r.messages.map((m, i) => {
              const on = m.id === r.spotlight;
              return (
                <li key={m.id}>
                  <button
                    type="button"
                    className={`ad-msg${on ? ' is-on' : ''}${drawn.has(m.id) ? ' is-drawn' : ''}`}
                    disabled={!canSpot}
                    aria-pressed={on}
                    onClick={() => spotlight(on ? null : m.id)}
                  >
                    <span className="ad-msg-text">{m.text}</span>
                    <span className="ad-msg-meta">
                      <span className="ad-muted">#{i + 1}</span>
                      <NameTag id={m.participantId} marks={marks} />
                      <span className="ad-muted ad-mono">{formatClock(m.at)}</span>
                      {on && <Badge tone="info">화면에 띄움</Badge>}
                      {drawn.has(m.id) && <Badge tone="win">추첨됨</Badge>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}

function DrawRow({ draw, index, text }: { draw: PlaneDraw; index: number; text: string }) {
  const named = useAfter(draw.nameAt);
  return (
    <li className="ad-draw">
      <span className="ad-draw-no">{index + 1}</span>
      <span className="ad-draw-text">{text}</span>
      <span className="ad-draw-who">
        <NameTag id={draw.participantId} />
        {named ? <Badge tone="win">당첨</Badge> : <Badge tone="live">화면 공개 중…</Badge>}
      </span>
    </li>
  );
}
