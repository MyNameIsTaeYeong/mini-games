// 절제된 금빛 축하 효과. 마운트될 때 한 번: 가운데가 은은하게 번쩍이고 금색 종이 · 스팽글 · 반짝이가 터져 나와 천천히 떨어집니다.
import { useEffect, useMemo, type CSSProperties } from 'react';
import { sfx } from '../sfx.ts';
import './Celebrate.css';

type BitKind = 'strip' | 'dot' | 'spark';

export function Celebrate({ sound = false, count = 46, originX = 50, originY = 45 }: { sound?: boolean; count?: number; originX?: number; originY?: number }) {
  const bits = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.45;
        const dist = 240 + Math.random() * 440;
        const roll = Math.random();
        const kind: BitKind = roll < 0.6 ? 'strip' : roll < 0.86 ? 'dot' : 'spark';
        const tone = Math.random() < 0.78 ? 'gold' : 'ivory';
        const size = kind === 'strip' ? 9 + Math.random() * 11 : kind === 'dot' ? 7 + Math.random() * 6 : 16 + Math.random() * 12;
        return {
          kind,
          tone,
          style: {
            '--dx': `${Math.cos(angle) * dist}px`,
            '--dy': `${Math.sin(angle) * dist * 0.72 - 110}px`,
            '--fall': `${240 + Math.random() * 220}px`,
            '--rot': `${Math.random() * 720 - 360}deg`,
            '--flip': `${(Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 540)}deg`,
            width: size,
            height: kind === 'strip' ? 4 : size,
            animationDelay: `${Math.random() * 160}ms`,
            animationDuration: `${2000 + Math.random() * 700}ms`,
          } as CSSProperties,
        };
      }),
    [count],
  );
  useEffect(() => {
    if (sound) sfx.play('fanfare');
  }, [sound]);
  return (
    <div className="celebrate" style={{ left: `${originX}%`, top: `${originY}%` }} aria-hidden>
      <span className="celebrate-flash" />
      {bits.map((b, i) => (
        <span key={i} className={`celebrate-bit ${b.kind} ${b.tone}`} style={b.style} />
      ))}
    </div>
  );
}
