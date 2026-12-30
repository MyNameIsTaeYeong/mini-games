// 서버 연결 훅. 서버가 보내는 뷰(Envelope 문자열)를 받아 최신 상태로 들고 있고, 서버 시계와의 차이를 잽니다.
import { useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { Ack, Envelope } from '../../shared/types.ts';

export type ConnStatus = 'connecting' | 'online' | 'offline' | 'denied';

export interface Realtime<V> {
  view: V | null;
  status: ConnStatus;
  /** 서버 기준 지금 시각(ms). 뷰의 …At 값과 비교할 때 씁니다 */
  serverNow: () => number;
  /** ack를 받는 요청. 연결이 끊겨 있거나 8초 안에 답이 없으면 실패로 돌려줍니다 */
  request: <T = unknown>(event: string, payload: unknown) => Promise<Ack<T>>;
  socket: Socket;
}

const clock = { offset: 0, bestRtt: Infinity };

/** 서버 시각 = 내 시각 + offset */
export function serverNow(): number {
  return Date.now() + clock.offset;
}

export function useRealtime<V>(auth: () => Record<string, unknown>): Realtime<V> {
  const [view, setView] = useState<V | null>(null);
  const [status, setStatus] = useState<ConnStatus>('connecting');
  const authRef = useRef(auth);
  authRef.current = auth;

  const socket = useMemo(
    () =>
      io({
        autoConnect: false,
        // 재연결할 때마다 최신 인증 정보(새로 받은 참가자 토큰 등)를 보냅니다.
        auth: (cb) => cb(authRef.current()),
        reconnectionDelay: 500,
        reconnectionDelayMax: 3000,
      }),
    [],
  );

  useEffect(() => {
    let syncTimer: ReturnType<typeof setInterval> | undefined;
    const sync = () => {
      const t0 = Date.now();
      socket.timeout(4000).emit('time', null, (err: unknown, server: number) => {
        if (err || typeof server !== 'number') return;
        const t1 = Date.now();
        const rtt = t1 - t0;
        // 왕복 시간이 짧았던 측정일수록 정확하므로, 더 나은 측정이 나오거나 오래되면 바꿉니다.
        if (rtt <= clock.bestRtt * 1.5 + 30) {
          clock.offset = server - (t0 + t1) / 2;
          clock.bestRtt = Math.min(clock.bestRtt, rtt);
        }
      });
    };
    socket.on('connect', () => {
      setStatus('online');
      clock.bestRtt = Infinity;
      sync();
      setTimeout(sync, 1500);
    });
    socket.on('disconnect', () => setStatus('offline'));
    socket.on('connect_error', (err) => setStatus(err.message === 'admin-key' || err.message === 'join-code' ? 'denied' : 'offline'));
    socket.on('view', (raw: string) => {
      const env = JSON.parse(raw) as Envelope<V>;
      // 첫 측정 전에는 뷰에 붙어 온 서버 시각으로 대강 맞춥니다.
      if (clock.bestRtt === Infinity) clock.offset = env.now - Date.now();
      setView(env.view);
    });
    socket.connect();
    syncTimer = setInterval(sync, 20_000);
    return () => {
      clearInterval(syncTimer);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [socket]);

  const request = useMemo(
    () =>
      <T,>(event: string, payload: unknown): Promise<Ack<T>> =>
        new Promise((resolve) => {
          if (!socket.connected) return resolve({ ok: false, error: '서버와 연결이 끊겨 있어요. 잠시 뒤 다시 시도해 주세요.' });
          socket.timeout(8000).emit(event, payload, (err: unknown, ack: Ack<T>) => {
            resolve(err ? { ok: false, error: '서버 응답이 없어요. 잠시 뒤 다시 시도해 주세요.' } : ack);
          });
        }),
    [socket],
  );

  return { view, status, serverNow, request, socket };
}

/** 화면을 매 프레임 다시 그려야 할 때(카운트다운 등) 서버 시각을 돌려주는 훅 */
export function useServerTime(active = true, everyMs = 0): number {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    let timer: ReturnType<typeof setInterval> | undefined;
    if (everyMs > 0) {
      timer = setInterval(() => setNow(serverNow()), everyMs);
    } else {
      const loop = () => {
        setNow(serverNow());
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    }
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(timer);
    };
  }, [active, everyMs]);
  return now;
}
