// 장면 시간 도우미(정확히 N초). 숫자 심리전 폴더에도 같은 파일이 있습니다 — 장면끼리 서로 기대지 않게 따로 둡니다.
// - useCues: 서버 시각에 맞춰 효과음 예약(새로고침으로 지난 소리는 다시 내지 않음)
// - useSince / Since: 서버 시각 기준 CSS 애니메이션 지연값(처음 그릴 때 한 번만 정해서, 새로고침해도 같은 지점부터)
// - useClock: 연출 중에만 화면을 자주 다시 그리고, 지금 서버 시각을 돌려줌
// - Fit: 한 줄 글자를 정해진 너비에 맞춰 줄임
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { serverNow, useServerTime } from '../../../lib/realtime.ts';

export interface Cue {
  id: string; // 장면 안에서 겹치지 않는 이름(한 번만 울림)
  at: number; // 서버 시각(ms)
  play: () => void;
}

/**
 * 서버 시각 at에 소리를 냅니다. 앞으로 올 소리는 예약하고, 막 지난 소리(graceMs 안)는 바로 내고,
 * 그보다 오래 지난 소리(새로고침 · 늦게 연결)는 내지 않습니다.
 */
export function useCues(cues: readonly Cue[], graceMs = 600): void {
  const done = useRef(new Set<string>());
  const signature = cues.map((c) => `${c.id}@${c.at}`).join('|');
  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const now = serverNow();
    for (const cue of cues) {
      if (done.current.has(cue.id)) continue;
      const wait = cue.at - now;
      if (wait > 0) {
        timers.push(
          setTimeout(() => {
            done.current.add(cue.id);
            cue.play();
          }, wait),
        );
      } else {
        done.current.add(cue.id);
        if (wait >= -graceMs) cue.play();
      }
    }
    return () => timers.forEach(clearTimeout);
    // 소리 목록은 id와 시각이 바뀔 때만 다시 예약합니다(play는 같은 일을 함).
  }, [signature, graceMs]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * 서버 시각 at에 시작하는 CSS 애니메이션의 animation-delay(ms). 처음 그릴 때 한 번만 정합니다.
 * 이미 지난 일이면 음수(그만큼 진행된 상태로 시작)라서 새로고침해도 같은 지점부터 이어집니다.
 */
export function useSince(at: number): number {
  const [state, setState] = useState(() => ({ at, delay: Math.round(at - serverNow()) }));
  if (state.at !== at) {
    const next = { at, delay: Math.round(at - serverNow()) };
    setState(next);
    return next.delay;
  }
  return state.delay;
}

/** --d(애니메이션 지연)를 붙인 div. CSS에서 animation-delay: var(--d) 또는 calc(var(--d) + …)로 씁니다 */
export function Since({ at, className, style, children }: { at: number; className?: string; style?: CSSProperties; children?: ReactNode }) {
  const delay = useSince(at);
  return (
    <div className={className} style={{ ...style, '--d': `${delay}ms` } as CSSProperties}>
      {children}
    </div>
  );
}

/** active인 동안 화면을 다시 그리고(everyMs = 0이면 매 프레임) 지금 서버 시각을 돌려줍니다 */
export function useClock(active: boolean, everyMs = 0): number {
  useServerTime(active, everyMs);
  return serverNow();
}

/** 한 줄 글자를 너비 max(px, 무대 기준) 안에 맞춥니다. 넘치면 글자 크기를 줄입니다 */
export function Fit({ text, max, size, className }: { text: string; max: number; size: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.fontSize = `${size}px`;
      const width = el.scrollWidth;
      if (width > max) el.style.fontSize = `${Math.max(10, Math.floor((size * max * 0.98) / width))}px`;
    };
    fit();
    let alive = true;
    document.fonts?.ready.then(() => alive && fit(), () => undefined);
    return () => {
      alive = false;
    };
  }, [text, max, size]);
  return (
    <span ref={ref} className={className} style={{ fontSize: size, whiteSpace: 'nowrap', display: 'inline-block' }}>
      {text}
    </span>
  );
}
