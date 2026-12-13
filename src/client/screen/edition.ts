// 행사 버전(송년회 · 파티 경품추첨)을 발표용 화면 깊은 곳(“또?” 안내 등)까지 전합니다.
import { createContext, useContext } from 'react';
import type { Edition } from '../../shared/editions.ts';

export const EditionContext = createContext<Edition>('yearend');

/** 파티 경품추첨 버전인지(중복 당첨 없음 · 수상 인원 설정) */
export function useParty(): boolean {
  return useContext(EditionContext) === 'party';
}
