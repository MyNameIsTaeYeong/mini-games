// 휴대폰 화면 공용: 서버로 입력 보내기 · 저장소 열쇠 · 뷰 타입
import { useCallback, useRef, useState } from 'react';
import type { Ack, PlayerAction, PlayerView } from '../../shared/types.ts';

export const TOKEN_KEY = 'lucky.token';

export type ViewOf<K extends PlayerView['kind']> = Extract<PlayerView, { kind: K }>;

export type Send = <T = unknown>(action: PlayerAction) => Promise<Ack<T>>;

/** 정확히 N초에서 무효 · 시간 초과가 된 뒤 “참여 완료” 화면 대신 보여 줄 안내 */
export interface Note {
  title: string;
  icon: 'alert' | 'clock';
}

/**
 * 버튼으로 보내는 요청 하나. 보내는 동안에는 다시 보내지 않고(연타 방지) 어떤 버튼인지 알려 주며,
 * 서버가 거절하면 그 이유를 error로 돌려줍니다.
 */
export function useAct(send: Send) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const flying = useRef(false);

  const act = useCallback(
    async <T>(key: string, action: PlayerAction): Promise<Ack<T> | null> => {
      if (flying.current) return null;
      flying.current = true;
      setBusy(key);
      setError(null);
      const ack = await send<T>(action);
      flying.current = false;
      setBusy(null);
      if (!ack.ok) setError(ack.error);
      return ack;
    },
    [send],
  );

  return { busy, error, setError, act };
}

/** 탭마다 따로 기억하는 저장소(새로고침해도 남고 탭을 닫으면 사라짐). 막혀 있어도 죽지 않게 감쌉니다 */
export const session = {
  get(key: string): string | null {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      sessionStorage.setItem(key, value);
    } catch {
      // 무시
    }
  },
  remove(key: string): void {
    try {
      sessionStorage.removeItem(key);
    } catch {
      // 무시
    }
  },
};

/** 글자 수(이모지 등도 한 글자로) */
export function countChars(text: string): number {
  return Array.from(text).length;
}
