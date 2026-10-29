// 스크립트 공용: 서버 주소와 관리자 키 찾기
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

export function serverUrl(arg?: string): string {
  return (arg || process.env.SERVER_URL || 'http://localhost:3000').replace(/\/+$/, '');
}

export function adminKey(): string {
  if (process.env.ADMIN_KEY) return process.env.ADMIN_KEY;
  const file = path.resolve(process.env.DATA_DIR || 'data', 'admin-key.txt');
  if (existsSync(file)) return readFileSync(file, 'utf8').trim();
  throw new Error('관리자 키를 찾지 못했어요. ADMIN_KEY 환경변수를 지정해 주세요.');
}
