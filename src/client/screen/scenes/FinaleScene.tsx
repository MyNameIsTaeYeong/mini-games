// 최종 수상자: 상품마다 한 줄씩(그림 · 상품명 · 수상자 이름) 차례로 공개하고, 다 나오면 금빛 축하와 함께 “감사합니다”.
// 이름이 많아도(약 25명) 한 화면에 들어가도록 글자 크기 단계를 재서 고릅니다.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { AgainBadge } from '../components/AgainBadge.tsx';
import { GoldDust } from '../components/Ambient.tsx';
import { Celebrate } from '../components/Celebrate.tsx';
import { onFontsChange } from '../components/FitText.tsx';
import { PrizeArt } from '../components/PrizeArt.tsx';
import { sfx } from '../sfx.ts';
import type { SceneProps } from './types.ts';
import './FinaleScene.css';

/** 크기 단계: 그림 한 변, 상품명, 수상자 이름, 줄 사이 여백(px) */
const TIERS = [
  { thumb: 124, label: 36, name: 66, pad: 22 },
  { thumb: 112, label: 34, name: 60, pad: 19 },
  { thumb: 100, label: 32, name: 54, pad: 16 },
  { thumb: 90, label: 30, name: 48, pad: 13 },
  { thumb: 80, label: 28, name: 44, pad: 11 },
  { thumb: 70, label: 26, name: 40, pad: 9 },
  { thumb: 60, label: 24, name: 36, pad: 7 },
  { thumb: 52, label: 22, name: 32, pad: 5 },
];

type Tier = (typeof TIERS)[number];

function tierVars(t: Tier): Record<string, string> {
  return { '--fin-thumb': `${t.thumb}px`, '--fin-label': `${t.label}px`, '--fin-name': `${t.name}px`, '--fin-pad': `${t.pad}px` };
}

// 공개 박자(ms)
const FIRST_ROW_AT = 1000;
const ROW_LEAD = 420; // 줄이 나타나고 첫 이름까지
const NAME_STEP = 130;
const ROW_GAP = 480;

export default function FinaleScene({ view }: SceneProps) {
  const finale = view.finale;
  const prizes = useMemo(() => finale?.prizes ?? [], [finale]);
  const gifts = finale?.gifts ?? 0;

  // 언제 무엇이 나오는지: 장면이 열릴 때 한 번 정합니다(그 뒤에 바뀐 이름은 바로 표시)
  const [plan] = useState(() => {
    let t = FIRST_ROW_AT;
    const rows = prizes.map((p) => {
      const at = t;
      const names = p.winners.map((_, j) => at + ROW_LEAD + j * NAME_STEP);
      t = at + ROW_LEAD + Math.max(1, p.winners.length) * NAME_STEP + ROW_GAP;
      return { at, names };
    });
    const giftsAt = gifts > 0 ? t : -1;
    const celebrateAt = gifts > 0 ? t + 700 : t;
    return { rows, giftsAt, celebrateAt, thanksAt: celebrateAt + 1300 };
  });

  // 이름이 화면에 들어가는 가장 큰 크기 단계 고르기(목록 높이를 판 높이와 비교)
  const boardRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const [tier, setTier] = useState(0);
  const contentKey = prizes.map((p) => `${p.name}:${p.winners.join(',')}`).join('|');
  useLayoutEffect(() => {
    const board = boardRef.current;
    const list = listRef.current;
    if (!board || !list) return;
    const apply = (t: Tier) => Object.entries(tierVars(t)).forEach(([k, v]) => list.style.setProperty(k, v));
    const measure = () => {
      let t = 0;
      for (; t < TIERS.length - 1; t++) {
        apply(TIERS[t]);
        if (list.scrollHeight <= board.clientHeight && list.scrollWidth <= board.clientWidth + 1) break;
      }
      apply(TIERS[t]);
      setTier(t);
    };
    measure();
    return onFontsChange(measure);
  }, [contentKey]);

  // 효과음: 상품 줄마다 종소리, 이름마다 아주 작은 딸깍, 끝나면 축하
  const [celebrate, setCelebrate] = useState(false);
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    plan.rows.forEach((row) => {
      timers.push(setTimeout(() => sfx.play('result', { gain: 0.75 }), row.at));
      row.names.forEach((at) => timers.push(setTimeout(() => sfx.play('tick', { gain: 0.6 }), at)));
    });
    timers.push(setTimeout(() => setCelebrate(true), plan.celebrateAt));
    return () => timers.forEach(clearTimeout);
  }, [plan]);

  const many = prizes.length > 6;
  return (
    <div className="fin">
      <GoldDust count={18} />
      <header className="fin-head">
        <h1 className="fin-title">최종 수상자</h1>
        <span className="fin-ornament" aria-hidden>
          <i />
        </span>
      </header>

      <div ref={boardRef} className="fin-board">
        <ol
          ref={listRef}
          className={many ? 'fin-list fin-list--two' : 'fin-list'}
          style={{ ...tierVars(TIERS[tier]), gridTemplateRows: many ? `repeat(${Math.ceil(prizes.length / 2)}, auto)` : undefined } as CSSProperties}
        >
          {prizes.map((p, i) => (
            <li key={p.id} className="fin-row" style={{ animationDelay: `${plan.rows[i]?.at ?? 0}ms` }}>
              <PrizeArt className="fin-thumb" imageUrl={p.imageUrl} name={p.name} />
              <div className="fin-body">
                <p className="fin-prize">{p.name}</p>
                <p className="fin-names">
                  {p.winners.length > 0 ? (
                    p.winners.map((name, j) => (
                      <span key={j} className="fin-name" style={{ animationDelay: `${plan.rows[i]?.names[j] ?? 0}ms` }}>
                        {name}
                      </span>
                    ))
                  ) : (
                    <span className="fin-name fin-none" style={{ animationDelay: `${(plan.rows[i]?.at ?? 0) + ROW_LEAD}ms` }}>
                      —
                    </span>
                  )}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </div>

      <footer className="fin-foot">
        {gifts > 0 && (
          <p className="fin-gifts" style={{ animationDelay: `${plan.giftsAt}ms` }}>
            <AgainBadge size="lg" sound delay={plan.giftsAt + 150} />
            <span>
              작은 선물 <b>{gifts}</b>개
            </span>
          </p>
        )}
        <p className="fin-thanks" style={{ animationDelay: `${plan.thanksAt}ms` }}>
          <span className="fin-thanks-main">감사합니다</span>
          <span className="fin-thanks-title">{view.title}</span>
        </p>
      </footer>

      {celebrate && <Celebrate sound originX={50} originY={42} count={56} />}
    </div>
  );
}
