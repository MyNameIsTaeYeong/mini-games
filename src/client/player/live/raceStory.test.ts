// 내 선수 중계 멘트: 실제로 일어난 일만, 서로 겹치지 않게
import assert from 'node:assert/strict';
import test from 'node:test';
import { simulateRace } from '../../../server/games/marathon.ts';
import { standingsAt } from '../../../shared/marathon.ts';
import { prepareRace } from '../../screen/scenes/marathon/timeline.ts';
import { rankAt, raceStory } from './raceStory.ts';

function race(seed: number, n: number) {
  const ids = Array.from({ length: n }, (_, i) => `u${i + 1}`);
  const data = prepareRace({ ...simulateRace(ids, { seed, slots: 3, isPrev: () => false }), startAt: 0 });
  return { data, names: ids.map((_, i) => `선수${i + 1}`) };
}

test('휴대폰 순위는 앞 화면 리더보드와 같은 기준', () => {
  for (const seed of [3, 77, 2026]) {
    const { data } = race(seed, 60);
    for (const t of [4000, 20_000, 41_000, data.race.durationMs]) {
      const order = standingsAt(data.race, t);
      for (let i = 0; i < data.n; i++) assert.equal(rankAt(data, i, t), order.indexOf(data.ids[i]) + 1);
    }
    for (let i = 0; i < data.n; i++) assert.equal(rankAt(data, i, data.race.durationMs), data.place[i]);
  }
});

test('내 선수 멘트: 겹치지 않고, 내 이벤트 · 결승은 빠지지 않으며, 말하는 순위가 그 순간의 순위와 같다', () => {
  let quiet = 0;
  let total = 0;
  for (const seed of [1, 12, 345, 6789]) {
    const { data, names } = race(seed, 180);
    for (let me = 0; me < data.n; me++) {
      const story = raceStory(data, me, names);
      total++;
      if (story.length < 4) quiet++;
      story.forEach((s, i) => {
        assert.ok(s.t >= 0 && s.t < data.race.durationMs + 1);
        if (i > 0) assert.ok(story[i - 1].t + story[i - 1].dur <= s.t, '멘트가 겹침');
        const said = /통과 · (\d+)위/.exec(s.text) ?? /^(\d+)위!/.exec(s.text);
        if (said) assert.equal(Number(said[1]), rankAt(data, me, s.t));
      });
      // 넘어짐 · 충돌 · 몸싸움은 꼭 나옴(결승 직전이라 결승 멘트와 겹친 것만 빼고)
      const finish = data.finishT[me];
      data.events.forEach((ev, e) => {
        if (!data.evRunners[e].includes(me) || ev.kind === 'boost' || ev.kind === 'slow' || ev.t + 4000 > finish) return;
        assert.ok(story.some((s) => s.t === ev.t && s.tone === 'hit'), `${ev.kind} 멘트가 없음`);
      });
      if (finish <= data.race.durationMs) assert.equal(story[story.length - 1].text, `결승선 통과! ${data.place[me]}위`);
    }
  }
  // 이벤트가 없는 선수도 거리 · 추월 이야기로 대부분 네 번 이상 말을 걺
  assert.ok(quiet / total < 0.1, `조용한 선수가 ${quiet}/${total}명`);
});
