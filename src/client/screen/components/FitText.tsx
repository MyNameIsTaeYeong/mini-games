// 글자가 정해진 줄 수 안에 들어가도록 글자 크기를 줄여 맞춥니다(무대 px 기준).
// 관리자가 행사명 · 상품명을 길게 바꿔도 무대 밖으로 넘치지 않게 합니다.
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

/** 웹 글꼴(Pretendard)이 늦게 내려오면 글자 폭이 바뀌므로 다시 재야 합니다 */
export function onFontsChange(cb: () => void): () => void {
  const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
  if (!fonts) return () => undefined;
  let alive = true;
  const run = () => {
    if (alive) cb();
  };
  fonts.ready.then(run, () => undefined);
  fonts.addEventListener('loadingdone', run);
  return () => {
    alive = false;
    fonts.removeEventListener('loadingdone', run);
  };
}

interface FitTextProps {
  text: string;
  /** 가장 큰 글자 크기(px) */
  max: number;
  /** 더 줄이지 않는 크기(px). 그래도 넘치면 마지막 줄을 말줄임 */
  min: number;
  /** 이 줄 수 안에 넣어 봅니다 */
  lines?: number;
  /** lines 줄로는 min 크기로도 안 들어갈 때 허용하는 줄 수 */
  maxLines?: number;
  lineHeight?: number;
  className?: string;
  style?: CSSProperties;
}

export function FitText({ text, max, min, lines = 2, maxLines, lineHeight = 1.15, className = '', style }: FitTextProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ size: max, lines: maxLines ?? lines });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const tries = maxLines && maxLines > lines ? [lines, maxLines] : [lines];
      let size = min;
      let used = tries[tries.length - 1];
      el.style.webkitLineClamp = 'none';
      outer: for (const n of tries) {
        for (let s = max; ; s = Math.max(min, s - (s > 60 ? 4 : 2))) {
          el.style.fontSize = `${s}px`;
          const fits = el.scrollHeight <= Math.ceil(s * lineHeight * n) + 2 && el.scrollWidth <= el.clientWidth + 1;
          if (fits) {
            size = s;
            used = n;
            break outer;
          }
          if (s === min) break;
        }
      }
      el.style.webkitLineClamp = String(used);
      setFit({ size, lines: used });
    };
    measure();
    return onFontsChange(measure);
  }, [text, max, min, lines, maxLines, lineHeight]);

  return (
    <div
      ref={ref}
      className={className}
      style={{
        ...style,
        fontSize: fit.size,
        lineHeight,
        display: '-webkit-box',
        WebkitBoxOrient: 'vertical',
        WebkitLineClamp: fit.lines,
        overflow: 'hidden',
      }}
    >
      {text}
    </div>
  );
}
