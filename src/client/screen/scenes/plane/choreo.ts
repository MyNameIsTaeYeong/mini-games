// 추첨 연출의 시간표. 모든 위치는 “추첨 시작(draw.at)부터 지난 시간 t(ms)”만으로 계산하는 순수 함수라
// 발표용 화면을 새로고침해도 같은 장면에서 이어집니다. 마지막에 남는 비행기는 연출일 뿐, 당첨 메시지와는 무관합니다.
import { PLANE } from '../../../../shared/timing.ts';
import { clamp, easeInOut, hash, lerp, REVEAL, seeded, smooth, smoother, type Slot } from './layout.ts';

/** 단계 경계(ms, draw.at 기준) */
export const T = {
  circle: PLANE.foldMs,
  leave: PLANE.foldMs + PLANE.circleMs,
  unfold: PLANE.foldMs + PLANE.circleMs + PLANE.leaveMs,
  reveal: PLANE.revealDelayMs,
};

const F = PLANE.foldMs;
const C = PLANE.circleMs;
const L = PLANE.leaveMs;
const U = PLANE.unfoldMs;

/** 접기: 벽 카드 글자가 흐려지는 시간 */
export const FOLD_TEXT_MS = Math.round(F * 0.14);
const FOLD_MORPH_MS = Math.round(F * 0.46); // 종이가 비행기로 접히는 시간
const BLEND_MS = C * 0.36; // 제자리 → 선회 궤도로 합류
const APPROACH_MS = U * 0.52; // 마지막 비행기가 앞으로 날아오는 시간
const EXIT_ACC = 2600; // 떠날 때 가속(px/s²)
const OX = 960;
const OY = 540;

export type CueKind = 'chime' | 'whoosh' | 'whoosh-soft' | 'sparkle';

export interface Track {
  slot: Slot;
  foldAt: number; // 벽 카드 글자가 흐려지기 시작
  morphAt: number; // 캔버스가 종이를 넘겨받아 접기 시작(이때 벽 카드는 숨김)
  morphEnd: number;
  liftAt: number;
  exitAt: number; // 마지막 비행기는 Infinity
  R: number;
  ell: number;
  H: number;
  w: number; // rad/s
  th0: number;
  bobA: number;
  bobF: number;
  bobP: number;
  heading0: number;
}

export interface DrawPlan {
  at: number;
  n: number;
  tracks: Track[];
  last: number;
  base: number; // 비행기 기본 크기 배율
  cardRadius: number;
  cues: { t: number; kind: CueKind }[];
}

export function makeDrawPlan(at: number, slots: readonly Slot[], cardRadius: number): DrawPlan {
  const n = slots.length;
  const rand = seeded(hash(`draw:${at}:${n}`));
  const base = clamp(1.12 - n * 0.0055, 0.64, 1.05);
  // 벽 가운데에서 바깥으로 물결처럼 접힘
  let maxD = 1;
  for (const s of slots) maxD = Math.max(maxD, Math.hypot(s.cx - OX, (s.cy - 650) * 1.6));
  const tracks: Track[] = slots.map((slot) => {
    const d = Math.hypot(slot.cx - OX, (slot.cy - 650) * 1.6) / maxD;
    const foldAt = F * (0.3 * d + 0.05 * rand());
    const morphAt = foldAt + FOLD_TEXT_MS;
    const R = clamp(Math.abs(slot.cx - OX) * 0.95 + 300 + (rand() - 0.5) * 220, 330, 900);
    const H = clamp((slot.cy - OY) * 0.45 + (rand() - 0.5) * 240, -230, 200);
    const ell = 0.27 + rand() * 0.07;
    const w = 0.95 + rand() * 0.45;
    const liftAt = T.circle + rand() * C * 0.12;
    // 떠오를 때 가장 가까운 궤도 지점으로 합류
    const thSlot = Math.atan2((slot.cy - OY - H) / (R * ell), (slot.cx - OX) / R);
    const th0 = thSlot - (w * (liftAt + BLEND_MS * 0.5 - T.circle)) / 1000;
    return { slot, foldAt, morphAt, morphEnd: morphAt + FOLD_MORPH_MS, liftAt, exitAt: Infinity, R, ell, H, w, th0, bobA: 8 + rand() * 16, bobF: 1.6 + rand() * 1.4, bobP: rand() * Math.PI * 2, heading0: 0 };
  });
  const last = n ? Math.floor(rand() * n) : -1;
  // 떠나는 순서(마지막 하나 빼고): 처음엔 우르르, 끝으로 갈수록 한 대씩 천천히
  const order = tracks.map((_, i) => i).filter((i) => i !== last);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const m = order.length;
  const weights = order.map((_, k) => 1 + 9 * Math.pow(m > 1 ? k / (m - 1) : 1, 3));
  const total = weights.reduce((a, b) => a + b, 0);
  let acc = 0;
  const cues: DrawPlan['cues'] = [
    { t: 0, kind: 'chime' },
    { t: F * 0.16, kind: 'whoosh' },
    { t: T.leave, kind: 'whoosh' },
    { t: T.unfold + APPROACH_MS * 0.85, kind: 'sparkle' },
  ];
  order.forEach((idx, k) => {
    const x = m === 1 ? 0.45 : acc / total;
    acc += weights[k];
    tracks[idx].exitAt = T.leave + L * (0.04 + 0.7 * x);
    if (m > 3 && k >= m - 3) cues.push({ t: tracks[idx].exitAt + 60, kind: 'whoosh-soft' });
  });
  const plan: DrawPlan = { at, n, tracks, last, base, cardRadius, cues };
  for (const tr of tracks) {
    const target = basePos(tr, tr.liftAt + BLEND_MS * 0.45, false);
    const dx = target.x - tr.slot.cx;
    const dy = target.y - tr.slot.cy;
    tr.heading0 = Math.hypot(dx, dy) > 4 ? Math.atan2(dy, dx) : Math.PI;
  }
  return plan;
}

interface Pos {
  x: number;
  y: number;
  depth: number; // -1(뒤) ~ 1(앞), 앞으로 날아오는 마지막 비행기는 2
}

function orbit(tr: Track, t: number, isLast: boolean): Pos {
  let R = tr.R;
  let H = tr.H;
  if (isLast && t > T.leave) {
    // 남은 하나는 조금씩 가운데로 모임
    const k = smooth((t - T.leave) / L);
    R = lerp(tr.R, 300, k);
    H = lerp(tr.H, -30, k);
  }
  const th = tr.th0 + (tr.w * (t - T.circle)) / 1000;
  const sin = Math.sin(th);
  return {
    x: OX + R * Math.cos(th),
    y: OY + H + R * tr.ell * sin + tr.bobA * Math.sin((t / 1000) * tr.bobF + tr.bobP),
    depth: sin,
  };
}

/** 떠나기 전까지의 위치: 제자리(접힘) → 궤도 합류 → 선회 */
function basePos(tr: Track, t: number, isLast: boolean): Pos {
  const hover = smooth((t - tr.morphEnd) / 380) * 10;
  const sx = tr.slot.cx;
  const sy = tr.slot.cy - hover;
  if (t <= tr.liftAt) return { x: sx, y: sy, depth: 0 };
  const s = smoother((t - tr.liftAt) / BLEND_MS);
  const o = orbit(tr, t, isLast);
  return { x: lerp(sx, o.x, s), y: lerp(sy, o.y, s), depth: o.depth * s };
}

function velocityAt(tr: Track, t: number, isLast: boolean): [number, number] {
  const a = basePos(tr, t, isLast);
  const b = basePos(tr, t - 30, isLast);
  return [(a.x - b.x) / 0.03, (a.y - b.y) / 0.03];
}

/** 위치만(방향은 차분으로 구함). 화면 밖이면 null */
export function planePos(plan: DrawPlan, i: number, t: number): { x: number; y: number } | null {
  return rawPos(plan, i, t);
}

function rawPos(plan: DrawPlan, i: number, t: number): Pos | null {
  const tr = plan.tracks[i];
  const isLast = i === plan.last;
  if (isLast && t >= T.unfold) {
    // 마지막 하나: 궤도 속도를 이어받아 화면 앞 가운데로
    const p0 = basePos(tr, T.unfold, true);
    const [vx, vy] = velocityAt(tr, T.unfold, true);
    const A = APPROACH_MS / 1000;
    const s = clamp((t - T.unfold) / APPROACH_MS, 0, 1);
    const u = 1 - (1 - s) * (1 - s); // 처음 속도 = 궤도 속도, 끝에서 멈춤
    const P1x = p0.x + (vx * A) / 6;
    const P1y = p0.y + (vy * A) / 6;
    return { x: bez(p0.x, P1x, REVEAL.cx - 440, REVEAL.cx, u), y: bez(p0.y, P1y, REVEAL.cy, REVEAL.cy, u), depth: 2 };
  }
  if (t >= tr.exitAt) {
    const p0 = basePos(tr, tr.exitAt, false);
    const [vx, vy] = velocityAt(tr, tr.exitAt, false);
    const sp = Math.hypot(vx, vy) || 1;
    const tau = (t - tr.exitAt) / 1000;
    const x = p0.x + vx * tau + 0.5 * (vx / sp) * EXIT_ACC * tau * tau;
    const y = p0.y + vy * tau + 0.5 * ((vy / sp) * EXIT_ACC - 420) * tau * tau;
    if (x < -280 || x > 2200 || y < -280 || y > 1360) return null;
    return { x, y, depth: clamp(p0.depth + tau * 1.8, -1, 1.7) };
  }
  return basePos(tr, t, isLast);
}

export interface PlaneFrame {
  x: number;
  y: number;
  heading: number; // rad
  bank: number; // -1 ~ 1, 기울어 도는 정도
  scale: number;
  depth: number;
  alpha: number;
  glow: number; // 0 ~ 1
  /** 종이 ↔ 비행기 변신 중이면 진행도(0 = 비행기, 1 = 종이)와 종이 자리 */
  morph: { k: number; card: Slot; radius: number } | null;
}

/** 비행기 i의 t 시점 모습. 그릴 게 없으면 null */
export function planeFrame(plan: DrawPlan, i: number, t: number): PlaneFrame | null {
  const tr = plan.tracks[i];
  const isLast = i === plan.last;
  const base = plan.base;
  if (t < tr.morphAt - 40) return null; // 아직 벽 카드(DOM)가 보이는 중
  // 1) 접기: 종이 → 비행기
  if (t < tr.morphEnd) {
    const k = 1 - easeInOut((t - tr.morphAt) / FOLD_MORPH_MS);
    return { x: tr.slot.cx, y: tr.slot.cy, heading: tr.heading0, bank: 0, scale: base, depth: 0, alpha: 1, glow: 1 - k, morph: { k, card: tr.slot, radius: plan.cardRadius } };
  }
  // 4) 마지막 하나가 펼쳐져 결과 카드가 됨(공개 직후 DOM 카드에 자리를 넘기고 사라짐)
  if (isLast && t >= T.unfold + APPROACH_MS) {
    if (t > T.reveal + 360) return null;
    const k = easeInOut((t - T.unfold - APPROACH_MS) / (U - APPROACH_MS));
    const card: Slot = { cx: REVEAL.cx, cy: REVEAL.cy, w: REVEAL.w, h: REVEAL.h, rot: 0 };
    const alpha = 1 - smooth((t - T.reveal - 140) / 220);
    return { x: REVEAL.cx, y: REVEAL.cy, heading: 0, bank: 0, scale: 2.7, depth: 2, alpha, glow: 1 - k, morph: { k, card, radius: 26 } };
  }
  const p = rawPos(plan, i, t);
  if (!p) return null;
  const orbitAlpha = (d: number) => 0.8 + 0.2 * ((clamp(d, -1, 1) + 1) / 2);
  if (t < tr.liftAt) return { x: p.x, y: p.y, heading: tr.heading0, bank: 0, scale: base, depth: 0, alpha: 1, glow: 0.45, morph: null };
  const a = rawPos(plan, i, t - 24) ?? p;
  const b = rawPos(plan, i, t - 72) ?? a;
  const speed = Math.hypot(p.x - a.x, p.y - a.y) / 0.024;
  const h1 = speed > 0.5 ? Math.atan2(p.y - a.y, p.x - a.x) : tr.heading0;
  const h0 = Math.hypot(a.x - b.x, a.y - b.y) > 0.05 ? Math.atan2(a.y - b.y, a.x - b.x) : h1;
  const heading = mixAngle(tr.heading0, h1, clamp(speed / 140, 0, 1));
  const bank = clamp((angleDiff(h1, h0) / 0.048) * 0.32, -1, 1) * clamp(speed / 200, 0, 1);
  if (isLast && t >= T.unfold) {
    const s = clamp((t - T.unfold) / APPROACH_MS, 0, 1);
    const s0 = base * depthScale(basePos(tr, T.unfold, true).depth);
    return { x: p.x, y: p.y, heading: speed > 2 ? h1 : 0, bank: bank * (1 - s), scale: lerp(s0, 2.7, smooth(s)), depth: 2, alpha: lerp(orbitAlpha(basePos(tr, T.unfold, true).depth), 1, smooth(s * 2.5)), glow: 1, morph: null };
  }
  if (t >= tr.exitAt) {
    const tau = (t - tr.exitAt) / 1000;
    return { x: p.x, y: p.y, heading, bank, scale: base * depthScale(p.depth) * (1 + tau * 0.9), depth: p.depth, alpha: orbitAlpha(p.depth), glow: 0.45 + 0.35 * smooth(tau / 0.3), morph: null };
  }
  const lastGlow = isLast ? smooth((t - T.leave - L * 0.55) / (L * 0.45)) : 0;
  return { x: p.x, y: p.y, heading, bank, scale: base * depthScale(p.depth), depth: p.depth, alpha: orbitAlpha(p.depth), glow: 0.45 + 0.55 * lastGlow, morph: null };
}

function depthScale(depth: number): number {
  return 0.8 + 0.36 * ((clamp(depth, -1, 1.7) + 1) / 2);
}

/** 이 시각 이후로 그릴 게 남았는지(캔버스 반복을 멈출지 정할 때) */
export function planActive(t: number): boolean {
  return t < T.reveal + 420;
}

export function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function mixAngle(a: number, b: number, k: number): number {
  return a + angleDiff(b, a) * k;
}

export function bez(a: number, b: number, c: number, d: number, u: number): number {
  const v = 1 - u;
  return v * v * v * a + 3 * v * v * u * b + 3 * v * u * u * c + u * u * u * d;
}

export function bezD(a: number, b: number, c: number, d: number, u: number): number {
  const v = 1 - u;
  return 3 * v * v * (b - a) + 6 * v * u * (c - b) + 3 * u * u * (d - c);
}
