// 메시지 도착 연출의 순서 관리. 한꺼번에 여러 개가 와도 한 번에 한 장씩만 크게 펼쳐 읽을 수 있게 하고,
// 다음 비행기는 지금 카드가 벽으로 들어가기 시작할 때 맞춰 내려앉습니다(밀려 있으면 머무는 시간을 줄여 따라잡음).
// 비행기 하나: 화면 밖에서 날아옴(캔버스) → 펼쳐져 크게 보임(DOM 카드) → 벽의 자기 자리로 줄어듦
import { HERO_SIZES, clamp, hash, seeded, type HeroSize } from './layout.ts';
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
const HERO_AT: [number, number] = [960, 640]; // 크게 펼쳐지는 자리(벽 가운데)
const HANDOFF_MS = 80; // 앞 카드가 벽으로 출발한 뒤 다음 카드가 펼쳐지기까지

/** 밀려 있는 메시지 수 → 크게 보여 주는 시간(ms). 많이 밀리면 짧게 보여 주며 따라잡습니다 */
export function holdFor(backlog: number, fast: boolean): number {
  const base = backlog === 0 ? 2600 : backlog <= 2 ? 1900 : backlog <= 6 ? 1400 : backlog <= 15 ? 1100 : 850;
  return Math.round(base * (fast ? 0.8 : 1));
}

export class Director {
  private queue: Arrival[] = [];
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private pumpTimer: ReturnType<typeof setTimeout> | null = null;
  private freeAt = -Infinity; // 다음 카드가 펼쳐져도 되는 시각(지금 카드가 벽으로 가기 시작하는 때)
  private flying = 0; // 아직 착지하지 않은 비행기 수
  private shown = 0; // 크게 떠 있거나 벽으로 가는 중인 카드 수
  private rand = seeded(hash(String(Date.now())));
  /** 마감 뒤에는 남은 비행기를 조금 더 빨리 내보냄 */
  fast = false;

  private hooks: DirectorHooks;

  constructor(hooks: DirectorHooks) {
    this.hooks = hooks;
  }

  get busy(): boolean {
    return this.queue.length > 0 || this.flying > 0 || this.shown > 0;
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
    this.shown = 0;
    this.freeAt = -Infinity;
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

  /** 맨 앞 메시지의 비행을 계획하고, 앞 카드가 벽으로 갈 때 맞춰 착지하도록 출발 시각을 기다림 */
  private pump(): void {
    if (this.pumpTimer || !this.queue.length) return;
    const size: HeroSize = this.queue.length > 3 ? 'medium' : 'calm';
    const cx = HERO_AT[0] + (this.rand() - 0.5) * (size === 'calm' ? 40 : 90);
    const cy = HERO_AT[1] + (this.rand() - 0.5) * 40;
    const path = flightPath(cx, cy, this.rand);
    const wait = Math.max(0, this.freeAt + HANDOFF_MS - (path.dur + UNFOLD_MS) - performance.now());
    this.pumpTimer = setTimeout(() => {
      this.pumpTimer = null;
      const m = this.queue.shift();
      if (!m) return;
      this.launch(m, performance.now(), size, cx, cy, path);
      this.pump();
    }, wait);
  }

  private launch(m: Arrival, now: number, size: HeroSize, cx: number, cy: number, path: ReturnType<typeof flightPath>): void {
    const rand = this.rand;
    const dim = HERO_SIZES[size];
    const rot = (rand() - 0.5) * (size === 'calm' ? 3 : 4);
    const pad = Math.round(dim.h * 0.085);
    const fs = this.hooks.measure(m.text, dim.w - pad * 2, dim.h - pad * 2, dim.min, dim.max);
    const lines = Math.max(1, Math.floor((dim.h - pad * 2) / (fs * HERO_LH) + 0.02));
    const radius = Math.round(dim.h * 0.04);
    const hero: Hero = { id: m.id, text: m.text, cx, cy, w: dim.w, h: dim.h, rot, fs, pad, lines, radius, leaving: false };

    const scaleEnd = size === 'calm' ? 1.9 : 1.6;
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
    this.shown += 1;
    this.hooks.sound(this.queue.length > 3 ? 0.7 : 0.9);
    const landAt = path.dur + UNFOLD_MS;
    // 착지한 뒤 기다리는 메시지 수로 머무는 시간을 정합니다.
    const hold = holdFor(this.queue.length, this.fast);
    this.freeAt = now + landAt + hold;
    this.later(landAt - 40, () => {
      this.flying = Math.max(0, this.flying - 1);
      this.hooks.land(hero);
    });
    this.later(landAt + hold, () => this.hooks.place(m.id));
    this.later(landAt + hold + SHRINK_MS + 80, () => {
      this.shown = Math.max(0, this.shown - 1);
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
