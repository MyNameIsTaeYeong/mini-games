// 마라톤 캔버스 그리기 도구: 코스 바닥, 선수 캐릭터, 이벤트 효과(먼지구름 · 속도선 · 땀방울 · 별), 이름표.
// 매 프레임 90명을 그리므로 새 객체 · 문자열을 만들지 않고, 색은 미리 만든 문자열과 globalAlpha로 바꿉니다.
import { tc, tcA } from '../../../lib/theme.ts';
import { HIGHLIGHT_COLORS } from '../../../../shared/timing.ts';
import { TRACK } from '../../../../shared/marathon.ts';
import { COURSE, FIELD_X1, START_X, finishScreenX, screenX, type LaneMetrics } from './geometry.ts';
import { font } from './fonts.ts';

export const JERSEYS = ['#e8c66f', '#5aa9ff', '#2fd39a', '#ff8a7a', '#c3a6ff', '#ffb057', '#5fd3e6', '#f48fb1', '#a5d86a', '#ece6d8'];
const JERSEY_DARK = JERSEYS.map((c) => shade(c, -0.28));
const SKIN = '#f3d1b0';
const HAIR = '#2b2233';
const SHADOW = 'rgba(0, 0, 0, 0.38)';
const INK = '#0b0f1a';
const GOLD = '#e8c66f';
const STAR = '#ffe38a';
const SWEAT = '#8fd3ff';

export const POSE_RUN = 0;
export const POSE_STAND = 1;
export const POSE_FALL = 2;
export const POSE_DAZED = 3;
export const POSE_SCUFFLE = 4;
export const POSE_CHEER = 5;

const ARMS_SWING = 0;
const ARMS_UP = 1;
const ARMS_OUT = 2;
const ARMS_FLAIL = 3;
const ARMS_REACH = 4;

/** 선수 한 명을 그릴 때 넘기는 값(매 프레임 같은 객체를 다시 씁니다) */
export interface RunnerPose {
  x: number;
  y: number;
  s: number;
  phase: number;
  amp: number;
  pose: number;
  u: number;
  dur: number;
  jersey: number;
  lean: number;
  seed: number;
}

export function newPose(): RunnerPose {
  return { x: 0, y: 0, s: 20, phase: 0, amp: 1, pose: POSE_RUN, u: 0, dur: 0, jersey: 0, lean: 0, seed: 0 };
}

function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.round(amt < 0 ? c * (1 + amt) : c + (255 - c) * amt);
  return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}

const easeOut = (p: number) => 1 - (1 - p) * (1 - p);
const easeIn = (p: number) => p * p;

/** 0~1 사이 결정적 난수(같은 입력 = 같은 값). 새로고침해도 같은 모양이 나오게 합니다 */
export function hash01(a: number, b: number): number {
  let h = (a * 374761393 + b * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// ───────────────────────────── 코스 ─────────────────────────────

const KM_MARKS: [number, string][] = [
  [10, '10K'],
  [21.0975, '하프'],
  [30, '30K'],
  [40, '40K'],
];

/** 움직이지 않는 코스 바닥(배경 캔버스에 한 번만) */
export function paintCourse(ctx: CanvasRenderingContext2D, k: number): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(k, 0, 0, k, 0, 0);
  const { x0, y0, x1, y1 } = COURSE;
  const w = x1 - x0;
  const h = y1 - y0;

  // 바닥
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, tc('#1a2443'));
  g.addColorStop(0.5, tc('#161f3a'));
  g.addColorStop(1, tc('#121a31'));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(x0, y0, w, h, 20);
  ctx.fill();

  // 위쪽 은은한 조명
  const light = ctx.createRadialGradient(x0 + w * 0.55, y0 - 80, 40, x0 + w * 0.55, y0 - 80, w * 0.75);
  light.addColorStop(0, tcA(232, 198, 111, 0.10));
  light.addColorStop(1, tcA(232, 198, 111, 0));
  ctx.fillStyle = light;
  ctx.beginPath();
  ctx.roundRect(x0, y0, w, h, 20);
  ctx.fill();

  // 테두리
  ctx.strokeStyle = tcA(232, 198, 111, 0.28);
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x0 + 0.75, y0 + 0.75, w - 1.5, h - 1.5, 20);
  ctx.stroke();
}

const TICK_GAP = 48; // 코스 가장자리 눈금 간격(무대 px). 카메라가 움직이면 빠르게 흘러가 속도감을 줍니다
const BAND_GAP = 360; // 바닥의 옅은 띠 간격

/** 카메라를 따라 움직이는 코스 표시: 출발 · 결승선, 거리 표시, 가장자리 눈금, 바닥 띠, 코스 아래 글자 */
export function paintCourseMarks(ctx: CanvasRenderingContext2D, cam: number): void {
  const { x0, y0, x1, y1 } = COURSE;
  const h = y1 - y0;
  const startX = screenX(0, cam);
  const finishX = finishScreenX(cam);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x0, y0, x1 - x0, h, 20);
  ctx.clip();

  // 바닥의 옅은 띠(번갈아 밝게)
  ctx.fillStyle = 'rgba(255, 255, 255, 0.018)';
  const firstBand = Math.floor((cam - START_X + x0) / BAND_GAP);
  for (let b = firstBand; ; b++) {
    const bx = START_X + b * BAND_GAP - cam;
    if (bx > x1) break;
    if (b % 2 === 0) ctx.fillRect(bx, y0, BAND_GAP, h);
  }

  // 출발 대기 구역 · 결승 뒤 구역
  if (startX > x0) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
    ctx.fillRect(x0, y0, startX - x0, h);
  }
  if (finishX < x1) {
    const fin = ctx.createLinearGradient(finishX, 0, x1, 0);
    fin.addColorStop(0, tcA(232, 198, 111, 0.16));
    fin.addColorStop(1, tcA(232, 198, 111, 0.03));
    ctx.fillStyle = fin;
    ctx.fillRect(finishX, y0, x1 - finishX, h);
  }

  // 가장자리 눈금(위 · 아래)
  ctx.fillStyle = tcA(246, 241, 230, 0.16);
  const firstTick = Math.ceil((cam - START_X + x0) / TICK_GAP);
  for (let k = firstTick; ; k++) {
    const tx = START_X + k * TICK_GAP - cam;
    if (tx > x1) break;
    if (tx < startX || tx > finishX) continue;
    const big = k % 5 === 0;
    ctx.fillRect(tx, y0 + 2, 2, big ? 14 : 7);
    ctx.fillRect(tx, y1 - (big ? 16 : 9), 2, big ? 14 : 7);
  }

  // 거리 표시
  ctx.setLineDash([5, 9]);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
  ctx.beginPath();
  for (const [km] of KM_MARKS) {
    const x = Math.round(screenX((km / 42.195) * TRACK, cam)) + 0.5;
    if (x < x0 || x > x1) continue;
    ctx.moveTo(x, y0 + 6);
    ctx.lineTo(x, y1 - 6);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // 출발선
  if (startX > x0 - 4 && startX < x1) {
    ctx.fillStyle = tcA(246, 241, 230, 0.85);
    ctx.fillRect(startX - 2, y0 + 4, 4, h - 8);
  }

  // 결승선(체크무늬)
  if (finishX > x0 && finishX < x1 + 8) {
    const q = 7;
    for (let row = 0, y = y0 + 4; y < y1 - 4; row++, y += q) {
      const hh = Math.min(q, y1 - 4 - y);
      ctx.fillStyle = row % 2 ? tc('#0b0f1a') : tcA(246, 241, 230, 0.92);
      ctx.fillRect(finishX - q, y, q, hh);
      ctx.fillStyle = row % 2 ? tcA(246, 241, 230, 0.92) : tc('#0b0f1a');
      ctx.fillRect(finishX, y, q, hh);
    }
    ctx.fillStyle = tcA(232, 198, 111, 0.55);
    ctx.fillRect(finishX + q, y0 + 4, 2, h - 8);
  }
  ctx.restore();

  // 코스 아래 글자: 출발 · 거리 · 결승(오른쪽 리더보드 · 자막 자리는 피함)
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = font(600, 15);
  ctx.fillStyle = 'rgba(201, 194, 179, 0.55)';
  for (const [km, label] of KM_MARKS) {
    const x = screenX((km / 42.195) * TRACK, cam);
    if (x > x0 + 20 && x < FIELD_X1 + 20) ctx.fillText(label, x, y1 + 22);
  }
  ctx.font = font(800, 18);
  if (startX > x0 + 20 && startX < FIELD_X1 + 20) {
    ctx.fillStyle = tcA(246, 241, 230, 0.8);
    ctx.fillText('출발', startX, y1 + 24);
  }
  if (finishX > x0 + 20 && finishX < FIELD_X1 + 20) {
    ctx.fillStyle = tc(GOLD);
    ctx.fillText('결승', finishX, y1 + 24);
  }
}

/** 줄 구분선(참가 인원에 따라 간격이 바뀌므로 매 프레임) */
export function paintLanes(ctx: CanvasRenderingContext2D, m: LaneMetrics, count: number, cam = 0): void {
  if (count <= 0) return;
  const from = Math.max(COURSE.x0 + 8, screenX(0, cam) + 4);
  const alpha = Math.min(0.09, 0.035 + m.gap * 0.0012);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1;
  ctx.beginPath();
  const off = m.gap * 0.42;
  for (let i = -1; i < count; i++) {
    const y = m.first + i * m.gap + off;
    if (y < COURSE.y0 + 6 || y > COURSE.y1 - 4) continue;
    ctx.moveTo(from, y);
    ctx.lineTo(COURSE.x1 - 8, y);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}

// ───────────────────────────── 선수 ─────────────────────────────

function leg(ctx: CanvasRenderingContext2D, s: number, hipY: number, ph: number, amp: number, stance: number): void {
  const sw = Math.sin(ph) * amp;
  const lift = Math.max(0, Math.cos(ph)) * amp;
  const fx = sw * 0.2 * s + stance * s;
  const fy = -lift * 0.1 * s;
  const kx = fx * 0.5 + (0.03 + 0.08 * lift) * s;
  const ky = (hipY + fy) * 0.5;
  ctx.moveTo(0, hipY);
  ctx.lineTo(kx, ky);
  ctx.lineTo(fx, fy);
}

function arm(ctx: CanvasRenderingContext2D, s: number, shY: number, ph: number, amp: number, mode: number, side: number): void {
  const sx = 0.03 * s;
  ctx.moveTo(sx, shY);
  switch (mode) {
    case ARMS_UP:
      ctx.lineTo(sx + side * 0.1 * s, shY - 0.14 * s);
      ctx.lineTo(sx + side * 0.13 * s, shY - 0.3 * s);
      return;
    case ARMS_OUT:
      ctx.lineTo(sx + side * 0.15 * s, shY - 0.02 * s);
      ctx.lineTo(sx + side * 0.24 * s, shY - 0.13 * s);
      return;
    case ARMS_FLAIL: {
      const a = ph + (side > 0 ? 0 : Math.PI);
      ctx.lineTo(sx + Math.cos(a) * 0.13 * s, shY + Math.sin(a) * 0.13 * s);
      ctx.lineTo(sx + Math.cos(a * 1.3) * 0.24 * s, shY + Math.sin(a * 1.3) * 0.22 * s);
      return;
    }
    case ARMS_REACH:
      ctx.lineTo(sx + 0.14 * s, shY + 0.04 * s);
      ctx.lineTo(sx + 0.26 * s, shY + 0.02 * s);
      return;
    default: {
      const sw = -Math.sin(ph) * amp;
      const ex = sx + sw * 0.11 * s;
      const ey = shY + 0.11 * s;
      const fwd = Math.max(0, sw);
      ctx.lineTo(ex, ey);
      if (amp < 0.2) ctx.lineTo(ex + 0.01 * s, ey + 0.1 * s);
      else ctx.lineTo(ex + (0.07 + 0.05 * fwd) * s, ey - (0.01 + 0.06 * fwd) * s);
    }
  }
}

/** 서 있는 몸(발끝이 원점, 위가 −y, 오른쪽을 보고 달림). 작게 그려도 알아보게 머리가 큰 2등신 */
function figure(ctx: CanvasRenderingContext2D, s: number, ph: number, amp: number, arms: number, jersey: number, armPh: number): void {
  const hipY = -0.29 * s;
  const shY = -0.5 * s;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // 다리
  ctx.strokeStyle = SKIN;
  ctx.lineWidth = Math.max(1.9, 0.13 * s);
  ctx.beginPath();
  leg(ctx, s, hipY, ph, amp, -0.05 * (1 - amp));
  leg(ctx, s, hipY, ph + Math.PI, amp, 0.05 * (1 - amp));
  ctx.stroke();
  // 뒤쪽 팔
  ctx.lineWidth = Math.max(1.6, 0.1 * s);
  ctx.beginPath();
  arm(ctx, s, shY, arms === ARMS_FLAIL ? armPh : ph + Math.PI, amp, arms, -1);
  ctx.stroke();
  // 몸통(셔츠)
  ctx.strokeStyle = JERSEYS[jersey];
  ctx.lineWidth = 0.38 * s;
  ctx.beginPath();
  ctx.moveTo(0, hipY + 0.02 * s);
  ctx.lineTo(0.03 * s, shY);
  ctx.stroke();
  // 반바지
  ctx.strokeStyle = JERSEY_DARK[jersey];
  ctx.lineWidth = Math.max(1.4, 0.09 * s);
  ctx.beginPath();
  ctx.moveTo(-0.15 * s, hipY + 0.05 * s);
  ctx.lineTo(0.15 * s, hipY + 0.03 * s);
  ctx.stroke();
  // 앞쪽 팔
  ctx.strokeStyle = SKIN;
  ctx.lineWidth = Math.max(1.6, 0.1 * s);
  ctx.beginPath();
  arm(ctx, s, shY, arms === ARMS_FLAIL ? armPh + 1.7 : ph, amp, arms, 1);
  ctx.stroke();
  // 머리
  const hx = 0.06 * s;
  const hy = -0.76 * s;
  const r = 0.215 * s;
  ctx.fillStyle = SKIN;
  ctx.beginPath();
  ctx.arc(hx, hy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = HAIR;
  ctx.beginPath();
  ctx.arc(hx - 0.03 * s, hy - 0.03 * s, r * 0.98, Math.PI * 0.78, Math.PI * 1.92);
  ctx.closePath();
  ctx.fill();
  // 머리띠
  ctx.strokeStyle = JERSEYS[jersey];
  ctx.lineWidth = Math.max(1.3, 0.07 * s);
  ctx.beginPath();
  ctx.moveTo(hx - r * 0.98, hy - r * 0.05);
  ctx.lineTo(hx + r * 0.8, hy - r * 0.5);
  ctx.stroke();
  // 눈
  if (s >= 24) {
    ctx.fillStyle = tc(INK);
    ctx.beginPath();
    ctx.arc(hx + r * 0.52, hy + r * 0.12, Math.max(1, 0.03 * s), 0, Math.PI * 2);
    ctx.fill();
  }
}

/** 선수 한 명. 자세(달리기 · 넘어짐 · 부딪힘 · 몸싸움 · 만세)에 맞춰 그립니다 */
export function paintRunner(ctx: CanvasRenderingContext2D, p: RunnerPose): void {
  const { x, y, s } = p;
  // 그림자
  ctx.fillStyle = SHADOW;
  ctx.beginPath();
  ctx.ellipse(x + (p.pose === POSE_FALL ? 0.4 * s : 0), y, p.pose === POSE_FALL ? 0.55 * s : 0.3 * s, 0.075 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  switch (p.pose) {
    case POSE_FALL: {
      // 앞으로 고꾸라졌다가 마지막에 일어납니다.
      const up = 320;
      const tip = p.u < 220 ? easeIn(p.u / 220) : p.u > p.dur - up ? 1 - easeOut(Math.min(1, (p.u - (p.dur - up)) / up)) : 1;
      ctx.translate(x, y - tip * 0.2 * s);
      ctx.rotate(tip * Math.PI * 0.5);
      figure(ctx, s, p.phase, 0, ARMS_REACH, p.jersey, 0);
      break;
    }
    case POSE_DAZED: {
      const hit = p.u < 140 ? easeOut(p.u / 140) : 1;
      const back = p.u > p.dur - 220 ? Math.max(0, (p.dur - p.u) / 220) : 1;
      ctx.translate(x - hit * back * 0.06 * s, y);
      ctx.rotate(-0.4 * hit * back);
      if (p.u < 120) ctx.scale(1.08, 0.9);
      figure(ctx, s, p.phase, 0.15, ARMS_OUT, p.jersey, 0);
      break;
    }
    case POSE_SCUFFLE: {
      const jx = Math.sin(p.u * 0.075 + p.seed) * 0.07 * s;
      const jy = -Math.abs(Math.sin(p.u * 0.05 + p.seed * 2)) * 0.06 * s;
      ctx.translate(x + jx, y + jy);
      ctx.rotate(Math.sin(p.u * 0.04 + p.seed) * 0.12);
      figure(ctx, s, p.phase, 0.5, ARMS_FLAIL, p.jersey, p.u * 0.03 + p.seed);
      break;
    }
    case POSE_CHEER: {
      const hop = p.u > 0 ? Math.abs(Math.sin(p.u * 0.0055 + p.seed)) * 0.08 * s : 0;
      ctx.translate(x, y - hop);
      figure(ctx, s, p.phase, 0, ARMS_UP, p.jersey, 0);
      break;
    }
    default: {
      const bob = p.amp > 0 ? -Math.abs(Math.sin(p.phase)) * 0.06 * s * p.amp : 0;
      ctx.translate(x, y + bob);
      if (p.lean) ctx.rotate(p.lean);
      figure(ctx, s, p.phase, p.amp, ARMS_SWING, p.jersey, 0);
    }
  }
  ctx.restore();
}

// ───────────────────────────── 효과 ─────────────────────────────

let puffSprite: HTMLCanvasElement | null = null;
const glowSprites: HTMLCanvasElement[] = [];

function makePuff(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(28, 26, 2, 32, 32, 32);
  grad.addColorStop(0, tcA(244, 233, 210, 0.95));
  grad.addColorStop(0.45, tcA(222, 205, 172, 0.7));
  grad.addColorStop(1, tcA(200, 182, 150, 0));
  g.fillStyle = grad;
  g.beginPath();
  g.arc(32, 32, 32, 0, Math.PI * 2);
  g.fill();
  return c;
}

function glowSprite(color: number): HTMLCanvasElement {
  if (!glowSprites[color]) {
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const g = c.getContext('2d')!;
    const hex = HIGHLIGHT_COLORS[color % HIGHLIGHT_COLORS.length];
    const grad = g.createRadialGradient(48, 48, 0, 48, 48, 48);
    grad.addColorStop(0, hex + 'cc');
    grad.addColorStop(0.4, hex + '66');
    grad.addColorStop(1, hex + '00');
    g.fillStyle = grad;
    g.fillRect(0, 0, 96, 96);
    glowSprites[color] = c;
  }
  return glowSprites[color];
}

/** 넘어짐 · 충돌 · 몸싸움 자리에 피어오르는 먼지구름(u = 사건 시작 뒤 지난 시간) */
export function paintDust(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, u: number, dur: number, seed: number, scale: number): void {
  puffSprite ??= makePuff();
  const size = s * scale;
  const lastBorn = Math.min(u, dur - 150);
  for (let k = 0; k < 40; k++) {
    const burst = k < 6;
    const born = burst ? k * 25 : 150 + (k - 6) * 140;
    if (born > lastBorn) break;
    const life = burst ? 760 : 980;
    const age = u - born;
    if (age >= life || age < 0) continue;
    const p = age / life;
    const h1 = hash01(seed, k);
    const h2 = hash01(seed + 991, k);
    const spread = burst ? 1.5 : 1.1;
    const ox = (h1 - 0.5) * spread * size * (0.45 + p);
    const oy = -(0.08 + h2 * 0.3) * size - p * 0.4 * size;
    const r = size * (0.2 + 0.45 * easeOut(p)) * (burst ? 1.15 : 0.9);
    ctx.globalAlpha = 0.62 * (1 - p) * (1 - p);
    ctx.drawImage(puffSprite, cx + ox - r, cy + oy - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
}

/** 가속: 몸 뒤로 짧은 속도선 */
export function paintSpeedLines(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, u: number, color: string): void {
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.5, 0.065 * s);
  for (let j = 0; j < 3; j++) {
    const f = (u / 240 + j * 0.37) % 1;
    const len = s * (0.7 + 0.7 * f);
    const yy = y - s * (0.28 + j * 0.22);
    const x1 = x - s * (0.32 + (j % 2) * 0.12);
    ctx.globalAlpha = (0.9 - j * 0.15) * (1 - f * 0.5);
    ctx.strokeStyle = j === 1 ? '#ffffff' : color;
    ctx.beginPath();
    ctx.moveTo(x1 - len, yy);
    ctx.lineTo(x1, yy);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** 감속: 머리 뒤로 튀는 땀방울 */
/** 달리는 선수 뒤로 흐르는 옅은 바람 줄. 카메라가 선두를 따라가면 선수가 화면에서 거의 제자리라 속도감을 더합니다. k = 빠르기(0~1) */
export function paintTrail(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, k: number): void {
  ctx.strokeStyle = tcA(246, 241, 230, (0.08 + 0.16 * k).toFixed(3));
  ctx.lineWidth = Math.max(1, s * 0.05);
  ctx.lineCap = 'round';
  ctx.beginPath();
  const len = s * (0.45 + 1.15 * k);
  const back = x - s * 0.4;
  ctx.moveTo(back, y - s * 0.62);
  ctx.lineTo(back - len * 0.7, y - s * 0.62);
  ctx.moveTo(back - s * 0.08, y - s * 0.38);
  ctx.lineTo(back - s * 0.08 - len, y - s * 0.38);
  ctx.moveTo(back, y - s * 0.14);
  ctx.lineTo(back - len * 0.55, y - s * 0.14);
  ctx.stroke();
}

export function paintSweat(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, u: number): void {
  ctx.fillStyle = SWEAT;
  const r = Math.max(1.6, 0.07 * s);
  for (let j = 0; j < 3; j++) {
    const p = ((u + j * 300) % 900) / 900;
    const hx = x - 0.02 * s - p * 0.42 * s;
    const hy = y - 1.04 * s - 0.12 * s * Math.sin(p * Math.PI) + p * p * 0.45 * s;
    ctx.globalAlpha = 1 - p;
    ctx.beginPath();
    ctx.moveTo(hx, hy - r * 1.9);
    ctx.quadraticCurveTo(hx + r * 1.05, hy - r * 0.2, hx, hy + r);
    ctx.quadraticCurveTo(hx - r * 1.05, hy - r * 0.2, hx, hy - r * 1.9);
    ctx.fill();
  }
  // 지친 표시(머리 위 물결)
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = SWEAT;
  ctx.lineWidth = Math.max(1.2, 0.045 * s);
  ctx.beginPath();
  const wy = y - 1.2 * s;
  const wx = x + 0.1 * s;
  const ww = 0.12 * s;
  const shift = Math.sin(u * 0.01) * 0.02 * s;
  for (let j = -1; j <= 1; j++) {
    const bx = wx + j * ww * 1.1;
    ctx.moveTo(bx - ww * 0.4, wy + shift);
    ctx.quadraticCurveTo(bx, wy - ww * 0.5 + shift, bx + ww * 0.4, wy + shift);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function star4(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y);
  ctx.quadraticCurveTo(x, y, x, y - r);
}

/** 어질어질 별 */
export function paintDizzy(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number, u: number): void {
  ctx.fillStyle = STAR;
  ctx.beginPath();
  const r = Math.max(2.6, 0.1 * s);
  for (let j = 0; j < 3; j++) {
    const a = u * 0.0065 + (j * Math.PI * 2) / 3;
    star4(ctx, cx + Math.cos(a) * 0.32 * s, cy + Math.sin(a) * 0.11 * s, r);
  }
  ctx.fill();
}

/** 충돌 순간 번쩍 */
export function paintImpact(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, u: number): void {
  if (u >= 340) return;
  const p = u / 340;
  const r = s * (0.3 + 0.6 * easeOut(p));
  ctx.globalAlpha = 1 - p;
  ctx.fillStyle = tc('#fff6d6');
  ctx.beginPath();
  for (let j = 0; j < 8; j++) {
    const a = (j * Math.PI) / 4 + 0.2;
    const rr = j % 2 ? r * 0.55 : r;
    if (j === 0) ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    else ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    const a2 = a + Math.PI / 8;
    ctx.lineTo(x + Math.cos(a2) * r * 0.22, y + Math.sin(a2) * r * 0.22);
  }
  ctx.closePath();
  ctx.fill();
  ctx.globalAlpha = 1;
}

/** 이벤트 대상 하이라이트: 뒤쪽 빛 + 바닥 고리 */
export function paintHighlight(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, color: number, pulse: number): void {
  const g = glowSprite(color);
  const size = s * 2.5 * (0.92 + 0.08 * pulse);
  ctx.globalAlpha = 0.75 + 0.25 * pulse;
  ctx.drawImage(g, x - size / 2, y - s * 0.55 - size / 2, size, size);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = HIGHLIGHT_COLORS[color % HIGHLIGHT_COLORS.length];
  ctx.lineWidth = Math.max(2, 0.08 * s);
  ctx.beginPath();
  ctx.ellipse(x, y, 0.6 * s, 0.19 * s, 0, 0, Math.PI * 2);
  ctx.stroke();
}

/** 결승 통과 순간 금빛 조각 */
export function paintFinishBurst(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, u: number, big: boolean, seed: number): void {
  const life = big ? 1500 : 1000;
  if (u < 0 || u >= life) return;
  const p = u / life;
  const count = big ? 18 : 10;
  ctx.fillStyle = tc(GOLD);
  for (let j = 0; j < count; j++) {
    const a = hash01(seed, j) * Math.PI * 2;
    const dist = (big ? 2.4 : 1.5) * s * easeOut(p) * (0.5 + hash01(seed + 7, j));
    const px = x + Math.cos(a) * dist;
    const py = y + Math.sin(a) * dist * 0.8 + p * p * s * 0.6;
    const r = Math.max(1.4, 0.07 * s) * (1 - p * 0.6);
    ctx.globalAlpha = 1 - p;
    ctx.fillRect(px - r, py - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
}

// ───────────────────────────── 이름표 ─────────────────────────────

export interface LabelSprite {
  canvas: HTMLCanvasElement;
  w: number; // 무대 px
  h: number;
}

/** 작은 이름표(흰 글자 + 짙은 테두리)를 미리 그려 둡니다. k = 무대 px → 캔버스 픽셀 배율 */
export function makeLabelSprite(name: string, again: boolean, px: number, k: number, reuse?: HTMLCanvasElement): LabelSprite {
  const c = reuse ?? document.createElement('canvas');
  const g = c.getContext('2d')!;
  g.font = font(700, px);
  const textW = g.measureText(name).width;
  const badgeW = again ? px * 1.9 : 0;
  const pad = 3;
  const w = Math.ceil(textW + badgeW + pad * 2 + 2);
  const h = Math.ceil(px * 1.35 + pad);
  c.width = Math.max(1, Math.ceil(w * k));
  c.height = Math.max(1, Math.ceil(h * k));
  g.setTransform(k, 0, 0, k, 0, 0);
  g.font = font(700, px);
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.lineJoin = 'round';
  g.lineWidth = Math.max(2.5, px * 0.26);
  g.strokeStyle = tcA(8, 11, 21, 0.92);
  const ty = h / 2 + 0.5;
  g.strokeText(name, pad, ty);
  g.fillStyle = tc('#f6f1e6');
  g.fillText(name, pad, ty);
  if (again) {
    const bx = pad + textW + px * 0.2;
    const bw = px * 1.6;
    const bh = px * 1.05;
    g.fillStyle = '#ff3d8b';
    g.beginPath();
    g.roundRect(bx, ty - bh / 2, bw, bh, bh / 2);
    g.fill();
    g.fillStyle = '#ffffff';
    g.font = font(800, px * 0.72);
    g.textAlign = 'center';
    g.fillText('또?', bx + bw / 2, ty + 0.5);
  }
  return { canvas: c, w, h };
}

/** 큰 이름표: 하이라이트 색 바탕 + 굵은 이름, 아래로 캐릭터를 가리키는 꼬리 */
export function paintBigLabel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  text: string,
  color: number,
  px: number,
  anchorX: number,
  anchorY: number,
): void {
  const hex = HIGHLIGHT_COLORS[color % HIGHLIGHT_COLORS.length];
  const cx = x + w / 2;
  const bottom = y + h;
  // 이름표가 밀려났으면 캐릭터까지 가는 가는 선
  if (anchorY - bottom > 10 || Math.abs(anchorX - cx) > w / 2) {
    ctx.strokeStyle = hex;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(Math.min(Math.max(anchorX, x + 8), x + w - 8), bottom);
    ctx.lineTo(anchorX, anchorY);
    ctx.stroke();
  }
  ctx.fillStyle = hex;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(10, h * 0.32));
  ctx.fill();
  const tx = Math.min(Math.max(anchorX, x + 10), x + w - 10);
  ctx.beginPath();
  ctx.moveTo(tx - 6, bottom - 1);
  ctx.lineTo(tx + 6, bottom - 1);
  ctx.lineTo(tx, bottom + 6);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x + 0.75, y + 0.75, w - 1.5, h - 1.5, Math.min(10, h * 0.32));
  ctx.stroke();
  ctx.fillStyle = tc(INK);
  ctx.font = font(800, px);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, y + h / 2 + px * 0.04);
}

/** 결승 순위 메달(1~6위) */
export function paintMedal(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, place: number): void {
  ctx.fillStyle = place === 1 ? '#f2d27a' : place === 2 ? '#d9dee8' : place === 3 ? '#e2a26b' : '#2a3456';
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = place <= 3 ? 'rgba(255,255,255,0.85)' : tc(GOLD);
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = place <= 3 ? tc(INK) : tc(GOLD);
  ctx.font = font(800, r * 1.25);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(place), x, y + r * 0.06);
}

/** 참가자마다 늘 같은 셔츠 색(새로고침 · 시상대에서도 같은 색) */
export function jerseyOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) % JERSEYS.length;
}
