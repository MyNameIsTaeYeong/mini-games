// 발표용 화면에서 쓰는 선 아이콘(글자 색을 따라감). 이모지는 기기마다 모양이 달라 SVG로 그립니다.

export function GiftIcon({ className = '', strokeWidth = 1.6 }: { className?: string; strokeWidth?: number }) {
  return (
    <svg className={className} viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="7" y="18" width="34" height="9" rx="1.5" />
      <path d="M10 27v14.5a1.5 1.5 0 0 0 1.5 1.5h25a1.5 1.5 0 0 0 1.5-1.5V27" />
      <path d="M24 18v25" />
      <path d="M24 18c-2.6-5.6-9.6-9.4-12-5.6-2 3.2 3.6 5.6 12 5.6Z" />
      <path d="M24 18c2.6-5.6 9.6-9.4 12-5.6 2 3.2-3.6 5.6-12 5.6Z" />
    </svg>
  );
}

export function PhoneScanIcon({ className = '' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="13" y="4" width="22" height="40" rx="4" />
      <path d="M21 39h6" />
      <path d="M18 14v-2h2M28 12h2v2M30 26v2h-2M20 28h-2v-2" />
      <rect x="21.5" y="17.5" width="5" height="5" rx="0.5" />
    </svg>
  );
}
