// 상품 탭: 이름 · 수량 · 이미지 · 연결 게임 수정, 순서 바꾸기, 소개 · 게임 준비, 추가 · 삭제
import { useState, type FormEvent } from 'react';
import type { AdminPrize, GameKind } from '../../../shared/types.ts';
import { GAME_KINDS, GAME_NAMES } from '../../../shared/games.ts';
import { useAdmin } from '../context.ts';
import { prepareImage } from '../image.ts';
import { Badge, InlineNumber, InlineText } from '../ui.tsx';

import './tabs.css';

export default function PrizesTab() {
  const { view, readOnly } = useAdmin();
  const total = view.prizes.reduce((n, p) => n + p.quantity, 0);
  const remaining = view.prizes.reduce((n, p) => n + p.remaining, 0);
  return (
    <fieldset className="ad-fs" disabled={readOnly}>
      <div className="ad-tabhead">
        <h2>상품</h2>
        <p className="ad-tabhead-meta">
          {view.prizes.length}종 · {total}개 · 당첨 {total - remaining} · 남은 {remaining}
        </p>
      </div>
      <p className="ad-tabnote">위에서부터 진행 순서예요. 각 게임 전에 ‘소개’로 그 상품만 발표용 화면에 띄우고, ‘게임 준비’로 연결된 게임을 시작해요.</p>
      <ol className="ad-prizes">
        {view.prizes.map((p, i) => (
          <PrizeRow key={p.id} prize={p} index={i} count={view.prizes.length} />
        ))}
      </ol>
      <AddPrize />
    </fieldset>
  );
}

function PrizeRow({ prize, index, count }: { prize: AdminPrize; index: number; count: number }) {
  const { view, send, pending, toast } = useAdmin();
  const [uploading, setUploading] = useState(false);
  const shown = view.show.view === 'prize' && view.show.prizeId === prize.id;
  const playing = view.round?.prizeId === prize.id;
  const flowBusy = pending('flow');
  const update = (patch: { name?: string; quantity?: number; game?: GameKind }) => send({ type: 'prize.update', id: prize.id, ...patch }, { key: `prize.update:${prize.id}` });

  const upload = async (file: File) => {
    setUploading(true);
    try {
      const dataUrl = await prepareImage(file);
      await send({ type: 'prize.image', id: prize.id, dataUrl }, { key: `prize.image:${prize.id}`, done: `‘${prize.name}’ 이미지를 바꿨어요.` });
    } catch (err) {
      toast(err instanceof Error ? err.message : '이미지를 올리지 못했어요.', 'error');
    } finally {
      setUploading(false);
    }
  };

  return (
    <li className={`ad-prize${shown ? ' is-shown' : ''}${playing ? ' is-playing' : ''}`}>
      <div className="ad-prize-order">
        <button type="button" className="ad-icon-btn" aria-label="위로" disabled={index === 0} onClick={() => void send({ type: 'prize.move', id: prize.id, delta: -1 }, { key: 'prize.move' })}>
          ▲
        </button>
        <span className="ad-prize-index">{index + 1}</span>
        <button type="button" className="ad-icon-btn" aria-label="아래로" disabled={index === count - 1} onClick={() => void send({ type: 'prize.move', id: prize.id, delta: 1 }, { key: 'prize.move' })}>
          ▼
        </button>
      </div>

      <div className="ad-thumb">
        {prize.imageUrl ? <img src={prize.imageUrl} alt="" /> : <span className="ad-thumb-empty">이미지 없음</span>}
        <label className={`ad-thumb-up${uploading ? ' is-busy' : ''}`}>
          {uploading ? '올리는 중…' : prize.imageUrl ? '바꾸기' : '올리기'}
          <input
            type="file"
            accept="image/*"
            disabled={uploading}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void upload(file);
            }}
          />
        </label>
      </div>

      <div className="ad-prize-main">
        <InlineText value={prize.name} maxLength={60} label="상품명" className="ad-prize-name" onCommit={(name) => update({ name })} />
        <div className="ad-prize-fields">
          <label className="ad-mini-field">
            수량
            <InlineNumber value={prize.quantity} min={0} max={999} label="수량" onCommit={(quantity) => update({ quantity })} />
          </label>
          <span className="ad-mini-field">
            남은 <b className={prize.remaining === 0 ? 'ad-done-num' : ''}>{prize.remaining}</b>
          </span>
          <label className="ad-mini-field">
            게임
            <select className="ad-input ad-select" value={prize.game} onChange={(e) => void update({ game: e.target.value as GameKind })}>
              {GAME_KINDS.map((g) => (
                <option key={g} value={g}>
                  {GAME_NAMES[g]}
                </option>
              ))}
            </select>
          </label>
          {shown && <Badge tone="info">소개 중</Badge>}
          {playing && <Badge tone="live">게임 진행 중</Badge>}
        </div>
        <div className="ad-prize-winners">
          {prize.winners.length ? (
            <>
              <span className="ad-sub-k">당첨</span>
              {prize.winners.map((w) => (
                <span key={w.participantId} className="ad-chip is-win">
                  {w.name}
                </span>
              ))}
            </>
          ) : (
            <span className="ad-muted ad-small">아직 당첨자 없음</span>
          )}
        </div>
      </div>

      <div className="ad-prize-actions">
        <button type="button" className="ad-btn" disabled={flowBusy} onClick={() => void send({ type: 'show.prize', prizeId: prize.id })}>
          소개
        </button>
        <button
          type="button"
          className="ad-btn ad-btn--gold"
          disabled={flowBusy || prize.remaining === 0}
          title={prize.remaining === 0 ? '남은 수량이 없어요' : undefined}
          onClick={() => void send({ type: 'round.create', prizeId: prize.id })}
        >
          게임 준비
        </button>
        <div className="ad-prize-minor">
          {prize.imageUrl && (
            <button
              type="button"
              className="ad-link"
              onClick={() => void send({ type: 'prize.image', id: prize.id, dataUrl: null }, { key: `prize.image:${prize.id}`, confirm: `‘${prize.name}’ 이미지를 지울까요?` })}
            >
              이미지 지우기
            </button>
          )}
          <button
            type="button"
            className="ad-link ad-link--danger"
            onClick={() => void send({ type: 'prize.remove', id: prize.id }, { key: `prize.remove:${prize.id}`, confirm: `‘${prize.name}’ 상품을 지울까요?` })}
          >
            삭제
          </button>
        </div>
      </div>
    </li>
  );
}

function AddPrize() {
  const { send } = useAdmin();
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [game, setGame] = useState<GameKind>('marathon');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ack = await send({ type: 'prize.add', name: name.trim(), quantity: Number(quantity), game }, { done: '상품을 추가했어요.' });
    if (ack?.ok) {
      setName('');
      setQuantity('1');
    }
  };
  return (
    <form className="ad-card ad-addform" onSubmit={submit}>
      <span className="ad-addform-k">상품 추가</span>
      <input className="ad-input ad-grow" placeholder="상품명" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} aria-label="새 상품명" />
      <label className="ad-mini-field">
        수량
        <input
          className="ad-input ad-input--num"
          inputMode="numeric"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value.replace(/[^\d]/g, ''))}
          aria-label="새 상품 수량"
        />
      </label>
      <select className="ad-input ad-select" value={game} onChange={(e) => setGame(e.target.value as GameKind)} aria-label="연결 게임">
        {GAME_KINDS.map((g) => (
          <option key={g} value={g}>
            {GAME_NAMES[g]}
          </option>
        ))}
      </select>
      <button type="submit" className="ad-btn ad-btn--gold" disabled={!name.trim() || quantity === ''}>
        추가
      </button>
    </form>
  );
}
