// 숫자 심리전 판정과 공개 목록
import type { Id, LupiCell } from '../../shared/types.ts';
import { compareDecimal, decDecimal, incDecimal, spanDecimal } from '../../shared/lupi.ts';

const SMALL_GAP = 3n; // 이만큼 이하로 비어 있으면 한 칸씩, 더 길면 “101 ~ 9,999: 0명”처럼 묶음

/**
 * 1부터 가장 큰 제출 숫자까지 오름차순 공개 목록을 만듭니다.
 * 우승 칸 = 정확히 group명이 낸 숫자 중 가장 작은 것(group이 1이면 “가장 작은 유일한 숫자”).
 * 그 숫자를 쓴 사람이 모두 기당첨자면 작은 선물(again)이고 다음 후보 숫자로 넘어갑니다.
 * 일부만 기당첨자면 그 칸이 우승 칸이고, 기당첨자는 작은 선물 · 나머지는 당첨입니다.
 */
export function judgeLupi(
  entries: Readonly<Record<Id, { value: string }>>,
  isPrev: (id: Id) => boolean,
  group = 1,
): { cells: LupiCell[]; winnerCell: number } {
  const groups = new Map<string, Id[]>();
  for (const [id, { value }] of Object.entries(entries)) {
    const list = groups.get(value);
    if (list) list.push(id);
    else groups.set(value, [id]);
  }
  const values = [...groups.keys()].sort(compareDecimal);
  const cells: LupiCell[] = [];
  let next = '1';
  for (const value of values) {
    if (compareDecimal(next, value) < 0) {
      const end = decDecimal(value);
      if (spanDecimal(next, end) <= SMALL_GAP) {
        for (let n = next; compareDecimal(n, end) <= 0; n = incDecimal(n)) cells.push(emptyCell(n, n));
      } else {
        cells.push(emptyCell(next, end));
      }
    }
    const ids = groups.get(value)!;
    const owner = ids.length === 1 ? ids[0] : null;
    const again = ids.length === group && ids.every((id) => isPrev(id));
    cells.push({ from: value, to: value, count: ids.length, owner, again });
    next = incDecimal(value);
  }
  const winnerCell = cells.findIndex((c) => c.count === group && !c.again);
  return { cells, winnerCell };
}

function emptyCell(from: string, to: string): LupiCell {
  return { from, to, count: 0, owner: null, again: false };
}

/** 공개를 멈출 마지막 칸: 우승 칸이 있으면 거기까지, 없으면 전부 */
export function lastCell(cells: readonly LupiCell[], winnerCell: number): number {
  return winnerCell >= 0 ? winnerCell : cells.length - 1;
}
