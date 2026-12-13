import type { GameKind } from './types.ts';

export const GAME_KINDS: GameKind[] = ['marathon', 'door', 'nsec', 'lupi', 'plane'];

export const GAME_NAMES: Record<GameKind, string> = {
  marathon: '매스 마라톤',
  door: '소수의 문',
  nsec: '정확히 N초',
  lupi: '숫자 심리전',
  plane: '종이비행기 메시지 추첨',
};

/** 발표용 화면 게임 안내에 쓰는 짧은 규칙 */
export const GAME_RULES: Record<GameKind, string[]> = {
  marathon: ['휴대폰에서 참가만 누르면 내 선수가 출발선에 섭니다', '전략은 없어요. 운에 맡기고 응원하세요', '결승선을 먼저 통과한 순서대로 정해진 순위까지 수상'],
  door: ['두 선택지 중 더 적은 사람이 고른 쪽만 살아남습니다', '시간 안에 고르지 않으면 탈락', '끝까지 살아남은 사람이 수상'],
  nsec: ['시작 신호 뒤 목표 시간이 됐다고 느낄 때 버튼을 딱 한 번', '처음 잠깐만 시간이 보이고 그다음은 감으로', '오차가 작은 순서대로 정해진 인원까지 수상'],
  lupi: ['양의 정수 하나를 제출하세요', '나 혼자 쓴 숫자 중 가장 작은 숫자가 이깁니다', '제출하면 바꿀 수 없어요'],
  plane: ['부서원들에게 하고 싶은 말을 보내 주세요', '메시지는 바로 앞 화면으로 날아옵니다', '추첨으로 뽑힌 메시지의 주인공이 수상'],
};

/** 숫자 심리전 규칙(당첨 인원 group에 따라 문구가 바뀜) */
export function lupiRules(group: number): string[] {
  if (group <= 1) return GAME_RULES.lupi;
  return ['양의 정수 하나를 제출하세요', `정확히 ${group}명이 같이 쓴 숫자 중 가장 작은 숫자가 이깁니다`, `그 숫자를 쓴 ${group}명이 함께 수상`, '제출하면 바꿀 수 없어요'];
}

/** 숫자 심리전 한 줄 규칙 */
export function lupiRuleLine(group: number): string {
  return group <= 1 ? '나 혼자 쓴 숫자 중 가장 작은 숫자가 이겨요' : `정확히 ${group}명이 같이 쓴 숫자 중 가장 작은 숫자가 이겨요`;
}

/** 전체 초기화 확인 문구(관리자가 직접 입력해야 실행) */
export const RESET_PHRASE = '전체 초기화';

/** 정확히 N초 진행 계획(관리자 화면 프리셋): 연습 5초 → 실전 7초 → 7.7초 → 7.77초 */
export const NSEC_PRESETS: { targetMs: number; practice: boolean }[] = [
  { targetMs: 5000, practice: true },
  { targetMs: 7000, practice: false },
  { targetMs: 7700, practice: false },
  { targetMs: 7770, practice: false },
];
