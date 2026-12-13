// 휴대폰 중계(파티 경품추첨 버전)로 서버가 모두에게 함께 보내는 것: 장면(live)과 인원 수(tally).
import { useEffect, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type { LiveTally, LiveView } from '../../shared/types.ts';

export interface Live {
  live: LiveView | null;
  tally: LiveTally | null;
}

export function useLive(socket: Socket): Live {
  const [live, setLive] = useState<LiveView | null>(null);
  const [tally, setTally] = useState<LiveTally | null>(null);
  useEffect(() => {
    const onLive = (raw: string) => setLive(JSON.parse(raw) as LiveView | null);
    const onTally = (raw: string) => setTally(JSON.parse(raw) as LiveTally | null);
    socket.on('live', onLive);
    socket.on('tally', onTally);
    return () => {
      socket.off('live', onLive);
      socket.off('tally', onTally);
    };
  }, [socket]);
  return { live, tally };
}
