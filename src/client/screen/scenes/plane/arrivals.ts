// 메시지 도착 연출의 순서 관리. 한꺼번에 여러 개가 와도 도착 순서대로 짧은 간격(0.4~0.7초)을 두고 한 대씩 날립니다.
// 비행기 하나: 화면 밖에서 날아옴(캔버스) → 펼쳐져 크게 보임(DOM 카드) → 벽의 자기 자리로 줄어듦
import { HERO_SIZES, clamp, hash, pickHeroZone, seeded, type HeroSize } from './layout.ts';
import type { Sky } from './sky.ts';

export interface Hero {
  id: string;
  text: string;
  cx: number;
  cy: number;
  w: number;
  h: number;
  rot: number;
  fs: number;
  pad: number;
  lines: number;
  radius: number;
  leaving: boolean;
}

export interface Arrival {
  id: string;
  text: string;
}

export interface DirectorHooks {
  sky: Sky;
  measure: (text: string, w: number, h: number, min: number, max: number) => number;
  land: (hero: Hero) => void;
  place: (id: string) => void;
  drop: (id: string) => void;
  sound: (gain: number) => void;
}

const UNFOLD_MS = 560;
const PAPER_HOLD_MS = 150; // 캔버스 종이를 조금 더 그려서 DOM 카드와 겹치게(깜빡임 방지)
export const SHRINK_MS = 820; // 크게 보인 카드가 벽 자리로 가는 시간(CSS .plane-hero와 같게)
export const HERO_LH = 1.42;
const HOLD_MS: Record<HeroSize, number> = { calm: 2700, medium: 1650, busy: 1000 };

export class Director {
  private queue: Arrival[] = [];
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private pumpTimer: ReturnType<typeof setTimeout> | null = null;
  private lastLaunch = -Infinity;
  private flying = 0; // 아직 착지하지 않은 비행기 수
  private shown = new Map<string, { cx: number; cy: number }>(); // 화면에 크게 떠 있는 카드
  private lastSound = -Infinity;
  private rand = seeded(hash(String(Date.now())));
  /** 마감 뒤에는 남은 비행기를 조금 더 빨리 내보냄 */
  fast = false;

  private hooks: DirectorHooks;

  constructor(hooks: DirectorHooks) {
    this.hooks = hooks;
  }

  get busy(): boolean {
    return this.queue.length > 0 || this.flying > 0 || this.shown.size > 0;
  }

  enqueue(list: Arrival[]): void {
    this.queue.push(...list);
    this.pump();
  }

  /** 추첨이 시작되면 남은 연출을 모두 멈춤(남은 메시지는 바로 벽에 붙음) */
  flush(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    if (this.pumpTimer) clearTimeout(this.pumpTimer);
    this.pumpTimer = null;
    this.queue = [];
    this.flying = 0;
    this.shown.clear();
    this.hooks.sky.clearFlights();
  }

  destroy(): void {
    this.flush();
  }

  private later(ms: number, fn: () => void): void {
    const t = setTimeout(() => {
      this.timers.delete(t);
      fn();
    }, ms);
    this.timers.add(t);
  }

  private interval(): number {
    const q = this.queue.length;
    const base = q >= 6 ? 400 : q >= 3 ? 520 : 700;
    return this.fast ? base * 0.8 : base;
  }

  private pump(): void {
    if (this.pumpTimer) return;
    const next = () => {
      this.pumpTimer = null;
      if (!this.queue.length) return;
      const now = performance.now();
      const wait = this.lastLaunch + this.interval() - now;
      if (wait > 0) {
        this.pumpTimer = setTimeout(next, wait);
        return;
      }
      this.lastLaunch = now;
      this.launch(this.queue.shift()!, now);
      if (this.queue.length) this.pumpTimer = setTimeout(next, this.interval());
    };
    next();
  }

  private launch(m: Arrival, now: number): void {
    const rand = this.rand;
    const pressure = this.queue.length + this.flying;
    const size: HeroSize = pressure === 0 && this.shown.size === 0 ? 'calm' : pressure <= 3 && this.shown.size <= 1 ? 'medium' : 'busy';
    const dim = HERO_SIZES[size];
    const busyNow = [...this.shown.values()];
    const [zx, zy] = pickHeroZone(busyNow, rand);
    const cx = zx + (size === 'calm' ? 0 : (rand() - 0.5) * 70);
    const cy = zy + (size === 'calm' ? 0 : (rand() - 0.5) * 50);
    const rot = (rand() - 0.5) * (size === 'calm' ? 3 : 6);
    const pad = Math.round(dim.h * 0.085);
    const fs = this.hooks.measure(m.text, dim.w - pad * 2, dim.h - pad * 2, dim.min, dim.max);
    const lines = Math.max(1, Math.floor((dim.h - pad * 2) / (fs * HERO_LH) + 0.02));
    const radius = Math.round(dim.h * 0.04);
    const hero: Hero = { id: m.id, text: m.text, cx, cy, w: dim.w, h: dim.h, rot, fs, pad, lines, radius, leaving: false };

    const path = flightPath(cx, cy, rand);
    const scaleEnd = size === 'calm' ? 1.9 : size === 'medium' ? 1.6 : 1.4;
    this.hooks.sky.addFlight({
      id: m.id,
      t0: now,
      dur: path.dur,
      unfold: UNFOLD_MS,
      hold: PAPER_HOLD_MS,
      p: path.p,
      s0: 0.75 + rand() * 0.25,
      s1: scaleEnd,
      card: { cx, cy, w: dim.w, h: dim.h, rot },
      radius,
    });
    this.flying += 1;
    this.shown.set(m.id, { cx, cy });
    if (now - this.lastSound > 280) {
      this.lastSound = now;
      this.hooks.sound(pressure > 3 ? 0.65 : 0.9);
    }
    const landAt = path.dur + UNFOLD_MS;
    const hold = HOLD_MS[size] * (this.fast ? 0.8 : 1);
    this.later(landAt - 40, () => {
      this.flying = Math.max(0, this.flying - 1);
      this.hooks.land(hero);
    });
    this.later(landAt + hold, () => this.hooks.place(m.id));
    this.later(landAt + hold + SHRINK_MS + 80, () => {
      this.shown.delete(m.id);
      this.hooks.drop(m.id);
    });
  }
}

/** 화면 밖 한쪽에서 들어와 착지점으로 미끄러지듯 내려앉는 곡선. 방향 · 높이를 조금씩 다르게 */
function flightPath(cx: number, cy: number, rand: () => number): { p: [number, number, number, number, number, number, number, number]; dur: number } {
  const fromLeft = cx < 940 ? rand() < 0.72 : cx > 980 ? rand() < 0.28 : rand() < 0.5;
  const v = rand();
  let x0: number;
  let y0: number;
  if (v < 0.55) {
    x0 = fromLeft ? -170 : 2090;
    y0 = 120 + rand() * 840;
  } else if (v < 0.82) {
    x0 = fromLeft ? -80 + rand() * 520 : 1480 + rand() * 520;
    y0 = 1230;
  } else {
    x0 = fromLeft ? -80 + rand() * 560 : 1440 + rand() * 560;
    y0 = -150;
  }
  const dir = cx >= x0 ? 1 : -1;
  const dist = Math.hypot(cx - x0, cy - y0);
  const ang = Math.atan2(cy - y0, cx - x0) + (rand() - 0.5) * 1.0;
  const x1 = x0 + Math.cos(ang) * dist * 0.42;
  const y1 = y0 + Math.sin(ang) * dist * 0.42;
  const x2 = cx - dir * dist * 0.34;
  const y2 = cy - 30 - rand() * 80;
  return { p: [x0, y0, x1, y1, x2, y2, cx, cy], dur: clamp(dist / 1.05, 1150, 1850) };
}
