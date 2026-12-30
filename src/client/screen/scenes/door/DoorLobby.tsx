// 소수의 문: 게임 안내(setup) → 참가 받기(entry) → 참가 마감(ready)
import type { ScreenDoor, ScreenView } from '../../../../shared/types.ts';
import { GAME_RULES } from '../../../../shared/games.ts';
import { JoinQr } from '../../components/JoinQr.tsx';
import { Arch, PrizeTag } from './parts.tsx';

export function DoorLobby({ view, round }: { view: ScreenView; round: ScreenDoor }) {
  const stage = round.stage;
  return (
    <div className={`door-lobby door-lobby-${stage}`}>
      <Arch letter="A" lit={stage === 'ready'} className="door-lobby-arch is-left" />
      <Arch letter="B" lit={stage === 'ready'} className="door-lobby-arch is-right" />
      <div className="door-lobby-main">
        <PrizeTag prize={view.prize} />
        <h1 className="door-lobby-title">소수의 문</h1>
        {stage === 'setup' && <Rules />}
        {stage === 'entry' && (
          <div className="door-entry">
            <JoinQr size={300} urlWidth={640} />
            <div className="door-entry-side">
              <Rules compact />
              <p className="door-entry-count">
                <b key={round.entrants} className="door-bump">
                  {round.entrants}
                </b>
                <span>명 참가</span>
              </p>
            </div>
          </div>
        )}
        {stage === 'ready' && (
          <>
            <p className="door-ready-line">
              <b>{round.entrants}</b>
              <span>명 참가 — 곧 첫 문항</span>
            </p>
            <Rules compact />
          </>
        )}
      </div>
    </div>
  );
}

function Rules({ compact = false }: { compact?: boolean }) {
  return (
    <ul className={`door-rules ${compact ? 'is-compact' : ''}`}>
      {GAME_RULES.door.map((rule) => (
        <li key={rule}>{rule}</li>
      ))}
    </ul>
  );
}
