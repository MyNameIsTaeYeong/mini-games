// 참가 열림: 게임 이름과 큰 “참가” 버튼 하나
import { GAME_NAMES, GAME_RULES } from '../../shared/games.ts';
import { useAct, type Send, type ViewOf } from './act.ts';

export function JoinScreen({ view, send }: { view: ViewOf<'join'>; send: Send }) {
  const { busy, error, act } = useAct(send);

  return (
    <section className="pl-screen pl-join">
      <div className="pl-join-head">
        <p className="pl-eyebrow">참가 신청</p>
        <h1 className="pl-title">{GAME_NAMES[view.game]}</h1>
        <p className="pl-lead">{GAME_RULES[view.game][0]}</p>
      </div>
      <div className="pl-join-stage">
        <button
          type="button"
          className="pl-medal"
          disabled={busy !== null}
          aria-busy={busy !== null}
          onClick={() => void act('join', { type: 'join', roundNo: view.roundNo })}
        >
          <span>참가</span>
        </button>
      </div>
      {error ? (
        <p className="pl-error pl-error--center" role="alert">
          {error}
        </p>
      ) : (
        <p className="pl-note">참가 마감 전에 눌러 주세요</p>
      )}
    </section>
  );
}
