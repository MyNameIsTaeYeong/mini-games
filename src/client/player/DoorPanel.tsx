// 소수의 문(생존자만): 질문과 A · B 큰 버튼. 마감 전까지 바꿀 수 있고, 마감 시점의 선택으로 판정합니다.
import { useEffect, useRef, useState } from 'react';
import type { Choice } from '../../shared/types.ts';
import { GAME_NAMES } from '../../shared/games.ts';
import { useServerTime } from '../lib/realtime.ts';
import type { Send, ViewOf } from './act.ts';
import { Icon, Remaining } from './ui.tsx';

export function DoorPanel({ view, send }: { view: ViewOf<'door'>; send: Send }) {
  const now = useServerTime(true, 200);
  const left = view.deadline - now;
  const over = left <= 0;

  // 누르자마자 보여 주는 선택(서버 뷰가 같은 선택을 담아 오면 내려놓음)
  const [pending, setPending] = useState<Choice | null>(null);
  const [flying, setFlying] = useState<Choice[]>([]);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    if (pending && view.choice === pending) setPending(null);
  }, [view.choice, pending]);

  const shown = pending ?? view.choice;

  const choose = async (choice: Choice) => {
    if (over || flying.includes(choice)) return;
    if (pending === null && view.choice === choice) return; // 이미 서버에 있는 선택
    const mine = ++seq.current;
    setPending(choice);
    setError(null);
    setFlying((f) => [...f, choice]);
    const ack = await send({ type: 'door', roundNo: view.roundNo, q: view.q, choice });
    setFlying((f) => f.filter((c) => c !== choice));
    if (mine !== seq.current) return; // 그사이 다른 쪽을 눌렀으면 마지막 것만 따릅니다
    if (!ack.ok) {
      setPending(null);
      setError(ack.error);
    }
  };

  const option = (choice: Choice, text: string) => {
    const on = shown === choice;
    return (
      <button
        type="button"
        className={`pl-door-opt${on ? ' pl-door-opt--on' : shown ? ' pl-door-opt--off' : ''}`}
        disabled={over || flying.includes(choice)}
        aria-pressed={on}
        onClick={() => void choose(choice)}
      >
        <span className="pl-door-key">{choice}</span>
        <span className="pl-door-text">{text}</span>
        {on && (
          <span className="pl-door-check">
            <Icon name="check" />
          </span>
        )}
      </button>
    );
  };

  return (
    <section className={`pl-screen pl-door${over ? ' pl-door--over' : ''}`}>
      <div className="pl-head-row">
        <p className="pl-eyebrow">
          {GAME_NAMES.door} · {view.q + 1}번째 문항
        </p>
        <Remaining ms={left} />
      </div>
      <h1 className="pl-door-q">{view.text}</h1>
      <div className="pl-door-opts">
        {option('A', view.a)}
        {option('B', view.b)}
      </div>
      <p className={`pl-door-status${shown ? ' pl-door-status--done' : ''}`} role="status">
        {over ? '시간이 끝났어요. 앞 화면을 봐 주세요' : shown ? '선택 완료 · 마감 전까지 바꿀 수 있어요' : '더 적은 쪽이 살아남아요. 하나를 골라 주세요'}
      </p>
      {error && (
        <p className="pl-error pl-error--center" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
