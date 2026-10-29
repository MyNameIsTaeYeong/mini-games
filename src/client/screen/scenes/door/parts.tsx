// 소수의 문 장면들이 함께 쓰는 조각: 윗줄, 장식 문(아치), 상품 표시
import type { ReactNode } from 'react';
import type { ScreenDoor, ScreenPrize } from '../../../../shared/types.ts';

/** 윗줄: 게임 이름 · 문항 번호(왼쪽)와 상황 숫자(오른쪽) */
export function DoorTop({ round, right, label = '소수의 문' }: { round: ScreenDoor; right?: ReactNode; label?: string }) {
  return (
    <header className="door-top">
      <div className="door-top-left">
        <span className="door-top-game">{label}</span>
        {round.questionNo > 0 && label === '소수의 문' && (
          <span className="door-top-q">
            <b className="door-serif">Q{round.questionNo}</b>
            <span>/ {round.questionTotal}</span>
          </span>
        )}
      </div>
      <div className="door-top-right">{right}</div>
    </header>
  );
}

/** 윗줄 오른쪽 숫자 한 칸 */
export function TopStat({ label, value, unit }: { label: string; value: ReactNode; unit: string }) {
  return (
    <span className="door-stat">
      <span className="door-stat-label">{label}</span>
      <b className="door-stat-value">{value}</b>
      <span className="door-stat-unit">{unit}</span>
    </span>
  );
}

/** 장식용 문. lit이면 문틈으로 빛이 새어 나옵니다 */
export function Arch({ letter, lit = false, className = '' }: { letter: 'A' | 'B'; lit?: boolean; className?: string }) {
  return (
    <div className={`door-arch ${lit ? 'is-lit' : ''} ${className}`} aria-hidden>
      <span className="door-arch-letter door-serif">{letter}</span>
      <span className="door-arch-knob" />
    </div>
  );
}

/** 상품 이름(이미지가 있으면 작게 함께) */
export function PrizeTag({ prize, count = true }: { prize: ScreenPrize | null; count?: boolean }) {
  if (!prize) return null;
  return (
    <div className="door-prize">
      {prize.imageUrl && <img className="door-prize-img" src={prize.imageUrl} alt="" />}
      <span className="door-prize-name">{prize.name}</span>
      {count && <span className="door-prize-qty">{prize.quantity}개</span>}
    </div>
  );
}
