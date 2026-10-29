// 게임 중에 휴대폰 화면이 꺼지지 않게 합니다. 지원하지 않거나 거절되면 조용히 넘어갑니다.
import { useEffect } from 'react';

export function useWakeLock(): void {
  useEffect(() => {
    if (!('wakeLock' in navigator)) return;
    let sentinel: WakeLockSentinel | null = null;
    let asking = false;
    let disposed = false;

    // 다른 앱에 다녀오면 풀리므로 화면이 다시 보일 때와 화면을 누를 때마다 다시 요청합니다(일부 브라우저는 사용자 동작이 있어야 허락).
    const acquire = () => {
      if (disposed || asking || document.visibilityState !== 'visible') return;
      if (sentinel && !sentinel.released) return;
      asking = true;
      try {
        navigator.wakeLock.request('screen').then(
          (s) => {
            asking = false;
            if (disposed) void s.release().catch(() => {});
            else sentinel = s;
          },
          () => {
            asking = false;
          },
        );
      } catch {
        asking = false;
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') acquire();
    };

    acquire();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pointerdown', acquire, { passive: true });
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointerdown', acquire);
      if (sentinel && !sentinel.released) void sentinel.release().catch(() => {});
    };
  }, []);
}
