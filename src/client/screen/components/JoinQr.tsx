// 참가 링크(…/입장코드) QR 코드와 주소 글자. 서버가 만든 SVG를 한 번만 받아 와 모든 장면이 같이 씁니다.
// 받아 오지 못하면 3초마다 다시 시도합니다(행사장 앞 화면에 QR이 비어 있으면 안 되니까요).
import { useEffect, useState } from 'react';
import { adminKey } from '../../lib/storage.ts';
import { FitText } from './FitText.tsx';
import './JoinQr.css';

interface JoinInfo {
  url: string;
  qrSvg: string;
}

let cached: Promise<JoinInfo> | null = null;
let resolved: JoinInfo | null = null;

function loadJoinInfo(): Promise<JoinInfo> {
  cached ??= fetch('/api/join-info', { headers: { 'x-admin-key': adminKey() } })
    .then(async (res) => {
      const info = (await res.json()) as Partial<JoinInfo>;
      if (!res.ok || typeof info.url !== 'string' || typeof info.qrSvg !== 'string') throw new Error('join-info');
      resolved = { url: info.url, qrSvg: info.qrSvg };
      return resolved;
    })
    .catch((err: unknown) => {
      cached = null;
      throw err;
    });
  return cached;
}

export function useJoinInfo(): JoinInfo | null {
  const [info, setInfo] = useState<JoinInfo | null>(resolved);
  useEffect(() => {
    if (info) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempt = () => {
      loadJoinInfo().then(
        (i) => alive && setInfo(i),
        () => {
          if (alive) timer = setTimeout(attempt, 3000);
        },
      );
    };
    attempt();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [info]);
  return info;
}

/** "https://abc.onrender.com/입장코드" → "abc.onrender.com/입장코드" */
export function displayJoinUrl(url: string): string {
  return url.replace(/^https?:\/\//, '').replace(/\/+$/, '');
}

/** size: QR 한 변(px, 무대 기준). showUrl: 아래에 주소 글자. urlWidth: 주소 글자가 넘지 않을 폭(넘치면 글자를 줄임) */
export function JoinQr({ size = 260, showUrl = true, urlWidth = Math.round(size * 1.32), className = '' }: { size?: number; showUrl?: boolean; urlWidth?: number; className?: string }) {
  const info = useJoinInfo();
  return (
    <div className={`join-qr ${className}`}>
      <div
        className={info ? 'join-qr-code' : 'join-qr-code is-loading'}
        role="img"
        aria-label="참가 주소 QR 코드"
        style={{ width: size, height: size, padding: Math.round(size * 0.07), borderRadius: Math.round(size * 0.06) }}
        // 우리 서버가 만든 SVG라 그대로 넣습니다.
        dangerouslySetInnerHTML={{ __html: info?.qrSvg.replace('<svg ', '<svg width="100%" height="100%" ') ?? '' }}
      />
      {showUrl && info && (
        <FitText className="join-qr-url" text={displayJoinUrl(info.url)} max={Math.max(22, Math.round(size * 0.11))} min={16} lines={1} lineHeight={1.25} style={{ width: urlWidth }} />
      )}
    </div>
  );
}
