// 배경에 은은하게 깔리는 움직임: 천천히 흔들리는 무대 조명(Beams)과 떠오르는 금빛 먼지(GoldDust).
// transform · opacity만 움직여서 노트북에서도 가볍게 돌아갑니다.
import { useMemo, type CSSProperties } from 'react';
import './Ambient.css';

export function GoldDust({ count = 24, rise = 1160, className = '' }: { count?: number; rise?: number; className?: string }) {
  const motes = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const d = 16 + Math.random() * 18;
        return {
          '--x': `${((i + Math.random()) / count) * 100}%`,
          '--s': `${3 + Math.random() * 5}px`,
          '--d': `${d}s`,
          '--delay': `${-Math.random() * d}s`,
          '--drift': `${(Math.random() - 0.5) * 140}px`,
          '--o': (0.25 + Math.random() * 0.5).toFixed(2),
          '--rise': `${rise}px`,
        } as CSSProperties;
      }),
    [count, rise],
  );
  return (
    <div className={`sc-dust ${className}`} aria-hidden>
      {motes.map((style, i) => (
        <i key={i} style={style} />
      ))}
    </div>
  );
}

/** 위에서 내려오는 두 줄기 조명. 아주 천천히 좌우로 흔들립니다 */
export function Beams({ className = '' }: { className?: string }) {
  return (
    <div className={`sc-beams ${className}`} aria-hidden>
      <span className="sc-beam sc-beam-l" />
      <span className="sc-beam sc-beam-r" />
    </div>
  );
}
