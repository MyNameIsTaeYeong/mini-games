// 종이비행기 추첨: 아직 뽑히지 않았고 기당첨자가 쓰지 않은 메시지 중에서 균등 추첨
import type { Id, PlaneMessage, PlaneRound } from '../../shared/types.ts';
import { pickOne } from '../random.ts';

export function eligibleMessages(round: Pick<PlaneRound, 'messages' | 'draws'>, isPrev: (id: Id) => boolean): PlaneMessage[] {
  const drawn = new Set(round.draws.map((d) => d.messageId));
  return round.messages.filter((m) => !drawn.has(m.id) && !isPrev(m.participantId));
}

export function drawMessage(round: Pick<PlaneRound, 'messages' | 'draws'>, isPrev: (id: Id) => boolean): PlaneMessage | null {
  const pool = eligibleMessages(round, isPrev);
  return pool.length ? pickOne(pool) : null;
}
