// “또?” 뱃지: 기당첨자 이름 옆에 붙습니다. 붙는 순간 통 튀어나오고(분홍 고리가 퍼짐), sound를 주면 효과음도 냅니다.
import { useEffect } from 'react';
import { sfx } from '../sfx.ts';
import { GiftIcon } from './icons.tsx';
import { useParty } from '../edition.ts';
import './AgainBadge.css';

export function AgainBadge({ size = 'md', sound = false, delay = 0 }: { size?: 'sm' | 'md' | 'lg' | 'xl'; sound?: boolean; delay?: number }) {
  useEffect(() => {
    if (!sound) return;
    // 올라가는 음이 뱃지가 커지는 순간과 겹치게 같은 시각에 냅니다.
    const timer = setTimeout(() => sfx.play('again'), delay);
    return () => clearTimeout(timer);
  }, [sound, delay]);
  return (
    <span className={`again-badge again-${size}`} style={{ animationDelay: `${delay}ms` }} aria-label="또 당첨">
      또?
    </span>
  );
}

/** 작은 선물 안내 문구(파티 경품추첨 버전은 중복 당첨이 없어 “이미 당첨 · 제외”. short는 자리가 좁을 때) */
export function GiftNote({ className = '', short = false }: { className?: string; short?: boolean }) {
  const party = useParty();
  if (party) return <span className={`gift-note is-excluded ${className}`}>{short ? '제외' : '이미 당첨 · 제외'}</span>;
  return (
    <span className={`gift-note ${className}`}>
      <GiftIcon className="gift-note-icon" strokeWidth={2.6} />
      작은 선물
    </span>
  );
}

/** 이미 받은 사람이 빠져 상품이 넘어갔을 때, 받은 사람을 알아보게 붙이는 표시(파티 경품추첨 버전) */
export function WinNote() {
  return <span className="win-note">당첨</span>;
}
