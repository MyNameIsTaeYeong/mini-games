// 소수의 문 문항 탭: 질문 · 선택지 A/B 바로 고치기, 순서 바꾸기, 추가 · 삭제, 사용한 회차 표시
import { useState, type FormEvent } from 'react';
import { useAdmin } from '../context.ts';
import { Badge, InlineText } from '../ui.tsx';

import './tabs.css';

export default function QuestionsTab() {
  const { view, send, readOnly } = useAdmin();
  const qs = view.questions;
  const used = qs.filter((q) => q.usedIn.length > 0).length;
  return (
    <fieldset className="ad-fs" disabled={readOnly}>
      <div className="ad-tabhead">
        <h2>소수의 문 문항</h2>
        <p className="ad-tabhead-meta">
          {qs.length}개{qs.length < 20 && <span className="ad-warn-text"> (20개 권장)</span>} · 사용 {used}개
        </p>
      </div>
      <p className="ad-tabnote">
        처음 들어 있는 문항은 리허설용 예시예요. 행사 전에 쉽게 한쪽을 고를 수 없는 문항으로 바꿔 주세요. 위에서부터 순서대로 나가고, 칸을 누르면 바로 고칠 수 있어요(Enter 저장 · Esc 취소).
      </p>
      <ol className="ad-questions">
        {qs.map((q, i) => (
          <li key={q.id} className={`ad-question${q.usedIn.length ? ' is-used' : ''}`}>
            <span className="ad-question-no">{i + 1}</span>
            <div className="ad-question-body">
              <InlineText value={q.text} maxLength={120} label={`${i + 1}번 질문`} className="ad-question-text" onCommit={(text) => send({ type: 'question.update', id: q.id, text }, { key: `q:${q.id}:text` })} />
              <div className="ad-question-opts">
                <label className="ad-opt-field">
                  <span className="ad-opt-key">A</span>
                  <InlineText value={q.a} maxLength={40} label={`${i + 1}번 선택지 A`} onCommit={(a) => send({ type: 'question.update', id: q.id, a }, { key: `q:${q.id}:a` })} />
                </label>
                <label className="ad-opt-field">
                  <span className="ad-opt-key">B</span>
                  <InlineText value={q.b} maxLength={40} label={`${i + 1}번 선택지 B`} onCommit={(b) => send({ type: 'question.update', id: q.id, b }, { key: `q:${q.id}:b` })} />
                </label>
              </div>
            </div>
            <div className="ad-question-side">
              {q.usedIn.length > 0 && (
                <span className="ad-question-used">
                  {q.usedIn.map((no) => (
                    <Badge key={no} tone="info">
                      사용됨 #{no}
                    </Badge>
                  ))}
                </span>
              )}
              <span className="ad-question-tools">
                <button type="button" className="ad-icon-btn" aria-label="위로" disabled={i === 0} onClick={() => void send({ type: 'question.move', id: q.id, delta: -1 }, { key: 'question.move' })}>
                  ▲
                </button>
                <button
                  type="button"
                  className="ad-icon-btn"
                  aria-label="아래로"
                  disabled={i === qs.length - 1}
                  onClick={() => void send({ type: 'question.move', id: q.id, delta: 1 }, { key: 'question.move' })}
                >
                  ▼
                </button>
                <button
                  type="button"
                  className="ad-link ad-link--danger"
                  onClick={() => void send({ type: 'question.remove', id: q.id }, { key: `q:${q.id}:remove`, confirm: `${i + 1}번 문항을 지울까요?\n“${q.text}”` })}
                >
                  삭제
                </button>
              </span>
            </div>
          </li>
        ))}
      </ol>
      <AddQuestion />
    </fieldset>
  );
}

function AddQuestion() {
  const { send } = useAdmin();
  const [text, setText] = useState('');
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const ready = text.trim() && a.trim() && b.trim();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    const ack = await send({ type: 'question.add', text: text.trim(), a: a.trim(), b: b.trim() }, { done: '문항을 추가했어요.' });
    if (ack?.ok) {
      setText('');
      setA('');
      setB('');
    }
  };
  return (
    <form className="ad-card ad-addform ad-addform--q" onSubmit={submit}>
      <span className="ad-addform-k">문항 추가</span>
      <input className="ad-input ad-grow" placeholder="질문" maxLength={120} value={text} onChange={(e) => setText(e.target.value)} aria-label="새 질문" />
      <input className="ad-input" placeholder="선택지 A" maxLength={40} value={a} onChange={(e) => setA(e.target.value)} aria-label="새 선택지 A" />
      <input className="ad-input" placeholder="선택지 B" maxLength={40} value={b} onChange={(e) => setB(e.target.value)} aria-label="새 선택지 B" />
      <button type="submit" className="ad-btn ad-btn--gold" disabled={!ready}>
        추가
      </button>
    </form>
  );
}
