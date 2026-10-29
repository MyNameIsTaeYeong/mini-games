// 상품 그림 카드. 이미지가 있으면 밝은 진열대 위에(흰 배경 사진도 자연스럽게), 없으면 금색 선물 상자 그림으로 채웁니다.
import { useState } from 'react';
import { GiftIcon } from './icons.tsx';
import './PrizeArt.css';

export function PrizeArt({ imageUrl, name, className = '' }: { imageUrl: string | null; name: string; className?: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const photo = imageUrl && failedUrl !== imageUrl ? imageUrl : null;
  return (
    <div className={`prize-art ${photo ? 'prize-art--photo' : 'prize-art--empty'} ${className}`}>
      {photo ? (
        <img className="prize-art-img" src={photo} alt={name} draggable={false} onError={() => setFailedUrl(photo)} />
      ) : (
        <GiftIcon className="prize-art-icon" strokeWidth={1.3} />
      )}
    </div>
  );
}
