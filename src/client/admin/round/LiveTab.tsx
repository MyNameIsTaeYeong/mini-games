// 진행 탭: 지금 회차의 상태와 게임별 상세
import type { AdminRound } from '../../../shared/types.ts';
import { formatClock } from '../../../shared/format.ts';
import { useAdmin } from '../context.ts';
import { isFinished, marksFor, phaseOf, roundTitle, stageLabel, VIEW_LABELS } from '../labels.ts';
import { Badge, Empty } from '../ui.tsx';
import { RoundList } from './common.tsx';
import { DoorPanel } from './DoorPanel.tsx';
import { LupiPanel } from './LupiPanel.tsx';
import { MarathonPanel } from './MarathonPanel.tsx';
import { NsecPanel } from './NsecPanel.tsx';
import { PlanePanel } from './PlanePanel.tsx';

import './round.css';

export default function LiveTab() {
  const { view } = useAdmin();
  const r = view.round;
  if (!r) return <NoRound />;
  const marks = marksFor(view, r.no);
  return (
    <div className="ad-live">
      <RoundHead r={r} />
      {r.game === 'marathon' && <MarathonPanel r={r} marks={marks} />}
      {r.game === 'door' && <DoorPanel r={r} marks={marks} />}
      {r.game === 'nsec' && <NsecPanel r={r} marks={marks} />}
      {r.game === 'lupi' && <LupiPanel r={r} marks={marks} />}
      {r.game === 'plane' && <PlanePanel r={r} marks={marks} />}
    </div>
  );
}

function RoundHead({ r }: { r: AdminRound }) {
  const { view } = useAdmin();
  const prize = view.prizes.find((p) => p.id === r.prizeId);
  const elsewhere = view.show.view !== 'round';
  return (
    <div className="ad-rh">
      <div className="ad-rh-line">
        <h2 className="ad-rh-title">{roundTitle(r)}</h2>
        <span className={`ad-stage ad-stage--${phaseOf(r)} ad-stage--lg`}>{stageLabel(r.game, r.stage)}</span>
        {isFinished(r) && <Badge tone="muted">끝난 게임</Badge>}
      </div>
      <div className="ad-rh-sub">
        <span>{prize?.name ?? '(삭제된 상품)'}</span>
        {prize && (
          <span>
            남은 수량 <b>{prize.remaining}</b> / {prize.quantity}
          </span>
        )}
        <span>
          참가 <b>{r.entrants.length}</b>명
        </span>
        <span className="ad-muted ad-wide-only">준비 {formatClock(r.createdAt)}</span>
      </div>
      {elsewhere && (
        <p className="ad-rh-note">
          발표용 화면에는 지금 <b>{VIEW_LABELS[view.show.view]}</b>이 떠 있어요. 게임 장면이 아니에요.
        </p>
      )}
    </div>
  );
}

function NoRound() {
  const { view, goTab } = useAdmin();
  return (
    <div className="ad-live">
      <Empty title="진행 중인 게임이 없어요">
        <p>
          <b>다음 동작</b> 버튼으로 상품을 소개한 뒤 게임을 준비하세요. 다른 상품을 먼저 하려면 상품 탭에서 ‘소개’나 ‘게임 준비’를 누르면 돼요.
        </p>
        <button type="button" className="ad-btn" onClick={() => goTab('prizes')}>
          상품 탭으로
        </button>
      </Empty>
      <RoundList view={view} />
    </div>
  );
}
