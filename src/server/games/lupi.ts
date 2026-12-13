// 숫자 심리전 판정과 공개 목록
import type { Id, LupiCell } from '../../shared/types.ts';
import { compareDecimal, decDecimal, incDecimal, spanDecimal } from '../../shared/lupi.ts';

const SMALL_GAP = 3n; // 이만큼 이하로 비어 있으면 한 칸씩, 더 길면 “101 ~ 9,999: 0명”처럼 묶음

/**
 * 1부터 가장 큰 제출 숫자까지 오름차순 공개 목록을 만듭니다.
 * 당첨 칸 = 1명만 낸 숫자를 작은 것부터 차례로 target개까지.
 * 그 주인이 기당첨자면 상품 대상에서 빼고(again) 다음 유일한 숫자로 넘어갑니다.
 * winnerCell = 공개를 멈출 칸(마지막 당첨 칸). 당첨 칸이 target개보다 적으면 -1(끝까지 공개 후 나머지는 랜덤 추첨).
 */
export function judgeLupi(
  entries: Readonly<Record<Id, { value: string }>>,
  isPrev: (id: Id) => boolean,
  target = 1,
): { cells: LupiCell[]; winnerCell: number; winnerCells: number[] } {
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
    cells.push({ from: value, to: value, count: ids.length, owner, again: owner !== null && isPrev(owner) });
    next = incDecimal(value);
  }
  const winnerCells: number[] = [];
  for (let i = 0; i < cells.length && winnerCells.length < target; i++) {
    if (cells[i].count === 1 && !cells[i].again) winnerCells.push(i);
  }
  const winnerCell = winnerCells.length >= target && target > 0 ? winnerCells[winnerCells.length - 1] : -1;
  return { cells, winnerCell, winnerCells };
}

function emptyCell(from: string, to: string): LupiCell {
  return { from, to, count: 0, owner: null, again: false };
}

/** 공개를 멈출 마지막 칸: 우승 칸이 있으면 거기까지, 없으면 전부 */
export function lastCell(cells: readonly LupiCell[], winnerCell: number): number {
  return winnerCell >= 0 ? winnerCell : cells.length - 1;
}
