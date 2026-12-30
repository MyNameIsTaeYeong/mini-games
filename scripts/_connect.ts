// 스크립트 공용: 서버 주소와 관리자 키 찾기
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { joinCodeFor } from '../src/server/joinCode.ts';
import { codeFromPath } from '../src/shared/joinLink.ts';

export function serverUrl(arg?: string): string {
  return (arg || process.env.SERVER_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

/** 참가 링크(…/입장코드)를 서버 주소와 코드로 나눕니다. 코드가 없으면 관리자 키로 만듭니다(내 컴퓨터에서 연습할 때) */
export function joinTarget(arg?: string): { url: string; code: string } {
  const link = serverUrl(arg);
  const { origin, pathname } = new URL(/^https?:\/\//.test(link) ? link : `https://${link}`);
  return { url: origin, code: codeFromPath(pathname) ?? joinCodeFor(adminKey()) };
}

export function adminKey(): string {
  if (process.env.ADMIN_KEY) return process.env.ADMIN_KEY;
  const file = path.resolve(process.env.DATA_DIR || 'data', 'admin-key.txt');
  if (existsSync(file)) return readFileSync(file, 'utf8').trim();
  throw new Error('관리자 키를 찾지 못했어요. ADMIN_KEY 환경변수를 지정해 주세요.');
}
