// 난수. 추첨 · 카드 배정 · 동점 순서는 암호학적 난수(crypto.randomInt: 나머지 편향 없음)를 씁니다.
// 마라톤은 저장해 둔 시드로 다시 만들 수 있게 시드 기반 난수를 씁니다(시드 자체는 암호학적 난수).
import { randomBytes, randomInt } from 'node:crypto';

export function pickOne<T>(items: readonly T[]): T {
  if (items.length === 0) throw new Error('빈 목록에서는 고를 수 없어요.');
  return items[randomInt(items.length)];
}

/** Fisher–Yates 섞기(모든 순서가 같은 확률) */
export function shuffled<T>(items: readonly T[]): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 동점을 가를 때 쓰는 무작위 열쇠 */
export function tiebreakKeys(count: number): number[] {
  return shuffled(Array.from({ length: count }, (_, i) => i));
}

export function newSeed(): number {
  return randomBytes(4).readUInt32LE(0);
}

export function newToken(): string {
  return randomBytes(18).toString('base64url');
}

export function newEpoch(): string {
  return randomBytes(6).toString('hex');
}

/** 시드 기반 난수(sfc32). 같은 시드면 같은 수열 */
export function seededRandom(seed: number): () => number {
  let a = 0x9e3779b9;
  let b = 0x243f6a88;
  let c = 0xb7e15162;
  let d = seed >>> 0;
  const next = () => {
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 15; i++) next(); // 처음 몇 개는 버려서 시드 차이를 고르게 퍼뜨립니다.
  return next;
}
