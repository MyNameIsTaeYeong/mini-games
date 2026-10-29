// 입장: 실명을 받아 참가자 토큰을 발급받고 이 브라우저에 저장합니다(새로고침 · 재접속해도 같은 참가자).
import { useState, type FormEvent } from 'react';
import { NAME_MAX, normalizeName } from '../../shared/names.ts';
import { storage } from '../lib/storage.ts';
import { TOKEN_KEY, useAct, type Send } from './act.ts';
import { Icon } from './ui.tsx';

export function EnterScreen({ send }: { send: Send }) {
  const [name, setName] = useState('');
  const { busy, error, setError, act } = useAct(send);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const clean = normalizeName(name);
    if (!clean) return setError(`이름을 1~${NAME_MAX}자로 입력해 주세요.`);
    const ack = await act<{ token?: string }>('enter', { type: 'enter', name: clean });
    if (ack?.ok && ack.data?.token) storage.set(TOKEN_KEY, ack.data.token);
  };

  return (
    <form className="pl-screen pl-screen--form" onSubmit={submit} noValidate>
      <div className="pl-hero">
        <div className="pl-emblem pl-emblem--gold pl-emblem--sm">
          <Icon name="spark" />
        </div>
        <p className="pl-eyebrow">환영합니다</p>
        <h1 className="pl-title">입장하기</h1>
        <p className="pl-lead">휴대폰으로 게임에 참여해요</p>
      </div>

      <label className="pl-field">
        <span className="pl-label">이름</span>
        <input
          className="pl-input"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (error) setError(null);
          }}
          placeholder="실명을 입력해 주세요"
          autoComplete="name"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          maxLength={NAME_MAX + 10}
          aria-invalid={error ? true : undefined}
          aria-describedby="pl-enter-help"
        />
      </label>
      <p className="pl-help" id="pl-enter-help">
        실명으로 입장해 주세요. 상품 받을 때 이 이름으로 확인해요.
      </p>
      {error && (
        <p className="pl-error" role="alert">
          {error}
        </p>
      )}
      <button className="pl-btn pl-btn--primary pl-btn--block" disabled={busy !== null}>
        {busy ? '입장하는 중…' : '입장'}
      </button>
    </form>
  );
}
