// 카드 뒤집기: 섞을 때마다 남은 카드 위치와 남은 후보를 균등 무작위로 다시 연결합니다.
import type { CardGame, Id } from '../../shared/types.ts';
import { shuffled } from '../random.ts';

export function shuffleCards(cards: CardGame, now: number): void {
  const pickedPositions = new Set(cards.picks.map((p) => p.position));
  const pickedIds = new Set(cards.picks.map((p) => p.participantId));
  const positions = cards.pool.map((_, i) => i).filter((i) => !pickedPositions.has(i));
  const remaining = shuffled(cards.pool.filter((id) => !pickedIds.has(id)));
  const assignment: (Id | null)[] = cards.assignment ? [...cards.assignment] : cards.pool.map(() => null);
  positions.forEach((position, i) => {
    assignment[position] = remaining[i];
  });
  cards.assignment = assignment;
  cards.shuffleCount += 1;
  cards.shuffledAt = now;
}

export function openPositions(cards: CardGame): number[] {
  const picked = new Set(cards.picks.map((p) => p.position));
  return cards.pool.map((_, i) => i).filter((i) => !picked.has(i));
}
