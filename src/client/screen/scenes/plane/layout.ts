// 종이비행기 장면의 배치 계산(무대 1920×1080 좌표). 벽 카드 · 도착 카드 · 공개 카드 자리를 여기서 정합니다.

export const STAGE_W = 1920;
export const STAGE_H = 1080;

/** 벽 카드가 놓이는 영역(머리글 아래). 모든 단계에서 같은 자리라 단계가 바뀌어도 카드가 움직이지 않습니다 */
export const WALL = { x: 56, y: 262, w: 1808, h: 782 };

/** 벽 카드 글줄 간격(CSS .plane-card-text와 같아야 함) */
export const CARD_LH = 1.36;

/** 추첨 결과 카드 자리 */
export const REVEAL = { cx: 960, cy: 452, w: 1540, h: 680 };

export interface Slot {
  cx: number;
  cy: number;
  w: number;
  h: number;
  rot: number; // 도(deg)
}

export interface WallLayout {
  n: number;
  w: number;
  h: number;
  fs: number; // 글자 크기(px)
  pad: number;
  lines: number; // 보이는 줄 수(넘치면 말줄임)
  radius: number;
  slots: Slot[]; // 벽 순서(도착 순서)대로
  key: string;
}

const MAX_W = 500;
const MAX_H = 310;
const MAX_FS = 42;
const MAX_ASPECT = 2.4;
const MIN_ASPECT = 1.35;

/** 카드 n장이 한 화면에 들어가도록 열 수를 고릅니다. 글자가 가장 크게 보이는 배치를 택함 */
export function wallLayout(ids: readonly string[]): WallLayout {
  const n = ids.length;
  if (n === 0) return { n, w: 0, h: 0, fs: 0, pad: 0, lines: 0, radius: 0, slots: [], key: '0' };
  const gap = n <= 6 ? 30 : n <= 16 ? 24 : n <= 36 ? 18 : 12;
  let best: { c: number; r: number; w: number; h: number; fs: number; pad: number; area: number } | null = null;
  for (let c = 1; c <= Math.min(n, 16); c++) {
    const r = Math.ceil(n / c);
    let w = Math.min(MAX_W, (WALL.w - (c - 1) * gap) / c);
    let h = Math.min(MAX_H, (WALL.h - (r - 1) * gap) / r);
    if (w / h > MAX_ASPECT) w = h * MAX_ASPECT;
    if (w / h < MIN_ASPECT) h = w / MIN_ASPECT;
    const pad = Math.max(6, Math.min(w, h) * 0.085);
    // 한 줄에 한글 9~10자, 최소 3줄이 들어가는 가장 큰 글자
    const fs = Math.min((w - 2 * pad) / 9.5, (h - 2 * pad) / (3 * CARD_LH), MAX_FS);
    const area = w * h;
    if (!best || fs > best.fs + 0.01 || (Math.abs(fs - best.fs) <= 0.01 && area > best.area + 1)) best = { c, r, w, h, fs, pad, area };
  }
  const { c, r, w, h, pad } = best!;
  const fs = Math.floor(best!.fs * 10) / 10;
  const lines = Math.max(1, Math.floor((h - 2 * pad) / (fs * CARD_LH) + 0.03));
  const gridW = c * w + (c - 1) * gap;
  const gridH = r * h + (r - 1) * gap;
  const x0 = WALL.x + (WALL.w - gridW) / 2;
  const y0 = WALL.y + (WALL.h - gridH) / 2;
  const slots: Slot[] = ids.map((id, i) => {
    const row = Math.floor(i / c);
    const col = i % c;
    const inRow = row === r - 1 ? n - row * c : c; // 마지막 줄은 가운데 정렬
    const offset = ((c - inRow) * (w + gap)) / 2;
    const jitter = hash(id);
    return {
      cx: x0 + offset + col * (w + gap) + w / 2,
      cy: y0 + row * (h + gap) + h / 2,
      w,
      h,
      rot: (((jitter % 1000) / 1000) - 0.5) * (n > 36 ? 2.2 : 3),
    };
  });
  return {
    n,
    w,
    h,
    fs,
    pad,
    lines,
    radius: Math.max(5, Math.min(w, h) * 0.06),
    slots,
    key: `${n}:${c}x${r}`,
  };
}

// ───────────── 도착 카드(잠깐 크게 펼쳐지는 카드) ─────────────

export type HeroSize = 'calm' | 'medium' | 'busy';

export const HERO_SIZES: Record<HeroSize, { w: number; h: number; min: number; max: number }> = {
  calm: { w: 840, h: 512, min: 24, max: 68 },
  medium: { w: 640, h: 392, min: 20, max: 52 },
  busy: { w: 540, h: 330, min: 18, max: 44 },
};

/** 여러 장이 동시에 펼쳐질 때 겹치지 않게 돌아가며 쓰는 자리 */
const HERO_ZONES: [number, number][] = [
  [960, 650],
  [540, 500],
  [1380, 500],
  [580, 830],
  [1340, 830],
  [960, 470],
  [960, 860],
];

export function pickHeroZone(active: readonly { cx: number; cy: number }[], rand: () => number): [number, number] {
  if (active.length === 0) return HERO_ZONES[0];
  let best = HERO_ZONES[0];
  let bestScore = -Infinity;
  for (const z of HERO_ZONES) {
    let d = Infinity;
    for (const a of active) d = Math.min(d, Math.hypot(a.cx - z[0], (a.cy - z[1]) * 1.4));
    const score = d + rand() * 60;
    if (score > bestScore) {
      bestScore = score;
      best = z;
    }
  }
  return best;
}

// ───────────── 작은 도구 ─────────────

/** 문자열 → 32비트 정수(FNV-1a). 카드마다 같은 기울기를 주는 데 씀 */
export function hash(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** 시드가 같으면 같은 수열(mulberry32). 새로고침해도 추첨 연출이 똑같이 재생되게 */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
export const smoother = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
};
export const easeOut = (t: number, p = 3) => 1 - Math.pow(1 - clamp(t, 0, 1), p);
export const easeInOut = (t: number) => {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
