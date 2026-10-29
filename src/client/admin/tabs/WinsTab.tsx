// 당첨 · 작은 선물 탭: 상품별 당첨자와 남은 수량, 중복 당첨 작은 선물 지급 기록
import { GAME_NAMES } from '../../../shared/games.ts';
import { formatClock } from '../../../shared/format.ts';
import { useAdmin } from '../context.ts';
import { Card, Meter } from '../ui.tsx';

import './tabs.css';

export default function WinsTab() {
  const { view } = useAdmin();
  const total = view.prizes.reduce((n, p) => n + p.quantity, 0);
  const orphan = view.wins.filter((w) => !view.prizes.some((p) => p.id === w.prizeId));
  return (
    <div>
      <div className="ad-tabhead">
        <h2>당첨 · 작은 선물</h2>
        <p className="ad-tabhead-meta">
          당첨 <b>{view.wins.length}</b> / {total}개 · 작은 선물 지급 <b>{view.gifts.length}</b>개
        </p>
      </div>
      <div className="ad-wins-grid">
        <div className="ad-wins-col">
          {view.prizes.map((p) => {
            const wins = view.wins.filter((w) => w.prizeId === p.id).sort((a, b) => a.at - b.at);
            const given = p.quantity - p.remaining;
            return (
              <Card
                key={p.id}
                title={p.name}
                meta={
                  <>
                    {GAME_NAMES[p.game]} · 남은 <b>{p.remaining}</b> / {p.quantity}
                  </>
                }
                className="ad-wincard"
              >
                <Meter value={p.quantity ? given / p.quantity : 0} tone={p.remaining === 0 ? 'green' : 'gold'} />
                {wins.length === 0 ? (
                  <p className="ad-empty-line">아직 당첨자가 없어요.</p>
                ) : (
                  <ol className="ad-winlist">
                    {wins.map((w, i) => (
                      <li key={w.id}>
                        <span className="ad-winlist-no">{i + 1}</span>
                        <span className="ad-winlist-name">{w.name}</span>
                        <span className="ad-muted ad-small">#{w.roundNo}</span>
                        <span className="ad-muted ad-mono ad-small">{formatClock(w.at)}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </Card>
            );
          })}
          {orphan.length > 0 && (
            <Card title="(삭제된 상품)">
              <ol className="ad-winlist">
                {orphan.map((w, i) => (
                  <li key={w.id}>
                    <span className="ad-winlist-no">{i + 1}</span>
                    <span className="ad-winlist-name">{w.name}</span>
                    <span className="ad-muted ad-small">{w.prizeName}</span>
                  </li>
                ))}
              </ol>
            </Card>
          )}
        </div>
        <Card title="작은 선물" meta={`지급 ${view.gifts.length}개`} className="ad-gifts">
          <p className="ad-muted ad-small">기당첨자가 다시 당첨 자리에 오면 자동으로 기록돼요(“또?”). 상품은 다음 사람에게 넘어가요.</p>
          {view.gifts.length === 0 ? (
            <p className="ad-empty-line">아직 작은 선물을 준 적이 없어요.</p>
          ) : (
            <div className="ad-table-wrap">
              <table className="ad-table">
                <thead>
                  <tr>
                    <th className="ad-num">#</th>
                    <th>이름</th>
                    <th>게임</th>
                    <th>시각</th>
                  </tr>
                </thead>
                <tbody>
                  {[...view.gifts]
                    .sort((a, b) => a.at - b.at)
                    .map((g, i) => (
                      <tr key={g.id}>
                        <td className="ad-num ad-muted">{i + 1}</td>
                        <td>{g.name}</td>
                        <td className="ad-clip" title={g.prizeName}>
                          {GAME_NAMES[g.game]} #{g.roundNo}
                        </td>
                        <td className="ad-mono ad-muted">{formatClock(g.at)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
