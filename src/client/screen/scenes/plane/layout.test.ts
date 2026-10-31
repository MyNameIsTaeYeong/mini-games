// 종이비행기 벽 배치: 몇 장이든 모든 카드가 벽 안에 들어가고 서로 겹치지 않는지
import assert from 'node:assert/strict';
import test from 'node:test';
import { holdFor } from './arrivals.ts';
import { WALL, wallLayout } from './layout.ts';

test('종이비행기 벽: 1~400장 모두 한 화면(벽 영역) 안에, 겹치지 않게', () => {
  for (let n = 1; n <= 400; n++) {
    const ids = Array.from({ length: n }, (_, i) => `m${i + 1}`);
    const layout = wallLayout(ids);
    assert.equal(layout.slots.length, n);
    assert.ok(layout.w > 0 && layout.h > 0 && layout.fs > 0, `${n}장: 크기 ${layout.w}×${layout.h} 글자 ${layout.fs}`);
    for (const slot of layout.slots) {
      // 기울기(최대 1.5도)로 모서리가 살짝 나가는 것까지 감안해 2px 여유
      assert.ok(slot.cx - layout.w / 2 >= WALL.x - 2 && slot.cx + layout.w / 2 <= WALL.x + WALL.w + 2, `${n}장: 가로로 벽 밖`);
      assert.ok(slot.cy - layout.h / 2 >= WALL.y - 2 && slot.cy + layout.h / 2 <= WALL.y + WALL.h + 2, `${n}장: 세로로 벽 밖`);
    }
    const centers = new Set(layout.slots.map((sl) => `${Math.round(sl.cx)},${Math.round(sl.cy)}`));
    assert.equal(centers.size, n, `${n}장: 같은 자리에 겹친 카드`);
  }
  // 100장(행사 인원)이면 글자가 너무 작아지지 않음
  assert.ok(wallLayout(Array.from({ length: 100 }, (_, i) => `m${i}`)).fs >= 12);
});

test('종이비행기 도착: 밀린 메시지가 많을수록 크게 보여 주는 시간이 짧아지고, 마감 뒤에는 조금 더 빠르게', () => {
  const holds = [0, 1, 3, 8, 20, 60].map((q) => holdFor(q, false));
  for (let i = 1; i < holds.length; i++) assert.ok(holds[i] <= holds[i - 1]);
  assert.ok(holds[0] >= 2000 && holds.at(-1)! >= 800);
  assert.ok(holdFor(5, true) < holdFor(5, false));
});
