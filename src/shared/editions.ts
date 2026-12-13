// 행사 버전: 송년회(원래 버전)와 파티 경품추첨. 관리자 설정 탭에서 고릅니다.
// 송년회: 원래 규칙 그대로(마라톤은 남은 상품 수량만큼, 정확히 N초 1명, 숫자 심리전 1명 · 유일값이 없으면 재제출, 기당첨자는 “또?” 작은 선물).
// 파티 경품추첨: 수상 인원을 설정값으로, 중복 당첨 없음(기당첨자는 참여는 하되 상품에서 제외),
//   숫자 심리전은 혼자 쓴 숫자를 작은 것부터 설정 인원만큼, 모자라면 숫자를 낸 사람 중 랜덤 추첨.
//   참가자 휴대폰에서도 중계를 봄(내 선수 · 내 기록이 가운데, src/client/player/live · src/server/live.ts).
export type Edition = 'yearend' | 'party';

export const EDITIONS: Record<Edition, { label: string; brand: string; title: string; subtitle: string; dateText: string; csv: string; note: string }> = {
  yearend: {
    label: '송년회 버전',
    brand: '송년회 추첨',
    title: '2026 송년회',
    subtitle: '',
    dateText: '2026. 11. 24. (화)',
    csv: '송년회',
    note: '원래 규칙 그대로: 마라톤은 남은 상품 수량만큼 · 정확히 N초 1명 · 숫자 심리전 1명, 기당첨자는 “또?” 작은 선물',
  },
  party: {
    label: '파티 경품추첨 버전',
    brand: 'SSC 경품 추첨',
    title: '2026 SSC 겨울파티',
    subtitle: 'Samsung Salsa Club · 32대 운영진',
    dateText: '2026. 12. 19. (토)',
    csv: 'SSC겨울파티',
    note: '처음 상품 목록은 매스 마라톤 · 정확히 N초 · 숫자 심리전(소수의 문 · 종이비행기도 상품 탭에서 추가 가능) · 수상 인원은 아래 설정값대로 · 중복 당첨 없음(먼저 당첨된 분은 참여만, 상품에서 제외) · 숫자 심리전은 모자라면 랜덤 추첨 · 참가자 휴대폰에서도 중계(내 선수 · 내 기록 중심)',
  },
};

export function isEdition(v: unknown): v is Edition {
  return v === 'yearend' || v === 'party';
}
