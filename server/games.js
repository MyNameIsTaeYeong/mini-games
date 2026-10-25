// 게임 규칙과 판정. 서버(room.js)와 테스트가 함께 씁니다.

const CONFIG = {
  ten: {
    targetMs: 10_000, // 목표 시간
    countdownMs: 3_000, // 휴대폰에서 3, 2, 1을 세는 시간
    visibleMs: 3_000, // 시작 후 시간이 보이는 구간
    maxMs: 20_000, // 이 시간이 지나도록 안 누르면 기록 없음
    graceMs: 3_000, // 늦게 도착하는 기록을 기다려 주는 시간
  },
  lupi: {
    min: 1,
    max: 100,
    durationMs: 30_000,
    graceMs: 1_000,
  },
};

// 휴대폰이 잰 시간(카운트다운 + 기록)은 서버가 지켜본 시간보다 길 수 없고,
// 서버가 지켜본 시간은 네트워크 지연만큼만 더 깁니다. 이 범위를 벗어나면 꾸민 기록으로 봅니다.
const EARLY_TOLERANCE_MS = 250;
const LAG_TOLERANCE_MS = 5_000;

function checkTenRecord(ms, observedMs, { countdownMs, maxMs } = CONFIG.ten) {
  if (!Number.isFinite(ms) || ms < 0 || ms > maxMs) return 'invalid';
  const claimedMs = countdownMs + ms;
  if (claimedMs > observedMs + EARLY_TOLERANCE_MS) return 'invalid';
  if (observedMs - claimedMs > LAG_TOLERANCE_MS) return 'invalid';
  return 'ok';
}

// 10초에 가까운 순서. 차이가 같으면 같은 등수(1, 1, 3 …)입니다.
function rankTen(records, targetMs = CONFIG.ten.targetMs) {
  const ranked = records
    .map((record) => ({ ...record, diff: record.ms - targetMs }))
    .sort((a, b) => Math.abs(a.diff) - Math.abs(b.diff));
  ranked.forEach((record, i) => {
    const prev = ranked[i - 1];
    record.rank = prev && Math.abs(prev.diff) === Math.abs(record.diff) ? prev.rank : i + 1;
  });
  return ranked;
}

// 한 명만 낸 숫자 중 가장 작은 숫자를 낸 사람이 우승. 고유한 숫자가 없으면 우승자도 없습니다.
function judgeLupi(entries) {
  const counts = new Map();
  for (const { number } of entries) counts.set(number, (counts.get(number) ?? 0) + 1);

  const uniques = [...counts]
    .filter(([, count]) => count === 1)
    .map(([number]) => number)
    .sort((a, b) => a - b);
  const winningNumber = uniques[0] ?? null;
  const winner = winningNumber === null ? null : entries.find((e) => e.number === winningNumber);

  // 결과 화면용 막대그래프: 1부터 가장 큰 숫자까지 빠짐없이(최소 10칸)
  const top = Math.max(10, ...counts.keys());
  const histogram = Array.from({ length: top }, (_, i) => ({ number: i + 1, count: counts.get(i + 1) ?? 0 }));

  return {
    histogram,
    uniques,
    winningNumber,
    winner: winner ? { id: winner.id, nickname: winner.nickname } : null,
  };
}

const NICKNAME_MAX = 12;
// 제어 문자, 폭 없는 문자, 글자 방향을 바꾸는 문자, 줄 구분 문자는 지웁니다.
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

function normalizeNickname(raw) {
  if (typeof raw !== 'string') return null;
  const name = raw.normalize('NFC').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();
  const length = Array.from(name).length;
  return length >= 1 && length <= NICKNAME_MAX ? name : null;
}

// 이미 있는 닉네임이면 뒤에 2, 3 … 을 붙입니다.
function uniqueNickname(name, takenNames) {
  if (!takenNames.has(name)) return name;
  for (let n = 2; ; n++) {
    if (!takenNames.has(`${name}${n}`)) return `${name}${n}`;
  }
}

module.exports = { CONFIG, checkTenRecord, rankTen, judgeLupi, normalizeNickname, uniqueNickname };
