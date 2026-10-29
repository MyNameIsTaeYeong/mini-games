// 관리자 화면 전체가 함께 쓰는 상태와 명령 보내기
import { createContext, useContext } from 'react';
import type { Ack, AdminCommand, AdminView } from '../../shared/types.ts';
import type { AutoBackup } from './backup.ts';

export type TabId = 'live' | 'prizes' | 'people' | 'wins' | 'questions' | 'settings' | 'data';
export type Tone = 'error' | 'ok' | 'info';

export interface SendOptions {
  /** 보내기 전에 물어볼 문장 */
  confirm?: string;
  /** 진행 중 표시에 쓰는 이름. 기본: 진행 명령은 모두 'flow'(하나씩만), 설정 명령은 명령 종류 */
  key?: string;
  /** 실패해도 알림을 띄우지 않음 */
  quiet?: boolean;
  /** 성공하면 띄울 알림 */
  done?: string;
}

export interface AdminApi {
  view: AdminView;
  /** 다른 창이 조작 권한을 갖고 있어 보기만 하는 중 */
  readOnly: boolean;
  online: boolean;
  /** HTTP 요청(내보내기 · 복원)에 붙이는 관리자 키 */
  adminKey: string;
  send: (cmd: AdminCommand, options?: SendOptions) => Promise<Ack | null>;
  pending: (key: string) => boolean;
  toast: (text: string, tone?: Tone) => void;
  goTab: (tab: TabId) => void;
  backup: AutoBackup;
}

export const AdminContext = createContext<AdminApi | null>(null);

export function useAdmin(): AdminApi {
  const api = useContext(AdminContext);
  if (!api) throw new Error('AdminContext가 없어요.');
  return api;
}
