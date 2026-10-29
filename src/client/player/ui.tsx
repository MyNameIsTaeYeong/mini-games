// 휴대폰 화면 공용 조각: 아이콘 · 안내 화면 · 남은 시간
import type { ReactNode } from 'react';

export type IconName = 'check' | 'screen' | 'lock' | 'alert' | 'clock' | 'spark';

const PATHS: Record<IconName, ReactNode> = {
  check: <path d="M5.5 12.6l4.1 4.1 8.9-9.4" />,
  screen: (
    <>
      <rect x="3.5" y="4.5" width="17" height="11.5" rx="1.8" />
      <path d="M8.5 20h7M12 16v4" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2.2" />
      <path d="M8.5 10.5V7.8a3.5 3.5 0 0 1 7 0v2.7" />
    </>
  ),
  alert: (
    <>
      <path d="M12 6.8v7" />
      <path d="M12 17.4v.1" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="8.2" />
      <path d="M12 7.8V12l2.8 2" />
    </>
  ),
  spark: <path d="M12 3c.7 4.7 3.3 7.3 8 8-4.7.7-7.3 3.3-8 8-.7-4.7-3.3-7.3-8-8 4.7-.7 7.3-3.3 8-8z" fill="currentColor" stroke="none" />,
};

export function Icon({ name }: { name: IconName }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name]}
    </svg>
  );
}

type Tone = 'gold' | 'live' | 'muted' | 'warn';

/** 가운데 정렬 안내 화면(참여 완료 · 진행 중 · 마감 등) */
export function StatusScreen({ icon, tone = 'gold', title, sub, children }: { icon: IconName; tone?: Tone; title: string; sub?: string; children?: ReactNode }) {
  return (
    <section className="pl-screen pl-screen--center">
      <div className={`pl-emblem pl-emblem--${tone}`}>
        <Icon name={icon} />
      </div>
      <h1 className={`pl-status-title${title.length > 14 ? ' pl-status-title--long' : ''}`}>{title}</h1>
      {sub && <p className="pl-status-sub">{sub}</p>}
      {children}
    </section>
  );
}

/** “참여 완료! 앞 화면을 봐 주세요” → 제목 “참여 완료!”, 안내 “앞 화면을 봐 주세요” */
export function splitDone(text: string): { title: string; sub?: string } {
  const i = text.indexOf('! ');
  if (i < 0) return { title: text };
  return { title: text.slice(0, i + 1), sub: text.slice(i + 2) };
}

/** 마감까지 남은 초. 5초 이하면 붉게 */
export function Remaining({ ms }: { ms: number }) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  return (
    <span className={`pl-timer${sec <= 5 ? ' pl-timer--urgent' : ''}`} role="timer" aria-label={`남은 시간 ${sec}초`}>
      <Icon name="clock" />
      {sec}
      <small>초</small>
    </span>
  );
}
