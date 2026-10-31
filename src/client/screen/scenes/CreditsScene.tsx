// 메시지 엔딩: 종이비행기 메시지(내용만)를 영화 끝 자막처럼 천천히 올려 보내고,
// 마지막에 행사 제목이 가운데에 멈추면 “함께해 주셔서 감사합니다”가 떠오릅니다.
import { memo, useLayoutEffect, useRef, useState } from 'react';
import { GoldDust } from '../components/Ambient.tsx';
import { splitTitle } from '../components/eventTitle.ts';
import { onFontsChange } from '../components/FitText.tsx';
import type { SceneProps } from './types.ts';
import './CreditsScene.css';

const STAGE_H = 1080;
const MAX_CHARS = 160; // 아주 긴 메시지는 이만큼만(읽을 수 있는 길이)
const HOLD_MS = 2600; // 첫 제목을 보여 주고 올라가기 시작할 때까지
const ACCEL_PX = 160; // 처음 천천히 출발하는 구간
const DECEL_PX = 300; // 마지막 제목이 부드럽게 멈추는 구간

/** 줄바꿈은 살리되 빈 줄은 하나까지, 너무 길면 말줄임 */
export function clampMessage(text: string): string {
  const clean = text
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const chars = Array.from(clean);
  return chars.length > MAX_CHARS ? `${chars.slice(0, MAX_CHARS - 1).join('').trimEnd()}…` : clean;
}

/**
 * 전체 거리에 맞춘 속도(px/초): 메시지가 많으면 조금 빠르게(100개도 3분 안쪽), 그래도 읽을 수 있게.
 * 너무 느리면 한 프레임에 1px도 안 움직여 글자가 미세하게 떨려 보여서 최소 속도를 둡니다.
 */
function speedFor(distance: number): number {
  return Math.min(128, Math.max(84, distance / 160));
}

export default function CreditsScene({ view }: SceneProps) {
  // 장면이 열릴 때의 메시지로 고정(올라가는 중에 목록이 바뀌어 위치가 튀지 않게)
  const [messages] = useState(() => (view.credits ?? []).map(clampMessage).filter((m) => m.length > 0));
  const { year, rest } = splitTitle(view.title);
  const rollRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const [settled, setSettled] = useState(messages.length === 0);

  useLayoutEffect(() => {
    const roll = rollRef.current;
    const end = endRef.current;
    if (!roll || !end || messages.length === 0) return;
    const mountedAt = performance.now();
    let anim: Animation | null = null;

    // 첫 제목이 화면 가운데, 마지막 제목도 화면 가운데에 오도록 위치를 잽니다.
    const positions = () => {
      const head = headRef.current;
      const headCenter = head ? head.offsetTop + head.offsetHeight / 2 : 0;
      const endCenter = end.offsetTop + end.offsetHeight / 2;
      return { y0: STAGE_H / 2 - headCenter, y3: STAGE_H / 2 - endCenter };
    };

    const run = () => {
      const { y0, y3 } = positions();
      const distance = y0 - y3;
      const v = speedFor(distance) / 1000; // px/ms
      let d1 = ACCEL_PX;
      let d3 = DECEL_PX;
      if (distance < d1 + d3) {
        d1 = distance * 0.35;
        d3 = distance * 0.65;
      }
      const d2 = distance - d1 - d3;
      // 가속 · 감속 구간은 2차 곡선이라 경계에서 속도가 v로 그대로 이어집니다.
      const t1 = (2 * d1) / v;
      const t2 = d2 / v;
      const t3 = (2 * d3) / v;
      const total = t1 + t2 + t3;
      anim = roll.animate(
        // translate3d: 글자 층을 한 번만 그려 두고 GPU가 위치만 옮기게 합니다(매 프레임 다시 그리지 않음).
        [
          { transform: `translate3d(0, ${y0}px, 0)`, offset: 0, easing: 'cubic-bezier(0.333, 0, 0.667, 0.333)' },
          { transform: `translate3d(0, ${y0 - d1}px, 0)`, offset: t1 / total, easing: 'linear' },
          { transform: `translate3d(0, ${y3 + d3}px, 0)`, offset: (t1 + t2) / total, easing: 'cubic-bezier(0.333, 0.667, 0.667, 1)' },
          { transform: `translate3d(0, ${y3}px, 0)`, offset: 1 },
        ],
        { duration: total, delay: Math.max(0, HOLD_MS - (performance.now() - mountedAt)), fill: 'both' },
      );
      anim.onfinish = () => setSettled(true);
    };

    // 처음 위치는 바로 잡고, 글꼴이 다 내려온 뒤(글자 폭과 줄 수가 정해진 뒤) 출발합니다.
    roll.style.transform = `translate3d(0, ${positions().y0}px, 0)`;
    let started = false;
    const begin = () => {
      if (started) return;
      started = true;
      run();
    };
    const stopFonts = onFontsChange(begin);
    const fallback = setTimeout(begin, 3000);
    return () => {
      stopFonts();
      clearTimeout(fallback);
      anim?.cancel();
    };
  }, [messages]);

  return (
    <div className="cred">
      <GoldDust count={20} />
      <div className="cred-view">
        <div ref={rollRef} className={messages.length ? 'cred-roll' : 'cred-roll cred-roll--still'}>
          {messages.length > 0 && (
            <>
              <div ref={headRef} className="cred-head">
                <span className="cred-head-mark" aria-hidden />
                <p className="cred-head-title">서로에게 남긴 말</p>
              </div>
              <MessageList messages={messages} />
            </>
          )}
          <div ref={endRef} className={settled ? 'cred-end is-settled' : 'cred-end'}>
            {year && <p className="cred-end-year">{year}</p>}
            <p className="cred-end-title">{rest || view.title}</p>
            <span className="cred-end-rule" aria-hidden />
            <p className="cred-end-thanks">함께해 주셔서 감사합니다</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 올라가는 중에 화면이 다시 그려져도(접속 인원 변화 등) 목록은 건드리지 않습니다 */
const MessageList = memo(function MessageList({ messages }: { messages: readonly string[] }) {
  return (
    <ol className="cred-list">
      {messages.map((m, i) => (
        <li key={i} className="cred-msg">
          <p>{m}</p>
        </li>
      ))}
    </ol>
  );
});
