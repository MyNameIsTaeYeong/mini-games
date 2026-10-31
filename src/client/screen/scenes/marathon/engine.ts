// 마라톤 재생기: requestAnimationFrame 하나로 코스 · 선수 · 효과 · 이름표를 그리고, 리더보드 · 자막 · 카운트다운 값을 오버레이에 넘깁니다.
// 화면에 보이는 모든 것은 경기 시각 t(= 서버 시각 − 출발 시각)에서 계산하므로, 새로고침해도 같은 순간에는 같은 장면이 나옵니다.
import type { MarathonCaption, ScreenMarathon, ScreenPerson } from '../../../../shared/types.ts';
import { TRACK } from '../../../../shared/marathon.ts';
import { MARATHON } from '../../../../shared/timing.ts';
import { serverNow } from '../../../lib/realtime.ts';
import { sfx } from '../../sfx.ts';
import { layoutCaptions, type CapPlace } from './captionLayout.ts';
import { font, loadGlyphs } from './fonts.ts';
import {
  COURSE,
  FIELD_X1,
  RUNOUT,
  RUNOUT_MS,
  SIDE,
  STAGE_H,
  STAGE_W,
  START_X,
  BOARD_ROWS,
  boardBottom,
  corralX,
  finishScreenX,
  laneMetrics,
  screenX,
  VIEW_SPAN,
  type LaneMetrics,
} from './geometry.ts';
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
  paintBigLabel,
  paintCourse,
  paintCourseMarks,
  paintDizzy,
  paintDust,
  paintFinishBurst,
  paintHighlight,
  paintImpact,
  paintLanes,
  paintMedal,
  paintRunner,
  paintSpeedLines,
  paintSweat,
  paintTrail,
  type LabelSprite,
} from './paint.ts';
import { Store } from './store.ts';
import { EV_BOOST, EV_CRASH, EV_FALL, EV_SCUFFLE, EV_SLOW, cameraAt, formatKm, formatRaceTime, posAt, prepareRace, raceKey, upperBound, type RaceData } from './timeline.ts';
import { HIGHLIGHT_COLORS } from '../../../../shared/timing.ts';

export interface BoardRow {
  key: string;
  name: string;
  again: boolean;
  rank: number;
  done: boolean;
  text: string;
  color: number;
}

export interface BoardState {
  rows: BoardRow[];
  final: boolean;
}

export interface CaptionItem {
  key: number;
  caption: MarathonCaption;
  place: CapPlace;
  names: string[];
  age: number;
}

const STRIDE = 6.4; // 화면에서 이만큼 움직이면 다리가 한 번 휘젓습니다(무대 px)
const POP_MS = 520;
const POP_LABEL_MS = 2600;
const BOARD_FROM_MS = 1500; // 출발 직후(모두 0에 있을 때)에는 순위를 보이지 않습니다.
const LABEL_DIM = 0.2;
const DUST_TAIL = 980;
const BEEPS = [-3000, -2000, -1000];
/** 바람 줄 굵기 기준 속도(서버 기본 페이스: 약 62초에 완주) */
const PACE_REF = TRACK / 62_000;

type Mode = 'course' | 'corral' | 'race';

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const easeOut = (p: number) => 1 - (1 - p) * (1 - p);
const easeInOut = (p: number) => (p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2);

/** 경기 타임라인의 줄 순서(= 참가 순서)에 맞춘 선수 목록 */
function inRaceOrder(list: ScreenPerson[], order: { id: string }[]): ScreenPerson[] {
  if (list.length === order.length && list.every((p, i) => p.id === order[i].id)) return list;
  const byId = new Map(list.map((p) => [p.id, p]));
  return order.map((r) => byId.get(r.id) ?? { id: r.id, name: '', again: false });
}

declare global {
  interface Window {
    __mara?: { freezeT: number | null; frames: number; drawMs: number; t: number; engine: MarathonEngine };
  }
}

export class MarathonEngine {
  readonly board = new Store<BoardState | null>(null);
  readonly captions = new Store<CaptionItem[]>([]);
  readonly countdown = new Store<string | null>(null);
  /** 경기 시간 표시(초가 바뀔 때만) */
  readonly clock = new Store<string>('');

  private bg: HTMLCanvasElement;
  private fg: HTMLCanvasElement;
  private bctx: CanvasRenderingContext2D;
  private ctx: CanvasRenderingContext2D;
  private k = 1;
  private bgDirty = true;
  private raf = 0;
  private alive = true;
  private frameNo = 0;
  private lastNow = 0;

  private round: ScreenMarathon | null = null;
  private mode: Mode = 'course';
  private slots = 6;

  // 줄 순서대로의 선수 정보
  private ids: string[] = [];
  private persons: ScreenPerson[] = [];
  private jersey = new Uint8Array(0);
  private seenAt = new Float64Array(0);
  private popColor = new Int8Array(0);
  private popSounded = new Uint8Array(0);
  private sprites: (LabelSprite | null)[] = [];
  private spriteFont = 0;
  private spriteK = 0;
  private fontVersion = 0;
  private spriteVersion = -1;
  private labelAlpha = new Float32Array(0);
  private sx = new Float32Array(0);
  private sy = new Float32Array(0);
  private pos = new Float64Array(0);
  private hl = new Int8Array(0);
  private hlFrom = new Float64Array(0);
  private hlEv = new Int16Array(0);
  private order = new Int16Array(0);
  private seeded = false;
  private nextPopAt = 0;
  private lastJoinSound = 0;

  private nEff = 1;
  private m: LaneMetrics = laneMetrics(1);

  // 경기
  private data: RaceData | null = null;
  private layout: CapPlace[] | null = null;
  private layoutFor = '';
  private evLo = 0;
  private capLo = 0;
  private visibleCaps = new Int16Array(16);
  private visibleCount = -1;
  private top = new Int16Array(BOARD_ROWS);
  private boardKey = '';
  private boardOrderKey = '';
  private boardAt = 0;
  private prevT: number | null = null;
  private sndEv = 0;
  private lastThud = 0;
  private lastBoost = 0;
  private lastWhoosh = 0;
  private sndCap = 0;
  private countdownLabel: string | null = null;
  private clockSec = -2;

  // 큰 이름표 배치용(최대 24개)
  private bigIdx = new Int16Array(24);
  private bigX = new Float32Array(24);
  private bigY = new Float32Array(24);
  private bigW = new Float32Array(24);
  private bigH = new Float32Array(24);
  private bigWidthCache = new Map<string, number>();
  private pose = newPose();
  private measureCtx: CanvasRenderingContext2D;
  private measureCache = new Map<string, number>();

  constructor(bg: HTMLCanvasElement, fg: HTMLCanvasElement) {
    this.bg = bg;
    this.fg = fg;
    this.bctx = bg.getContext('2d')!;
    this.ctx = fg.getContext('2d')!;
    this.measureCtx = document.createElement('canvas').getContext('2d')!;
    if (import.meta.env.DEV) window.__mara = { freezeT: window.__mara?.freezeT ?? null, frames: 0, drawMs: 0, t: 0, engine: this };
    // 웹 글꼴이 늦게 도착하면 이름표 · 자막 폭을 다시 잽니다.
    document.fonts?.addEventListener?.('loadingdone', this.onFonts);
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy(): void {
    this.alive = false;
    cancelAnimationFrame(this.raf);
    document.fonts?.removeEventListener?.('loadingdone', this.onFonts);
  }

  private onFonts = () => {
    this.fontVersion++;
    this.measureCache.clear();
    this.bigWidthCache.clear();
    this.bgDirty = true;
    if (this.data) this.layoutFor = '';
  };

  /** 화면이 다시 그려질 때마다(서버 뷰가 바뀔 때마다) 불립니다. 같은 경기면 다시 계산하지 않습니다 */
  setRound(round: ScreenMarathon): void {
    this.round = round;
    this.slots = Math.max(1, Math.min(6, round.slots || 3));
    const stage = round.stage;
    this.mode = stage === 'setup' ? 'course' : (stage === 'racing' || stage === 'finished' || stage === 'result') && round.race ? 'race' : 'corral';
    this.syncRunners(round.race ? inRaceOrder(round.runners, round.race.runners) : round.runners);
    if (round.race && (!this.data || this.data.key !== raceKey(round.race))) {
      this.data = prepareRace(round.race);
      this.layout = null;
      this.layoutFor = '';
      this.evLo = 0;
      this.capLo = 0;
      this.prevT = null;
      this.visibleCount = -1;
      this.boardKey = '';
      this.boardOrderKey = '';
    }
    if (!round.race && this.data) {
      this.data = null;
      this.layout = null;
    }
  }

  private syncRunners(list: ScreenPerson[]): void {
    const now = performance.now();
    const same = list.length === this.ids.length && list.every((p, i) => p.id === this.ids[i]);
    if (same) {
      // 이름 · 또? 표시만 바뀌었을 수 있음
      for (let i = 0; i < list.length; i++) {
        const prev = this.persons[i];
        if (prev.name !== list[i].name || prev.again !== list[i].again) this.sprites[i] = null;
      }
      this.persons = list;
      return;
    }
    const n = list.length;
    const old = new Map(this.ids.map((id, i) => [id, i]));
    const jersey = new Uint8Array(n);
    const seenAt = new Float64Array(n);
    const popColor = new Int8Array(n);
    const popSounded = new Uint8Array(n);
    const sprites: (LabelSprite | null)[] = new Array(n).fill(null);
    const labelAlpha = new Float32Array(n);
    let fresh = 0;
    for (let i = 0; i < n; i++) {
      const p = list[i];
      const j = old.get(p.id);
      jersey[i] = jerseyOf(p.id);
      if (j !== undefined) {
        seenAt[i] = this.seenAt[j];
        popColor[i] = this.popColor[j];
        popSounded[i] = this.popSounded[j];
        const prev = this.persons[j];
        sprites[i] = prev && prev.name === p.name && prev.again === p.again ? this.sprites[j] : null;
        labelAlpha[i] = this.labelAlpha[j];
      } else if (!this.seeded || this.mode !== 'corral') {
        // 처음 그릴 때 이미 있던 선수는 등장 연출 없이 바로 보입니다.
        seenAt[i] = -1e12;
        popSounded[i] = 1;
        labelAlpha[i] = 1;
      } else {
        // 한꺼번에 여러 명이 들어와도 한 명씩 차례로 나타나게 조금씩 늦춥니다.
        const at = Math.max(now, this.nextPopAt);
        seenAt[i] = at;
        this.nextPopAt = at + Math.max(70, 260 - fresh * 25);
        popColor[i] = (jerseyOf(p.id) + i) % HIGHLIGHT_COLORS.length;
        fresh++;
      }
    }
    this.seeded = true;
    this.ids = list.map((p) => p.id);
    this.persons = list;
    this.jersey = jersey;
    this.seenAt = seenAt;
    this.popColor = popColor;
    this.popSounded = popSounded;
    this.sprites = sprites;
    this.labelAlpha = labelAlpha;
    this.sx = new Float32Array(n);
    this.sy = new Float32Array(n);
    this.pos = new Float64Array(n);
    this.hl = new Int8Array(n);
    this.hlFrom = new Float64Array(n);
    this.hlEv = new Int16Array(n);
    this.order = Int16Array.from({ length: n }, (_, i) => i);
    if (this.nEff < 1 || this.frameNo === 0) this.nEff = Math.max(1, n);
    // 새 이름 글자를 불러 두고, 오면 이름표를 다시 그립니다.
    void loadGlyphs(list.map((p) => p.name).join('') + '0123456789또?').then((changed) => {
      if (changed && this.alive) this.onFonts();
    });
  }

  // ───────────────────────────── 루프 ─────────────────────────────

  private frame = (now: number) => {
    if (!this.alive) return;
    this.raf = requestAnimationFrame(this.frame);
    const dt = this.lastNow ? clamp(now - this.lastNow, 0, 100) : 16;
    this.lastNow = now;
    if (this.frameNo++ % 30 === 0) this.checkSize();
    const round = this.round;
    if (!round || !this.fg.width) return;
    // 시상대가 덮고 있으면 가끔만 그립니다.
    if (round.stage === 'result' && this.frameNo % 30 !== 1) return;
    const t0 = import.meta.env.DEV ? performance.now() : 0;

    if (this.bgDirty) {
      paintCourse(this.bctx, this.k);
      this.bgDirty = false;
    }

    // 참가 인원이 늘면 줄 간격이 부드럽게 바뀝니다.
    const n = this.ids.length;
    const target = Math.max(1, n);
    const diff = target - this.nEff;
    this.nEff = Math.abs(diff) < 0.02 ? target : this.nEff + diff * (1 - Math.exp(-dt / 160));
    laneMetrics(this.nEff, this.m);
    this.refreshSprites();

    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.fg.width, this.fg.height);
    ctx.setTransform(this.k, 0, 0, this.k, 0, 0);

    if (this.mode === 'race' && this.data) {
      this.drawRace(now, dt); // 카메라 위치를 정한 뒤 코스 표시 · 줄부터 그립니다
    } else {
      paintCourseMarks(ctx, 0);
      paintLanes(ctx, this.m, n);
      if (this.mode === 'corral') this.drawCorral(now, dt);
      else this.clearOverlays();
    }

    if (import.meta.env.DEV && window.__mara) {
      const stats = window.__mara;
      stats.frames++;
      stats.drawMs = stats.drawMs * 0.95 + (performance.now() - t0) * 0.05;
    }
  };

  private clearOverlays(): void {
    this.board.set(null);
    if (this.captions.get().length) this.captions.set([]);
    this.countdown.set(null);
  }

  private checkSize(): void {
    const rect = this.fg.getBoundingClientRect();
    if (!rect.width) return;
    const dpr = window.devicePixelRatio || 1;
    const k = clamp((rect.width * dpr) / STAGE_W, 0.25, 2);
    const w = Math.round(STAGE_W * k);
    const h = Math.round(STAGE_H * k);
    if (w === this.fg.width && h === this.fg.height) return;
    this.fg.width = this.bg.width = w;
    this.fg.height = this.bg.height = h;
    this.k = w / STAGE_W;
    this.bgDirty = true;
  }

  private refreshSprites(): void {
    const px = Math.round(this.m.labelFont * 2) / 2;
    if (px !== this.spriteFont || this.k !== this.spriteK || this.fontVersion !== this.spriteVersion) {
      this.spriteFont = px;
      this.spriteK = this.k;
      this.spriteVersion = this.fontVersion;
      for (let i = 0; i < this.sprites.length; i++) this.sprites[i] = null;
    }
    for (let i = 0; i < this.sprites.length; i++) {
      if (!this.sprites[i]) {
        const p = this.persons[i];
        this.sprites[i] = makeLabelSprite(p.name, p.again, px, this.k);
      }
    }
  }

  // ───────────────────────────── 출발 대기 ─────────────────────────────

  private drawCorral(now: number, dt: number): void {
    const n = this.ids.length;
    const m = this.m;
    const s0 = m.charH;
    const pose = this.pose;
    this.hl.fill(-1);
    this.clearOverlays();
    for (let i = 0; i < n; i++) {
      const u = now - this.seenAt[i];
      this.sx[i] = corralX(m, i);
      this.sy[i] = m.first + i * m.gap;
      if (u < 0) continue;
      if (!this.popSounded[i]) {
        this.popSounded[i] = 1;
        if (now - this.lastJoinSound > 160 && u < 400) {
          this.lastJoinSound = now;
          sfx.play('join', { gain: 0.7 });
        }
      }
      if (u < POP_LABEL_MS) {
        this.hl[i] = this.popColor[i];
        this.hlFrom[i] = this.seenAt[i];
      }
    }
    // 하이라이트(새로 들어온 선수)
    for (let i = 0; i < n; i++) {
      if (this.hl[i] < 0) continue;
      const u = now - this.seenAt[i];
      const pop = this.popScale(u);
      paintHighlight(this.ctx, this.sx[i], this.sy[i], s0 * pop, this.hl[i], 0.5 + 0.5 * Math.sin(now * 0.008));
    }
    for (let i = 0; i < n; i++) {
      const u = now - this.seenAt[i];
      if (u < 0) continue;
      const pop = this.popScale(u);
      const h = hash01(i, 17);
      // 제자리 뛰기 · 숨 고르기(가끔 폴짝)
      const cycle = ((now + h * 5200) % 5200) / 5200;
      const hop = cycle < 0.09 ? Math.sin((cycle / 0.09) * Math.PI) * 0.14 * s0 : 0;
      const breathe = Math.sin(now * 0.004 + h * 10) * 0.012 * s0;
      pose.x = this.sx[i];
      pose.y = this.sy[i] - hop - (pop < 1 ? (1 - pop) * 0.3 * s0 : 0) + breathe;
      pose.s = s0 * pop;
      pose.phase = h * 6;
      pose.amp = 0;
      pose.pose = POSE_STAND;
      pose.lean = 0;
      pose.jersey = this.jersey[i];
      pose.seed = i;
      pose.u = 0;
      pose.dur = 0;
      this.ctx.globalAlpha = Math.min(1, u / 120);
      paintRunner(this.ctx, pose);
      this.ctx.globalAlpha = 1;
    }
    this.drawLabels(dt, false, now);
  }

  private popScale(u: number): number {
    if (u >= POP_MS) return 1;
    if (u <= 0) return 0.01;
    const p = u / POP_MS;
    // 0 → 1.22 → 0.94 → 1
    if (p < 0.45) return 0.01 + 1.21 * easeOut(p / 0.45);
    if (p < 0.75) return 1.22 - 0.28 * ((p - 0.45) / 0.3);
    return 0.94 + 0.06 * ((p - 0.75) / 0.25);
  }

  // ───────────────────────────── 경기 ─────────────────────────────

  private drawRace(now: number, dt: number): void {
    const d = this.data!;
    const round = this.round!;
    const m = this.m;
    const s0 = m.charH;
    const ctx = this.ctx;
    const n = Math.min(d.n, this.ids.length);
    let t = serverNow() - d.race.startAt;
    if (import.meta.env.DEV && window.__mara) {
      if (window.__mara.freezeT !== null) t = window.__mara.freezeT;
      window.__mara.t = t;
    }
    const finished = round.stage !== 'racing' || t >= d.race.durationMs;
    const T = clamp(t, 0, d.race.durationMs);

    this.ensureLayout();
    this.sounds(t);
    this.updateCountdown(t);
    const sec = t < 0 ? -1 : Math.floor(T / 1000);
    if (sec !== this.clockSec) {
      this.clockSec = sec;
      this.clock.set(sec < 0 ? '' : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`);
    }

    // 1) 위치 · 자세
    this.hl.fill(-1);
    this.hlEv.fill(-1);
    const evs = d.events;
    const evSpan = d.maxEvDur + DUST_TAIL;
    while (this.evLo > 0 && evs[this.evLo - 1].t + evSpan > T) this.evLo--;
    while (this.evLo < evs.length && evs[this.evLo].t + evSpan <= T) this.evLo++;
    if (t >= 0 && !finished) {
      for (let e = this.evLo; e < evs.length && evs[e].t <= T; e++) {
        const ev = evs[e];
        if (T >= ev.t + ev.dur) continue;
        const rs = d.evRunners[e];
        for (let j = 0; j < rs.length; j++) {
          const r = rs[j];
          if (ev.t >= this.hlFrom[r] || this.hl[r] < 0) {
            this.hl[r] = ev.color;
            this.hlFrom[r] = ev.t;
          }
          this.hlEv[r] = e;
        }
      }
    }
    // 자막에 이름이 나온 선수도 자막이 떠 있는 동안 하이라이트
    const caps = d.captions;
    const capSpan = MARATHON.captionMs * 2;
    while (this.capLo > 0 && caps[this.capLo - 1].t + capSpan > T) this.capLo--;
    while (this.capLo < caps.length && caps[this.capLo].t + capSpan <= T) this.capLo++;
    let visible = 0;
    if (!finished && t >= 0) {
      for (let c = this.capLo; c < caps.length && caps[c].t <= T; c++) {
        const cap = caps[c];
        if (T >= cap.t + cap.dur) continue;
        if (visible < this.visibleCaps.length) this.visibleCaps[visible++] = c;
        const rs = d.capRunners[c];
        for (let j = 0; j < rs.length; j++) {
          const r = rs[j];
          if (this.hl[r] < 0 || cap.t > this.hlFrom[r]) {
            this.hl[r] = cap.color;
            this.hlFrom[r] = cap.t;
          }
        }
      }
    }
    this.publishCaptions(visible, T);

    const pose = this.pose;
    const walkF = t < 0 ? easeInOut(clamp((t + MARATHON.countdownMs) / (MARATHON.countdownMs - 900), 0, 1)) : 1;
    // 카메라: 선두를 따라 오른쪽으로(경기 시각만으로 정해져 새로고침해도 같은 화면)
    const cam = t < 0 ? 0 : cameraAt(d, T);
    const finishX = finishScreenX(cam);
    for (let i = 0; i < n; i++) {
      this.sy[i] = m.first + i * m.gap;
      if (t < 0) {
        this.pos[i] = 0;
        this.sx[i] = corralX(m, i) + (START_X - corralX(m, i)) * walkF;
        continue;
      }
      const p = posAt(d, i, T);
      this.pos[i] = p;
      const ft = d.finishT[i];
      this.sx[i] = ft <= T ? finishX + RUNOUT * easeOut(Math.min(1, (T - ft) / RUNOUT_MS)) : screenX(p, cam);
    }
    paintCourseMarks(ctx, cam);
    paintLanes(ctx, m, n, cam);

    // 2) 하이라이트 빛(캐릭터 뒤)
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.009);
    for (let i = 0; i < n; i++) {
      if (this.hl[i] >= 0) paintHighlight(ctx, this.sx[i], this.sy[i], s0, this.hl[i], pulse);
    }

    // 3) 선수(위 줄부터 그려 아래 줄이 앞에 보이게)
    for (let i = 0; i < n; i++) {
      const x = this.sx[i];
      const y = this.sy[i];
      const h = hash01(i, 3);
      pose.x = x;
      pose.y = y;
      pose.s = s0;
      pose.jersey = this.jersey[i];
      pose.seed = i;
      pose.lean = 0;
      pose.u = 0;
      pose.dur = 0;
      const run = t < 0 ? x - START_X : (this.pos[i] / TRACK) * VIEW_SPAN;
      pose.phase = (run / (STRIDE * (0.9 + 0.2 * h))) * Math.PI + h * 6.28;
      const ft = d.finishT[i];
      const e = this.hlEv[i];
      if (t < 0) {
        const moving = walkF < 1;
        pose.pose = moving ? POSE_RUN : POSE_STAND;
        pose.amp = moving ? 0.55 : 0;
      } else if (ft <= T) {
        const since = T - ft;
        if (since < RUNOUT_MS) {
          pose.pose = POSE_RUN;
          pose.amp = 1 - since / RUNOUT_MS;
        } else {
          pose.pose = POSE_CHEER;
          pose.amp = 0;
          pose.u = finished ? 0 : since - RUNOUT_MS;
        }
      } else if (e >= 0) {
        const ev = d.events[e];
        const kind = d.evKind[e];
        pose.u = T - ev.t;
        pose.dur = ev.dur;
        pose.amp = 1;
        pose.pose = kind === EV_FALL ? POSE_FALL : kind === EV_CRASH ? POSE_DAZED : kind === EV_SCUFFLE ? POSE_SCUFFLE : POSE_RUN;
        if (kind === EV_BOOST) {
          pose.lean = 0.16;
          paintSpeedLines(ctx, x, y, s0, pose.u, HIGHLIGHT_COLORS[ev.color % HIGHLIGHT_COLORS.length]);
        } else if (kind === EV_SLOW) pose.lean = 0.2;
      } else {
        pose.pose = POSE_RUN;
        const v = d.segs[i][d.cursor[i] * 3 + 2];
        pose.amp = v > 0 ? 1 : 0;
        if (!pose.amp) pose.pose = POSE_STAND;
        else if (t > 0) paintTrail(ctx, x, y, s0, clamp((v / PACE_REF - 0.7) / 0.6, 0, 1));
      }
      paintRunner(ctx, pose);
      if (e >= 0 && d.evKind[e] === EV_SLOW) paintSweat(ctx, x, y, s0, T - d.events[e].t);
    }

    // 4) 먼지구름 · 충돌 · 별
    if (t >= 0) {
      for (let e = this.evLo; e < evs.length && evs[e].t <= T; e++) {
        const ev = evs[e];
        const kind = d.evKind[e];
        if (kind === EV_BOOST || kind === EV_SLOW) continue;
        const u = T - ev.t;
        if (u >= ev.dur + DUST_TAIL) continue;
        const rs = d.evRunners[e];
        if (rs.length === 0) continue;
        let cx = 0;
        let cy = 0;
        for (let j = 0; j < rs.length; j++) {
          cx += this.sx[rs[j]];
          cy += this.sy[rs[j]];
        }
        cx /= rs.length;
        cy /= rs.length;
        if (kind === EV_FALL) cx += s0 * 0.45;
        paintDust(ctx, cx, cy, s0, u, ev.dur, ev.id * 31 + 7, kind === EV_FALL ? 1 : 1.3);
        if (u < ev.dur) {
          if (kind === EV_CRASH) paintImpact(ctx, cx, cy - s0 * 0.6, s0, u);
          if (kind === EV_FALL && u > 260 && u < ev.dur - 300) paintDizzy(ctx, this.sx[rs[0]] + s0 * 0.85, this.sy[rs[0]] - s0 * 0.42, s0, u);
          if (kind === EV_CRASH && u > 150 && u < ev.dur - 200) {
            for (let j = 0; j < rs.length; j++) paintDizzy(ctx, this.sx[rs[j]] + s0 * 0.02, this.sy[rs[j]] - s0 * 1.18, s0, u + j * 400);
          }
        }
      }
      // 결승 통과 금빛 조각
      for (let i = 0; i < n; i++) {
        const ft = d.finishT[i];
        if (ft <= T && T - ft < 1500 && d.place[i] <= this.slots) paintFinishBurst(ctx, finishX, this.sy[i] - s0 * 0.5, s0, T - ft, d.place[i] === 1, i);
      }
    }

    // 5) 이름표
    this.drawLabels(dt, true, now, t >= 0 ? T : -1);

    // 6) 리더보드
    this.updateBoard(t, T, finished, now);
  }

  // ───────────────────────────── 이름표 ─────────────────────────────

  private drawLabels(dt: number, race: boolean, now: number, T = -1): void {
    const ctx = this.ctx;
    const n = this.ids.length;
    const m = this.m;
    const s0 = m.charH;
    const order = this.order;
    // 앞선 선수부터 이름표 자리를 먼저 차지합니다(뒤에 겹치는 이름표는 흐리게).
    if (race) {
      const pos = this.pos;
      for (let a = 1; a < order.length; a++) {
        const v = order[a];
        let b = a - 1;
        while (b >= 0 && (pos[order[b]] < pos[v] || (pos[order[b]] === pos[v] && order[b] > v))) {
          order[b + 1] = order[b];
          b--;
        }
        order[b + 1] = v;
      }
    } else {
      for (let a = 0; a < order.length; a++) order[a] = a;
    }

    // 큰 이름표 자리 정하기(위에서부터, 겹치면 위로 밀어 올림)
    const bigFont = Math.round(m.bigFont * 2) / 2;
    const bh = Math.round(bigFont * 1.32);
    let bigCount = 0;
    for (let i = 0; i < n && bigCount < this.bigIdx.length; i++) {
      if (this.hl[i] < 0 || this.offscreen(i)) continue;
      if (!race && now - this.seenAt[i] < 0) continue;
      const name = this.persons[i]?.name ?? '';
      const w = this.bigLabelWidth(name, bigFont) + Math.round(bigFont * 0.9);
      let x = this.sx[i] + s0 * 0.08 - w / 2;
      x = clamp(x, COURSE.x0 + 2, SIDE.x0 - 14 - w);
      let y = this.sy[i] - s0 * 1.12 - bh - 6;
      for (let pass = 0; pass < 8; pass++) {
        let moved = false;
        for (let j = 0; j < bigCount; j++) {
          if (x < this.bigX[j] + this.bigW[j] + 4 && x + w + 4 > this.bigX[j] && y < this.bigY[j] + this.bigH[j] + 3 && y + bh + 3 > this.bigY[j]) {
            y = this.bigY[j] - bh - 4;
            moved = true;
          }
        }
        if (!moved) break;
      }
      if (y < COURSE.y0 - 22) y = COURSE.y0 - 22;
      this.bigIdx[bigCount] = i;
      this.bigX[bigCount] = x;
      this.bigY[bigCount] = y;
      this.bigW[bigCount] = w;
      this.bigH[bigCount] = bh;
      bigCount++;
    }

    // 작은 이름표 겹침 판단
    const accX = this.accX;
    const accY = this.accY;
    const accW = this.accW;
    const accH = this.accH;
    let acc = 0;
    for (let j = 0; j < bigCount; j++) {
      accX[acc] = this.bigX[j];
      accY[acc] = this.bigY[j];
      accW[acc] = this.bigW[j];
      accH[acc] = this.bigH[j];
      acc++;
    }
    const k = Math.min(1, dt / 140);
    for (let a = 0; a < order.length; a++) {
      const i = order[a];
      const sp = this.sprites[i];
      if (!sp || this.hl[i] >= 0 || this.offscreen(i)) continue;
      if (!race && now - this.seenAt[i] < 0) continue;
      const lx = this.sx[i] + s0 * 0.08 - sp.w / 2;
      const ly = this.sy[i] - s0 * 1.1 - sp.h + 2;
      let clear = true;
      for (let b = 0; b < acc; b++) {
        const ox = Math.min(lx + sp.w, accX[b] + accW[b]) - Math.max(lx, accX[b]);
        if (ox <= 0) continue;
        const oy = Math.min(ly + sp.h, accY[b] + accH[b]) - Math.max(ly, accY[b]);
        if (oy <= 0) continue;
        if (ox * oy > sp.w * sp.h * 0.18) {
          clear = false;
          break;
        }
      }
      if (clear && acc < accX.length) {
        accX[acc] = lx;
        accY[acc] = ly;
        accW[acc] = sp.w;
        accH[acc] = sp.h;
        acc++;
      }
      const target = clear ? 1 : LABEL_DIM;
      const cur = this.labelAlpha[i];
      this.labelAlpha[i] = this.frameNo <= 2 ? target : cur + (target - cur) * k;
    }

    // 흐린 이름표 먼저, 또렷한 이름표를 나중에
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < n; i++) {
        const sp = this.sprites[i];
        if (!sp || this.hl[i] >= 0 || this.offscreen(i)) continue;
        if (!race && now - this.seenAt[i] < 0) continue;
        const a = this.labelAlpha[i];
        if (pass === 0 ? a >= 0.6 : a < 0.6) continue;
        ctx.globalAlpha = race ? a : a * Math.min(1, (now - this.seenAt[i]) / 200);
        ctx.drawImage(sp.canvas, this.sx[i] + s0 * 0.08 - sp.w / 2, this.sy[i] - s0 * 1.1 - sp.h + 2, sp.w, sp.h);
      }
    }
    ctx.globalAlpha = 1;

    // 결승 순위 메달
    if (race && T >= 0 && this.data) {
      const d = this.data;
      const r = Math.max(8, s0 * 0.24);
      for (let i = 0; i < n; i++) {
        if (d.finishT[i] <= T && d.place[i] <= this.slots) {
          const sp = this.sprites[i];
          const lx = this.sx[i] + s0 * 0.08 - (sp ? sp.w / 2 : 0);
          paintMedal(ctx, lx - r - 2, this.sy[i] - s0 * 1.1 - (sp ? sp.h / 2 : 0) + 2, r, d.place[i]);
        }
      }
    }

    // 큰 이름표(맨 위)
    for (let j = 0; j < bigCount; j++) {
      const i = this.bigIdx[j];
      const name = this.persons[i]?.name ?? '';
      const pop = race ? 1 : this.popScale(now - this.seenAt[i]);
      if (pop < 0.3) continue;
      paintBigLabel(ctx, this.bigX[j], this.bigY[j], this.bigW[j], this.bigH[j], name, this.hl[i], bigFont, this.sx[i] + s0 * 0.08, this.sy[i] - s0 * 1.12);
    }
  }

  private accX = new Float32Array(160);
  private accY = new Float32Array(160);
  private accW = new Float32Array(160);
  private accH = new Float32Array(160);

  /** 카메라 뒤로 처져 화면 밖에 있는 선수(이름표를 그리지 않음) */
  private offscreen(i: number): boolean {
    const x = this.sx[i];
    return x < COURSE.x0 - 8 || x > FIELD_X1 + 80;
  }

  private bigLabelWidth(name: string, px: number): number {
    const key = `${px}|${name}`;
    let w = this.bigWidthCache.get(key);
    if (w === undefined) {
      w = this.measure(name, 800, px);
      this.bigWidthCache.set(key, w);
    }
    return w;
  }

  private measure = (text: string, weight: number, px: number): number => {
    const key = `${weight}|${px}|${text}`;
    let w = this.measureCache.get(key);
    if (w === undefined) {
      this.measureCtx.font = font(weight, px);
      w = this.measureCtx.measureText(text).width;
      this.measureCache.set(key, w);
    }
    return w;
  };

  // ───────────────────────────── 자막 ─────────────────────────────

  private ensureLayout(): void {
    const d = this.data;
    if (!d) return;
    const want = `${d.key}|${this.fontVersion}|${this.ids.length}`;
    if (this.layoutFor === want) return;
    this.layoutFor = want;
    // 자막 글자를 불러온 뒤(최대 1.5초 기다림) 자리를 정합니다.
    const names = d.ids.map((id) => this.persons[this.ids.indexOf(id)]?.name ?? '');
    const texts = d.captions.map((c) => c.text).join('') + names.join('') + '0123456789';
    void loadGlyphs(texts, 1500).then(() => {
      if (!this.alive || this.data !== d || this.layoutFor !== want) return;
      this.measureCache.clear();
      // 경기 중에는 참가 인원이 바뀌지 않으므로 줄 간격은 최종 값으로 계산합니다.
      const metrics = laneMetrics(Math.max(1, d.n));
      this.layout = layoutCaptions({ data: d, metrics, laneNames: names, sideTop: boardBottom(Math.min(BOARD_ROWS, this.ids.length)) + 6, measure: this.measure });
      this.visibleCount = -1;
    });
  }

  private publishCaptions(count: number, T: number): void {
    const d = this.data!;
    if (!this.layout) count = 0;
    let same = count === this.visibleCount;
    if (same) {
      const list = this.captions.get();
      for (let j = 0; j < count; j++) {
        if (list[j]?.key !== this.visibleCaps[j]) {
          same = false;
          break;
        }
      }
    }
    if (same) return;
    this.visibleCount = count;
    const items: CaptionItem[] = [];
    const byId = new Map(this.ids.map((id, i) => [id, i]));
    for (let j = 0; j < count; j++) {
      const c = this.visibleCaps[j];
      const cap = d.captions[c];
      items.push({
        key: c,
        caption: cap,
        place: this.layout![c],
        names: cap.refs.map((id) => this.persons[byId.get(id) ?? -1]?.name ?? ''),
        age: T - cap.t,
      });
    }
    this.captions.set(items);
  }

  // ───────────────────────────── 카운트다운 · 효과음 ─────────────────────────────

  private updateCountdown(t: number): void {
    let label: string | null = null;
    if (t < -MARATHON.countdownMs - 400) label = null;
    else if (t < -3000) label = '제자리에';
    else if (t < -2000) label = '3';
    else if (t < -1000) label = '2';
    else if (t < 0) label = '1';
    else if (t < 1100) label = '출발!';
    if (label !== this.countdownLabel) {
      this.countdownLabel = label;
      this.countdown.set(label);
    }
  }

  private sounds(t: number): void {
    const d = this.data!;
    const prev = this.prevT;
    this.prevT = t;
    const live = prev !== null && t >= prev && t - prev < 400 && this.round?.stage === 'racing';
    if (!live) {
      this.sndEv = upperBound(d.events, t);
      this.sndCap = upperBound(d.captions, t);
      return;
    }
    for (const th of BEEPS) if (prev < th && t >= th) sfx.play('countdown');
    if (prev < 0 && t >= 0) sfx.play('gun');
    const now = performance.now();
    const evs = d.events;
    while (this.sndEv < evs.length && evs[this.sndEv].t <= t) {
      const kind = d.evKind[this.sndEv];
      if ((kind === EV_FALL || kind === EV_CRASH || kind === EV_SCUFFLE) && now - this.lastThud > 450) {
        this.lastThud = now;
        sfx.play('thud', { gain: kind === EV_SCUFFLE ? 0.5 : 0.75 });
      } else if (kind === EV_BOOST && now - this.lastBoost > 1700) {
        this.lastBoost = now;
        sfx.play('boost', { gain: 0.8 });
      }
      this.sndEv++;
    }
    const caps = d.captions;
    while (this.sndCap < caps.length && caps[this.sndCap].t <= t) {
      const c = caps[this.sndCap];
      if (c.big && c.x < 100_000 && now - this.lastWhoosh > 2500) {
        this.lastWhoosh = now;
        sfx.play('whoosh', { gain: 0.7 });
      }
      this.sndCap++;
    }
    if (prev < d.firstFinishT && t >= d.firstFinishT) sfx.play('finish');
  }

  // ───────────────────────────── 리더보드 ─────────────────────────────

  private updateBoard(t: number, T: number, final: boolean, now: number): void {
    const d = this.data!;
    if (t < BOARD_FROM_MS) {
      this.board.set(null);
      return;
    }
    // standingsAt과 같은 순서: 결승 통과자(통과 순) → 나머지(앞선 순), 같으면 최종 순위
    const K = Math.min(BOARD_ROWS, d.n);
    const top = this.top;
    let count = 0;
    const n = Math.min(d.n, this.ids.length);
    for (let i = 0; i < n; i++) {
      let at = count;
      while (at > 0 && this.ahead(i, top[at - 1], T)) at--;
      if (at >= K) continue;
      for (let j = Math.min(count, K - 1); j > at; j--) top[j] = top[j - 1];
      top[at] = i;
      if (count < K) count++;
    }
    // 순서가 그대로면 거리 글자는 초당 10번까지만 바꿉니다.
    let key = final ? 'F' : 'L';
    for (let j = 0; j < count; j++) key += `|${top[j]}:${this.hl[top[j]]}:${d.finishT[top[j]] <= T ? 1 : 0}`;
    if (key === this.boardOrderKey && now - this.boardAt < 100) return;
    this.boardOrderKey = key;
    this.boardAt = now;
    const rows: BoardRow[] = [];
    let textKey = key;
    for (let j = 0; j < count; j++) {
      const i = top[j];
      const done = d.finishT[i] <= T;
      const text = done ? formatRaceTime(d.finishT[i]) : formatKm(this.pos[i]);
      textKey += text;
      const p = this.persons[i];
      rows.push({ key: this.ids[i], name: p?.name ?? '', again: p?.again ?? false, rank: j + 1, done, text, color: this.hl[i] });
    }
    if (textKey === this.boardKey) return;
    this.boardKey = textKey;
    this.board.set({ rows, final });
  }

  /** a가 b보다 앞 순위인지(standingsAt과 같은 기준) */
  private ahead(a: number, b: number, T: number): boolean {
    const d = this.data!;
    const fa = d.finishT[a] <= T;
    const fb = d.finishT[b] <= T;
    if (fa !== fb) return fa;
    const ka = fa ? d.finishT[a] : -this.pos[a];
    const kb = fb ? d.finishT[b] : -this.pos[b];
    if (ka !== kb) return ka < kb;
    return d.place[a] < d.place[b];
  }
}
