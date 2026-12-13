// 1번 게임 “매스 마라톤” 발표용 화면.
// 코스와 선수는 캔버스 두 장(고정 배경 + 매 프레임)에 그리고, 글자(리더보드 · 자막 · 안내)는 그 위에 DOM으로 얹습니다.
// 경기 장면은 서버가 출발 순간 계산해 둔 타임라인을 경기 시각 t로 재생하므로 새로고침해도 같은 순간이 나옵니다.
import { useEffect, useRef, useState } from 'react';
import type { SceneProps } from '../types.ts';
import type { ScreenMarathon } from '../../../../shared/types.ts';
import { gameRules } from '../../../../shared/games.ts';
import { useParty } from '../../edition.ts';
import { MarathonEngine } from './engine.ts';
import { BOARD_ROWS } from './geometry.ts';
import { CaptionLayer, Countdown, EntryPanel, FinishBanner, Header, Leaderboard, RaceHeader, ReadyPanel } from './Overlays.tsx';
import { Podium } from './Podium.tsx';
import './marathon.css';

export default function MarathonScene({ view, round }: SceneProps<ScreenMarathon>) {
  const bgRef = useRef<HTMLCanvasElement>(null);
  const fgRef = useRef<HTMLCanvasElement>(null);
  const roundRef = useRef(round);
  roundRef.current = round;
  const [engine, setEngine] = useState<MarathonEngine | null>(null);

  useEffect(() => {
    const e = new MarathonEngine(bgRef.current!, fgRef.current!);
    e.setRound(roundRef.current);
    setEngine(e);
    return () => e.destroy();
  }, []);

  useEffect(() => {
    engine?.setRound(round);
  }, [engine, round]);

  const stage = round.stage;
  const count = round.runners.length;
  const slots = Math.max(1, round.slots || 3);
  const prizeName = view.prize?.name ?? null;
  const racing = stage === 'racing' || stage === 'finished';
  const series = view.prize?.series ?? '';

  return (
    <div className={`mara mara--${stage}`}>
      <canvas ref={bgRef} className="mara-canvas" />
      <canvas ref={fgRef} className="mara-canvas" />

      {stage === 'setup' && <SetupCard prizeName={prizeName} imageUrl={view.prize?.imageUrl ?? null} quantity={view.prize?.quantity ?? slots} order={view.prize?.order ?? 1} series={series} />}

      {(stage === 'entry' || stage === 'ready') && <Header prizeName={prizeName} count={count} slots={slots} series={series} />}
      {stage === 'entry' && (
        <>
          <EntryPanel count={count} />
          {count === 0 && <p className="mara-empty-hint">참가하면 출발선에 내 선수가 나타납니다</p>}
        </>
      )}
      {stage === 'ready' && <ReadyPanel count={count} prizeName={prizeName} imageUrl={view.prize?.imageUrl ?? null} slots={slots} />}

      {racing && engine && (
        <>
          <RaceHeader engine={engine} prizeName={prizeName} count={count} slots={slots} series={series} />
          <Leaderboard engine={engine} slots={slots} rows={Math.min(BOARD_ROWS, count)} />
          <CaptionLayer engine={engine} />
          <Countdown engine={engine} />
        </>
      )}
      {stage === 'finished' && <FinishBanner />}
      {stage === 'result' && <Podium round={round} prizeName={prizeName} imageUrl={view.prize?.imageUrl ?? null} series={series} />}
    </div>
  );
}

function SetupCard({ prizeName, imageUrl, quantity, order, series }: { prizeName: string | null; imageUrl: string | null; quantity: number; order: number; series: string }) {
  const party = useParty();
  return (
    <div className="mara-setup">
      <p className="mara-setup-kicker">GAME {order}</p>
      <h1 className="mara-setup-title">
        매스 마라톤{series && <span className="mara-series"> {series}</span>}
      </h1>
      <ol className="mara-setup-rules">
        {gameRules('marathon', party).map((rule, i) => (
          <li key={i} style={{ animationDelay: `${300 + i * 140}ms` }}>
            <span className="mara-setup-no">{i + 1}</span>
            {rule}
          </li>
        ))}
      </ol>
      {prizeName && (
        <div className="mara-setup-prize">
          {imageUrl && <img src={imageUrl} alt="" />}
          <div>
            <p className="mara-setup-prize-label">상품</p>
            <p className="mara-setup-prize-name">
              {prizeName} <span>× {quantity}</span>
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
