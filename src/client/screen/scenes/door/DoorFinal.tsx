// 소수의 문: 최종 결과 — 당첨자(카드로 뽑힌 사람은 “카드” 표시)와 끝까지 살아남은 기당첨자(“또?” + 작은 선물)
import type { ScreenDoor, ScreenView } from '../../../../shared/types.ts';
import { DOOR } from '../../../../shared/timing.ts';
import { AgainBadge, GiftNote } from '../../components/AgainBadge.tsx';
import { Celebrate } from '../../components/Celebrate.tsx';
import { DoorTop } from './parts.tsx';
import { fitFont, useMountTime } from './timeline.ts';

export function DoorFinal({ view, round }: { view: ScreenView; round: ScreenDoor }) {
  const awards = round.final ?? [];
  const wins = awards.filter((a) => a.kind === 'win');
  const gifts = awards.filter((a) => a.kind === 'again');
  const mountAt = useMountTime();
  // 단계가 막 시작됐을 때만 축하 효과 · 소리(나중에 새로고침하면 결과만)
  const fresh = mountAt - round.stageAt < DOOR.finalMs;
  const cols = wins.length <= 4 ? Math.max(1, Math.min(2, wins.length)) : wins.length <= 6 ? 3 : 4;
  const plateW = cols === 4 ? 400 : cols === 3 ? 520 : 600;
  const rows = Math.ceil(wins.length / cols);
  const nameMax = gifts.length ? (rows > 2 ? 64 : 88) : rows > 2 ? 72 : 100;
  const delayOf = (i: number) => (fresh ? 350 + i * 170 : -5000);

  return (
    <div className={`door-final ${gifts.length ? 'has-gifts' : ''}`}>
      <DoorTop round={round} />
      {fresh && <Celebrate sound originX={50} originY={34} count={60} />}
      <div className="door-final-head">
        {view.prize && <p className="door-final-prize">{view.prize.name}</p>}
        <h2 className="door-final-title">축하합니다</h2>
      </div>
      {wins.length > 0 ? (
        <ol className="door-final-wins" style={{ gridTemplateColumns: `repeat(${cols}, ${plateW}px)` }}>
          {wins.map((a, i) => (
            <li key={a.id} className="door-final-win" style={{ animationDelay: `${delayOf(i)}ms` }}>
              <span className="door-final-name" style={{ fontSize: fitFont(a.name, plateW - 80, 1, nameMax, 36) }}>
                {a.name}
              </span>
              {a.detail && <span className="door-final-detail">{a.detail}</span>}
            </li>
          ))}
        </ol>
      ) : (
        <p className="door-final-empty">이번 상품의 당첨자는 없어요</p>
      )}
      {gifts.length > 0 && (
        <div className="door-final-gifts" style={{ animationDelay: `${delayOf(wins.length)}ms` }}>
          <p className="door-final-gifts-label">끝까지 살아남은 기당첨자</p>
          <ul>
            {gifts.map((a, i) => (
              <li key={a.id}>
                <span className="door-final-gift-name">{a.name}</span>
                <AgainBadge size="md" sound={fresh} delay={fresh ? delayOf(wins.length) + 400 + i * 260 : -5000} />
                <GiftNote />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
