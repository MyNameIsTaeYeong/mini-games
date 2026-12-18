// 정확히 N초: 목표 초 · 연습/실전 · 표시 시간 설정(파티 버전은 라운드 계획), 측정 상황, 순위표, 시상
import { useState } from 'react';
import type { NsecRound } from '../../../shared/types.ts';
import { NSEC_PRESETS, nsecPlace } from '../../../shared/games.ts';
import { formatError, formatSec, formatTarget } from '../../../shared/format.ts';
import { useAdmin } from '../context.ts';
import type { Marks } from '../labels.ts';
import { Badge, Card, Countdown, NameTag, Segmented } from '../ui.tsx';
import { Awards, Entrants } from './common.tsx';
import { NsecPlanEditor, parseTarget, planOf } from './NsecPlan.tsx';

/** "2" → 2000. 0~10초, 소수점 첫째 자리까지 */
export function parseVisible(text: string): number | null {
  const s = text.trim().replace(',', '.');
  if (!/^\d{1,2}(\.\d)?$/.test(s)) return null;
  const ms = Math.round(Number(s) * 1000);
  return ms >= 0 && ms <= 10_000 ? ms : null;
}

export function NsecPanel({ r, marks }: { r: NsecRound; marks: Marks }) {
  const editable = r.stage === 'setup' || r.stage === 'entry' || r.stage === 'ready';
  const records = Object.values(r.records);
  const invalid = records.filter((x) => x.status !== 'ok' || x.ms === null).length;
  const missing = r.entrants.filter((id) => !r.records[id]).length;
  const planned = r.plan !== undefined; // 파티 버전: 라운드 계획대로 진행
  return (
    <>
      {!planned && <NsecConfig r={r} editable={editable} />}
      {planned && editable && <PlanCard r={r} editable />}
      {r.stage === 'running' && (
        <div className="ad-stats">
          <div className="ad-stat is-hot">
            <span className="ad-stat-k">자동 마감까지</span>
            <span className="ad-stat-v">
              <Countdown to={r.closeAt} done="마감 중…" />
            </span>
            <span className="ad-stat-sub">모두 누르면 바로 마감돼요</span>
          </div>
          <div className="ad-stat">
            <span className="ad-stat-k">기록</span>
            <span className="ad-stat-v">
              {records.length}
              <small>/{r.entrants.length}명</small>
            </span>
            <span className="ad-stat-sub">무효 {invalid}명(화면 전환 · 새로고침)</span>
          </div>
        </div>
      )}
      {r.ranking && (
        <Card
          title="순위"
          meta={`기록 ${r.ranking.length}명 · 무효 ${invalid}명 · 미기록 ${missing}명${r.stage === 'closed' ? ' · 아직 화면 공개 전' : ''}`}
        >
          {r.ranking.length === 0 ? (
            <p className="ad-empty-line">유효한 기록이 없어요.</p>
          ) : (
            <div className="ad-table-wrap ad-table-wrap--tall">
              <table className="ad-table">
                <thead>
                  <tr>
                    <th className="ad-num">순위</th>
                    <th>이름</th>
                    <th className="ad-num">기록(초)</th>
                    <th className="ad-num">오차</th>
                  </tr>
                </thead>
                <tbody>
                  {r.ranking.map((row) => (
                    <tr key={row.participantId} className={marks.won.has(row.participantId) ? 'is-win' : marks.gift.has(row.participantId) ? 'is-gift' : ''}>
                      <td className="ad-num">
                        {row.rank}
                        {row.tie && (
                          <span className="ad-tie" title="오차가 같아 서버 추첨으로 순서를 정했어요">
                            동점
                          </span>
                        )}
                      </td>
                      <td>
                        <NameTag id={row.participantId} marks={marks} />
                      </td>
                      <td className="ad-num ad-mono">{formatSec(row.ms)}</td>
                      <td className="ad-num ad-mono">{formatError(row.ms - r.targetMs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
      {r.stage === 'reveal' && <Awards slots={r.awards} practice={r.practice} party={r.edition === 'party'} />}
      {planned && !editable && <PlanCard r={r} editable={false} />}
      <Entrants r={r} marks={marks} />
    </>
  );
}

/** 파티 버전: 지금 라운드와 라운드 계획 */
function PlanCard({ r, editable }: { r: NsecRound; editable: boolean }) {
  const { view } = useAdmin();
  const { no, total } = nsecPlace(planOf(view, r.prizeId), r.plan ?? 0);
  const prize = view.prizes.find((p) => p.id === r.prizeId);
  return (
    <Card title="라운드 순서" meta={editable ? '지금 라운드는 시작하기 전까지 바꿀 수 있어요' : '다음 라운드부터 바꿀 수 있어요'} className="ad-nsec-cfg">
      <div className="ad-nsec-now">
        <span className="ad-nsec-target">
          {formatTarget(r.targetMs)}
          <small>초</small>
        </span>
        <Badge tone={r.practice ? 'info' : 'win'}>{r.practice ? '연습 — 당첨 없음' : `실전 ${no}/${total} — 상위 ${r.winners ?? 1}명에게 선물`}</Badge>
      </div>
      {prize && <NsecPlanEditor prize={prize} />}
      {editable && <VisibleField r={r} />}
    </Card>
  );
}

/** 시작하고 진행 시간을 보여 주는 시간 */
function VisibleField({ r }: { r: NsecRound }) {
  const { send, pending } = useAdmin();
  const [visible, setVisible] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (visible === null) return;
    const ms = parseVisible(visible);
    if (ms === null) return setError('진행 시간 표시는 0~10초 사이로 입력해 주세요.');
    setError(null);
    const ack = await send({ type: 'nsec.config', visibleMs: ms });
    if (ack?.ok) setVisible(null);
  };
  return (
    <div className="ad-field-row">
      <span className="ad-field-k">진행 시간 표시</span>
      <form
        className="ad-inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <input className="ad-input ad-input--num" inputMode="decimal" aria-label="진행 시간 표시(초)" value={visible ?? String(r.visibleMs / 1000)} onChange={(e) => setVisible(e.target.value)} />
        <span className="ad-unit">초 동안 보여 주고 숨김</span>
        <button type="submit" className="ad-btn" disabled={pending('nsec.config') || visible === null}>
          적용
        </button>
      </form>
      {error && <p className="ad-field-error">{error}</p>}
    </div>
  );
}

function NsecConfig({ r, editable }: { r: NsecRound; editable: boolean }) {
  const { send, pending } = useAdmin();
  const [target, setTarget] = useState<string | null>(null);
  const [visible, setVisible] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = pending('nsec.config');
  const cfg = { targetMs: r.targetMs, practice: r.practice, visibleMs: r.visibleMs };
  const apply = async (patch: Partial<typeof cfg>) => {
    setError(null);
    const ack = await send({ type: 'nsec.config', ...cfg, ...patch });
    return Boolean(ack?.ok);
  };

  if (!editable) {
    return (
      <Card className="ad-nsec-cfg is-locked">
        <div className="ad-nsec-now">
          <span className="ad-nsec-target">
            {formatTarget(r.targetMs)}
            <small>초</small>
          </span>
          <Badge tone={r.practice ? 'info' : 'win'}>{r.practice ? '연습' : '실전'}</Badge>
          <span className="ad-muted">진행 시간 {r.visibleMs / 1000}초 표시</span>
        </div>
        <p className="ad-muted ad-small">이미 시작한 라운드라 바꿀 수 없어요. 다음 라운드를 준비하면 다시 정할 수 있어요.</p>
      </Card>
    );
  }

  const submitTarget = async () => {
    if (target === null) return;
    const ms = parseTarget(target);
    if (ms === null) return setError('목표 초는 1~60초, 소수점 둘째 자리까지 입력해 주세요.');
    if (await apply({ targetMs: ms })) setTarget(null);
  };
  const submitVisible = async () => {
    if (visible === null) return;
    const ms = parseVisible(visible);
    if (ms === null) return setError('진행 시간 표시는 0~10초 사이로 입력해 주세요.');
    if (await apply({ visibleMs: ms })) setVisible(null);
  };

  return (
    <Card title="목표 시간" meta="참가 열기 전 · 마감 전까지 바꿀 수 있어요" className="ad-nsec-cfg">
      <div className="ad-nsec-now">
        <span className="ad-nsec-target">
          {formatTarget(r.targetMs)}
          <small>초</small>
        </span>
        <Badge tone={r.practice ? 'info' : 'win'}>{r.practice ? '연습 — 당첨 없음' : (r.winners ?? 1) > 1 ? `실전 — 상위 ${r.winners}명 당첨` : '실전 — 1명 당첨'}</Badge>
      </div>
      <div className="ad-field-row">
        <span className="ad-field-k">프리셋</span>
        <div className="ad-presets">
          {NSEC_PRESETS.map((p) => {
            const on = p.targetMs === r.targetMs && p.practice === r.practice;
            return (
              <button
                key={`${p.targetMs}-${p.practice}`}
                type="button"
                className={`ad-btn ad-preset${on ? ' is-on' : ''}`}
                disabled={busy}
                onClick={() => !on && void apply({ targetMs: p.targetMs, practice: p.practice })}
              >
                {formatTarget(p.targetMs)}초{p.practice ? ' (연습)' : ''}
              </button>
            );
          })}
        </div>
      </div>
      <div className="ad-field-row">
        <span className="ad-field-k">직접 입력</span>
        <form
          className="ad-inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submitTarget();
          }}
        >
          <input
            className="ad-input ad-input--num"
            inputMode="decimal"
            aria-label="목표 초"
            value={target ?? formatTarget(r.targetMs)}
            onChange={(e) => setTarget(e.target.value)}
          />
          <span className="ad-unit">초</span>
          <button type="submit" className="ad-btn" disabled={busy || target === null}>
            적용
          </button>
        </form>
        <Segmented
          label="연습 또는 실전"
          value={r.practice ? 'practice' : 'real'}
          options={[
            { value: 'practice', label: '연습' },
            { value: 'real', label: '실전' },
          ]}
          disabled={busy}
          onChange={(v) => void apply({ practice: v === 'practice' })}
        />
      </div>
      <div className="ad-field-row">
        <span className="ad-field-k">진행 시간 표시</span>
        <form
          className="ad-inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submitVisible();
          }}
        >
          <input
            className="ad-input ad-input--num"
            inputMode="decimal"
            aria-label="진행 시간 표시(초)"
            value={visible ?? String(r.visibleMs / 1000)}
            onChange={(e) => setVisible(e.target.value)}
          />
          <span className="ad-unit">초 동안 보여 주고 숨김</span>
          <button type="submit" className="ad-btn" disabled={busy || visible === null}>
            적용
          </button>
        </form>
      </div>
      {error && <p className="ad-field-error">{error}</p>}
    </Card>
  );
}
