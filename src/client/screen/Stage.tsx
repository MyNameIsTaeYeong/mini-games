// 발표용 화면은 1920×1080 가상 무대에 그리고 창 크기에 맞춰 통째로 확대 · 축소합니다(프로젝터 해상도와 무관하게 같은 배치).
// 창 비율이 16:9가 아니면 남는 곳은 무대 가장자리와 같은 남색으로 채워 띠가 티 나지 않게 합니다.
import { useLayoutEffect, useState, type ReactNode } from 'react';

export const STAGE_W = 1920;
export const STAGE_H = 1080;

/** 창에 무대를 꽉 맞추는 배율 */
export function useStageScale(): number {
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / STAGE_W, window.innerHeight / STAGE_H));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  return scale;
}

/** overlay: 장면 위에 겹치는 투명한 층(음향 시작 · 연결 상태 안내 등). 같은 배율로 맞춰집니다 */
export function Stage({ children, overlay = false }: { children: ReactNode; overlay?: boolean }) {
  const scale = useStageScale();
  return (
    <div className={overlay ? 'sc-viewport sc-viewport--overlay' : 'sc-viewport'}>
      <div className="sc-stage" style={{ transform: `translate(-50%, -50%) scale(${scale})` }}>
        {children}
      </div>
    </div>
  );
}
