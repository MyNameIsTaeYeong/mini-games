// 숫자 · 시간 표시

/** 7700 → "7.700" */
export function formatSec(ms: number, digits = 3): string {
  return (ms / 1000).toFixed(digits);
}

/** 목표 초 표시: 7000 → "7", 7700 → "7.7", 7770 → "7.77" */
export function formatTarget(ms: number): string {
  return String(Number((ms / 1000).toFixed(3)));
}

/** 오차 표시: 12 → "±0.012" (기록이 목표보다 빠르면 −, 늦으면 +) */
export function formatError(signedMs: number): string {
  const sign = signedMs === 0 ? '±' : signedMs > 0 ? '+' : '−';
  return `${sign}${formatSec(Math.abs(signedMs))}`;
}

export function formatClock(at: number): string {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}
