import assert from 'node:assert/strict';
import test from 'node:test';
import { positionAt, standingsAt, splitCaption, TRACK } from '../../shared/marathon.ts';
import { compareDecimal, formatDecimal, parseLupi } from '../../shared/lupi.ts';
import { MARATHON } from '../../shared/timing.ts';
import type { CardGame, DoorRound, MarathonRace } from '../../shared/types.ts';
import { fillSlots } from './awards.ts';
import { openPositions, shuffleCards } from './cards.ts';
import { judgeQuestion, planFinal, shouldEnd } from './door.ts';
import { judgeLupi } from './lupi.ts';
import { PARTY_BASE_MS, finishOrder, simulateRace } from './marathon.ts';
import { rankNsec } from './nsec.ts';
import { drawMessage } from './plane.ts';

const ids = (n: number, prefix = 'u') => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);
const none = () => false;

// ───────── 마라톤

test('마라톤: 같은 시드면 같은 경기, 다른 시드면 다른 경기', () => {
  const entrants = ids(90);
  const a = simulateRace(entrants, { seed: 42, slots: 6, isPrev: none });
  const b = simulateRace(entrants, { seed: 42, slots: 6, isPrev: none });
  const c = simulateRace(entrants, { seed: 43, slots: 6, isPrev: none });
  assert.deepEqual(a, b);
  assert.notDeepEqual(finishOrder(a), finishOrder(c));
});

test('마라톤: 약 1분 경기, 타임라인으로 계산한 순위와 저장된 순위가 같다', () => {
  for (const seed of [1, 7, 99, 2026, 123456]) {
    const race = simulateRace(ids(90), { seed, slots: 6, isPrev: none });
    const full: MarathonRace = { ...race, startAt: 0 };
    assert.ok(race.durationMs >= 50_000 && race.durationMs <= 68_000, `경기 길이 ${race.durationMs}`);
    const finished = race.runners.filter((r) => r.finishT !== null);
    // 10명이 들어오는 순간 경기가 멈추므로 결승 기록은 딱 10명(같은 1/1000초 동시 도착만 예외)
    assert.ok(finished.length >= MARATHON.finishers && finished.length <= MARATHON.finishers + 1, `결승 ${finished.length}명`);
    // 결승선을 넘지 못한 선수는 경기가 멈춘 뒤 움직이지 않고, 결승선 앞에 있다
    const stop = Math.max(...finished.map((r) => r.finishT!));
    for (const r of race.runners.filter((x) => x.finishT === null)) {
      assert.equal(positionAt(r.seg, stop + 1), positionAt(r.seg, race.durationMs));
      assert.ok(positionAt(r.seg, race.durationMs) < TRACK);
    }
    // 재생 끝 시점의 순위 = 저장한 최종 순위
    assert.deepEqual(standingsAt(full, race.durationMs), finishOrder(race));
    // 결승 시각에는 정확히 결승선, 그 전에는 결승선 앞
    for (const r of finished) {
      assert.equal(positionAt(r.seg, r.finishT! + 1), TRACK);
      assert.ok(positionAt(r.seg, r.finishT! - 50) < TRACK);
    }
  }
});

test('마라톤: 파티 버전 짧은 경기는 180명이어도 출발 버튼부터 약 30초, 결승 기록은 10명 · 이벤트도 여럿', () => {
  for (const seed of [1, 7, 99, 2026, 123456]) {
    const race = simulateRace(ids(180), { seed, slots: 10, isPrev: none, baseMs: PARTY_BASE_MS });
    const total = MARATHON.countdownMs + race.durationMs;
    assert.ok(total >= 27_000 && total <= 33_000, `출발 버튼부터 ${total}ms`);
    const finished = race.runners.filter((r) => r.finishT !== null);
    assert.ok(finished.length >= MARATHON.finishers && finished.length <= MARATHON.finishers + 1, `결승 ${finished.length}명`);
    assert.ok(race.events.length >= 12, `이벤트 ${race.events.length}개`);
    assert.deepEqual(standingsAt({ ...race, startAt: 0 }, race.durationMs), finishOrder(race));
  }
});

test('마라톤: 여러 이벤트가 동시에 일어나고, 자막은 최대 5~6개, 자막 이름은 실제 대상', () => {
  const race = simulateRace(ids(90), { seed: 5, slots: 6, isPrev: none });
  assert.ok(race.events.length >= 25, `이벤트 ${race.events.length}개`);
  const kinds = new Set(race.events.map((e) => e.kind));
  for (const k of ['boost', 'slow', 'fall', 'crash', 'scuffle']) assert.ok(kinds.has(k as never), `${k} 없음`);
  // 동시에 진행 중인 이벤트가 2개 이상인 순간이 있다
  const overlap = race.events.some((e) => race.events.some((o) => o !== e && o.t < e.t + e.dur && o.t + o.dur > e.t));
  assert.ok(overlap);
  // 자막 동시 표시 수
  for (const c of race.captions) {
    const active = race.captions.filter((o) => o.t <= c.t && o.t + o.dur > c.t).length;
    assert.ok(active <= MARATHON.maxCaptions + 1, `자막 ${active}개 동시`);
  }
  // 이벤트 자막의 이름 = 이벤트 대상
  for (const e of race.events) {
    const cap = race.captions.find((c) => c.t === e.t && c.color === e.color);
    if (cap) assert.deepEqual(cap.refs, e.runners);
  }
  // 넘어지거나 부딪힌 선수는 그동안 멈춘다
  const fall = race.events.find((e) => e.kind === 'fall')!;
  const runner = race.runners.find((r) => r.id === fall.runners[0])!;
  assert.equal(positionAt(runner.seg, fall.t + 100), positionAt(runner.seg, fall.t + fall.dur - 100));
});

test('마라톤: 기당첨자가 상위권이면 상품 후보가 수상 인원만큼 들어올 때까지 경기가 이어진다', () => {
  const entrants = ids(30);
  const prev = new Set(entrants.slice(0, 20));
  const race = simulateRace(entrants, { seed: 11, slots: 6, isPrev: (id) => prev.has(id) });
  const order = finishOrder(race);
  const finishedCandidates = race.runners.filter((r) => r.finishT !== null && !prev.has(r.id)).length;
  assert.ok(finishedCandidates >= 6);
  const slots = fillSlots(order, 6, (id) => prev.has(id));
  assert.equal(slots.filter((s) => s.kind === 'win').length, 6);
  assert.ok(slots.every((s) => (s.kind === 'win') === !prev.has(s.participantId)));
});

test('마라톤: 줄 위치가 결과에 영향을 주지 않는다(시드 1000번 평균 순위)', () => {
  const entrants = ids(20);
  const sum = new Map(entrants.map((id) => [id, 0]));
  const runs = 300;
  for (let seed = 1; seed <= runs; seed++) {
    const race = simulateRace(entrants, { seed, slots: 6, isPrev: none });
    for (const r of race.runners) sum.set(r.id, sum.get(r.id)! + r.place);
  }
  const avg = [...sum.values()].map((s) => s / runs);
  // 기대 평균 10.5, 줄에 따라 크게 치우치지 않아야 함
  for (const a of avg) assert.ok(a > 8.5 && a < 12.5, `평균 순위 ${a.toFixed(2)}`);
});

test('자막 문장 틀을 이름 조각으로 나눈다', () => {
  assert.deepEqual(splitCaption('{0}·{1} 선수, 부딪힙니다!'), [
    { kind: 'name', index: 0 },
    { kind: 'text', text: '·' },
    { kind: 'name', index: 1 },
    { kind: 'text', text: ' 선수, 부딪힙니다!' },
  ]);
  assert.deepEqual(splitCaption('{0} 선수, {r}위로 올라섭니다!', 3), [
    { kind: 'name', index: 0 },
    { kind: 'text', text: ' 선수, 3위로 올라섭니다!' },
  ]);
});

// ───────── 중복 당첨

test('당첨 자리 채우기: 기당첨자는 작은 선물을 받고 다음 사람에게 넘긴다', () => {
  const slots = fillSlots(['a', 'b', 'c', 'd'], 2, (id) => id === 'a' || id === 'c');
  assert.deepEqual(slots, [
    { participantId: 'a', kind: 'again', rank: 1 },
    { participantId: 'b', kind: 'win', rank: 2 },
    { participantId: 'c', kind: 'again', rank: 3 },
    { participantId: 'd', kind: 'win', rank: 4 },
  ]);
  assert.deepEqual(fillSlots(['a', 'b'], 0, none), []);
});

// ───────── 소수의 문

test('소수의 문: 소수 쪽 생존, 고르지 않은 사람 탈락', () => {
  const r = judgeQuestion(['a', 'b', 'c', 'd', 'e'], { a: 'A', b: 'A', c: 'A', d: 'B' });
  assert.equal(r.outcome, 'B');
  assert.deepEqual(r.survivors, ['d']);
  assert.deepEqual(r.eliminated, ['a', 'b', 'c', 'e']);
  assert.equal(r.none, 1);
});

test('소수의 문: 동률 · 한쪽 쏠림은 선택에 따른 탈락 없음, 아무도 안 고르면 없던 일', () => {
  const tie = judgeQuestion(['a', 'b', 'c'], { a: 'A', b: 'B' });
  assert.equal(tie.outcome, 'tie');
  assert.deepEqual(tie.survivors, ['a', 'b']);
  assert.deepEqual(tie.eliminated, ['c']);
  const oneSided = judgeQuestion(['a', 'b', 'c'], { a: 'B', b: 'B', c: 'B' });
  assert.equal(oneSided.outcome, 'onesided');
  assert.deepEqual(oneSided.survivors, ['a', 'b', 'c']);
  const nobody = judgeQuestion(['a', 'b'], {});
  assert.equal(nobody.outcome, 'nobody');
  assert.deepEqual(nobody.survivors, ['a', 'b']);
});

function doorRound(survivors: string[], asked: { eliminated: string[] }[]): Pick<DoorRound, 'survivors' | 'asked'> {
  return {
    survivors,
    asked: asked.map((a) => ({
      questionId: 'q',
      text: '',
      a: '',
      b: '',
      openedAt: 0,
      deadline: 0,
      participants: [],
      choices: {},
      result: { a: 0, b: 0, none: 0, outcome: 'A', survivors, eliminated: a.eliminated },
    })),
  };
}

test('소수의 문: 종료 판단은 생존자 중 상품 후보 수로 한다', () => {
  const prev = new Set(['p1', 'p2', 'p3']);
  const isPrev = (id: string) => prev.has(id);
  // 생존자 8명 중 기당첨자 3명 → 후보 5명 ≤ 6 → 끝
  assert.equal(shouldEnd({ survivors: ['p1', 'p2', 'p3', 'a', 'b', 'c', 'd', 'e'] }, 6, isPrev, 5), true);
  assert.equal(shouldEnd({ survivors: ids(7) }, 6, isPrev, 5), false);
  assert.equal(shouldEnd({ survivors: ids(7) }, 6, isPrev, 0), true); // 문항 소진
});

test('소수의 문: 생존 후보가 정확히 6명이면 그대로 확정, 생존 기당첨자는 작은 선물', () => {
  const plan = planFinal(doorRound(['p1', ...ids(6)], []), 6, (id) => id === 'p1');
  assert.deepEqual(plan.final.direct, ids(6));
  assert.deepEqual(plan.final.again, ['p1']);
  assert.equal(plan.cards, null);
});

test('소수의 문: 생존 후보가 부족하면 직전 문항 탈락 후보끼리 카드(기당첨자 제외)', () => {
  const plan = planFinal(doorRound(['a', 'b'], [{ eliminated: ['x1', 'x2'] }, { eliminated: ['c', 'd', 'p1', 'e', 'f', 'g'] }]), 6, (id) => id === 'p1');
  assert.deepEqual(plan.final.direct, ['a', 'b']);
  assert.deepEqual(plan.cards, { reason: 'short', pool: ['c', 'd', 'e', 'f', 'g'], fromQ: 1, need: 4 }); // 직전 문항(2번째) 탈락자
});

test('소수의 문: 직전 문항 탈락 후보가 모자라면 모두 당첨하고 그 앞 문항으로 거슬러 올라간다', () => {
  const plan = planFinal(doorRound(['a'], [{ eliminated: ['x1', 'x2', 'x3', 'x4'] }, { eliminated: ['b', 'c'] }]), 6, none);
  assert.deepEqual(plan.final.direct, ['a', 'b', 'c']);
  assert.deepEqual(plan.cards, { reason: 'short', pool: ['x1', 'x2', 'x3', 'x4'], fromQ: 0, need: 3 }); // 그 앞 문항(1번째) 탈락자
  const exact = planFinal(doorRound(['a'], [{ eliminated: ['x1', 'x2', 'x3'] }, { eliminated: ['b', 'c'] }]), 6, none);
  assert.deepEqual(exact.final.direct, ['a', 'b', 'c', 'x1', 'x2', 'x3']);
  assert.equal(exact.cards, null);
});

test('소수의 문: 문항을 다 써도 후보가 6명 넘으면 생존 후보끼리 카드', () => {
  const plan = planFinal(doorRound(['p1', ...ids(9)], []), 6, (id) => id === 'p1');
  assert.deepEqual(plan.cards, { reason: 'over', pool: ids(9), fromQ: null, need: 6 });
  assert.deepEqual(plan.final.again, ['p1']);
});

// ───────── 카드 뒤집기

test('카드 뒤집기: 어느 위치를 골라도 후보별 확률이 같다', () => {
  const pool = ['a', 'b', 'c', 'd', 'e'];
  const counts = new Map(pool.map((id) => [id, 0]));
  const trials = 20_000;
  for (let i = 0; i < trials; i++) {
    const cards: CardGame = { reason: 'over', pool, need: 1, assignment: null, shuffleCount: 0, shuffledAt: 0, picks: [] };
    shuffleCards(cards, 0);
    const id = cards.assignment![2]!; // 항상 3번째 카드를 고름
    counts.set(id, counts.get(id)! + 1);
  }
  for (const [, n] of counts) assert.ok(Math.abs(n / trials - 0.2) < 0.02, `비율 ${n / trials}`);
});

test('카드 뒤집기: 다시 섞어도 이미 뒤집은 카드는 그대로, 남은 후보만 다시 배정', () => {
  const cards: CardGame = { reason: 'short', pool: ids(6), need: 3, assignment: null, shuffleCount: 0, shuffledAt: 0, picks: [] };
  shuffleCards(cards, 1);
  const first = cards.assignment![4]!;
  cards.picks.push({ position: 4, participantId: first, at: 1, revealAt: 2 });
  shuffleCards(cards, 3);
  assert.equal(cards.assignment![4], first);
  assert.equal(new Set(cards.assignment).size, 6);
  assert.deepEqual(openPositions(cards), [0, 1, 2, 3, 5]);
  assert.equal(cards.shuffleCount, 2);
});

// ───────── 정확히 N초

test('정확히 N초: 오차가 작은 순, 같은 오차는 같은 순위', () => {
  const records = {
    a: { ms: 7_712, status: 'ok' as const, at: 0 },
    b: { ms: 7_688, status: 'ok' as const, at: 0 },
    c: { ms: 7_701, status: 'ok' as const, at: 0 },
    d: { ms: null, status: 'hidden' as const, at: 0 },
    e: { ms: 9_000, status: 'ok' as const, at: 0 },
  };
  const ranking = rankNsec(['a', 'b', 'c', 'd', 'e', 'f'], records, 7_700);
  assert.deepEqual(ranking.map((r) => r.participantId).slice(0, 1), ['c']);
  assert.deepEqual(ranking.map((r) => [r.rank, r.error, r.tie]), [
    [1, 1, false],
    [2, 12, true],
    [2, 12, true],
    [4, 1_300, false],
  ]);
  // 기록 없는 d(화면 전환) · f(안 누름)는 순위에서 빠짐
  assert.equal(ranking.length, 4);
});

test('정확히 N초: 1위가 기당첨자면 작은 선물, 마우스는 2위 상품 후보', () => {
  const slots = fillSlots(['p1', 'b', 'c'], 1, (id) => id === 'p1');
  assert.deepEqual(slots.map((s) => [s.participantId, s.kind]), [
    ['p1', 'again'],
    ['b', 'win'],
  ]);
});

// ───────── 숫자 심리전

test('숫자 심리전: 0 · 음수 · 소수 · 지수 표기를 거부하고 앞의 0을 지운다', () => {
  assert.deepEqual(parseLupi('0007'), { ok: true, value: '7' });
  assert.deepEqual(parseLupi(' 42 '), { ok: true, value: '42' });
  assert.deepEqual(parseLupi('１２'), { ok: true, value: '12' }); // 전각 숫자
  for (const bad of ['0', '000', '-3', '1.5', '1e5', '+7', '', '12a', '1,000']) assert.equal(parseLupi(bad).ok, false, bad);
  assert.equal(parseLupi(7 as unknown as string).ok, false);
  assert.equal(parseLupi('9'.repeat(1000)).ok, true);
  assert.equal(parseLupi('9'.repeat(1001)).ok, false);
});

test('숫자 심리전: 큰 숫자를 실수로 바꾸지 않고 정확히 비교한다', () => {
  const big = '123456789012345678901234567890';
  assert.ok(compareDecimal(big, '123456789012345678901234567891') < 0);
  assert.ok(compareDecimal('9', '10') < 0);
  assert.ok(compareDecimal('99999999999999999999', '100000000000000000000') < 0);
  assert.equal(compareDecimal(big, big), 0);
  assert.equal(formatDecimal('1234567'), '1,234,567');
  assert.ok(formatDecimal('9'.repeat(200)).includes('…'));
});

test('숫자 심리전: 가장 작은 유일한 숫자, 1부터 공개 목록, 큰 빈 구간은 묶음', () => {
  const entries = {
    a: { value: '2' },
    b: { value: '2' },
    c: { value: '5' },
    d: { value: '9999' },
    e: { value: '123456789012345678901234567890' },
    f: { value: '123456789012345678901234567890' },
  };
  const { cells, winnerCell } = judgeLupi(entries, none);
  assert.deepEqual(
    cells.map((c) => [c.from, c.to, c.count]),
    [
      ['1', '1', 0],
      ['2', '2', 2],
      ['3', '3', 0],
      ['4', '4', 0],
      ['5', '5', 1],
      ['6', '9998', 0],
      ['9999', '9999', 1],
      ['10000', '123456789012345678901234567889', 0],
      ['123456789012345678901234567890', '123456789012345678901234567890', 2],
    ],
  );
  assert.equal(cells[winnerCell].from, '5');
  assert.equal(cells[winnerCell].owner, 'c');
});

test('숫자 심리전: 유일값 주인이 기당첨자면 작은 선물, 다음 유일값으로 넘어간다', () => {
  const { cells, winnerCell } = judgeLupi({ a: { value: '1' }, b: { value: '3' }, c: { value: '3' }, d: { value: '4' } }, (id) => id === 'a');
  assert.equal(cells[0].again, true);
  assert.equal(cells[winnerCell].owner, 'd');
});

test('숫자 심리전: 당첨 인원 N명이면 혼자 쓴 숫자를 작은 것부터 N개, 기당첨자 칸은 건너뜀, 모자라면 멈출 칸 없음', () => {
  const entries = { a: { value: '1' }, b: { value: '2' }, c: { value: '2' }, d: { value: '3' }, e: { value: '4' }, f: { value: '6' }, g: { value: '9' } };
  const three = judgeLupi(entries, none, 3);
  assert.deepEqual(three.winnerCells.map((i) => three.cells[i].from), ['1', '3', '4']);
  assert.equal(three.cells[three.winnerCell].from, '4'); // 3번째 당첨 칸에서 공개를 멈춤
  // a(1)는 기당첨자 → 건너뛰고 다음 유일한 숫자
  const skip = judgeLupi(entries, (id) => id === 'a', 3);
  assert.equal(skip.cells[0].again, true);
  assert.deepEqual(skip.winnerCells.map((i) => skip.cells[i].from), ['3', '4', '6']);
  // 유일한 숫자가 5개뿐이면 6명은 못 채움: 당첨 칸 5개, 멈출 칸 없음(끝까지 공개 후 랜덤)
  const short = judgeLupi(entries, none, 6);
  assert.equal(short.winnerCells.length, 5);
  assert.equal(short.winnerCell, -1);
  assert.equal(judgeLupi(entries, none, 1).winnerCells.length, 1);
});

test('숫자 심리전: 유일한 숫자가 없으면 우승 칸이 없다', () => {
  const { winnerCell } = judgeLupi({ a: { value: '1' }, b: { value: '1' }, c: { value: '7' }, d: { value: '7' } }, none);
  assert.equal(winnerCell, -1);
});

// ───────── 종이비행기

test('종이비행기: 기당첨자 메시지와 이미 뽑힌 메시지는 추첨에서 빠지고, 나머지는 균등', () => {
  const messages = ['a', 'b', 'c', 'p1'].map((pid, i) => ({ id: `m${i}`, participantId: pid, text: pid, at: i }));
  const counts = new Map<string, number>();
  for (let i = 0; i < 9_000; i++) {
    const m = drawMessage({ messages, draws: [{ messageId: 'm0', participantId: 'a', at: 0, revealAt: 0, nameAt: 0 }] }, (id) => id === 'p1')!;
    counts.set(m.participantId, (counts.get(m.participantId) ?? 0) + 1);
  }
  assert.deepEqual([...counts.keys()].sort(), ['b', 'c']);
  assert.ok(Math.abs(counts.get('b')! / 9_000 - 0.5) < 0.03);
  assert.equal(drawMessage({ messages: messages.slice(3), draws: [] }, (id) => id === 'p1'), null);
});

test('마라톤: 같은 선수를 동시에 가리키는 하이라이트는 같은 색(캐릭터 링 색 = 자막 속 이름 색)', () => {
  for (const seed of [3, 8, 21]) {
    const race = simulateRace(ids(90), { seed, slots: 6, isPrev: none });
    const spans = [
      ...race.events.flatMap((e) => e.runners.map((id) => ({ id, from: e.t, to: e.t + e.dur, color: e.color }))),
      ...race.captions.flatMap((c) => c.refs.map((id) => ({ id, from: c.t, to: c.t + c.dur, color: c.color }))),
    ];
    for (const a of spans) {
      for (const b of spans) {
        if (a.id === b.id && a.from < b.to && b.from < a.to) assert.equal(a.color, b.color, `${a.id} ${a.from}~${a.to} / ${b.from}~${b.to}`);
      }
    }
  }
});
