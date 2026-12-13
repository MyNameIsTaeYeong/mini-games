// 숫자 심리전 한 칸 공개의 진행 계산(발표용 화면과 휴대폰 중계가 같은 순간에 같은 장면을 보이도록 함께 씁니다).
// 칸이 열린 뒤 지난 시간 t(= 서버 시각 − cell.at)만으로 정해집니다.
import type { ScreenLupiCell } from '../../../../shared/types.ts';
import { formatDecimal } from '../../../../shared/lupi.ts';
import { LUPI, lupiCellTiming } from '../../../../shared/timing.ts';

/** sfx 'heartbeat' 박동 간격과 같게 */
export const BEAT_MS = 780;
/** 두근두근 동안 ‘1명’이 커지는 최대 배율 */
const HEART_GROW = 0.85;

/** 한 칸의 진행: 띄우기(0명) → 통과 | 0→1 → 두근두근 → 이름 | 1→N(쓴 사람 목록) → 탈락 */
export type Phase = 'intro' | 'pass' | 'rise' | 'heart' | 'name' | 'climb' | 'dup';

/** 칸 이름: 한 숫자면 "1,234", 묶음이면 "101 ~ 9,999" */
export function cellLabel(cell: { from: string; to: string }, maxChars: number, sep = ' ~ '): string {
  if (cell.from === cell.to) return formatDecimal(cell.from, maxChars);
  const half = Math.max(6, Math.floor(maxChars / 2));
  return `${formatDecimal(cell.from, half)}${sep}${formatDecimal(cell.to, half)}`;
}

export const HEART_AT = LUPI.introMs + LUPI.riseMs; // 칸이 시작되고 두근두근이 시작되는 시각

export function phaseOf(cell: ScreenLupiCell, t: number): Phase {
  if (t < LUPI.introMs) return 'intro';
  if (cell.count === 0) return 'pass';
  if (t < HEART_AT) return 'rise';
  const tm = lupiCellTiming(cell.count, cell.win, cell.again);
  // 결과(이름 · 목록)는 서버가 공개 시각에 보내 줍니다. 도착 전에는 두근두근을 이어 갑니다.
  if (t < tm.nameIn) return 'heart';
  if (cell.count === 1) return cell.name ? 'name' : 'heart';
  if (!cell.names) return 'heart';
  return t < tm.nameIn + (cell.count - 1) * tm.climbStep ? 'climb' : 'dup';
}

/** 카운터 숫자와 0→1 굴림 진행률(0~1) */
export function counterOf(cell: ScreenLupiCell, t: number, phase: Phase): { value: number; roll: number } {
  switch (phase) {
    case 'intro':
    case 'pass':
      return { value: 0, roll: 0 };
    case 'rise': {
      const p = Math.min(1, Math.max(0, (t - LUPI.introMs) / LUPI.riseMs));
      return { value: 0, roll: p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2 };
    }
    case 'heart':
    case 'name':
      return { value: 1, roll: 0 };
    case 'climb': {
      const tm = lupiCellTiming(cell.count, cell.win, cell.again);
      return { value: Math.min(cell.count, 1 + Math.floor((t - tm.nameIn) / tm.climbStep + 1e-6)), roll: 0 };
    }
    case 'dup':
      return { value: cell.count, roll: 0 };
  }
}

/** 두근두근: 점점 커지면서 박동마다 한 번 더 툭 */
export function heartScale(u: number): number {
  const p = Math.min(1, Math.max(0, u / LUPI.heartMs));
  const beat = u % BEAT_MS;
  const bump = beat < 110 ? beat / 110 : beat < 260 ? 1 - (beat - 110) / 150 : beat < 340 ? ((beat - 260) / 80) * 0.55 : beat < 470 ? 0.55 * (1 - (beat - 340) / 130) : 0;
  return (1 + HEART_GROW * p * p) * (1 + 0.09 * bump);
}
