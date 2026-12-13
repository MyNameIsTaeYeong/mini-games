// 숫자 심리전: 양의 정수 하나를 입력 → 확인 화면 → 제출(제출 후에는 바꿀 수 없음)
import { useRef, useState, type FormEvent } from 'react';
import { GAME_NAMES, lupiRuleLine } from '../../shared/games.ts';
import { formatDecimal, parseLupi } from '../../shared/lupi.ts';
import { useServerTime } from '../lib/realtime.ts';
import { useAct, type Send, type ViewOf } from './act.ts';
import { Remaining } from './ui.tsx';

/** 세 자리마다 쉼표, 줄이지 않고 전부 */
const grouped = (value: string) => formatDecimal(value, Number.POSITIVE_INFINITY);

/** 자릿수가 많을수록 글자를 줄여 한 화면에 들어오게 합니다 */
function sizeClass(digits: number): string {
  if (digits <= 7) return '';
  if (digits <= 12) return ' pl-size-m';
  if (digits <= 40) return ' pl-size-s';
  return ' pl-size-xs';
}

export function LupiPanel({ view, send }: { view: ViewOf<'lupi'>; send: Send }) {
  const now = useServerTime(true, 250);
  const left = view.deadline - now;
  const over = left <= 0;
  const [raw, setRaw] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);
  const { busy, error, setError, act } = useAct(send);
  const input = useRef<HTMLInputElement>(null);

  const parsed = parseLupi(raw);
  const preview = parsed.ok && parsed.value.length >= 5 ? parsed.value : null;

  const review = (e: FormEvent) => {
    e.preventDefault();
    if (over) return;
    const p = parseLupi(raw);
    if (!p.ok) {
      setError(p.error);
      input.current?.focus();
      return;
    }
    setError(null);
    input.current?.blur();
    setConfirm(p.value);
  };

  const back = () => {
    setConfirm(null);
    setError(null);
    requestAnimationFrame(() => input.current?.focus());
  };

  const head = (
    <div className="pl-head-row">
      <p className="pl-eyebrow">{GAME_NAMES.lupi}</p>
      <Remaining ms={left} />
    </div>
  );

  if (confirm !== null) {
    return (
      <section className="pl-screen pl-lupi">
        {head}
        <div className="pl-confirm">
          <p className="pl-confirm-q">이 숫자로 제출할까요?</p>
          <p className={`pl-confirm-num${sizeClass(confirm.length)}`}>{grouped(confirm)}</p>
          {confirm.length >= 5 && <p className="pl-confirm-digits">{confirm.length.toLocaleString()}자리 숫자</p>}
          <p className="pl-confirm-warn">제출 후에는 바꿀 수 없어요</p>
        </div>
        {error && (
          <p className="pl-error pl-error--center" role="alert">
            {error}
          </p>
        )}
        {over && <p className="pl-note">제출 시간이 끝났어요</p>}
        <div className="pl-btn-row pl-btn-row--wide">
          <button type="button" className="pl-btn pl-btn--secondary" onClick={back} disabled={busy !== null}>
            다시 입력
          </button>
          <button
            type="button"
            className="pl-btn pl-btn--primary"
            disabled={busy !== null || over}
            onClick={() => void act('lupi', { type: 'lupi', roundNo: view.roundNo, sub: view.sub, value: confirm })}
          >
            {busy ? '제출하는 중…' : '제출하기'}
          </button>
        </div>
      </section>
    );
  }

  return (
    <form className="pl-screen pl-screen--form pl-lupi" onSubmit={review} noValidate>
      {head}
      <div className="pl-lupi-intro">
        {view.sub > 1 && <p className="pl-badge">다시 제출 · {view.sub}회차</p>}
        <h1 className="pl-title pl-title--md">숫자 하나를 내 주세요</h1>
        <p className="pl-lead">{lupiRuleLine(view.winners ?? 1, view.party ?? false)}</p>
      </div>
      <label className="pl-field">
        <span className="sr-only">제출할 숫자</span>
        <input
          ref={input}
          className={`pl-input pl-lupi-input${sizeClass(raw.length)}`}
          value={raw}
          onChange={(e) => {
            setRaw(e.target.value);
            if (error) setError(null);
          }}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          placeholder="1 이상의 정수"
          disabled={over}
          aria-invalid={error ? true : undefined}
        />
      </label>
      {preview && (
        <p className="pl-lupi-preview">
          {grouped(preview)} <span>({preview.length.toLocaleString()}자리)</span>
        </p>
      )}
      {error && (
        <p className="pl-error" role="alert">
          {error}
        </p>
      )}
      <button className="pl-btn pl-btn--primary pl-btn--block" disabled={over}>
        {over ? '제출 시간이 끝났어요' : '제출'}
      </button>
      <p className="pl-help">1 이상의 정수만 낼 수 있어요. 0007은 7로 받아요.</p>
    </form>
  );
}
