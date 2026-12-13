// 휴대폰 마라톤: 카메라가 내 선수를 따라갑니다(참가하지 않았거나 “선두”를 고르면 선두를 따라감).
// 발표용 화면과 같은 타임라인을 같은 경기 시각 t로 재생하므로, 앞 화면의 내 선수와 늘 같은 순간 · 같은 순위입니다.
// 다른 점: 180개 줄을 다 그리지 않고 내 줄을 가운데 둔 8줄에 나눠 그리고, 내 선수를 크게, 코스를 더 길게(빠르게) 그립니다.
import type { PlayerMe } from '../../../shared/types.ts';
import { splitCaption, TRACK, type CaptionPart } from '../../../shared/marathon.ts';
import { HIGHLIGHT_COLORS, MARATHON } from '../../../shared/timing.ts';
import { serverNow } from '../../lib/realtime.ts';
import { font, loadGlyphs } from '../../screen/scenes/marathon/fonts.ts';
import {
  POSE_CHEER,
  POSE_DAZED,
  POSE_FALL,
  POSE_RUN,
  POSE_SCUFFLE,
  POSE_STAND,
  hash01,
  jerseyOf,
  makeLabelSprite,
  newPose,
  paintDizzy,
  paintDust,
  paintFinishBurst,
  paintImpact,
  paintMedal,
  paintRunner,
  paintSpeedLines,
  paintSweat,
  paintTrail,
  type LabelSprite,
} from '../../screen/scenes/marathon/paint.ts';
import { Store } from '../../screen/scenes/marathon/store.ts';
import { EV_BOOST, EV_CRASH, EV_FALL, EV_SCUFFLE, EV_SLOW, posAt, type RaceData } from '../../screen/scenes/marathon/timeline.ts';
import type { LoadedRace } from './raceData.ts';
import { raceStory, type StoryItem } from './raceStory.ts';

// ───────────── 그림 좌표(너비 390을 캔버스 너비에 맞춰 통째로 확대) ─────────────
const LW = 390;
const WORLD = 15_000; // 코스 길이. 1분쯤 걸리니 1초에 약 270만큼 지나감
const FOCUS_X = 150; // 따라가는 선수가 서는 자리
const HORIZON = 92; // 관중석과 코스의 경계
const MAP_H = 44; // 아래 코스 지도
const ROWS = 8;
const MY_ROW = 4;
const RUNOUT_MS = 1500;
const SWITCH_MS = 650; // 내 선수 ↔ 선두 카메라 이동
const PACE_REF = TRACK / 62_000;
const STRIDE = 6.4; // 발표용 화면과 같은 발걸음(무대 1100px 기준)
const HUD_MS = 120;
const TREND_MS = 4000; // 순위 변화는 이만큼 전과 견줌

const GOLD = '#e9c4a4';
const CREAM = '#f6eadf';
const KM_MARKS: [number, string][] = [
  [10, '10K'],
  [21.0975, '하프'],
  [30, '30K'],
  [40, '40K'],
];

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const easeOut = (p: number) => 1 - (1 - p) * (1 - p);
const easeInOut = (p: number) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);
const worldX = (pos: number) => (pos / TRACK) * WORLD;

export type Focus = 'me' | 'lead';

/** 캔버스 아래 글자판에 넘기는 값 */
export interface Hud {
  t: number; // 경기 시각(0 = 출발)
  over: boolean; // 경기가 끝나 모두 멈춤
  rank: number; // 내 순위(참가하지 않았으면 0)
  trend: number; // 몇 초 전보다 몇 계단 올랐는지(내려갔으면 −)
  n: number;
  pos: number; // 내 위치(0 ~ TRACK)
  finishT: number | null; // 결승선을 통과했으면 기록
  lead: string; // 선두 이름
  toLead: number; // 선두와의 거리(위치 단위)
  rows: HudRow[]; // 내 바로 앞 · 나 · 바로 뒤(참가하지 않았으면 선두권)
}

export interface HudRow {
  i: number;
  name: string;
  rank: number;
  gap: number; // 나보다 앞이면 +, 뒤면 −(위치 단위)
  finishT: number | null;
  me: boolean;
}

export interface Caster {
  key: number;
  parts: CaptionPart[];
  names: string[];
  mine: number; // refs 중 나(없으면 -1)
  color: string;
}

export interface LineUp {
  lane: number; // 내 줄
  near: PlayerMe[]; // 앞뒤 줄 선수(줄 순서, 나 포함)
  count: number; // 지금까지 참가한 인원
}

export class FollowEngine {
  readonly hud = new Store<Hud | null>(null);
  readonly caster = new Store<Caster | null>(null);
  readonly story = new Store<StoryItem | null>(null);
  readonly countdown = new Store<string | null>(null);

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private watcher: ResizeObserver;
  private raf = 0;
  private alive = true;
  private k = 1; // 그림 좌표 → 캔버스 픽셀
  private lh = 340; // 그림 좌표 높이
  private mapH = 0; // 아래 코스 지도의 높이(출발선에서는 0, 경기가 시작되면 올라옴)
  private lastNow = 0;
  private board: HTMLCanvasElement | null = null;
  private crowd: HTMLCanvasElement | null = null;
  private title = '';

  // 출발선
  private line: LineUp | null = null;
  private seen = new Map<string, number>(); // 옆 선수가 나타난 시각(튀어나오는 연출)
  private lineSprites = new Map<string, LabelSprite>();

  // 경기
  private race: LoadedRace | null = null;
  private startAt = 0;
  private finished = false;
  private me = -1;
  private focus: Focus = 'me';
  private at = -1; // 지금 따라가는 선수(줄 번호)
  private sway = 0;
  private swayReady = false;
  private cam = 0;
  private camOff = 0;
  private camFrom = 0;
  private pos = new Float64Array(0);
  private wx = new Float64Array(0);
  private row = new Float32Array(0);
  private hlEv = new Int16Array(0);
  private jersey = new Uint8Array(0);
  private sprites: (LabelSprite | null)[] = [];
  private alpha = new Float32Array(0);
  private visible: number[] = [];
  private boxes: number[][] = [];
  private evLo = 0;
  private stories: StoryItem[] = [];
  private hudAt = 0;
  private ranks: { t: number; rank: number }[] = [];
  private order: number[] = []; // 지금 순위대로의 줄 번호
  private casterKey = -1;
  private pose = newPose();

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.watcher = new ResizeObserver(() => this.resize());
    this.watcher.observe(canvas);
    document.fonts?.addEventListener?.('loadingdone', this.onFonts);
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy(): void {
    this.alive = false;
    cancelAnimationFrame(this.raf);
    this.watcher.disconnect();
    document.fonts?.removeEventListener?.('loadingdone', this.onFonts);
  }

  /** 광고판에 적을 행사 이름 */
  setTitle(title: string): void {
    if (title === this.title) return;
    this.title = title;
    this.board = null;
  }

  /** 출발 전: 출발선에 선 나와 옆 선수들 */
  setLine(line: LineUp): void {
    this.line = line;
    const now = performance.now();
    const first = this.seen.size === 0;
    for (const p of line.near) if (!this.seen.has(p.id)) this.seen.set(p.id, first ? now - 60 * this.seen.size : now);
    void loadGlyphs(line.near.map((p) => p.name).join('')).then((changed) => changed && this.onFonts());
  }

  setRace(race: LoadedRace, startAt: number, meId: string | null): void {
    if (this.race?.data.key === race.data.key) return;
    this.race = race;
    this.startAt = startAt;
    const { data } = race;
    const n = data.n;
    this.me = meId === null ? -1 : data.ids.indexOf(meId);
    this.pos = new Float64Array(n);
    this.wx = new Float64Array(n);
    this.row = new Float32Array(n).fill(-1);
    this.hlEv = new Int16Array(n);
    this.jersey = Uint8Array.from(data.ids, (id) => jerseyOf(id));
    this.sprites = new Array(n).fill(null);
    this.alpha = new Float32Array(n);
    this.order = Array.from({ length: n }, (_, i) => i);
    this.ranks = [];
    this.evLo = 0;
    this.at = -1;
    this.swayReady = false;
    this.stories = this.me >= 0 ? raceStory(data, this.me, race.names) : [];
    void loadGlyphs(race.names.join('') + '0123456789').then((changed) => changed && this.onFonts());
  }

  /** 서버가 경기를 끝냈는지(시상 대기 · 시상) */
  setFinished(finished: boolean): void {
    this.finished = finished;
  }

  /** 참가하지 않았으면 무엇을 골라도 선두를 따라갑니다 */
  setFocus(focus: Focus): void {
    this.focus = focus;
  }

  private onFonts = () => {
    this.sprites.fill(null);
    this.lineSprites.clear();
    this.board = null;
  };

  private resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(rect.width * dpr);
    const h = Math.round(rect.height * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.k = w / LW;
    this.lh = h / this.k;
    this.onFonts();
    this.crowd = null;
  }

  // ───────────── 한 장면 ─────────────

  private frame = (now: number) => {
    if (!this.alive) return;
    this.raf = requestAnimationFrame(this.frame);
    if (!this.canvas.width || this.k <= 0) return;
    const dt = this.lastNow ? clamp(now - this.lastNow, 0, 100) : 16;
    this.lastNow = now;
    const { ctx } = this;
    ctx.setTransform(this.k, 0, 0, this.k, 0, 0);
    ctx.globalAlpha = 1;
    this.mapH += ((this.race ? MAP_H : 0) - this.mapH) * (1 - Math.exp(-dt / 150));
    if (this.race) this.drawRace(this.race, now, dt);
    else this.drawLine(now);
  };

  /** 줄(0 ~ ROWS−1) → 발끝 y */
  private rowY(row: number): number {
    const top = HORIZON + 34;
    const bottom = this.lh - this.mapH - 10;
    return top + ((bottom - top) * row) / (ROWS - 1);
  }

  /** 뒤쪽 줄은 작게, 앞쪽 줄은 크게 */
  private rowSize(row: number): number {
    return 29 + (row / (ROWS - 1)) * 10;
  }

  // ───────────── 출발 전 ─────────────

  private drawLine(now: number): void {
    const { ctx, line } = this;
    const cam = -FOCUS_X - 46;
    this.paintBackdrop(cam, now);
    this.paintCourse(cam);
    if (!line) return;
    // 뒤쪽에 모여드는 사람들(누군지는 앞 화면에서). 참가 인원이 늘수록 많아집니다.
    const back = clamp(line.count - line.near.length, 0, 34);
    for (let j = 0; j < back; j++) {
      const row = (j * 3 + 1) % ROWS;
      const x = 58 - Math.floor(j / ROWS) * 17 + hash01(j, 3) * 12;
      this.stand(x, this.rowY(row) - 3, this.rowSize(row) * 0.92, j % 10, j + 40, now, 0.3);
    }
    const meAt = line.near.findIndex((_, j) => j === Math.min(line.lane, 3));
    for (let j = 0; j < line.near.length; j++) {
      const p = line.near[j];
      const row = MY_ROW + (j - meAt);
      if (row < 0 || row >= ROWS) continue;
      const mine = j === meAt;
      const u = now - (this.seen.get(p.id) ?? now);
      const pop = u < 0 ? 0 : u < 460 ? (u < 220 ? 1.18 * easeOut(u / 220) : 1.18 - 0.18 * ((u - 220) / 240)) : 1;
      if (pop <= 0.02) continue;
      const x = mine ? FOCUS_X : FOCUS_X - (row === MY_ROW - 1 ? 74 : 8 + hash01(row, 9) * 34); // 바로 윗줄은 내 이름표에 가리지 않게 비켜 섬
      const s = (mine ? 58 : this.rowSize(row)) * pop;
      const y = this.rowY(row);
      if (mine) this.paintSpot(x, y, s, now);
      this.stand(x, y, s, jerseyOf(p.id), mine ? 1 : row + 7, now, 1);
      if (mine) this.paintMyTag(x, y - s * 1.16, p.name, now);
      else {
        let sp = this.lineSprites.get(p.id);
        if (!sp) this.lineSprites.set(p.id, (sp = makeLabelSprite(p.name, false, 12, this.k)));
        ctx.globalAlpha = 0.92;
        ctx.drawImage(sp.canvas, x + s * 0.08 - sp.w / 2, y - s * 1.1 - sp.h + 2, sp.w, sp.h);
        ctx.globalAlpha = 1;
      }
    }
  }

  private stand(x: number, y: number, s: number, jersey: number, seed: number, now: number, alpha: number): void {
    const pose = this.pose;
    const h = hash01(seed, 17);
    const cycle = ((now + h * 4200) % 4200) / 4200;
    const hop = cycle < 0.1 ? Math.sin((cycle / 0.1) * Math.PI) * 0.16 * s : 0;
    pose.x = x;
    pose.y = y - hop + Math.sin(now * 0.004 + h * 10) * 0.012 * s;
    pose.s = s;
    pose.phase = h * 6;
    pose.amp = 0;
    pose.pose = POSE_STAND;
    pose.lean = 0;
    pose.jersey = jersey;
    pose.seed = seed;
    pose.u = 0;
    pose.dur = 0;
    this.ctx.globalAlpha = alpha;
    paintRunner(this.ctx, pose);
    this.ctx.globalAlpha = 1;
  }

  // ───────────── 경기 ─────────────

  private drawRace(race: LoadedRace, now: number, dt: number): void {
    const d = race.data;
    const { me } = this;
    const n = d.n;
    const t = serverNow() - this.startAt;
    const T = clamp(t, 0, d.race.durationMs);
    const over = this.finished || t >= d.race.durationMs;
    this.updateCountdown(t);

    // 1) 위치
    for (let i = 0; i < n; i++) {
      this.pos[i] = t < 0 ? 0 : posAt(d, i, T);
      const ft = d.finishT[i];
      // 먼저 들어온 선수일수록 더 멀리 달려 나가 서로 겹치지 않게 섭니다.
      const past = ft <= T ? (64 + Math.max(0, 10 - d.place[i]) * 30) * easeOut(Math.min(1, (T - ft) / RUNOUT_MS)) : 0;
      this.wx[i] = worldX(this.pos[i]) + past;
    }
    const lead = this.leader(d, T);
    const want = this.focus === 'me' && me >= 0 ? me : lead;
    const switched = this.at >= 0 && this.at !== want;
    this.at = want;
    const at = want;
    // 출발 직전에는 8줄로 겹겹이 서 있다가, 달리면서 실제 위치로 풀립니다.
    const loose = t < 0 ? 1 : 1 - easeOut(clamp(t / 2600, 0, 1));
    if (loose > 0) {
      for (let i = 0; i < n; i++) {
        const col = Math.abs(Math.floor((i - at + MY_ROW) / ROWS));
        this.wx[i] -= loose * (i === at ? 46 : 46 + col * 21 + hash01(i, 9) * 22);
      }
    }

    // 2) 카메라: 빨라지면 앞으로 치고 나가고, 넘어지면 뒤로 밀리는 느낌을 조금 더합니다.
    const v = t < 0 || over ? 0 : d.segs[at][d.cursor[at] * 3 + 2];
    const swayTo = t < 0 || over || d.finishT[at] <= T ? 0 : clamp((v / PACE_REF - 1) * 70, -52, 44);
    if (!this.swayReady) {
      this.sway = swayTo;
      this.swayReady = true;
    } else this.sway += (swayTo - this.sway) * (1 - Math.exp(-dt / 420));
    const aim = this.wx[at] - FOCUS_X - this.sway;
    if (switched) {
      // 다른 선수로 옮겨 갈 때는 지금 자리에서 부드럽게 건너갑니다.
      this.camOff = this.cam - aim;
      this.camFrom = now;
    }
    const p = this.camFrom ? clamp((now - this.camFrom) / SWITCH_MS, 0, 1) : 1;
    this.cam = aim + this.camOff * (1 - easeInOut(p));
    const cam = this.cam;

    // 3) 지금 벌어지는 이벤트
    this.hlEv.fill(-1);
    const evs = d.events;
    const span = d.maxEvDur + 980;
    while (this.evLo > 0 && evs[this.evLo - 1].t + span > T) this.evLo--;
    while (this.evLo < evs.length && evs[this.evLo].t + span <= T) this.evLo++;
    if (t >= 0 && !over) {
      for (let e = this.evLo; e < evs.length && evs[e].t <= T; e++) {
        if (T >= evs[e].t + evs[e].dur) continue;
        for (const r of d.evRunners[e]) this.hlEv[r] = e;
      }
    }

    // 4) 배경과 코스
    this.paintBackdrop(cam, now);
    this.paintCourse(cam);

    // 5) 화면에 보이는 선수만, 뒤쪽 줄부터
    const vis = this.visible;
    vis.length = 0;
    for (let i = 0; i < n; i++) {
      const target = (((i - at + MY_ROW) % ROWS) + ROWS) % ROWS;
      const cur = this.row[i];
      this.row[i] = cur < 0 ? target : cur + (target - cur) * (1 - Math.exp(-dt / 160));
      const x = this.wx[i] - cam;
      if (x > -30 && x < LW + 30) vis.push(i);
    }
    vis.sort((a, b) => this.depth(a) - this.depth(b) || a - b);
    for (const i of vis) this.drawRunner(d, i, t, T, over, now);

    // 6) 먼지 · 충돌 · 별 · 결승 조각
    if (t >= 0) this.drawEffects(d, T);

    // 7) 이름표와 내 표시
    this.drawLabels(race, vis, T, dt, now);

    // 8) 코스 지도와 글자판
    this.paintMap(d, lead);
    this.updateHud(race, t, T, over, lead, now);
    this.updateCaster(race, T, over || t < 0);
    this.updateStory(t);
  }

  /** 내 선수는 크게, 나머지는 줄에 따라 */
  private sizeOf(i: number): number {
    const s = this.rowSize(clamp(this.row[i], 0, ROWS - 1));
    return i === this.me ? s * 1.62 : i === this.at ? s * 1.4 : s;
  }

  private footY(i: number): number {
    return this.rowY(this.row[i]) + (i === this.at ? 0 : hash01(i, 5) * 8 - 4);
  }

  private depth(i: number): number {
    return this.footY(i) + (i === this.me ? 0.5 : 0);
  }

  private drawRunner(d: RaceData, i: number, t: number, T: number, over: boolean, now: number): void {
    const { ctx, pose } = this;
    const x = this.wx[i] - this.cam;
    const y = this.footY(i);
    const s = this.sizeOf(i);
    const h = hash01(i, 3);
    const e = this.hlEv[i];
    const ft = d.finishT[i];
    pose.x = x;
    pose.y = y;
    pose.s = s;
    pose.jersey = this.jersey[i];
    pose.seed = i;
    pose.lean = 0;
    pose.u = 0;
    pose.dur = 0;
    pose.phase = (((this.pos[i] / TRACK) * 1100) / (STRIDE * (0.9 + 0.2 * h))) * Math.PI + h * 6.28;
    if (i === this.me) this.paintSpot(x, y, s, now);
    else if (e >= 0) this.paintRing(x, y, s, HIGHLIGHT_COLORS[d.events[e].color % HIGHLIGHT_COLORS.length]);

    if (t < 0) {
      pose.pose = POSE_STAND;
      pose.amp = 0;
      pose.phase = h * 6;
      pose.y -= Math.abs(Math.sin(now * 0.006 + h * 9)) * 0.05 * s;
    } else if (ft <= T) {
      const since = T - ft;
      pose.pose = since < RUNOUT_MS ? POSE_RUN : POSE_CHEER;
      pose.amp = since < RUNOUT_MS ? 1 - since / RUNOUT_MS : 0;
      pose.phase += since * 0.008;
      pose.u = pose.pose === POSE_CHEER ? now : 0; // 완주한 선수는 시상을 기다리는 동안에도 만세
    } else if (over) {
      pose.pose = POSE_STAND;
      pose.amp = 0;
      pose.phase = h * 6;
    } else if (e >= 0) {
      const ev = d.events[e];
      const kind = d.evKind[e];
      pose.u = T - ev.t;
      pose.dur = ev.dur;
      pose.amp = 1;
      pose.pose = kind === EV_FALL ? POSE_FALL : kind === EV_CRASH ? POSE_DAZED : kind === EV_SCUFFLE ? POSE_SCUFFLE : POSE_RUN;
      if (kind === EV_BOOST) {
        pose.lean = 0.16;
        paintSpeedLines(ctx, x, y, s, pose.u, HIGHLIGHT_COLORS[ev.color % HIGHLIGHT_COLORS.length]);
      } else if (kind === EV_SLOW) pose.lean = 0.2;
    } else {
      const v = d.segs[i][d.cursor[i] * 3 + 2];
      pose.pose = v > 0 ? POSE_RUN : POSE_STAND;
      pose.amp = v > 0 ? 1 : 0;
      if (v > 0) paintTrail(ctx, x, y, s, clamp((v / PACE_REF - 0.7) / 0.6, 0, 1));
    }
    paintRunner(ctx, pose);
    if (e >= 0 && d.evKind[e] === EV_SLOW) paintSweat(ctx, x, y, s, T - d.events[e].t);
  }

  private drawEffects(d: RaceData, T: number): void {
    const { ctx, cam } = this;
    const evs = d.events;
    for (let e = this.evLo; e < evs.length && evs[e].t <= T; e++) {
      const ev = evs[e];
      const kind = d.evKind[e];
      const rs = d.evRunners[e];
      if (kind === EV_BOOST || kind === EV_SLOW || rs.length === 0) continue;
      const u = T - ev.t;
      if (u >= ev.dur + 980) continue;
      // 부딪힌 둘이 휴대폰에서는 떨어진 줄에 있을 수 있어, 각자 자리에 먼지를 피웁니다.
      rs.forEach((r, j) => {
        const x = this.wx[r] - cam;
        if (x < -60 || x > LW + 60) return;
        const y = this.footY(r);
        const s = this.sizeOf(r);
        paintDust(ctx, kind === EV_FALL ? x + s * 0.45 : x, y, s, u, ev.dur, ev.id * 31 + 7 + j, kind === EV_FALL ? 1 : 1.2);
        if (u >= ev.dur) return;
        if (kind === EV_CRASH) paintImpact(ctx, x, y - s * 0.6, s, u);
        if (kind === EV_FALL && u > 260 && u < ev.dur - 300) paintDizzy(ctx, x + s * 0.85, y - s * 0.42, s, u);
        if (kind === EV_CRASH && u > 150 && u < ev.dur - 200) paintDizzy(ctx, x + s * 0.02, y - s * 1.18, s, u + j * 400);
      });
    }
    const gate = worldX(TRACK) - cam;
    if (gate < -80 || gate > LW + 80) return;
    for (let i = 0; i < d.n; i++) {
      const ft = d.finishT[i];
      if (ft <= T && T - ft < 1500) paintFinishBurst(ctx, gate, this.footY(i) - this.sizeOf(i) * 0.5, this.sizeOf(i), T - ft, i === this.me || d.place[i] === 1, i);
    }
  }

  // ───────────── 이름표 ─────────────

  private drawLabels(race: LoadedRace, vis: number[], T: number, dt: number, now: number): void {
    const { ctx, cam, at, me } = this;
    const d = race.data;
    const boxes = this.boxes;
    boxes.length = 0;
    // 내 이름표 자리를 먼저 비워 둡니다.
    const tag = me >= 0 ? this.wx[me] - cam : Number.NaN;
    const tagOn = tag > -60 && tag < LW + 60;
    if (tagOn) {
      const s = this.sizeOf(me);
      const top = this.footY(me) - s * 1.16 - 34;
      boxes.push([tag - 48, top, 96, 40 + s]);
    }
    // 따라가는 선수와 가까운 순서로 자리를 차지하고, 겹치는 이름표는 감춥니다.
    const order = [...vis].sort((a, b) => Math.abs(this.wx[a] - this.wx[at]) + Math.abs(this.row[a] - MY_ROW) * 18 - (Math.abs(this.wx[b] - this.wx[at]) + Math.abs(this.row[b] - MY_ROW) * 18));
    const step = Math.min(1, dt / 160);
    for (const i of order) {
      if (i === me) continue;
      const x = this.wx[i] - cam;
      const y = this.footY(i);
      const s = this.sizeOf(i);
      let sp = this.sprites[i];
      if (!sp) sp = this.sprites[i] = makeLabelSprite(race.names[i] ?? '', false, i === at ? 13.5 : 11.5, this.k);
      const lx = x + s * 0.08 - sp.w / 2;
      const ly = y - s * 1.1 - sp.h + 2;
      let free = lx > -10 && lx + sp.w < LW + 10;
      for (let b = 0; free && b < boxes.length; b++) {
        const [bx, by, bw, bh] = boxes[b];
        if (lx < bx + bw && lx + sp.w > bx && ly < by + bh && ly + sp.h > by) free = false;
      }
      if (free) boxes.push([lx - 2, ly - 1, sp.w + 4, sp.h + 2]);
      this.alpha[i] += ((free ? 1 : 0) - this.alpha[i]) * step;
      if (this.alpha[i] > 0.04) {
        ctx.globalAlpha = this.alpha[i];
        ctx.drawImage(sp.canvas, lx, ly, sp.w, sp.h);
        ctx.globalAlpha = 1;
      }
      if (d.finishT[i] <= T && d.place[i] <= 3) paintMedal(ctx, x - s * 0.5, y - s * 0.75, 8, d.place[i]);
    }
    if (tagOn) this.paintMyTag(tag, this.footY(me) - this.sizeOf(me) * 1.16, race.names[me] ?? '', now);
  }

  /** 내 이름표: 장미금 알약 + 아래를 가리키는 꼬리(살짝 까딱임) */
  private paintMyTag(x: number, bottom: number, name: string, now: number): void {
    const { ctx } = this;
    const bob = Math.sin(now * 0.005) * 1.6;
    ctx.font = font(800, 15);
    const w = Math.max(44, ctx.measureText(name).width + 22);
    const h = 25;
    const left = clamp(x - w / 2, 6, LW - 6 - w);
    const top = bottom - h - 9 + bob;
    const g = ctx.createLinearGradient(0, top, 0, top + h);
    g.addColorStop(0, '#fff0e2');
    g.addColorStop(1, '#e0b28f');
    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = 8 * this.k;
    ctx.shadowOffsetY = 2 * this.k;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(left, top, w, h, h / 2);
    ctx.moveTo(x - 6, top + h - 1);
    ctx.lineTo(x + 6, top + h - 1);
    ctx.lineTo(x, top + h + 7);
    ctx.closePath();
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.fillStyle = '#2a0709';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, left + w / 2, top + h / 2 + 0.5);
  }

  /** 내 선수 발밑 조명 */
  private paintSpot(x: number, y: number, s: number, now: number): void {
    const { ctx } = this;
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.005);
    const r = s * 1.5;
    const g = ctx.createRadialGradient(x, y - s * 0.45, 0, x, y - s * 0.45, r);
    g.addColorStop(0, 'rgba(255, 226, 198, 0.5)');
    g.addColorStop(0.5, 'rgba(233, 196, 164, 0.2)');
    g.addColorStop(1, 'rgba(233, 196, 164, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - s * 0.45 - r, r * 2, r * 2);
    ctx.strokeStyle = `rgba(255, 232, 210, ${0.65 + 0.35 * pulse})`;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.ellipse(x, y, s * (0.56 + 0.05 * pulse), s * 0.17, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  private paintRing(x: number, y: number, s: number, color: string): void {
    const { ctx } = this;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y, s * 0.52, s * 0.16, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // ───────────── 배경 ─────────────

  /** 밤하늘 · 전구 줄 · 관중석 · 광고판. 멀수록 천천히 흘러 속도감을 냅니다 */
  private paintBackdrop(cam: number, now: number): void {
    const { ctx } = this;
    const sky = ctx.createLinearGradient(0, 0, 0, HORIZON);
    sky.addColorStop(0, '#16040a');
    sky.addColorStop(1, '#4a0f14');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, LW, HORIZON + 2);
    const glow = ctx.createRadialGradient(LW * 0.62, HORIZON, 10, LW * 0.62, HORIZON, 230);
    glow.addColorStop(0, 'rgba(226, 57, 44, 0.42)');
    glow.addColorStop(1, 'rgba(226, 57, 44, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, LW, HORIZON + 2);

    // 전구 줄 두 가닥
    for (let g = 0; g < 2; g++) {
      const speed = 0.16 + g * 0.1;
      const gap = 132 + g * 34;
      const y0 = 12 + g * 15;
      const off = (((cam * speed) % gap) + gap) % gap;
      ctx.strokeStyle = 'rgba(255, 226, 198, 0.2)';
      ctx.lineWidth = 1;
      for (let x = -off - gap; x < LW + gap; x += gap) {
        ctx.beginPath();
        ctx.moveTo(x, y0);
        ctx.quadraticCurveTo(x + gap / 2, y0 + 20, x + gap, y0);
        ctx.stroke();
        for (let b = 0; b <= 5; b++) {
          const q = b / 6;
          const by = y0 + 40 * q * (1 - q) + 2;
          const on = 0.55 + 0.45 * Math.sin(now * 0.002 + b * 2.1 + g);
          ctx.globalAlpha = 0.25 * on;
          ctx.fillStyle = '#ffcf9e';
          ctx.beginPath();
          ctx.arc(x + gap * q, by, 5.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 0.7 + 0.3 * on;
          ctx.fillStyle = '#fff0dc';
          ctx.beginPath();
          ctx.arc(x + gap * q, by, 1.7, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }

    this.crowd ??= makeCrowd(this.k);
    this.tile(this.crowd, CROWD_W, HORIZON - 50, 40, cam * 0.55);
    this.board ??= makeBoard(this.title, this.k);
    this.tile(this.board, this.board.width / this.k, HORIZON - 14, 16, cam * 0.96);
  }

  private tile(img: HTMLCanvasElement, w: number, y: number, h: number, scroll: number): void {
    const off = ((scroll % w) + w) % w;
    for (let x = -off; x < LW; x += w) this.ctx.drawImage(img, x, y, w + 0.5, h);
  }

  private paintCourse(cam: number): void {
    const { ctx } = this;
    const top = HORIZON;
    const bottom = this.lh - this.mapH;
    const g = ctx.createLinearGradient(0, top, 0, bottom);
    g.addColorStop(0, '#3b0c11');
    g.addColorStop(1, '#6d1a1e');
    ctx.fillStyle = g;
    ctx.fillRect(0, top, LW, bottom - top);
    // 빠르게 흘러가는 바닥 띠
    const band = 190;
    const first = Math.floor(cam / band);
    ctx.fillStyle = 'rgba(255, 236, 220, 0.035)';
    for (let b = first; b * band - cam < LW; b++) if (b % 2 === 0) ctx.fillRect(b * band - cam, top, band, bottom - top);
    // 줄
    ctx.strokeStyle = 'rgba(255, 236, 220, 0.13)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let r = 0; r < ROWS; r++) {
      const y = Math.round(this.rowY(r) + 5) + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(LW, y);
    }
    ctx.stroke();
    // 눈금
    ctx.fillStyle = 'rgba(255, 236, 220, 0.28)';
    const tick = 62;
    for (let k = Math.floor(cam / tick); k * tick - cam < LW; k++) {
      ctx.fillRect(k * tick - cam, top + 2, 2, k % 4 === 0 ? 9 : 5);
      ctx.fillRect(k * tick - cam, bottom - (k % 4 === 0 ? 11 : 7), 2, k % 4 === 0 ? 9 : 5);
    }

    // 거리 표지판
    for (const [km, label] of KM_MARKS) {
      const x = worldX((km / 42.195) * TRACK) - cam;
      if (x < -50 || x > LW + 50) continue;
      ctx.fillStyle = 'rgba(255, 240, 226, 0.4)';
      ctx.fillRect(x - 1, top, 2, bottom - top);
      ctx.fillStyle = '#f4dcc6';
      ctx.beginPath();
      ctx.roundRect(x - 22, top - 25, 44, 21, 5);
      ctx.fill();
      ctx.fillStyle = '#3a0b0e';
      ctx.font = font(800, 13);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x, top - 14);
    }
    const start = -cam;
    if (start > -20 && start < LW + 20) {
      ctx.fillStyle = 'rgba(255, 244, 232, 0.9)';
      ctx.fillRect(start - 2.5, top, 5, bottom - top);
      this.paintGate(start, '출발');
    }
    const finish = worldX(TRACK) - cam;
    if (finish > -60 && finish < LW + 60) {
      const q = 7;
      for (let r = 0, y = top; y < bottom; r++, y += q) {
        const hh = Math.min(q, bottom - y);
        ctx.fillStyle = r % 2 ? '#1b0507' : CREAM;
        ctx.fillRect(finish - q, y, q, hh);
        ctx.fillStyle = r % 2 ? CREAM : '#1b0507';
        ctx.fillRect(finish, y, q, hh);
      }
      this.paintGate(finish, '결승');
    }
  }

  private paintGate(x: number, label: string): void {
    const { ctx } = this;
    const top = HORIZON - 46;
    ctx.fillStyle = '#8f141a';
    ctx.fillRect(x - 3, top + 12, 6, 46);
    const g = ctx.createLinearGradient(0, top, 0, top + 26);
    g.addColorStop(0, '#fff0e2');
    g.addColorStop(1, '#d9a884');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(x - 36, top, 72, 26, 7);
    ctx.fill();
    ctx.fillStyle = '#3a0b0e';
    ctx.font = font(800, 15);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, top + 13.5);
  }

  /** 아래 코스 지도: 모두의 위치는 작은 점, 선두와 나는 크게 */
  private paintMap(d: RaceData, lead: number): void {
    const { ctx, me } = this;
    const top = this.lh - this.mapH;
    const x0 = 20;
    const w = LW - x0 * 2;
    const y = top + 25;
    ctx.fillStyle = '#1b0507';
    ctx.fillRect(0, top, LW, MAP_H);
    ctx.fillStyle = 'rgba(255, 236, 220, 0.16)';
    ctx.beginPath();
    ctx.roundRect(x0, y - 2.5, w, 5, 2.5);
    ctx.fill();
    ctx.font = font(600, 9.5);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    for (const [km, label] of KM_MARKS) {
      const x = x0 + (km / 42.195) * w;
      ctx.fillStyle = 'rgba(255, 236, 220, 0.35)';
      ctx.fillRect(x - 0.5, y - 5, 1, 10);
      ctx.fillStyle = 'rgba(220, 198, 182, 0.65)';
      ctx.fillText(label, x, top + 41);
    }
    ctx.fillStyle = 'rgba(255, 226, 198, 0.34)';
    for (let i = 0; i < d.n; i++) {
      if (i === me || i === lead) continue;
      ctx.beginPath();
      ctx.arc(x0 + (this.pos[i] / TRACK) * w, y + (hash01(i, 21) - 0.5) * 6, 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
    const flag = x0 + (this.pos[lead] / TRACK) * w;
    ctx.fillStyle = '#ff6b5e';
    ctx.beginPath();
    ctx.arc(flag, y, 3.6, 0, Math.PI * 2);
    ctx.fill();
    if (me >= 0) {
      const x = x0 + (this.pos[me] / TRACK) * w;
      ctx.fillStyle = GOLD;
      ctx.strokeStyle = '#1b0507';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = CREAM;
      ctx.font = font(800, 11);
      ctx.fillText('나', x, top + 14);
      if (Math.abs(flag - x) > 26) {
        ctx.fillStyle = '#ff9a8f';
        ctx.fillText('선두', flag, top + 14);
      }
    } else {
      ctx.fillStyle = '#ff9a8f';
      ctx.font = font(800, 11);
      ctx.fillText('선두', flag, top + 14);
    }
  }

  // ───────────── 순위 · 글자판 ─────────────

  /** a가 b보다 앞 순위인지(발표용 화면 리더보드와 같은 기준) */
  private ahead(d: RaceData, a: number, b: number, T: number): boolean {
    const fa = d.finishT[a] <= T;
    const fb = d.finishT[b] <= T;
    if (fa !== fb) return fa;
    const ka = fa ? d.finishT[a] : -this.pos[a];
    const kb = fb ? d.finishT[b] : -this.pos[b];
    return ka !== kb ? ka < kb : d.place[a] < d.place[b];
  }

  private leader(d: RaceData, T: number): number {
    let best = 0;
    for (let i = 1; i < d.n; i++) if (this.ahead(d, i, best, T)) best = i;
    return best;
  }

  private updateHud(race: LoadedRace, t: number, T: number, over: boolean, lead: number, now: number): void {
    if (now - this.hudAt < HUD_MS) return;
    this.hudAt = now;
    const d = race.data;
    const { me, pos, order } = this;
    order.sort((x, y) => (this.ahead(d, x, y, T) ? -1 : 1));
    const rank = me >= 0 ? order.indexOf(me) + 1 : 0;
    const { ranks } = this;
    if (ranks.length && t < ranks[ranks.length - 1].t) ranks.length = 0; // 시계를 다시 맞췄거나 새 경기
    ranks.push({ t, rank });
    while (ranks.length > 1 && ranks[1].t <= t - TREND_MS) ranks.shift();
    const from = me >= 0 ? clamp(rank - 2, 0, Math.max(0, d.n - 3)) : 0;
    const base = pos[me >= 0 ? me : lead];
    const rows = order.slice(from, from + (me >= 0 ? 3 : 5)).map((i, j): HudRow => ({
      i,
      name: race.names[i] ?? '',
      rank: from + j + 1,
      gap: pos[i] - base,
      finishT: d.finishT[i] <= T ? d.finishT[i] : null,
      me: i === me,
    }));
    this.hud.set({
      t,
      over,
      rank,
      trend: t > TREND_MS * 2 && !over ? ranks[0].rank - rank : 0,
      n: d.n,
      pos: base,
      finishT: me >= 0 && d.finishT[me] <= T ? d.finishT[me] : null,
      lead: race.names[lead] ?? '',
      toLead: pos[lead] - base,
      rows,
    });
  }

  private updateCaster(race: LoadedRace, T: number, off: boolean): void {
    const caps = race.data.captions;
    let pick = -1;
    if (!off) for (let c = 0; c < caps.length && caps[c].t <= T; c++) if (T < caps[c].t + caps[c].dur) pick = c;
    if (pick === this.casterKey) return;
    this.casterKey = pick;
    if (pick < 0) return this.caster.set(null);
    const cap = caps[pick];
    const refs = race.data.capRunners[pick];
    this.caster.set({
      key: pick,
      parts: splitCaption(cap.text, cap.r),
      names: [...refs].map((i) => race.names[i] ?? ''),
      mine: this.me < 0 ? -1 : refs.indexOf(this.me),
      color: HIGHLIGHT_COLORS[cap.color % HIGHLIGHT_COLORS.length],
    });
  }

  private updateStory(t: number): void {
    let item: StoryItem | null = null;
    for (const s of this.stories) if (t >= s.t && t < s.t + s.dur) item = s;
    this.story.set(item);
  }

  private updateCountdown(t: number): void {
    let label: string | null = null;
    if (t < -MARATHON.countdownMs - 400) label = null;
    else if (t < -3000) label = '제자리에';
    else if (t < 0) label = String(Math.ceil(-t / 1000));
    else if (t < 1100) label = '출발!';
    this.countdown.set(label);
  }
}

// ───────────── 미리 그려 두고 되풀이해 붙이는 배경 조각 ─────────────

const CROWD_W = 360;

/** 관중석: 두 줄로 선 사람들과 흔드는 응원봉 */
function makeCrowd(k: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.round(CROWD_W * k);
  c.height = Math.round(40 * k);
  const g = c.getContext('2d')!;
  g.scale(c.width / CROWD_W, k);
  const tones = [
    ['#2c070b', '#340a0e', '#26060a'],
    ['#48101a', '#54141b', '#3d0c12'],
  ];
  for (let r = 0; r < 2; r++) {
    const gap = 15;
    for (let j = 0; j < CROWD_W / gap; j++) {
      const x = j * gap + r * 7 + hash01(j, r) * 4;
      const y = 12 + r * 9 + hash01(j, r + 5) * 4;
      g.fillStyle = tones[r][j % 3];
      // 가장자리에서 잘리지 않게 양쪽 끝을 이어 그립니다.
      for (const wrap of [0, CROWD_W, -CROWD_W]) {
        g.beginPath();
        g.arc(x + wrap, y, 5.4, 0, Math.PI * 2);
        g.roundRect(x + wrap - 7.5, y + 4, 15, 30, 6);
        g.fill();
      }
      if (hash01(j, r + 11) > 0.62) {
        const lit = ['#ffd9b0', '#ff8f7d', '#ffeeda'][j % 3];
        g.strokeStyle = lit;
        g.lineWidth = 2;
        g.lineCap = 'round';
        const lean = (hash01(j, r + 13) - 0.5) * 8;
        g.beginPath();
        g.moveTo(x + 5, y + 2);
        g.lineTo(x + 5 + lean, y - 9);
        g.stroke();
      }
    }
  }
  return c;
}

/** 코스 옆 광고판: 행사 이름이 되풀이됩니다 */
function makeBoard(title: string, k: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  const text = title || 'RUN';
  g.font = font(700, 10.5);
  const w = Math.max(120, Math.ceil(g.measureText(text).width + 64));
  c.width = Math.round(w * k);
  c.height = Math.round(16 * k);
  g.scale(c.width / w, k);
  const fill = g.createLinearGradient(0, 0, 0, 16);
  fill.addColorStop(0, '#a3191f');
  fill.addColorStop(1, '#6a0b11');
  g.fillStyle = fill;
  g.fillRect(0, 0, w, 16);
  g.fillStyle = 'rgba(255, 226, 198, 0.75)';
  g.fillRect(0, 0, w, 1);
  g.fillRect(0, 15, w, 1);
  g.font = font(700, 10.5);
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillStyle = '#ffe9d5';
  g.fillText(text, 32, 8.6);
  g.fillStyle = 'rgba(255, 233, 213, 0.6)';
  g.save();
  g.translate(16, 8);
  g.rotate(Math.PI / 4);
  g.fillRect(-3, -3, 6, 6);
  g.restore();
  return c;
}
