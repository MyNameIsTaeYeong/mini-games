// 종이비행기를 그리는 캔버스(무대 전체를 덮는 한 장). 도착 비행 · 추첨 선회 · 빈 벽의 장식 비행기를 매 프레임 그립니다.
// 그릴 게 없으면 반복을 멈춰 노트북이 쉬게 합니다.
import { tc, tcA } from '../../../lib/theme.ts';
import { serverNow } from '../../../lib/realtime.ts';
import { angleDiff, bez, bezD, mixAngle, planActive, planeFrame, planePos, type CueKind, type DrawPlan, type PlaneFrame } from './choreo.ts';
import { clamp, easeInOut, easeOut, lerp, smooth, STAGE_H, STAGE_W, type Slot } from './layout.ts';

// 종이 색(CSS .plane-paper와 맞춤)
const PAPER_TOP: RGB = [251, 246, 234];
const PAPER_BOTTOM: RGB = [239, 229, 207];
const WING_LIGHT: RGB = [253, 250, 243];
const WING_SHADE: RGB = [214, 201, 176];
type RGB = [number, number, number];

/** 도착 비행 하나: 화면 밖 → 착지점(베지어 곡선) → 펼쳐져 카드가 됨 */
export interface Flight {
  id: string;
  t0: number; // performance.now() 기준 출발 시각
  dur: number; // 비행
  unfold: number; // 펼침
  hold: number; // 펼친 뒤 DOM 카드가 넘겨받을 때까지 종이를 더 그리는 시간
  p: [number, number, number, number, number, number, number, number]; // 베지어 제어점 4개
  s0: number;
  s1: number;
  card: Slot;
  radius: number;
}

export interface Ambient {
  cx: number;
  cy: number;
  ax: number;
  ay: number;
  scale: number;
}

const FADE_MS = 200;

export class Sky {
  private ctx: CanvasRenderingContext2D;
  private raf = 0;
  private k = 0; // 캔버스 픽셀 / 무대 픽셀(0 = 아직 크기를 정하지 않음 → 배율이 딱 1인 화면에서도 처음 한 번은 꼭 맞춤)
  private flights: Flight[] = [];
  private plan: DrawPlan | null = null;
  private firedUpTo = 0;
  private ambient: Ambient | null = null;
  private ambientT0 = performance.now();
  private glow: HTMLCanvasElement;
  private dirty = false;
  private order: number[] = [];
  private frames: (PlaneFrame | null)[] = [];

  private canvas: HTMLCanvasElement;
  private onCue: (kind: CueKind) => void;

  constructor(canvas: HTMLCanvasElement, onCue: (kind: CueKind) => void) {
    this.canvas = canvas;
    this.onCue = onCue;
    this.ctx = canvas.getContext('2d')!;
    this.glow = makeGlow();
    this.resize();
    window.addEventListener('resize', this.resize);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    window.removeEventListener('resize', this.resize);
  }

  /** 무대가 화면에 맞춰 확대 · 축소되므로 실제 픽셀 수에 맞춰 캔버스 해상도를 정합니다 */
  resize = (): void => {
    const rect = this.canvas.getBoundingClientRect();
    const k = clamp(((rect.width || STAGE_W) / STAGE_W) * (window.devicePixelRatio || 1), 0.5, 1.6);
    if (Math.abs(k - this.k) < 0.01) return;
    this.k = k;
    this.canvas.width = Math.round(STAGE_W * k);
    this.canvas.height = Math.round(STAGE_H * k);
    this.wake();
  };

  addFlight(f: Flight): void {
    this.flights.push(f);
    this.wake();
  }

  clearFlights(): void {
    this.flights = [];
    this.wake();
  }

  setDraw(plan: DrawPlan | null): void {
    if (plan === this.plan) return;
    this.plan = plan;
    if (plan) {
      const t = serverNow() - plan.at;
      // 막 시작한 추첨이면(통신 지연 감안) 첫 소리도 냄. 새로고침으로 중간부터 보면 지난 소리는 건너뜀
      this.firedUpTo = t < 900 ? -1 : t - 200;
      this.order = plan.tracks.map((_, i) => i);
      this.frames = plan.tracks.map(() => null);
    }
    this.wake();
  }

  setAmbient(a: Ambient | null): void {
    if (a && this.ambient && a.cx === this.ambient.cx && a.cy === this.ambient.cy) return;
    this.ambient = a;
    this.wake();
  }

  private wake(): void {
    this.dirty = true;
    if (!this.raf) this.raf = requestAnimationFrame(this.loop);
  }

  private loop = (now: number): void => {
    this.raf = 0;
    const more = this.render(now);
    if (more) this.raf = requestAnimationFrame(this.loop);
  };

  private render(now: number): boolean {
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    let more = false;
    if (this.ambient) {
      this.drawAmbient(now);
      more = true;
    }
    if (this.plan) {
      const t = serverNow() - this.plan.at;
      this.fireCues(t);
      if (planActive(t)) {
        this.drawPlan(this.plan, t);
        more = true;
      }
    }
    if (this.flights.length) {
      this.flights = this.flights.filter((f) => now - f.t0 < f.dur + f.unfold + f.hold + FADE_MS);
      for (const f of this.flights) this.drawFlight(f, now);
      more = more || this.flights.length > 0;
    }
    const wasDirty = this.dirty;
    this.dirty = false;
    return more || wasDirty;
  }

  private fireCues(t: number): void {
    const plan = this.plan!;
    for (const c of plan.cues) if (c.t > this.firedUpTo && c.t <= t) this.onCue(c.kind);
    this.firedUpTo = Math.max(this.firedUpTo, t);
  }

  // ───────────── 추첨 ─────────────

  private drawPlan(plan: DrawPlan, t: number): void {
    const n = plan.n;
    for (let i = 0; i < n; i++) this.frames[i] = planeFrame(plan, i, t);
    // 멀리(위쪽) 있는 비행기부터 그려서 앞 비행기가 위에 오게
    this.order.sort((a, b) => (this.frames[a]?.depth ?? -9) - (this.frames[b]?.depth ?? -9));
    for (const i of this.order) {
      const f = this.frames[i];
      if (!f) continue;
      if (f.morph) {
        this.drawMorph(f.morph.k, f.x, f.y, f.heading, f.scale, f.morph.card, f.morph.radius, f.alpha, f.glow);
        continue;
      }
      const tr = plan.tracks[i];
      if (t > tr.liftAt + 120) this.drawTrail(plan, i, t, f);
      this.drawPlane(f.x, f.y, f.heading, f.scale, f.bank, f.alpha, f.glow);
    }
  }

  private drawTrail(plan: DrawPlan, i: number, t: number, f: PlaneFrame): void {
    const ctx = this.ctx;
    const k = this.k;
    const pts: [number, number][] = [[f.x, f.y]];
    for (let j = 1; j <= 5; j++) {
      const p = planeFrameCheap(plan, i, t - j * 38);
      if (!p) break;
      pts.push(p);
    }
    if (pts.length < 3) return;
    const [hx, hy] = pts[0];
    const [tx, ty] = pts[pts.length - 1];
    if (Math.hypot(hx - tx, hy - ty) < 12) return;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    const g = ctx.createLinearGradient(hx, hy, tx, ty);
    g.addColorStop(0, tcA(255, 236, 196, 0.42 * f.alpha));
    g.addColorStop(1, tcA(255, 236, 196, 0));
    ctx.strokeStyle = g;
    ctx.lineWidth = 2.4 * f.scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    for (let j = 1; j < pts.length; j++) ctx.lineTo(pts[j][0], pts[j][1]);
    ctx.stroke();
  }

  // ───────────── 도착 비행 ─────────────

  private drawFlight(f: Flight, now: number): void {
    const tau = now - f.t0;
    const [x0, y0, x1, y1, x2, y2, x3, y3] = f.p;
    if (tau < f.dur) {
      const s = clamp(tau / f.dur, 0, 1);
      const u = flightU(s);
      const x = bez(x0, x1, x2, x3, u);
      const y = bez(y0, y1, y2, y3, u);
      const heading = Math.atan2(bezD(y0, y1, y2, y3, u), bezD(x0, x1, x2, x3, u));
      const u2 = flightU(clamp(s - 0.04, 0, 1));
      const hPrev = Math.atan2(bezD(y0, y1, y2, y3, u2), bezD(x0, x1, x2, x3, u2));
      const bank = clamp(angleDiff(heading, hPrev) * 2.2, -1, 1) * (1 - smooth((s - 0.75) / 0.25));
      const scale = lerp(f.s0, f.s1, smooth(s));
      // 꼬리 빛
      const ctx = this.ctx;
      ctx.setTransform(this.k, 0, 0, this.k, 0, 0);
      const ut = flightU(clamp(s - 0.12, 0, 1));
      const tx = bez(x0, x1, x2, x3, ut);
      const ty = bez(y0, y1, y2, y3, ut);
      if (Math.hypot(x - tx, y - ty) > 10) {
        const g = ctx.createLinearGradient(x, y, tx, ty);
        g.addColorStop(0, tcA(255, 236, 196, 0.5));
        g.addColorStop(1, tcA(255, 236, 196, 0));
        ctx.strokeStyle = g;
        ctx.lineWidth = 2.6 * scale;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let j = 1; j <= 6; j++) {
          const uj = flightU(clamp(s - 0.02 * j, 0, 1));
          ctx.lineTo(bez(x0, x1, x2, x3, uj), bez(y0, y1, y2, y3, uj));
        }
        ctx.stroke();
      }
      this.drawPlane(x, y, heading, scale, bank, 1, 0.9);
      return;
    }
    const heading = Math.atan2(y3 - y2, x3 - x2);
    if (tau < f.dur + f.unfold) {
      const k = easeInOut((tau - f.dur) / f.unfold);
      this.drawMorph(k, x3, y3, heading, f.s1, f.card, f.radius, 1, 1 - k);
      return;
    }
    const alpha = 1 - clamp((tau - f.dur - f.unfold - f.hold) / FADE_MS, 0, 1);
    this.drawMorph(1, x3, y3, heading, f.s1, f.card, f.radius, alpha, 0);
  }

  // ───────────── 빈 벽 · 안내 화면의 장식 비행기 ─────────────

  private drawAmbient(now: number): void {
    const a = this.ambient!;
    const t = (now - this.ambientT0) / 1000;
    const w = (Math.PI * 2) / 11;
    const pos = (tt: number): [number, number] => [a.cx + a.ax * Math.sin(w * tt), a.cy + a.ay * Math.sin(2 * w * tt) + 10 * Math.sin(tt * 1.7)];
    const [x, y] = pos(t);
    const [px, py] = pos(t - 0.03);
    const [qx, qy] = pos(t - 0.12);
    const heading = Math.atan2(y - py, x - px);
    const hPrev = Math.atan2(py - qy, px - qx);
    const bank = clamp(angleDiff(heading, hPrev) * 5, -0.9, 0.9);
    const ctx = this.ctx;
    ctx.setTransform(this.k, 0, 0, this.k, 0, 0);
    // 점선 비행 자국
    const fade = smooth(t / 1.2);
    for (let j = 1; j <= 34; j++) {
      const [dx, dy] = pos(t - j * 0.075);
      const al = (1 - j / 35) * 0.55 * fade;
      ctx.fillStyle = tcA(232, 198, 111, al);
      ctx.beginPath();
      ctx.arc(dx, dy, 2.6 * a.scale, 0, Math.PI * 2);
      ctx.fill();
    }
    this.drawPlane(x, y, heading, a.scale, bank, fade, 0.8);
  }

  // ───────────── 그리기 도구 ─────────────

  /** 위에서 본 종이비행기. 앞(+x)이 진행 방향 */
  private drawPlane(x: number, y: number, heading: number, s: number, bank: number, alpha: number, glow: number): void {
    const ctx = this.ctx;
    const k = this.k;
    if (alpha <= 0.01) return;
    if (glow > 0.02) {
      ctx.setTransform(k, 0, 0, k, 0, 0);
      ctx.globalAlpha = alpha * glow * 0.55;
      const g = 170 * s;
      ctx.drawImage(this.glow, x - g / 2, y - g / 2, g, g);
    }
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    const sy = 1 - 0.32 * Math.abs(bank);
    ctx.setTransform(k * cos * s, k * sin * s, -k * sin * s * sy, k * cos * s * sy, k * x, k * y);
    ctx.globalAlpha = alpha;
    const upper = mix(WING_LIGHT, WING_SHADE, clamp(0.12 + 0.55 * bank, 0, 1));
    const lower = mix(WING_LIGHT, WING_SHADE, clamp(0.68 - 0.55 * bank, 0, 1));
    // 아래쪽 날개
    ctx.fillStyle = rgb(lower);
    ctx.beginPath();
    ctx.moveTo(50, 0);
    ctx.lineTo(-34, 0);
    ctx.lineTo(-50, 28);
    ctx.closePath();
    ctx.fill();
    // 위쪽 날개
    ctx.fillStyle = rgb(upper);
    ctx.beginPath();
    ctx.moveTo(50, 0);
    ctx.lineTo(-50, -28);
    ctx.lineTo(-34, 0);
    ctx.closePath();
    ctx.fill();
    // 기울어 돌 때 보이는 몸통(접힌 아랫부분)
    if (Math.abs(bank) > 0.06) {
      const kb = 10 * bank;
      ctx.fillStyle = 'rgba(176, 156, 118, 0.95)';
      ctx.beginPath();
      ctx.moveTo(46, 0);
      ctx.lineTo(-34, 0);
      ctx.lineTo(-44, kb);
      ctx.closePath();
      ctx.fill();
    }
    // 가운데 접힌 선 + 금빛 테두리
    ctx.lineWidth = 1.2 / s;
    ctx.strokeStyle = tcA(150, 118, 58, 0.55);
    ctx.beginPath();
    ctx.moveTo(50, 0);
    ctx.lineTo(-34, 0);
    ctx.stroke();
    ctx.strokeStyle = tcA(232, 198, 111, 0.6);
    ctx.lineWidth = 1 / s;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(50, 0);
    ctx.lineTo(-50, -28);
    ctx.lineTo(-34, 0);
    ctx.lineTo(-50, 28);
    ctx.closePath();
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  /**
   * 비행기(k = 0) ↔ 펼친 종이(k = 1) 사이 모양. 비행기 머리 쪽이 종이의 한 변으로 퍼지고 양 날개 끝이 반대쪽 모서리가 됩니다.
   * k = 1이면 벽 카드(DOM)와 같은 모습이라 그대로 자리를 넘겨줄 수 있습니다.
   */
  private drawMorph(e: number, px: number, py: number, heading: number, s: number, card: Slot, radius: number, alpha: number, glow: number): void {
    const ctx = this.ctx;
    const k = this.k;
    if (alpha <= 0.01) return;
    const rho = (card.rot * Math.PI) / 180;
    const flipped = Math.abs(angleDiff(rho + Math.PI, heading)) < Math.abs(angleDiff(rho, heading));
    const target = flipped ? rho + Math.PI : rho;
    const ang = mixAngle(heading, target, e);
    const cx = lerp(px, card.cx, e);
    const cy = lerp(py, card.cy, e);
    const hw = card.w / 2;
    const hh = card.h / 2;
    // 6점 대응: 종이 [오른쪽 가운데, 오른아래, 왼아래, 왼쪽 가운데, 왼위, 오른위] ↔ 비행기 [머리, 머리 옆, 날개 끝, 꼬리, 날개 끝, 머리 옆]
    const P: [number, number][] = [
      [50 * s, 0],
      [50 * s - 15 * s, 0.15 * 28 * s],
      [-50 * s, 28 * s],
      [-34 * s, 0],
      [-50 * s, -28 * s],
      [50 * s - 15 * s, -0.15 * 28 * s],
    ];
    const R: [number, number][] = [
      [hw, 0],
      [hw, hh],
      [-hw, hh],
      [-hw, 0],
      [-hw, -hh],
      [hw, -hh],
    ];
    const r = radius * smooth((e - 0.55) / 0.45);
    let ex = 1;
    let ey = 1;
    const pts = P.map(([x, y], i) => [lerp(x, R[i][0], e), lerp(y, R[i][1], e)] as [number, number]);
    let mx = 1;
    let my = 1;
    for (const [x, y] of pts) {
      mx = Math.max(mx, Math.abs(x));
      my = Math.max(my, Math.abs(y));
    }
    if (r > 0.5) {
      ex = Math.max(0, (mx - r) / mx);
      ey = Math.max(0, (my - r) / my);
    }
    const cos = Math.cos(ang);
    const sin = Math.sin(ang);
    const toScreen = (x: number, y: number): [number, number] => [cx + x * cos - y * sin, cy + x * sin + y * cos];
    const scr = pts.map(([x, y]) => toScreen(x * ex, y * ey));
    ctx.setTransform(k, 0, 0, k, 0, 0);
    if (glow > 0.02) {
      ctx.globalAlpha = alpha * glow * 0.55;
      const g = 170 * s * (1 + e);
      ctx.drawImage(this.glow, cx - g / 2, cy - g / 2, g, g);
    }
    // 그림자(흐림 없이 살짝 아래로)
    ctx.globalAlpha = alpha * (0.18 + 0.12 * e);
    ctx.fillStyle = tc('#02040a');
    const off = 4 + 10 * (1 - e);
    tracePoly(ctx, scr, 0, off);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2 * r + 6 * e;
    ctx.strokeStyle = tc('#02040a');
    ctx.fill();
    if (r > 0.5) ctx.stroke();
    // 종이: 비행기일 땐 가운데 접힌 선을 경계로 두 가지 색, 펼치면 위에서 아래로 은은한 그라데이션
    ctx.globalAlpha = alpha;
    const top = mix(WING_LIGHT, flipped ? PAPER_BOTTOM : PAPER_TOP, e);
    const bottom = mix(WING_SHADE, flipped ? PAPER_TOP : PAPER_BOTTOM, e);
    const [gx0, gy0] = toScreen(0, -my);
    const [gx1, gy1] = toScreen(0, my);
    const grad = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
    const edge = clamp(0.5 * e, 0, 0.499);
    grad.addColorStop(0, rgb(top));
    grad.addColorStop(0.5 - edge - 0.001, rgb(top));
    grad.addColorStop(0.5 + edge + 0.001, rgb(bottom));
    grad.addColorStop(1, rgb(bottom));
    ctx.fillStyle = grad;
    ctx.strokeStyle = grad;
    tracePoly(ctx, scr, 0, 0);
    ctx.fill();
    if (r > 0.5) {
      ctx.lineWidth = 2 * r;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    // 가운데 접힌 선
    const [ax, ay] = toScreen(pts[0][0] * ex, 0);
    const [bx, by] = toScreen(pts[3][0] * ex, 0);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = tcA(140, 108, 52, 0.55 * (1 - e) + 0.13 * e);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
    // 펼친 종이의 대각선 접힌 자국(벽 카드와 같은 무늬)
    const crease = smooth((e - 0.6) / 0.4);
    if (crease > 0.01) {
      const nose = flipped ? -hw : hw;
      const [nx, ny] = toScreen(nose, 0);
      const [c1x, c1y] = toScreen(-nose, -hh);
      const [c2x, c2y] = toScreen(-nose, hh);
      ctx.strokeStyle = tcA(120, 96, 50, 0.13 * crease);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(c1x, c1y);
      ctx.lineTo(nx, ny);
      ctx.lineTo(c2x, c2y);
      ctx.stroke();
    }
    // 테두리: 비행기일 땐 금빛, 종이가 되면 은은하게
    ctx.strokeStyle = tcA(214, 178, 96, 0.6 * (1 - e) + 0.32 * e);
    ctx.lineWidth = 1;
    if (r > 0.5) {
      // 둥근 모서리 바깥선
      const outer = pts.map(([x, y]) => toScreen(x, y));
      roundedPath(ctx, outer, r);
    } else {
      tracePoly(ctx, scr, 0, 0);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}

/** 꼬리 빛용: 방향 계산 없이 위치만 */
function planeFrameCheap(plan: DrawPlan, i: number, t: number): [number, number] | null {
  if (t < plan.tracks[i].liftAt) return null;
  const p = planePos(plan, i, t);
  return p ? [p.x, p.y] : null;
}

/** 비행 진행도: 빠르게 들어와 착지점에서 스르르 멈춤 */
function flightU(s: number): number {
  return easeOut(s, 2.3);
}

function tracePoly(ctx: CanvasRenderingContext2D, pts: [number, number][], ox: number, oy: number): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0] + ox, pts[0][1] + oy);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] + ox, pts[i][1] + oy);
  ctx.closePath();
}

/** 꼭짓점을 r만큼 둥글린 다각형(펼친 종이의 모서리) */
function roundedPath(ctx: CanvasRenderingContext2D, pts: [number, number][], r: number): void {
  const n = pts.length;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const mx = (p0[0] + p1[0]) / 2;
    const my = (p0[1] + p1[1]) / 2;
    if (i === 0) ctx.moveTo(mx, my);
    const lim = Math.min(r, Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / 2, Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 2);
    ctx.arcTo(p1[0], p1[1], p2[0], p2[1], lim);
  }
  ctx.closePath();
}

function makeGlow(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, tcA(255, 226, 150, 0.75));
  grad.addColorStop(0.35, tcA(240, 200, 110, 0.28));
  grad.addColorStop(1, tcA(232, 198, 111, 0));
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return c;
}

function mix(a: RGB, b: RGB, t: number): RGB {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

function rgb(c: RGB): string {
  return `rgb(${c[0] | 0}, ${c[1] | 0}, ${c[2] | 0})`;
}

