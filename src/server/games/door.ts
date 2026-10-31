// 소수의 문 판정
import type { CardGame, Choice, DoorFinal, DoorResult, DoorRound, Id } from '../../shared/types.ts';

/** 마감 시점의 선택으로 판정. 동률 · 한쪽 쏠림은 선택에 따른 탈락 없음, 고르지 않은 사람은 탈락 */
export function judgeQuestion(participants: readonly Id[], choices: Readonly<Record<Id, Choice>>): DoorResult {
  const pickedA: Id[] = [];
  const pickedB: Id[] = [];
  const none: Id[] = [];
  for (const id of participants) {
    const c = choices[id];
    if (c === 'A') pickedA.push(id);
    else if (c === 'B') pickedB.push(id);
    else none.push(id);
  }
  const a = pickedA.length;
  const b = pickedB.length;
  if (a + b === 0) {
    // 아무도 고르지 않은 문항은 없던 일로 합니다(전원 탈락 방지).
    return { a, b, none: none.length, outcome: 'nobody', survivors: [...participants], eliminated: [] };
  }
  const chose = new Set([...pickedA, ...pickedB]);
  const inOrder = (set: Set<Id>) => participants.filter((id) => set.has(id));
  if (a === b || a === 0 || b === 0) {
    return { a, b, none: none.length, outcome: a === b ? 'tie' : 'onesided', survivors: inOrder(chose), eliminated: none };
  }
  const minority: Choice = a < b ? 'A' : 'B';
  const alive = new Set(minority === 'A' ? pickedA : pickedB);
  return {
    a,
    b,
    none: none.length,
    outcome: minority,
    survivors: inOrder(alive),
    eliminated: participants.filter((id) => !alive.has(id)),
  };
}

/** 생존자 중 상품 후보가 자리 수 이하이거나 문항이 남지 않으면 끝 */
export function shouldEnd(round: Pick<DoorRound, 'survivors'>, slots: number, isPrev: (id: Id) => boolean, questionsLeft: number): boolean {
  const candidates = round.survivors.filter((id) => !isPrev(id)).length;
  return candidates <= slots || questionsLeft === 0;
}

/**
 * 게임을 끝낼 때 누가 바로 당첨되고 카드 뒤집기가 필요한지 정합니다.
 * - 생존 후보 > 자리: 생존 후보끼리 카드
 * - 생존 후보 = 자리: 그대로 확정
 * - 생존 후보 < 자리: 생존 후보 전원 당첨, 부족한 자리는 직전 문항 탈락 후보끼리 카드
 *   (직전 문항 탈락 후보가 부족한 자리 수 이하면 모두 당첨하고 그 앞 문항으로 거슬러 올라감)
 */
export function planFinal(
  round: Pick<DoorRound, 'survivors' | 'asked'>,
  slots: number,
  isPrev: (id: Id) => boolean,
): { final: DoorFinal; cards: Omit<CardGame, 'assignment' | 'shuffleCount' | 'shuffledAt' | 'picks'> | null } {
  const candidates = round.survivors.filter((id) => !isPrev(id));
  const again = round.survivors.filter((id) => isPrev(id));
  if (candidates.length > slots) {
    return { final: { direct: [], again, unfilled: 0 }, cards: { reason: 'over', pool: candidates, fromQ: null, need: slots } };
  }
  const direct = [...candidates];
  let need = slots - direct.length;
  const taken = new Set(direct);
  for (let i = round.asked.length - 1; i >= 0 && need > 0; i--) {
    const eliminated = (round.asked[i].result?.eliminated ?? []).filter((id) => !isPrev(id) && !taken.has(id));
    if (eliminated.length > need) {
      return { final: { direct, again, unfilled: 0 }, cards: { reason: 'short', pool: eliminated, fromQ: i, need } };
    }
    for (const id of eliminated) {
      direct.push(id);
      taken.add(id);
    }
    need -= eliminated.length;
  }
  return { final: { direct, again, unfilled: need }, cards: null };
}
