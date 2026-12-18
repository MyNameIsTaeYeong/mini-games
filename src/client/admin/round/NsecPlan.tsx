// 정확히 N초 라운드 계획(파티 경품추첨 버전): 상품마다 라운드별 목표 초와 선물 개수를 정하고, 줄을 더하거나 빼서 몇 번 할지 정합니다.
// 진행 탭과 설정 탭에서 같은 칸을 씁니다. 이미 시작한 라운드는 잠기고, 준비 중인 라운드와 그다음 라운드는 언제든 바꿀 수 있어요.
import { useRef, useState } from 'react';
import type { AdminPrize, AdminView, Id, NsecPlanRound, NsecRound } from '../../../shared/types.ts';
import { NSEC_PLAN_MAX, splitPrizes } from '../../../shared/games.ts';
import { formatTarget } from '../../../shared/format.ts';
import { useAdmin } from '../context.ts';
import { Badge, Stepper } from '../ui.tsx';

const GIFTS_MAX = 50;

/** "7.7" → 7700. 1~60초, 소수점 둘째 자리까지 */
export function parseTarget(text: string): number | null {
  const s = text.trim().replace(',', '.');
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(s)) return null;
  const ms = Math.round(Number(s) * 1000);
  return ms >= 1000 && ms <= 60_000 && ms % 10 === 0 ? ms : null;
}

const isOpen = (r: NsecRound) => r.stage === 'setup' || r.stage === 'entry' || r.stage === 'ready';
const gifts = (rows: readonly NsecPlanRound[]) => rows.reduce((n, r) => n + r.winners, 0);

/** 이 상품의 라운드 계획(따로 정하지 않았으면 기본 계획) */
export function planOf(view: AdminView, prizeId: Id): NsecPlanRound[] {
  return view.prizes.find((p) => p.id === prizeId)?.plan ?? view.settings.nsecPlan;
}

export function NsecPlanEditor({ prize }: { prize: AdminPrize }) {
  const { view, readOnly, send } = useAdmin();
  // 빠르게 여러 번 눌러도 빠지지 않게, 누르는 즉시 화면에 반영하고 계획 전체를 차례로 보냅니다(마지막 것이 남음).
  const [draft, setDraft] = useState<NsecPlanRound[] | null>(null);
  const version = useRef(0);
  const plan = draft ?? planOf(view, prize.id);
  const round = view.round?.game === 'nsec' && view.round.plan !== undefined && view.round.prizeId === prize.id ? view.round : null;
  const now = round?.plan ?? -1; // 지금 라운드의 줄
  const doneRows = round ? now + (round.stage === 'reveal' ? 1 : 0) : (prize.planDone ?? 0); // 결과까지 공개한 줄 수
  const locked = Math.max(prize.planDone ?? 0, round ? now + (isOpen(round) ? 0 : 1) : 0); // 이미 시작해서 바꿀 수 없는 줄 수
  const realCount = plan.filter((r) => !r.practice).length;
  const full = plan.length >= NSEC_PLAN_MAX;

  const save = async (next: NsecPlanRound[]) => {
    setDraft(next);
    const mine = ++version.current;
    await send({ type: 'prize.plan', id: prize.id, plan: next }, { key: `prize.plan:${prize.id}:${mine}` });
    if (version.current === mine) setDraft(null);
  };
  const change = (i: number, patch: Partial<NsecPlanRound>) => save(plan.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  const addReal = () => {
    const last = [...plan].reverse().find((r) => !r.practice);
    void save([...plan, { targetMs: last?.targetMs ?? 7000, practice: false, winners: 1 }]);
  };
  // 연습은 첫 실전 앞에. 게임 중이면 지금 라운드 바로 다음에(이미 한 라운드 앞에는 넣지 않음)
  const addPractice = () => {
    const first = plan.findIndex((r) => !r.practice);
    const at = Math.max(locked, round ? now + 1 : first < 0 ? plan.length : first);
    void save([...plan.slice(0, at), { targetMs: 5000, practice: true, winners: 0 }, ...plan.slice(at)]);
  };

  let no = 0;
  return (
    <fieldset className="ad-fs ad-plan-wrap" disabled={readOnly}>
      <div className="ad-plan-head" aria-hidden>
        <span>라운드</span>
        <span>목표</span>
        <span>선물</span>
      </div>
      <ol className="ad-plan">
        {plan.map((row, i) => {
          if (!row.practice) no++;
          const name = row.practice ? '연습' : `${no}라운드`;
          const done = i < doneRows;
          const current = i === now && !done;
          const fixed = i < locked;
          return (
            <li key={i} className={`ad-plan-row${current ? ' is-now' : ''}${done ? ' is-done' : ''}`}>
              <span className={`ad-plan-name${row.practice ? '' : ' is-real'}`}>{row.practice ? name : <>{no}<span className="ad-wide-only">라운드</span></>}</span>
              <span className="ad-plan-target">
                <TargetField value={row.targetMs} disabled={fixed} label={`${name} 목표 초`} onCommit={(targetMs) => void change(i, { targetMs })} />
                <span className="ad-unit">초</span>
              </span>
              <span className="ad-plan-gift">
                {row.practice ? (
                  <span className="ad-muted">없음</span>
                ) : (
                  <>
                    <Stepper value={row.winners} min={1} max={GIFTS_MAX} disabled={fixed} label={`${name} 선물 개수`} onChange={(winners) => void change(i, { winners })} />
                    <span className="ad-unit">개</span>
                  </>
                )}
              </span>
              <span className="ad-plan-end">
                {done ? (
                  <Badge tone="muted">완료</Badge>
                ) : current ? (
                  <Badge tone="live">{fixed ? '진행 중' : '지금'}</Badge>
                ) : (
                  <button
                    type="button"
                    className="ad-link ad-link--danger"
                    disabled={!row.practice && realCount <= 1}
                    title={!row.practice && realCount <= 1 ? '실전 라운드는 하나 이상 있어야 해요' : undefined}
                    aria-label={`${name} 빼기`}
                    onClick={() => void save(plan.filter((_, k) => k !== i))}
                  >
                    빼기
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      <div className="ad-plan-tools">
        <button type="button" className="ad-btn" disabled={full} onClick={addReal}>
          + 라운드 추가
        </button>
        <button type="button" className="ad-btn" disabled={full} onClick={addPractice}>
          + 연습 추가
        </button>
      </div>
      <PlanCheck prize={prize} plan={plan} from={doneRows} round={round} locked={locked} onSplit={save} />
    </fieldset>
  );
}

/** 선물 합계가 상품 수량과 맞는지(게임 중이면 아직 안 준 선물과 남은 상품). 안 맞으면 어느 쪽이든 한 번에 맞출 수 있게 */
function PlanCheck(props: { prize: AdminPrize; plan: NsecPlanRound[]; from: number; round: NsecRound | null; locked: number; onSplit: (next: NsecPlanRound[]) => Promise<void> }) {
  const { prize, plan, from, round, locked, onSplit } = props;
  const { send } = useAdmin();
  const real = plan.filter((r) => !r.practice).length;
  // 시작했으면(지금 라운드가 있거나 공개한 라운드가 있으면) 아직 주지 않은 라운드의 선물과 남은 상품을, 시작 전이면 전체를 견줍니다.
  const need = gifts(plan.slice(from));
  const have = round || from > 0 ? prize.remaining : prize.quantity;
  const gap = have - need;
  const open = plan.map((r, i) => (i >= locked && !r.practice ? i : -1)).filter((i) => i >= 0);
  const share = have - gifts(plan.slice(from, Math.max(from, locked))); // 이미 시작한 라운드 몫을 뺀 나머지
  const split = () => {
    const parts = splitPrizes(share, open.length);
    void onSplit(plan.map((r, i) => (open.includes(i) ? { ...r, winners: parts[open.indexOf(i)] } : r)));
  };
  const started = from > 0;
  const finished = from >= plan.length;
  return (
    <div className={`ad-plan-check${gap === 0 ? ' is-ok' : ' is-off'}`}>
      {finished ? (
        <p>
          정한 라운드를 모두 했어요
          {gap > 0 ? (
            <>
              {' '}
              — 상품이 <b>{gap}개 남았어요</b>. 더 하려면 라운드를 추가하세요
            </>
          ) : (
            ' — 상품도 모두 나갔어요'
          )}
        </p>
      ) : (
        <p>
          {started ? (
            <>
              남은 라운드의 선물 <b>{need}</b>개 · 남은 상품 <b>{have}</b>개
            </>
          ) : (
            <>
              실전 <b>{real}</b>라운드 · 선물 모두 <b>{need}</b>개 · 상품 <b>{have}</b>개
            </>
          )}
          {gap === 0 ? (
            ' — 딱 맞아요'
          ) : gap < 0 ? (
            <>
              {' '}
              — 상품이 <b>{-gap}개 모자라요</b>. 떨어지면 거기서 끝나요
            </>
          ) : (
            <>
              {' '}
              — 상품이 <b>{gap}개 남아요</b>
            </>
          )}
        </p>
      )}
      {gap !== 0 && !finished && (
        <div className="ad-plan-fix">
          {open.length > 0 && share >= open.length && share <= open.length * GIFTS_MAX && (
            <button type="button" className="ad-btn ad-btn--sm" onClick={split}>
              선물을 {have}개에 맞춰 나누기
            </button>
          )}
          <button
            type="button"
            className="ad-btn ad-btn--sm"
            onClick={() => void send({ type: 'prize.update', id: prize.id, quantity: prize.quantity - gap }, { key: `prize.update:${prize.id}`, done: `‘${prize.name}’ 수량을 ${prize.quantity - gap}개로 바꿨어요.` })}
          >
            상품 수량을 {prize.quantity - gap}개로
          </button>
        </div>
      )}
    </div>
  );
}

/** 목표 초 칸: 포커스를 잃거나 Enter를 누르면 저장, Esc는 취소 */
function TargetField({ value, onCommit, disabled, label }: { value: number; onCommit: (ms: number) => void; disabled: boolean; label: string }) {
  const { toast } = useAdmin();
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const finish = () => {
    const text = draft;
    setDraft(null);
    if (cancelled.current || text === null || text.trim() === '') {
      cancelled.current = false;
      return;
    }
    const ms = parseTarget(text);
    if (ms === null) return toast('목표 초는 1~60초, 소수점 둘째 자리까지 입력해 주세요.', 'error');
    if (ms !== value) onCommit(ms);
  };
  return (
    <input
      className="ad-input ad-plan-input"
      inputMode="decimal"
      aria-label={label}
      disabled={disabled}
      value={draft ?? formatTarget(value)}
      onFocus={(e) => {
        setDraft(formatTarget(value));
        e.currentTarget.select();
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === 'Escape') {
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
    />
  );
}
