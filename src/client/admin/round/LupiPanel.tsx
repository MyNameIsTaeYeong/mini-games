// 숫자 심리전: 회차 · 남은 시간 · 제출 목록(숫자 원문) · 공개 방식 · 공개 진행
import type { LupiRound, LupiSub } from '../../../shared/types.ts';
import { lupiRuleLine } from '../../../shared/games.ts';
import { formatClock } from '../../../shared/format.ts';
import { compareDecimal, formatDecimal } from '../../../shared/lupi.ts';
import { useAdmin } from '../context.ts';
import type { Marks } from '../labels.ts';
import { Badge, Card, Countdown, NameTag, Segmented } from '../ui.tsx';

function subLabel(sub: LupiSub): string {
  return sub.no === 1 ? '1회차' : `재제출 ${sub.no}회차`;
}

export function LupiPanel({ r, marks }: { r: LupiRound; marks: Marks }) {
  const { view, send, pending } = useAdmin();
  const sub = r.subs[r.subs.length - 1];
  const party = r.edition === 'party';
  const revealing = r.stage === 'reveal' || r.stage === 'draw' || r.stage === 'nowinner' || r.stage === 'done';
  const submitted = sub ? Object.keys(sub.entries).length : 0;
  const mode = view.settings.lupiRevealMode;

  return (
    <>
      <div className="ad-stats">
        <div className={`ad-stat${r.stage === 'entry' ? ' is-hot' : ''}`}>
          <span className="ad-stat-k">{sub ? subLabel(sub) : '제출'}</span>
          <span className="ad-stat-v">
            {r.stage === 'entry' && sub ? <Countdown to={sub.deadline} done="마감 중…" /> : r.stage === 'setup' ? '준비' : '마감'}
          </span>
          <span className="ad-stat-sub">제한 시간 {r.timeLimitSec}초 · 조기 마감 가능{party && ` · ${sub?.target !== undefined && sub.cells ? sub.target : (r.winners ?? 1)}명 당첨`}</span>
        </div>
        <div className="ad-stat">
          <span className="ad-stat-k">제출</span>
          <span className="ad-stat-v">
            {submitted}
            <small>{sub?.eligible ? `/${sub.eligible.length}명` : '명'}</small>
          </span>
          <span className="ad-stat-sub">{sub?.eligible ? '앞 회차 제출자만 재제출' : '누구나 제출'}</span>
        </div>
        <div className="ad-stat ad-stat--control">
          <span className="ad-stat-k">공개 방식</span>
          <Segmented
            label="숫자 공개 방식"
            value={mode}
            options={[
              { value: 'auto', label: '자동' },
              { value: 'manual', label: '한 칸씩 수동' },
            ]}
            disabled={pending('settings.update')}
            onChange={(v) => void send({ type: 'settings.update', patch: { lupiRevealMode: v } })}
          />
          <span className="ad-stat-sub">{mode === 'auto' ? '일정한 속도로 한 칸씩 자동 공개' : '‘다음 칸 공개’를 눌러 한 칸씩'}</span>
        </div>
      </div>

      {r.stage === 'setup' && !party && <p className="ad-hint">제출을 열면 휴대폰에서 양의 정수 하나를 낼 수 있어요. 기당첨자에게는 말로 제출 자제를 안내해 주세요.</p>}
      {r.stage === 'setup' && party && (
        <p className="ad-hint">
          제출을 열면 휴대폰에서 양의 정수 하나를 낼 수 있어요. {lupiRuleLine(r.winners ?? 1, true)}. 혼자 쓴 숫자가 모자라면 숫자를 낸 사람 중에서 랜덤으로 채워요. 먼저 당첨된 분도 낼 수 있지만 상품에서는 제외돼요. 당첨 인원은 설정 탭에서 바꿔요.
        </p>
      )}
      {sub?.cells && revealing && <CellsCard sub={sub} marks={marks} stage={r.stage} party={party} />}
      {sub && <Submissions sub={sub} marks={marks} title={`제출 목록 · ${subLabel(sub)}`} />}
      {r.subs.slice(0, -1).map((old) => (
        <details key={old.no} className="ad-card ad-oldsub">
          <summary>
            {subLabel(old)} 기록 — 제출 {Object.keys(old.entries).length}명{!party && ' · 유일한 상품 후보 숫자 없음'}
          </summary>
          <Submissions sub={old} marks={marks} />
        </details>
      ))}
    </>
  );
}

function Submissions({ sub, marks, title }: { sub: LupiSub; marks: Marks; title?: string }) {
  const { view } = useAdmin();
  const rows = Object.entries(sub.entries).sort(([, a], [, b]) => compareDecimal(a.value, b.value) || a.at - b.at);
  const waiting = sub.eligible ? sub.eligible.filter((id) => !sub.entries[id]) : [];
  const body = (
    <>
      {rows.length === 0 ? (
        <p className="ad-empty-line">아직 제출한 사람이 없어요.</p>
      ) : (
        <div className="ad-table-wrap ad-table-wrap--tall">
          <table className="ad-table ad-lupi-table">
            <thead>
              <tr>
                <th className="ad-num">#</th>
                <th>숫자(원문)</th>
                <th>이름</th>
                <th className="ad-num ad-wide-only">제출</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([id, e], i) => (
                <tr key={id} className={marks.before.has(id) ? 'is-again' : ''}>
                  <td className="ad-num ad-muted">{i + 1}</td>
                  <td className="ad-lupi-num">{e.value}</td>
                  <td>
                    <NameTag id={id} marks={marks} />
                  </td>
                  <td className="ad-num ad-mono ad-muted ad-wide-only">{formatClock(e.at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {waiting.length > 0 && (
        <p className="ad-muted ad-small">
          아직 안 낸 재제출 대상: {waiting.map((id) => view.names[id] ?? '(알 수 없음)').join(', ')}
        </p>
      )}
    </>
  );
  if (!title) return body;
  return (
    <Card title={title} meta="작은 숫자 순 · 기당첨자 표시">
      {body}
    </Card>
  );
}

function CellsCard({ sub, marks, stage, party }: { sub: LupiSub; marks: Marks; stage: LupiRound['stage']; party: boolean }) {
  const { view } = useAdmin();
  const cells = sub.cells ?? [];
  const winCells = sub.winnerCells ?? (sub.winnerCell >= 0 ? [sub.winnerCell] : []);
  const target = sub.target ?? 1;
  const need = Math.max(0, target - winCells.length);
  const name = (id: string | null) => (id ? (view.names[id] ?? '(알 수 없음)') : '');
  const range = (from: string, to: string) => (from === to ? formatDecimal(from, 14) : `${formatDecimal(from, 10)} ~ ${formatDecimal(to, 10)}`);
  return (
    <Card title="공개 진행" meta={`${sub.shown} / ${cells.length}칸 공개`} className="ad-cells-card">
      {!party && (
        <p className="ad-cells-win">
          {winCells.length > 0 ? (
            <>
              우승 칸 <b className="ad-mono">{formatDecimal(cells[winCells[0]].from, 30)}</b> — {name(cells[winCells[0]].owner)}
              {sub.shown > winCells[0] ? <Badge tone="win">공개됨</Badge> : <Badge tone="muted">{winCells[0] + 1}번째 칸</Badge>}
            </>
          ) : (
            <>상품 후보가 혼자 쓴 숫자가 없어요 → 끝까지 공개한 뒤 같은 참가자에게 재제출을 받아요.</>
          )}
          {stage === 'nowinner' && <Badge tone="danger">재제출 필요</Badge>}
        </p>
      )}
      {party && (
      <p className="ad-cells-win">
        {target}명 중 혼자 쓴 숫자로 <b>{winCells.length}</b>명{need > 0 && <> · 나머지 <b>{need}</b>명은 끝까지 공개한 뒤 랜덤 추첨</>}
        {stage === 'draw' && <Badge tone="danger">랜덤 추첨 대기</Badge>}
        {stage === 'nowinner' && <Badge tone="danger">제출 없음 · 재제출 필요</Badge>}
      </p>
      )}
      {party && (winCells.length > 0 || (sub.drawn && sub.drawn.length > 0)) && (
        <ol className="ad-lupi-winners">
          {winCells.map((ci, k) => (
            <li key={ci}>
              {k + 1}. <b className="ad-mono">{formatDecimal(cells[ci].from, 30)}</b> — {name(cells[ci].owner)} {sub.shown > ci ? <Badge tone="win">공개됨</Badge> : <Badge tone="muted">{ci + 1}번째 칸</Badge>}
            </li>
          ))}
          {(sub.drawn ?? []).map((id, k) => (
            <li key={id}>
              {winCells.length + k + 1}. 랜덤 추첨 — {name(id)}
            </li>
          ))}
        </ol>
      )}
      <ol className="ad-cells">
        {cells.map((cell, i) => {
          const shown = i < sub.shown;
          const cls = [
            'ad-cell',
            shown ? 'is-shown' : '',
            i === sub.shown - 1 ? 'is-current' : '',
            winCells.includes(i) ? 'is-win' : '',
            cell.again ? 'is-again' : '',
            cell.count === 0 ? 'is-zero' : cell.count === 1 ? 'is-one' : 'is-many',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <li key={`${cell.from}-${cell.to}`} className={cls} title={cell.from === cell.to ? cell.from : `${cell.from} ~ ${cell.to}`}>
              <span className="ad-cell-n">{range(cell.from, cell.to)}</span>
              <span className="ad-cell-c">
                {cell.count === 1 && cell.owner ? (
                  <>
                    {view.names[cell.owner] ?? '?'}
                    {marks.before.has(cell.owner) && (party ? ' · 또?(제외)' : ' · 또?')}
                  </>
                ) : (
                  `${cell.count}명`
                )}
              </span>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
