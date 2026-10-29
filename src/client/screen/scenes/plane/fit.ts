// 글자 크기 맞추기: 정해진 상자 안에 글이 다 들어가는 가장 큰 글자 크기를 찾습니다.
// 숨겨 둔 측정용 요소에 같은 클래스(글꼴 · 줄 간격)를 입혀 실제 줄바꿈으로 재므로 한글 · 이모지 · 줄바꿈이 섞여도 정확합니다.
import { useEffect, useLayoutEffect, useState, type RefObject } from 'react';

export interface Fit {
  size: number;
  height: number; // 그 크기에서 글 높이
  fits: boolean; // 가장 작은 크기로도 넘치면 false(말줄임으로 자름)
}

export function fitText(measurer: HTMLElement, className: string, text: string, width: number, height: number, min: number, max: number): Fit {
  measurer.className = `plane-measure ${className}`;
  measurer.style.width = `${Math.max(10, width)}px`;
  measurer.textContent = text;
  const heightAt = (size: number) => {
    measurer.style.fontSize = `${size}px`;
    return measurer.scrollHeight;
  };
  let best: number;
  if (heightAt(max) <= height) best = max;
  else if (heightAt(min) > height) best = min;
  else {
    let lo = min;
    let hi = max;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (heightAt(mid) <= height) lo = mid;
      else hi = mid;
    }
    best = lo;
  }
  const h = heightAt(best);
  measurer.textContent = '';
  return { size: best, height: h, fits: h <= height };
}

/** 글꼴 파일이 늦게 도착하면 다시 재도록 숫자를 올려 줍니다 */
export function useFontEpoch(): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const fonts = document.fonts;
    if (!fonts) return;
    let alive = true;
    const bump = () => alive && setN((x) => x + 1);
    fonts.ready.then(bump, () => undefined);
    fonts.addEventListener('loadingdone', bump);
    return () => {
      alive = false;
      fonts.removeEventListener('loadingdone', bump);
    };
  }, []);
  return n;
}

/** 큰 글(진행자 읽기 · 추첨 결과)용: 화면에 그리기 전에 재서 맞춘 크기를 돌려줍니다 */
export function useFit(
  measurer: RefObject<HTMLElement | null>,
  text: string | null,
  className: string,
  width: number,
  height: number,
  min: number,
  max: number,
): Fit | null {
  const epoch = useFontEpoch();
  const [fit, setFit] = useState<Fit | null>(null);
  useLayoutEffect(() => {
    const el = measurer.current;
    if (!el || text == null) {
      setFit(null);
      return;
    }
    setFit(fitText(el, className, text, width, height, min, max));
  }, [measurer, text, className, width, height, min, max, epoch]);
  return fit;
}
