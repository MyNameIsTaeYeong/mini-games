// 소수의 문 · 카드 뒤집기 연출 계산. 모든 연출은 서버 시각(…At)에서 계산하므로 새로고침해도 같은 지점부터 이어집니다.
import { useEffect, useState } from 'react';
import { serverNow } from '../../../lib/realtime.ts';
import { CARDS, DOOR } from '../../../../shared/timing.ts';

export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;
export const easeInCubic = (t: number): number => t * t * t;
export const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** 장면이 처음 그려진 서버 시각. 이보다 앞선 일은 “지난 일”이라 소리 · 튀는 연출 없이 결과만 보여 줍니다 */
export function useMountTime(): number {
  const [at] = useState(serverNow);
  return at;
}

/** 지난 일로 볼 여유(ms). 이 정도 늦게 그려진 건 방금 일어난 일로 칩니다 */
export const LIVE_SLACK = 300;

/** at(서버 시각)에 한 번 실행. 이미 지난 시각이면(새로고침 등) 실행하지 않습니다 */
export function useCue(at: number | null, fn: () => void, key: unknown = at): void {
  useEffect(() => {
    if (at === null) return;
    const delay = at - serverNow();
    if (delay < -LIVE_SLACK) return;
    const timer = setTimeout(fn, Math.max(0, delay));
    return () => clearTimeout(timer);
    // fn은 매번 새로 만들어지므로 시각과 key가 바뀔 때만 다시 겁니다.
  }, [at, key]);
}

// ───────────────────────────── 글자 크기 맞추기 ─────────────────────────────

/** 글자 폭 어림(한글 1, 공백 0.3, 영문 · 숫자 0.55~0.65) */
export function textUnits(s: string): number {
  let u = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0) ?? 0;
    if (ch === ' ') u += 0.3;
    else if ((c >= 0xac00 && c <= 0xd7a3) || (c >= 0x1100 && c <= 0x11ff) || (c >= 0x3130 && c <= 0x318f) || (c >= 0x3000 && c <= 0x9fff) || (c >= 0xff00 && c <= 0xffef)) u += 1;
    else if (c >= 0x2000) u += 1; // 이모지 · 기호
    else if (/[A-Z0-9]/.test(ch)) u += 0.64;
    else if (/[a-z]/.test(ch)) u += 0.54;
    else u += 0.36;
  }
  return Math.max(1, u);
}

/** 너비 width 안에 lines줄 이내로 들어가는 가장 큰 글자 크기(px) */
export function fitFont(text: string, width: number, lines: number, max: number, min: number): number {
  const units = textUnits(text);
  // 여러 줄이면 단어 단위 줄바꿈 손실을 감안해 조금 덜 채운다고 봅니다.
  const fs = lines <= 1 ? (width * 0.96) / units : (width * lines * 0.84) / units;
  return Math.round(Math.max(min, Math.min(max, fs)));
}

// ───────────────────────────── 집계 막대 ─────────────────────────────

export const COUNTS_LEAD = 260; // 막대가 움직이기 전 뜸
export const COUNTS_STOP = DOOR.countsMs - 480; // 막대가 모두 멈추는 시각(단계 시작 기준). 남은 시간에 생존 · 탈락 표시

/** A · B가 같은 속도로 함께 차오르다 각자 인원에서 멈춥니다. 적은 쪽이 먼저 멈춰요 */
export function countsAt(elapsed: number, a: number, b: number): { a: number; b: number; p: number; done: boolean } {
  const max = Math.max(a, b);
  const p = clamp01((elapsed - COUNTS_LEAD) / (COUNTS_STOP - COUNTS_LEAD));
  const v = max * easeOutCubic(p);
  return { a: Math.min(a, v), b: Math.min(b, v), p, done: p >= 1 };
}

// ───────────────────────────── 생존자 공개 ─────────────────────────────

export const SURV_FIRST = 350; // 한 명씩: 첫 이름까지 뜸
export const SURV_LIST_SPREAD = 900; // 여러 열: 이름이 물결처럼 깔리는 시간

export function survivorAppear(i: number, n: number, oneByOne: boolean): number {
  return oneByOne ? SURV_FIRST + i * DOOR.oneByOneMs : 150 + (n > 1 ? (i / (n - 1)) * SURV_LIST_SPREAD : 0);
}

/** 이름 n개를 W×H 안에 여러 열로 놓을 때 가장 큰 글자 크기와 열 수 */
export function fitNames(n: number, maxUnits: number, badge: boolean, W: number, H: number, maxFont: number): { cols: number; rows: number; font: number; cellW: number; cellH: number } {
  let best = { cols: 1, rows: Math.max(1, n), font: 0, cellW: W, cellH: H };
  for (let cols = 1; cols <= Math.max(1, Math.min(n, 14)); cols++) {
    const rows = Math.ceil(n / cols);
    const cellW = W / cols;
    const cellH = H / rows;
    const font = Math.min(cellH * 0.56, (cellW - 28) / (maxUnits + (badge ? 0.9 : 0)), maxFont);
    if (font > best.font + 0.5) best = { cols, rows, font, cellW, cellH };
  }
  return { ...best, font: Math.floor(best.font) };
}

// ───────────────────────────── 카드 섞기 ─────────────────────────────

export const SHUFFLE = {
  gatherEnd: 700, // 가운데로 모으기
  riffleMs: 675, // 두 번 나눴다 합치기
  get dealStart() {
    return this.gatherEnd + this.riffleMs * 2; // 2050
  },
  dealSpread: 520,
  dealFlight: 430,
};

/** 처음 섞을 때 앞면(이름)이던 카드를 한 장씩 뒤집는 진행(0 → 1). 0.5에서 앞면이 뒷면으로 바뀝니다 */
export const FLIP_ONE_MS = 420;
export function flipAt(elapsed: number, pos: number, n: number): number {
  const stagger = n > 1 ? Math.max(0, Math.min(110, (CARDS.flipMs - FLIP_ONE_MS - 220) / (n - 1))) : 0;
  return clamp01((elapsed - pos * stagger) / FLIP_ONE_MS);
}

export interface CardPose {
  x: number; // 자리에서 벗어난 거리(px)
  y: number;
  rot: number;
  numAlpha: number; // 번호 보이기(0~1)
  lifted: boolean; // 더미에 들어가 있음(겹침 순서 올림)
}

/**
 * 섞기 연출에서 i번째(움직이는 카드 중 순서) 카드의 위치.
 * (sx, sy) = 자리 → 더미 가운데로 가는 거리, half = 나눌 때 왼쪽(−1) · 오른쪽(+1)
 */
export function shufflePose(elapsed: number, i: number, n: number, sx: number, sy: number, spreadX: number, jitter: number): CardPose {
  const stackY = sy - Math.min(i, 40) * 0.6; // 더미 두께
  const stackX = sx;
  const half = i % 2 === 0 ? -1 : 1;
  const frac = n > 1 ? i / (n - 1) : 0;
  // 모으기
  const g0 = frac * 250;
  const g = easeInOutCubic(clamp01((elapsed - g0) / 450));
  if (elapsed < SHUFFLE.gatherEnd) {
    return { x: lerp(0, stackX, g), y: lerp(0, stackY, g) - Math.sin(Math.PI * g) * 40, rot: jitter * g, numAlpha: 1 - clamp01(elapsed / 160), lifted: g > 0.02 };
  }
  // 나눴다 합치기(두 번)
  if (elapsed < SHUFFLE.dealStart) {
    const k = Math.floor((elapsed - SHUFFLE.gatherEnd) / SHUFFLE.riffleMs);
    const t = elapsed - SHUFFLE.gatherEnd - k * SHUFFLE.riffleMs;
    const split = easeOutCubic(clamp01(t / 240));
    const m0 = 250 + frac * 300;
    const merge = easeInOutCubic(clamp01((t - m0) / 120));
    const off = half * spreadX * split * (1 - merge);
    const lift = Math.sin(Math.PI * merge) * -10;
    return { x: stackX + off, y: stackY + lift, rot: (half * 7 * split * (1 - merge)) + jitter * (1 - split) * 0.5, numAlpha: 0, lifted: true };
  }
  // 다시 나눠 놓기(위에 있는 카드부터)
  const order = n > 1 ? (n - 1 - i) / (n - 1) : 0;
  const d0 = SHUFFLE.dealStart + order * SHUFFLE.dealSpread;
  const d = easeOutCubic(clamp01((elapsed - d0) / SHUFFLE.dealFlight));
  return {
    x: lerp(stackX, 0, d),
    y: lerp(stackY, 0, d) - Math.sin(Math.PI * d) * 30,
    rot: lerp(jitter * 0.5, 0, d),
    numAlpha: clamp01((elapsed - d0 - SHUFFLE.dealFlight + 120) / 200),
    lifted: d < 1,
  };
}

// ───────────────────────────── 카드 까보기 ─────────────────────────────

export const HOLD_MS = 650; // 이름 공개 후 가운데 머무는 시간
export const SETTLE_MS = CARDS.afterMs - HOLD_MS; // 당첨자 칸으로 들어가는 시간

export interface PeelState {
  forward: number; // 0~1 앞으로 나오기
  peel: number; // 0~1 위에서부터 벗겨진 비율
  step: number; // 지금(또는 마지막으로) 벗긴 단계(0부터, 아직이면 −1)
  moving: boolean; // 벗겨지는 중
  pausing: boolean; // 벗긴 뒤 멈춘 중
  reveal: boolean; // 이름 공개 시각이 지남
  settle: number; // 0~1 당첨자 칸으로 들어가기
  done: boolean;
}

/** 카드를 고른 시각(at)부터 경과한 시간 → 연출 상태. 이름이 나오는 시각은 서버의 revealAt과 같습니다 */
export function peelAt(elapsed: number): PeelState {
  const forward = easeInOutCubic(clamp01(elapsed / CARDS.forwardMs));
  const steps = CARDS.peelSteps;
  const t = elapsed - CARDS.forwardMs;
  let peel = 0;
  let step = -1;
  let moving = false;
  let pausing = false;
  for (let k = 0; k < steps.length; k++) {
    const start = k * (CARDS.peelMs + CARDS.pauseMs);
    if (t < start) break;
    step = k;
    const from = k ? steps[k - 1] : 0;
    const q = clamp01((t - start) / CARDS.peelMs);
    // 마지막 한 번은 끝으로 갈수록 빨라지며 이름 칸을 단숨에 엽니다.
    const e = k === steps.length - 1 ? easeInCubic(q) : easeInOutCubic(q);
    peel = lerp(from, steps[k], e);
    moving = q < 1;
    pausing = q >= 1 && k < steps.length - 1;
  }
  const reveal = elapsed >= CARDS.revealMs;
  if (reveal) peel = 1;
  const settle = easeInOutCubic(clamp01((elapsed - CARDS.revealMs - HOLD_MS) / SETTLE_MS));
  return { forward, peel, step, moving, pausing, reveal, settle, done: elapsed >= CARDS.revealMs + CARDS.afterMs };
}

/** k번째 벗기기가 시작되는 시각(고른 시각 기준) */
export function peelStart(k: number): number {
  return CARDS.forwardMs + k * (CARDS.peelMs + CARDS.pauseMs);
}

// ───────────────────────────── 카드 배치 ─────────────────────────────

export interface GridFit {
  cols: number;
  rows: number;
  w: number;
  h: number;
  gap: number;
}

/** 카드 n장을 W×H 안에 가장 크게 놓는 열 수(카드 비율 w:h = aspect) */
export function fitCards(n: number, W: number, H: number, aspect: number, maxW: number): GridFit {
  let best: GridFit = { cols: 1, rows: 1, w: 0, h: 0, gap: 0 };
  const g = 0.16; // 간격 = 카드 폭의 16%
  for (let cols = 1; cols <= Math.max(1, n); cols++) {
    const rows = Math.ceil(n / cols);
    const w = Math.min(W / (cols + g * (cols - 1)), H / (rows / aspect + g * (rows - 1)), maxW);
    if (w > best.w + 0.01) best = { cols, rows, w, h: w / aspect, gap: w * g };
  }
  return best;
}

/** 격자 안 i번째 카드의 왼쪽 위 좌표(마지막 줄은 가운데 정렬) */
export function cardSlot(i: number, n: number, fit: GridFit, W: number, H: number): { x: number; y: number } {
  const row = Math.floor(i / fit.cols);
  const col = i % fit.cols;
  const inRow = row === fit.rows - 1 ? n - row * fit.cols : fit.cols;
  const rowW = inRow * fit.w + (inRow - 1) * fit.gap;
  const totalH = fit.rows * fit.h + (fit.rows - 1) * fit.gap;
  return { x: (W - rowW) / 2 + col * (fit.w + fit.gap), y: (H - totalH) / 2 + row * (fit.h + fit.gap) };
}

/** 카드마다 고정된 작은 기울기(위치 번호로 정해서 다시 그려도 같음) */
export function jitterOf(i: number): number {
  const s = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
  return ((s - Math.floor(s)) * 2 - 1) * 6;
}
