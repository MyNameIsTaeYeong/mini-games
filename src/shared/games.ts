import type { GameKind, NsecPlanRound } from './types.ts';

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
  marathon: ['휴대폰에서 참가만 누르면 내 선수가 출발선에 섭니다', '전략은 없어요. 운에 맡기고 응원하세요', '결승선을 먼저 통과한 순서대로 수상'],
  door: ['두 선택지 중 더 적은 사람이 고른 쪽만 살아남습니다', '시간 안에 고르지 않으면 탈락', '끝까지 살아남은 사람이 수상'],
  nsec: ['시작 신호 뒤 목표 시간이 됐다고 느낄 때 버튼을 딱 한 번', '처음 잠깐만 시간이 보이고 그다음은 감으로', '오차가 가장 작은 사람이 수상'],
  lupi: ['양의 정수 하나를 제출하세요', '나 혼자 쓴 숫자 중 가장 작은 숫자가 이깁니다', '제출하면 바꿀 수 없어요'],
  plane: ['부서원들에게 하고 싶은 말을 보내 주세요', '메시지는 바로 앞 화면으로 날아옵니다', '추첨으로 뽑힌 메시지의 주인공이 수상'],
};

/** 파티 경품추첨 버전에서 바뀌는 규칙 문구(수상 인원 설정 · 중복 당첨 없음) */
const PARTY_RULES: Partial<Record<GameKind, string[]>> = {
  marathon: ['휴대폰에서 참가만 누르면 내 선수가 출발선에 섭니다', '전략은 없어요. 운에 맡기고 응원하세요', '결승선을 먼저 통과한 순서대로 정해진 순위까지 수상'],
  nsec: ['시작 신호 뒤 목표 시간이 됐다고 느낄 때 버튼을 딱 한 번', '처음 잠깐만 시간이 보이고 그다음은 감으로', '오차가 작은 순서대로 정해진 인원까지 수상'],
};

/** 게임 규칙 문구. party = 파티 경품추첨 버전 */
export function gameRules(game: GameKind, party: boolean): string[] {
  return (party && PARTY_RULES[game]) || GAME_RULES[game];
}

/** 숫자 심리전 규칙(파티 경품추첨 버전은 당첨 인원에 따라 문구가 바뀜) */
export function lupiRules(winners: number, party: boolean): string[] {
  if (!party) return GAME_RULES.lupi;
  if (winners <= 1) return ['양의 정수 하나를 제출하세요', '나 혼자 쓴 숫자 중 가장 작은 숫자가 이깁니다', '혼자 쓴 숫자가 없으면 랜덤 추첨', '제출하면 바꿀 수 없어요'];
  return ['양의 정수 하나를 제출하세요', `나 혼자 쓴 숫자를 작은 것부터 차례로 ${winners}명 수상`, '혼자 쓴 숫자가 모자라면 나머지는 랜덤 추첨', '제출하면 바꿀 수 없어요'];
}

/** 숫자 심리전 한 줄 규칙 */
export function lupiRuleLine(winners: number, party: boolean): string {
  return !party || winners <= 1 ? '나 혼자 쓴 숫자 중 가장 작은 숫자가 이겨요' : `나 혼자 쓴 숫자를 작은 것부터 차례로 ${winners}명이 이겨요`;
}

/** 전체 초기화 확인 문구(관리자가 직접 입력해야 실행) */
export const RESET_PHRASE = '전체 초기화';

/** 정확히 N초 기본 진행 순서(송년회 버전 관리자 화면 프리셋 · 파티 버전 처음 라운드 계획): 연습 5초 → 실전 7초 → 7.7초 → 7.77초 */
export const NSEC_PRESETS: { targetMs: number; practice: boolean }[] = [
  { targetMs: 5000, practice: true },
  { targetMs: 7000, practice: false },
  { targetMs: 7700, practice: false },
  { targetMs: 7770, practice: false },
];

// ── 정확히 N초 라운드 계획(파티 경품추첨 버전)

export const NSEC_PLAN_MAX = 20; // 계획에 넣을 수 있는 라운드 수

/** 처음 라운드 계획: 기본 순서대로, 실전마다 상품 perRound개 */
export function defaultNsecPlan(perRound = 1): NsecPlanRound[] {
  return NSEC_PRESETS.map((p) => ({ ...p, winners: p.practice ? 0 : perRound }));
}

/** 계획의 index번째 줄이 실전 몇 번째인지(연습이면 0)와 실전이 모두 몇 번인지 */
export function nsecPlace(plan: readonly NsecPlanRound[], index: number): { no: number; total: number } {
  const real = (rows: readonly NsecPlanRound[]) => rows.filter((r) => !r.practice).length;
  return { no: plan[index]?.practice === false ? real(plan.slice(0, index + 1)) : 0, total: real(plan) };
}

/** 상품 total개를 rounds번에 고르게 나눔. 나누어떨어지지 않으면 앞 라운드부터 하나씩 더: 7개 3번 → [3, 2, 2] */
export function splitPrizes(total: number, rounds: number): number[] {
  return Array.from({ length: rounds }, (_, i) => Math.floor(total / rounds) + (i < total % rounds ? 1 : 0));
}
