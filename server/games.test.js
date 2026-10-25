const test = require('node:test');
const assert = require('node:assert/strict');
const { CONFIG, checkTenRecord, rankTen, judgeLupi, normalizeNickname, uniqueNickname } = require('./games');

const entry = (id, number) => ({ id, nickname: id, number });

test('가장 작은 고유 숫자: 겹치지 않은 숫자 중 가장 작은 숫자를 낸 사람이 이긴다', () => {
  const result = judgeLupi([entry('a', 1), entry('b', 1), entry('c', 3), entry('d', 2), entry('e', 2), entry('f', 7)]);
  assert.equal(result.winningNumber, 3);
  assert.deepEqual(result.winner, { id: 'c', nickname: 'c' });
  assert.deepEqual(result.uniques, [3, 7]);
});

test('가장 작은 고유 숫자: 모든 숫자가 겹치면 우승자가 없다', () => {
  const result = judgeLupi([entry('a', 4), entry('b', 4), entry('c', 9), entry('d', 9)]);
  assert.equal(result.winningNumber, null);
  assert.equal(result.winner, null);
  assert.deepEqual(result.uniques, []);
});

test('가장 작은 고유 숫자: 막대그래프는 1부터 가장 큰 숫자까지 빠짐없이 센다', () => {
  const { histogram } = judgeLupi([entry('a', 2), entry('b', 2), entry('c', 13)]);
  assert.equal(histogram.length, 13);
  assert.deepEqual(histogram[1], { number: 2, count: 2 });
  assert.deepEqual(histogram[0], { number: 1, count: 0 });
  assert.equal(judgeLupi([]).histogram.length, 10);
});

test('10초 맞추기: 10초에 가까운 순서이고, 차이가 같으면 같은 등수다', () => {
  const ranked = rankTen([
    { id: 'a', ms: 10_300 },
    { id: 'b', ms: 9_900 },
    { id: 'c', ms: 10_100 },
    { id: 'd', ms: 12_000 },
  ]);
  assert.deepEqual(
    ranked.map((r) => [r.id, r.rank, r.diff]),
    [
      ['b', 1, -100],
      ['c', 1, 100],
      ['a', 3, 300],
      ['d', 4, 2000],
    ],
  );
});

test('10초 맞추기: 실제로 흐른 시간과 맞지 않는 기록은 무효다', () => {
  const { countdownMs } = CONFIG.ten;
  // 정상: 휴대폰 시간 + 네트워크 지연 0.12초
  assert.equal(checkTenRecord(10_000, countdownMs + 10_120), 'ok');
  // 2초밖에 안 지났는데 10초라고 보냄
  assert.equal(checkTenRecord(10_000, countdownMs + 2_000), 'invalid');
  // 한참 기다렸다가 10초라고 보냄
  assert.equal(checkTenRecord(10_000, countdownMs + 18_000), 'invalid');
  // 이상한 값
  assert.equal(checkTenRecord(-1, 5_000), 'invalid');
  assert.equal(checkTenRecord(Number.NaN, 5_000), 'invalid');
});

test('닉네임: 공백을 정리하고 빈 값과 12자 초과를 거부한다', () => {
  assert.equal(normalizeNickname('  반짝이는   수달 '), '반짝이는 수달');
  assert.equal(normalizeNickname(`민${String.fromCodePoint(0x200b)}수`), '민수');
  assert.equal(normalizeNickname('   '), null);
  assert.equal(normalizeNickname('가나다라마바사아자차카타'), '가나다라마바사아자차카타');
  assert.equal(normalizeNickname('가나다라마바사아자차카타파'), null);
  assert.equal(normalizeNickname(42), null);
});

test('닉네임: 이미 있으면 뒤에 숫자를 붙인다', () => {
  assert.equal(uniqueNickname('민수', new Set()), '민수');
  assert.equal(uniqueNickname('민수', new Set(['민수'])), '민수2');
  assert.equal(uniqueNickname('민수', new Set(['민수', '민수2'])), '민수3');
});
