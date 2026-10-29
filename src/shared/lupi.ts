// 숫자 심리전 숫자 다루기. 숫자는 처음부터 끝까지 십진수 문자열로만 다룹니다(실수로 바꾸지 않음).
import { LUPI } from './timing.ts';

export type LupiParse = { ok: true; value: string } | { ok: false; error: string };

/** 휴대폰에서 받은 값을 검사하고 앞의 0을 지운 표준 문자열로 바꿉니다. 0 · 음수 · 소수 · 지수 표기는 거부 */
export function parseLupi(raw: unknown): LupiParse {
  if (typeof raw !== 'string') return { ok: false, error: '숫자를 입력해 주세요.' };
  const s = raw.normalize('NFKC').replace(/\s+/g, '');
  if (s === '') return { ok: false, error: '숫자를 입력해 주세요.' };
  if (!/^[0-9]+$/.test(s)) return { ok: false, error: '1 이상의 정수만 낼 수 있어요. (소수 · 음수 · 기호 불가)' };
  const value = s.replace(/^0+/, '');
  if (value === '') return { ok: false, error: '0은 낼 수 없어요. 1 이상의 정수를 입력해 주세요.' };
  if (value.length > LUPI.maxDigits) return { ok: false, error: `${LUPI.maxDigits.toLocaleString()}자리까지만 낼 수 있어요.` };
  return { ok: true, value };
}

/** 자릿수를 먼저 비교하고, 자릿수가 같으면 사전순으로 비교합니다 */
export function compareDecimal(a: string, b: string): number {
  if (a.length !== b.length) return a.length - b.length;
  return a < b ? -1 : a > b ? 1 : 0;
}

export function incDecimal(s: string): string {
  return (BigInt(s) + 1n).toString();
}

export function decDecimal(s: string): string {
  return (BigInt(s) - 1n).toString();
}

/** 두 수 사이 정수 개수(to − from + 1) */
export function spanDecimal(from: string, to: string): bigint {
  return BigInt(to) - BigInt(from) + 1n;
}

/** 세 자리마다 쉼표. 너무 길면 앞뒤만 남기고 줄입니다: 1234567 → "1,234,567" */
export function formatDecimal(s: string, maxChars = 24): string {
  const grouped = s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (grouped.length <= maxChars) return grouped;
  const keep = Math.max(4, Math.floor((maxChars - 1) / 2));
  return `${grouped.slice(0, keep)}…${grouped.slice(-keep)}`;
}
