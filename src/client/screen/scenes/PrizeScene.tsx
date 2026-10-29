// 상품 소개: 위에서 조명이 내려오고 상품 카드가 떠오른 뒤 빛이 한 번 스쳐 지나갑니다. 이어서 이름 · 수량 · 이어질 게임.
import { useEffect } from 'react';
import { GoldDust } from '../components/Ambient.tsx';
import { FitText } from '../components/FitText.tsx';
import { PrizeArt } from '../components/PrizeArt.tsx';
import { sfx } from '../sfx.ts';
import type { SceneProps } from './types.ts';
import './PrizeScene.css';

export default function PrizeScene({ view }: SceneProps) {
  const prize = view.prize;
  const hasPrize = Boolean(prize);

  // 카드가 떠오를 때 바람 소리, 빛이 스칠 때 반짝 소리(장면이 열릴 때 한 번)
  useEffect(() => {
    if (!hasPrize) return;
    const timers = [setTimeout(() => sfx.play('whoosh', { gain: 0.5 }), 280), setTimeout(() => sfx.play('reveal'), 1150)];
    return () => timers.forEach(clearTimeout);
  }, [hasPrize]);

  if (!prize) {
    return (
      <div className="prize prize--empty">
        <p>곧 상품을 소개합니다</p>
      </div>
    );
  }

  const partly = prize.remaining < prize.quantity;
  return (
    <div className="prize">
      <div className="prize-light" aria-hidden>
        <div className="prize-beam" />
        <GoldDust count={16} rise={900} className="prize-motes" />
      </div>

      <div className="prize-plinth">
        <div className="prize-floor" aria-hidden />
        <div className="prize-card">
          <PrizeArt imageUrl={prize.imageUrl} name={prize.name} className="prize-card-art" />
          <span className="prize-glint" aria-hidden />
        </div>
      </div>

      <section className="prize-info">
        <FitText className="prize-name" text={prize.name} max={112} min={64} lines={2} maxLines={3} lineHeight={1.13} />
        <span className="prize-rule" aria-hidden />
        <div className="prize-facts">
          <div className="prize-qty">
            <p className="prize-qty-line">
              <span className="prize-qty-num">{prize.quantity}</span>
              <span className="prize-qty-unit">개</span>
            </p>
            {partly && <p className="prize-remaining">남은 수량 {prize.remaining}개</p>}
          </div>
          <div className="prize-game">
            <p className="prize-game-label">이어질 게임</p>
            <p className="prize-game-name">{prize.gameName}</p>
          </div>
        </div>
      </section>
    </div>
  );
}
