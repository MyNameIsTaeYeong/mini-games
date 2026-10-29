// 참가자 이름 정리와 같은 이름 판단

export const NAME_MAX = 20;

// 제어 문자, 폭 없는 문자, 글자 방향을 바꾸는 문자, 줄 구분 문자
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

export function normalizeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.normalize('NFC').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();
  const length = Array.from(name).length;
  return length >= 1 && length <= NAME_MAX ? name : null;
}

/** 같은 이름인지 비교할 때 쓰는 열쇠: 띄어쓰기 · 대소문자 · 전각 문자 차이는 같은 이름으로 봅니다 */
export function nameKey(name: string): string {
  return name.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
}
