// 대기: 내 이름 · 이름 수정 · “곧 게임이 시작됩니다”
import { useRef, useState, type FormEvent } from 'react';
import type { PlayerMe } from '../../shared/types.ts';
import { NAME_MAX, normalizeName } from '../../shared/names.ts';
import { useAct, type Send } from './act.ts';
import { Icon } from './ui.tsx';

export function LobbyScreen({ me, send }: { me: PlayerMe; send: Send }) {
  const [editing, setEditing] = useState(false);

  return (
    <section className="pl-screen pl-screen--center pl-lobby">
      <div className="pl-emblem pl-emblem--gold">
        <Icon name="spark" />
      </div>
      {editing ? (
        <RenameForm me={me} send={send} onDone={() => setEditing(false)} />
      ) : (
        <>
          <p className="pl-eyebrow">입장 완료</p>
          <h1 className="pl-lobby-name">
            {me.name}
            <small> 님</small>
          </h1>
          <button type="button" className="pl-btn pl-btn--quiet" onClick={() => setEditing(true)}>
            이름 수정
          </button>
        </>
      )}
      <div className="pl-divider" aria-hidden="true" />
      <p className="pl-waiting">
        곧 게임이 시작됩니다
        <span className="pl-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </p>
      <p className="pl-status-sub">게임이 열리면 이 화면이 바로 바뀌어요. 화면을 켠 채로 기다려 주세요.</p>
    </section>
  );
}

export function RenameForm({ me, send, onDone }: { me: PlayerMe; send: Send; onDone: () => void }) {
  const [name, setName] = useState(me.name);
  const { busy, error, setError, act } = useAct(send);
  const input = useRef<HTMLInputElement>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const clean = normalizeName(name);
    if (!clean) {
      setError(`이름을 1~${NAME_MAX}자로 입력해 주세요.`);
      input.current?.focus();
      return;
    }
    if (clean === me.name) return onDone();
    const ack = await act('rename', { type: 'rename', name: clean });
    if (ack?.ok) onDone();
  };

  return (
    <form className="pl-rename" onSubmit={submit} noValidate>
      <label className="pl-field">
        <span className="pl-label">이름 수정</span>
        <input
          ref={input}
          className="pl-input"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (error) setError(null);
          }}
          autoFocus
          autoComplete="name"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="done"
          maxLength={NAME_MAX + 10}
          aria-invalid={error ? true : undefined}
        />
      </label>
      <p className="pl-help">실명으로 적어 주세요. 앞 화면에 나오는 이름도 함께 바뀌어요.</p>
      {error && (
        <p className="pl-error" role="alert">
          {error}
        </p>
      )}
      <div className="pl-btn-row">
        <button type="button" className="pl-btn pl-btn--secondary" onClick={onDone} disabled={busy !== null}>
          취소
        </button>
        <button className="pl-btn pl-btn--primary" disabled={busy !== null}>
          {busy ? '저장하는 중…' : '저장'}
        </button>
      </div>
    </form>
  );
}
