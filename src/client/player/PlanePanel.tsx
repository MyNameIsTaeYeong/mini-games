// 종이비행기: 부서원들에게 하고 싶은 말 한 번 보내기(보내면 수정 불가). 쓰던 글은 새로고침해도 남겨 둡니다.
import { useEffect, useState, type FormEvent } from 'react';
import { GAME_NAMES } from '../../shared/games.ts';
import { countChars, session, useAct, type Send, type ViewOf } from './act.ts';

export function PlanePanel({ view, send }: { view: ViewOf<'plane'>; send: Send }) {
  const draftKey = `lucky.plane.${view.roundNo}`;
  const [text, setText] = useState(() => session.get(draftKey) ?? '');
  const [confirming, setConfirming] = useState(false);
  const { busy, error, setError, act } = useAct(send);

  useEffect(() => {
    if (text) session.set(draftKey, text);
    else session.remove(draftKey);
  }, [draftKey, text]);

  const clean = text.replace(/\r\n?/g, '\n').trim();
  const count = countChars(clean);
  const tooLong = count > view.maxLength;
  const empty = clean === '';

  const review = (e: FormEvent) => {
    e.preventDefault();
    if (empty) return setError('보낼 말을 적어 주세요.');
    if (tooLong) return setError(`${view.maxLength.toLocaleString()}자까지 보낼 수 있어요.`);
    setError(null);
    (document.activeElement as HTMLElement | null)?.blur();
    setConfirming(true);
  };

  const submit = async () => {
    const ack = await act('plane', { type: 'plane', roundNo: view.roundNo, text: clean });
    if (ack?.ok) session.remove(draftKey);
  };

  return (
    <form className="pl-screen pl-screen--form pl-plane" onSubmit={review} noValidate>
      <div className="pl-plane-intro">
        <p className="pl-eyebrow">{GAME_NAMES.plane}</p>
        <h1 className="pl-title pl-title--md">부서원들에게 하고 싶은 말</h1>
        <p className="pl-lead">보내는 즉시 앞 화면으로 날아가요. 이름은 추첨으로 뽑힐 때만 공개돼요.</p>
      </div>
      <label className="pl-field">
        <span className="sr-only">메시지</span>
        <textarea
          className="pl-textarea"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(null);
            if (confirming) setConfirming(false);
          }}
          placeholder="한 해 동안 고마웠던 마음, 내년의 다짐, 하고 싶었던 말을 자유롭게 적어 주세요"
          rows={7}
          readOnly={busy !== null}
          aria-invalid={error ? true : undefined}
        />
      </label>
      <p className={`pl-counter${tooLong ? ' pl-counter--over' : ''}`} aria-live="polite">
        {count.toLocaleString()} / {view.maxLength.toLocaleString()}자
      </p>
      {error && (
        <p className="pl-error" role="alert">
          {error}
        </p>
      )}
      {confirming ? (
        <div className="pl-plane-confirm" role="group" aria-label="보내기 확인">
          <p>보내면 수정할 수 없어요. 이대로 보낼까요?</p>
          <div className="pl-btn-row pl-btn-row--wide">
            <button type="button" className="pl-btn pl-btn--secondary" onClick={() => setConfirming(false)} disabled={busy !== null}>
              더 고치기
            </button>
            <button type="button" className="pl-btn pl-btn--primary" onClick={() => void submit()} disabled={busy !== null}>
              {busy ? '보내는 중…' : '보내기'}
            </button>
          </div>
        </div>
      ) : (
        <button className="pl-btn pl-btn--primary pl-btn--block" disabled={empty || tooLong}>
          보내기
        </button>
      )}
    </form>
  );
}
