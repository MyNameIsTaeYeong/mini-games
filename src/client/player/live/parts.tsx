// 휴대폰 중계 공용 조각: 제목 줄 · 당첨 카드 · 내 기록 목록 · 종이 조각
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { MyAward, MyRecord } from '../../../shared/types.ts';
import { serverNow } from '../../lib/realtime.ts';

/** 게임 이름 + 지금 단계. on이면 “중계 중” 불빛 */
export function LiveTop({ title, stage, on = false }: { title: ReactNode; stage: string; on?: boolean }) {
  return (
    <header className="lv-top">
      <h1 className="lv-title">{title}</h1>
      <span className={`lv-stage${on ? ' is-on' : ''}`}>
        {on && <i aria-hidden="true" />}
        {stage}
      </span>
    </header>
  );
}

/** 참가하지 않은 사람에게: 이 게임은 구경 중 */
export function Watching({ children = '이번 게임은 참가하지 않았어요 · 구경하는 중' }: { children?: ReactNode }) {
  return <p className="lv-watching">{children}</p>;
}

/** 서버 시각 at을 지났는지. 지나는 순간 한 번 다시 그립니다 */
export function usePast(at: number): boolean {
  const [, redraw] = useState(0);
  const past = serverNow() >= at;
  useEffect(() => {
    if (past) return;
    const timer = setTimeout(() => redraw((n) => n + 1), Math.max(0, at - serverNow()) + 20);
    return () => clearTimeout(timer);
  }, [at, past]);
  return past;
}

/** 서버 시각 at에 시작하는 CSS 애니메이션의 지연(ms). 이미 지난 일이면 음수라 새로고침해도 같은 지점부터 이어집니다 */
export function useDelay(at: number): number {
  const [state, setState] = useState(() => ({ at, delay: Math.round(at - serverNow()) }));
  if (state.at === at) return state.delay;
  const next = { at, delay: Math.round(at - serverNow()) };
  setState(next);
  return next.delay;
}

/**
 * 이 게임의 내 결과. 당첨이면 축하, 이미 상품을 받은 사람이면 제외 안내, 아니면 lose 문구.
 * 결과가 나온 순간에 봤을 때만 종이 조각을 날립니다(새로고침으로 다시 열면 조용히).
 */
export function AwardCard({ award, prize, lose, at }: { award: MyAward; prize: string; lose: ReactNode; at: number }) {
  const [fresh] = useState(() => serverNow() - at < 6000);
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    // 아래쪽을 보고 있었으면 축하 카드가 보이는 자리로 데려옵니다.
    if (award && fresh) card.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [award, fresh]);
  if (award === 'win') {
    return (
      <section ref={card} className="lv-award is-win" role="status">
        {fresh && <Confetti />}
        <p className="lv-award-k">축하해요!</p>
        <p className="lv-award-big">당첨</p>
        <p className="lv-award-prize">{prize}</p>
      </section>
    );
  }
  if (award === 'again') {
    return (
      <section ref={card} className="lv-award is-again" role="status">
        <p className="lv-award-k">또 당첨 자리예요!</p>
        <p className="lv-award-sub">이미 상품을 받으셔서 이번 상품은 다음 분께 넘어가요</p>
      </section>
    );
  }
  return lose ? (
    <section className="lv-award is-lose">
      <p className="lv-award-sub">{lose}</p>
    </section>
  ) : null;
}

/** 위에서 한 번 흩날리는 종이 조각 */
export function Confetti({ count = 34 }: { count?: number }) {
  const bits = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        '--x': `${(i / count) * 100 + Math.random() * 4}%`,
        '--dx': `${(Math.random() - 0.5) * 90}px`,
        '--rot': `${(Math.random() - 0.5) * 900}deg`,
        '--w': `${5 + Math.random() * 5}px`,
        '--h': `${8 + Math.random() * 8}px`,
        '--hue': ['#f4dcc6', '#e9c4a4', '#e2392c', '#fff3e6', '#c99a78'][i % 5],
        animationDelay: `${Math.random() * 500}ms`,
        animationDuration: `${1900 + Math.random() * 1300}ms`,
      })) as CSSProperties[],
    [count],
  );
  return (
    <div className="lv-confetti" aria-hidden="true">
      {bits.map((style, i) => (
        <i key={i} style={style} />
      ))}
    </div>
  );
}

/** 끝난 게임의 내 기록(최근 것이 위) */
export function Records({ records }: { records: MyRecord[] }) {
  if (records.length === 0) return null;
  return (
    <section className="lv-records">
      <h2 className="lv-h2">내 기록</h2>
      <ol>
        {records.map((r) => (
          <li key={r.no} className={`lv-record${r.award === 'win' ? ' is-win' : ''}`}>
            <div className="lv-record-head">
              <span className="lv-record-title">{r.title}</span>
              {r.award === 'win' && <em className="lv-tag is-win">당첨</em>}
              {r.award === 'again' && <em className="lv-tag">당첨 자리 · 제외</em>}
            </div>
            <p className="lv-record-main">{r.main}</p>
            <p className="lv-record-sub">{r.sub}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
