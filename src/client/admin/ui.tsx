// 관리자 화면 공용 조각: 시계 · 뱃지 · 이름 · 입력칸 · 카드
import { useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import type { Id } from '../../shared/types.ts';
import { serverNow, useServerTime } from '../lib/realtime.ts';
import { useAdmin } from './context.ts';
import type { Marks } from './labels.ts';

/** 서버 시각이 t를 지났는지. 지나는 순간 한 번 다시 그립니다 */
export function useAfter(t: number): boolean {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const passed = serverNow() >= t;
  useEffect(() => {
    if (passed) return;
    const timer = setTimeout(rerender, Math.max(0, t - serverNow()) + 30);
    return () => clearTimeout(timer);
  }, [t, passed]);
  return passed;
}

/** 남은 시간: 1분 이상이면 "1:05", 아니면 "9초" */
export function Countdown({ to, done = '마감' }: { to: number; done?: string }) {
  const now = useServerTime(true, 250);
  const left = Math.max(0, to - now);
  const sec = Math.ceil(left / 1000);
  const text = left === 0 ? done : sec >= 60 ? `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` : `${sec}초`;
  return <span className={`ad-countdown${left === 0 ? ' is-zero' : sec <= 5 ? ' is-low' : ''}`}>{text}</span>;
}

export type BadgeTone = 'again' | 'win' | 'gift' | 'dup' | 'info' | 'muted' | 'live' | 'danger';

export function Badge({ tone = 'muted', children, title }: { tone?: BadgeTone; children: ReactNode; title?: string }) {
  return (
    <span className={`ad-badge ad-badge--${tone}`} title={title}>
      {children}
    </span>
  );
}

function MarkBadges({ id, marks }: { id: Id; marks?: Marks }) {
  if (!marks) return null;
  return (
    <>
      {marks.before.has(id) && <Badge tone="again">기당첨</Badge>}
      {marks.won.has(id) && <Badge tone="win">당첨</Badge>}
      {marks.gift.has(id) && <Badge tone="gift">작은 선물</Badge>}
    </>
  );
}

/** 참가자 이름 + 기당첨 · 당첨 · 작은 선물 표시 */
export function NameTag({ id, marks }: { id: Id; marks?: Marks }) {
  const { view } = useAdmin();
  return (
    <span className="ad-name">
      <span className="ad-name-text">{view.names[id] ?? '(알 수 없음)'}</span>
      <MarkBadges id={id} marks={marks} />
    </span>
  );
}

export function NameChips({ ids, marks, empty = '아직 없어요' }: { ids: readonly Id[]; marks?: Marks; empty?: string }) {
  const { view } = useAdmin();
  if (ids.length === 0) return <p className="ad-empty-line">{empty}</p>;
  return (
    <ul className="ad-chips">
      {ids.map((id) => (
        <li key={id} className={`ad-chip${marks?.before.has(id) ? ' is-again' : ''}${marks?.won.has(id) ? ' is-win' : ''}`}>
          {view.names[id] ?? '(알 수 없음)'}
          <MarkBadges id={id} marks={marks} />
        </li>
      ))}
    </ul>
  );
}

export function Card({
  title,
  meta,
  actions,
  children,
  className = '',
}: {
  title?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section className={`ad-card ${className}`}>
      {(title || meta || actions) && (
        <header className="ad-card-head">
          {title && <h3 className="ad-card-title">{title}</h3>}
          {meta && <span className="ad-card-meta">{meta}</span>}
          {actions && <span className="ad-card-actions">{actions}</span>}
        </header>
      )}
      {children}
    </section>
  );
}

/** 접었다 펼 수 있는 카드. 펼침 기본값은 바뀌어도 사용자가 한 번 고르면 그대로 둡니다 */
export function Fold({ title, meta, defaultOpen, children }: { title: ReactNode; meta?: ReactNode; defaultOpen: boolean; children: ReactNode }) {
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? defaultOpen;
  return (
    <section className={`ad-card ad-fold${open ? ' is-open' : ''}`}>
      <button type="button" className="ad-fold-head" aria-expanded={open} onClick={() => setChosen(!open)}>
        <span className="ad-fold-caret" aria-hidden>
          ▸
        </span>
        <span className="ad-card-title">{title}</span>
        {meta && <span className="ad-card-meta">{meta}</span>}
      </button>
      {open && <div className="ad-fold-body">{children}</div>}
    </section>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  disabled,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <div className="ad-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={`ad-seg-item${o.value === value ? ' is-on' : ''}`}
          disabled={disabled}
          onClick={() => o.value !== value && onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * 바로 고치는 글자 칸: 포커스를 잃거나 Enter를 누르면 저장, Esc는 취소.
 * 고치는 동안에는 서버에서 새 값이 와도 덮어쓰지 않습니다.
 * 한 줄에 안 들어가면(휴대폰 등) 칸이 아래로 늘어나 글자가 모두 보입니다. 줄바꿈은 저장되지 않습니다.
 */
export function InlineText({
  value,
  onCommit,
  maxLength,
  className = '',
  placeholder,
  label,
}: {
  value: string;
  onCommit: (next: string) => Promise<unknown>;
  maxLength?: number;
  className?: string;
  placeholder?: string;
  label: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const finish = async (text: string | null) => {
    if (text === null) return;
    const next = text.replace(/\s+/g, ' ').trim();
    if (next && next !== value) await onCommit(next);
    setDraft(null);
  };

  // 글자 양과 칸 너비에 맞춰 높이를 정합니다.
  const shown = draft ?? value;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let width = -1;
    const fit = () => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, [shown]);

  return (
    <textarea
      ref={ref}
      rows={1}
      className={`ad-input ad-inline ad-inline-text ${className}`}
      value={shown}
      maxLength={maxLength}
      placeholder={placeholder}
      aria-label={label}
      title={draft === null ? value : undefined}
      onFocus={() => setDraft(value)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (cancelled.current) {
          cancelled.current = false;
          setDraft(null);
          return;
        }
        void finish(draft);
      }}
      onKeyDown={(e) => {
        // 한글을 조합하는 중의 Enter는 글자를 확정하는 키라 저장하지 않습니다.
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === 'Escape') {
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
    />
  );
}

/** 바로 고치는 정수 칸 */
export function InlineNumber({
  value,
  onCommit,
  min,
  max,
  className = '',
  label,
  disabled,
}: {
  value: number;
  onCommit: (next: number) => Promise<unknown>;
  min: number;
  max: number;
  className?: string;
  label: string;
  disabled?: boolean;
}) {
  const { toast } = useAdmin();
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const finish = async (text: string | null) => {
    if (text === null) return;
    const n = Number(text.trim());
    if (text.trim() !== '' && n !== value) {
      if (!Number.isInteger(n) || n < min || n > max) toast(`${min}~${max} 사이 정수로 입력해 주세요.`, 'error');
      else await onCommit(n);
    }
    setDraft(null);
  };
  return (
    <input
      className={`ad-input ad-inline ad-inline-num ${className}`}
      inputMode="numeric"
      value={draft ?? String(value)}
      aria-label={label}
      disabled={disabled}
      onFocus={() => setDraft(String(value))}
      onChange={(e) => setDraft(e.target.value.replace(/[^\d]/g, ''))}
      onBlur={() => {
        if (cancelled.current) {
          cancelled.current = false;
          setDraft(null);
          return;
        }
        void finish(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
    />
  );
}

/** 개수 정하기: − 숫자 +. 가운데를 눌러 직접 적을 수도 있음 */
export function Stepper({ value, min, max, onChange, disabled = false, label }: { value: number; min: number; max: number; onChange: (next: number) => void; disabled?: boolean; label: string }) {
  return (
    <span className="ad-stepper" role="group" aria-label={label}>
      <button type="button" aria-label={`${label} 줄이기`} disabled={disabled || value <= min} onClick={() => onChange(value - 1)}>
        −
      </button>
      <InlineNumber value={value} min={min} max={max} label={label} disabled={disabled} onCommit={async (n) => onChange(n)} />
      <button type="button" aria-label={`${label} 늘리기`} disabled={disabled || value >= max} onClick={() => onChange(value + 1)}>
        +
      </button>
    </span>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="ad-empty">
      <p className="ad-empty-title">{title}</p>
      {children && <div className="ad-empty-body">{children}</div>}
    </div>
  );
}

/** 막대 하나로 보여 주는 진행률(0~1) */
export function Meter({ value, tone = 'gold' }: { value: number; tone?: 'gold' | 'green' | 'blue' }) {
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <span className={`ad-meter ad-meter--${tone}`} aria-hidden>
      <i style={{ width: `${pct}%` }} />
    </span>
  );
}
