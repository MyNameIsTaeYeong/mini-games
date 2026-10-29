// 중복 당첨 처리: 결과 순서대로 당첨 자리를 채우다 기당첨자가 오면 작은 선물(again)을 주고 다음 사람에게 넘깁니다.
import type { AwardSlot, Id } from '../../shared/types.ts';

export function fillSlots(order: readonly Id[], slots: number, isPrev: (id: Id) => boolean): AwardSlot[] {
  const out: AwardSlot[] = [];
  let wins = 0;
  for (let i = 0; i < order.length && wins < slots; i++) {
    const id = order[i];
    if (isPrev(id)) out.push({ participantId: id, kind: 'again', rank: i + 1 });
    else {
      out.push({ participantId: id, kind: 'win', rank: i + 1 });
      wins++;
    }
  }
  return out;
}
