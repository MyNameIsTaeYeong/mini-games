// 회차 화면 여러 곳에서 쓰는 조각: 회차 기록 · 참가자 목록 · 시상 결과
import type { AdminRound, AdminView, AwardSlot } from '../../../shared/types.ts';
import { formatClock } from '../../../shared/format.ts';
import { stageLabel, type Marks } from '../labels.ts';
import { Badge, Card, Fold, NameChips, NameTag } from '../ui.tsx';

/** 지금까지의 회차(최근 것이 위) */
export function RoundList({ view }: { view: AdminView }) {
  if (view.rounds.length === 0) return null;
  return (
    <Card title="회차 기록" meta={`${view.rounds.length}회`}>
      <div className="ad-table-wrap">
        <table className="ad-table">
          <thead>
            <tr>
              <th>회차</th>
              <th>게임</th>
              <th className="ad-wide-only">상품</th>
              <th>단계</th>
              <th className="ad-num">참가</th>
              <th className="ad-wide-only">준비 시각</th>
            </tr>
          </thead>
          <tbody>
            {view.rounds.map((x) => (
              <tr key={x.id} className={x.voided ? 'is-void' : ''}>
                <td className="ad-mono">#{x.no}</td>
                <td>{x.label}</td>
                <td className="ad-clip ad-wide-only">{x.prizeName}</td>
                <td>{x.voided ? <Badge tone="danger">무효</Badge> : stageLabel(x.game, x.stage)}</td>
                <td className="ad-num">{x.entrants}</td>
                <td className="ad-mono ad-wide-only">{formatClock(x.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** 참가 순서대로 이름 목록(접기 가능) */
export function Entrants({ r, marks, title = '참가자' }: { r: AdminRound; marks: Marks; title?: string }) {
  const open = r.stage === 'setup' || r.stage === 'entry' || r.entrants.length <= 24;
  return (
    <Fold title={title} meta={`${r.entrants.length}명`} defaultOpen={open}>
      <NameChips ids={r.entrants} marks={marks} empty="아직 참가한 사람이 없어요" />
    </Fold>
  );
}

/** 당첨 자리 결과(위에서부터). again = 기당첨자라 작은 선물 */
export function Awards({ slots, title = '시상 결과', practice = false, party = false }: { slots: AwardSlot[] | null; title?: string; practice?: boolean; party?: boolean }) {
  if (!slots) return null;
  const againLabel = party ? '기당첨 제외' : '작은 선물';
  return (
    <Card title={title} meta={practice ? '연습 라운드 — 당첨 없음' : `당첨 ${slots.filter((s) => s.kind === 'win').length}명 · ${againLabel} ${slots.filter((s) => s.kind === 'again').length}명`}>
      {slots.length === 0 ? (
        <p className="ad-empty-line">{practice ? '연습 라운드라 상품과 작은 선물이 없어요.' : '당첨자가 없어요.'}</p>
      ) : (
        <ol className="ad-awards">
          {slots.map((s) => (
            <li key={`${s.participantId}-${s.kind}`} className={`ad-award ad-award--${s.kind}`}>
              <span className="ad-award-rank">{s.rank ? `${s.rank}위` : '—'}</span>
              <NameTag id={s.participantId} />
              {s.kind === 'win' ? <Badge tone="win">당첨</Badge> : <Badge tone="gift">{party ? '또? 기당첨 제외' : '또? 작은 선물'}</Badge>}
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
