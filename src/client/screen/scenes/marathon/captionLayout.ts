// 중계 자막 자리 정하기. 경기 타임라인 전체를 한 번에 계산해 두므로 새로고침해도 같은 자막이 같은 자리에 뜹니다.
// 자막은 위 · 아래 띠, 오른쪽 열(리더보드 아래), 그리고 코스 위의 빈 곳(선두 앞 · 꼴찌 뒤 등)에 뜹니다.
// 그 시간 동안 선수 · 이름표가 지나가는 곳과 다른 자막 자리는 피하고, 사건이 일어난 곳에 가장 가까운 빈자리를 고릅니다.
import type { MarathonCaption } from '../../../../shared/types.ts';
import { positionAt, splitCaption } from '../../../../shared/marathon.ts';
import { BAND_BOTTOM, BAND_TOP, COURSE, FIELD_X1, HEADER_BOX, RUNOUT, SIDE, SIDE_BOTTOM, finishScreenX, laneY, screenX, type LaneMetrics } from './geometry.ts';
import { cameraAt, type RaceData } from './timeline.ts';

export const CAP_STYLE = {
  normal: { font: 28, lineH: 1.25, padX: 18, padY: 9 },
  big: { font: 34, lineH: 1.2, padX: 22, padY: 10 },
  border: 2,
  chipPad: 0.24, // 이름 조각 좌우 안쪽 여백(em)
  chipGap: 0.06, // 이름 조각 좌우 바깥 여백(em)
};

export type CapRegion = 'top' | 'bottom' | 'side' | 'field';
export type TailSide = 'top' | 'bottom' | 'left' | 'right';

export interface CapPlace {
  x: number;
  y: number;
  w: number;
  h: number;
  lines: number;
  region: CapRegion;
  tail: TailSide;
  tailAt: number;
  tilt: number;
}

export type MeasureText = (text: string, weight: number, px: number) => number;

/** 자막 한 줄 글자 폭(안쪽 여백 · 테두리 제외) */
export function captionContentWidth(c: MarathonCaption, names: string[], px: number, measure: MeasureText): number {
  let w = 0;
  for (const part of splitCaption(c.text, c.r)) {
    if (part.kind === 'text') w += measure(part.text, 600, px);
    else w += measure(names[part.index] ?? '', 800, px) + px * 2 * (CAP_STYLE.chipPad + CAP_STYLE.chipGap);
  }
  return w;
}

interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface Placed extends Rect {
  t0: number;
  t1: number;
}

const GAP = 16; // 자막끼리 띄우는 거리
const STEP_Y = 6;
const BIAS: Record<CapRegion, number> = { field: 0, top: 18, bottom: 18, side: 36 };

export interface LayoutInput {
  data: RaceData;
  metrics: LaneMetrics;
  /** 줄 번호 → 이름 */
  laneNames: string[];
  /** 오른쪽 열에서 자막이 시작하는 y(리더보드 아래) */
  sideTop: number;
  measure: MeasureText;
}

export function layoutCaptions({ data, metrics: m, laneNames, sideTop, measure }: LayoutInput): CapPlace[] {
  const idToName = new Map(data.ids.map((id, i) => [id, laneNames[i] ?? '']));
  // 선수 한 명이 차지하는 공간(캐릭터 + 큰 이름표 + 먼지구름). 위아래는 줄 기준, 좌우는 이름표 폭 기준
  const above = m.charH + m.bigFont * 1.25 + 22;
  const below = m.charH * 0.3 + 6;
  const halfLabel = laneNames.map((name) => Math.max(m.charH * 1.1, (measure(name, 800, m.bigFont) + m.bigFont * 0.9) / 2 + 10));

  const placed: Placed[] = [];
  const out: CapPlace[] = [];

  // 카메라가 움직이므로 같은 선수도 시각에 따라 화면 위치가 다릅니다.
  const screenXAt = (i: number, t: number, cam: number) => {
    if (data.finishT[i] <= t) return finishScreenX(cam) + RUNOUT;
    return screenX(positionAt(data.segs[i], t), cam);
  };

  for (let k = 0; k < data.captions.length; k++) {
    const c = data.captions[k];
    const st = c.big ? CAP_STYLE.big : CAP_STYLE.normal;
    const names = c.refs.map((id) => idToName.get(id) ?? '');
    const content = captionContentWidth(c, names, st.font, measure);
    const lineH = st.font * st.lineH;
    const chrome = 2 * st.padX + 2 * CAP_STYLE.border + 4;
    const w1 = Math.ceil(content + chrome);
    const h1 = Math.ceil(lineH + 2 * st.padY + 2 * CAP_STYLE.border);
    const t0 = c.t - 150;
    const t1 = c.t + c.dur + 150;
    const active = placed.filter((p) => p.t0 < t1 && p.t1 > t0);
    const cam0 = cameraAt(data, t0);
    const cam1 = cameraAt(data, t1);
    const px = screenX(c.x, cameraAt(data, c.t));
    const py = laneY(m, c.lane) - m.charH * 0.55;

    const found: { best: CapPlace | null; score: number } = { best: null, score: Infinity };

    const consider = (region: CapRegion, x: number, y: number, w: number, h: number, lines: number) => {
      const dx = px < x ? x - px : px > x + w ? px - (x + w) : 0;
      const dy = py < y ? y - py : py > y + h ? py - (y + h) : 0;
      let score = Math.hypot(dx, dy) + BIAS[region];
      // 같은 때 떠 있는 자막과 너무 붙으면 조금 불리하게(화면 곳곳에 흩어지도록)
      for (const a of active) {
        const ddx = Math.max(a.x0 - (x + w), x - a.x1, 0);
        const ddy = Math.max(a.y0 - (y + h), y - a.y1, 0);
        if (ddx < 60 && ddy < 40) score += 50;
      }
      if (score < found.score) {
        found.score = score;
        found.best = { x, y, w, h, lines, region, tail: 'top', tailAt: 0, tilt: 0 };
      }
    };

    /** 가로로 빈 구간을 찾아 사건 위치에 가장 가까운 자리를 고릅니다 */
    const scan = (region: CapRegion, area: Rect, w: number, h: number, lines: number, obstacles: Rect[], runners: boolean) => {
      for (let y = area.y0; y + h <= area.y1; y += STEP_Y) {
        const blocked: [number, number][] = [];
        for (const o of obstacles) if (o.y0 < y + h && o.y1 > y) blocked.push([o.x0, o.x1]);
        for (const a of active) if (a.y0 - GAP < y + h && a.y1 + GAP > y) blocked.push([a.x0 - GAP, a.x1 + GAP]);
        if (runners) {
          // 이 높이에 걸치는 줄: laneY(i) - above < y + h 이고 laneY(i) + below > y
          const lo = Math.max(0, Math.ceil((y - below - m.first) / m.gap));
          const hi = Math.min(data.n - 1, Math.floor((y + h + above - m.first) / m.gap));
          for (let i = lo; i <= hi; i++) {
            const ly = m.first + i * m.gap;
            if (ly - above >= y + h || ly + below <= y) continue;
            const xa = screenXAt(i, t0, cam0);
            const xb = screenXAt(i, t1, cam1);
            blocked.push([Math.min(xa, xb) - halfLabel[i] - 12, Math.max(xa, xb) + halfLabel[i] + 12]);
          }
        }
        blocked.sort((a, b) => a[0] - b[0]);
        let cursor = area.x0;
        const tryGap = (g0: number, g1: number) => {
          if (g1 - g0 < w) return;
          const x = Math.min(Math.max(px - w / 2, g0), g1 - w);
          consider(region, Math.round(x), y, w, h, lines);
        };
        for (const [b0, b1] of blocked) {
          if (b0 > cursor) tryGap(cursor, Math.min(b0, area.x1));
          if (b1 > cursor) cursor = b1;
          if (cursor >= area.x1) break;
        }
        if (cursor < area.x1) tryGap(cursor, area.x1);
      }
    };

    const field: Rect = { x0: COURSE.x0 + 6, y0: COURSE.y0 + 4, x1: FIELD_X1 - 6, y1: COURSE.y1 - 4 };
    scan('field', field, w1, h1, 1, [], true);
    scan('top', BAND_TOP, w1, h1, 1, [HEADER_BOX], false);
    scan('bottom', BAND_BOTTOM, w1, h1, 1, [], false);
    // 오른쪽 열은 폭이 좁아 두 줄로 접힐 수 있습니다.
    const sideW = SIDE.x1 - SIDE.x0;
    const inner = sideW - chrome;
    const lines = content <= inner ? 1 : content <= inner * 1.85 ? 2 : 3;
    const ws = lines === 1 ? w1 : sideW;
    const hs = Math.ceil(lines * lineH + 2 * st.padY + 2 * CAP_STYLE.border);
    scan('side', { x0: SIDE.x0, y0: sideTop, x1: SIDE.x0 + ws, y1: SIDE_BOTTOM }, ws, hs, lines, [], false);

    let pick: CapPlace = found.best ?? { x: BAND_TOP.x0 + 420, y: BAND_TOP.y0 + 80, w: w1, h: h1, lines: 1, region: 'top', tail: 'bottom', tailAt: 0, tilt: 0 };
    pick = withTail(pick, px, py);
    pick.tilt = c.big ? 0 : (((k * 37) % 5) - 2) * 0.55;
    out.push(pick);
    placed.push({ x0: pick.x, y0: pick.y, x1: pick.x + pick.w, y1: pick.y + pick.h, t0, t1 });
  }
  return out;
}

/** 말풍선 꼬리: 사건 위치를 향하는 변과 그 변 위의 위치 */
function withTail(p: CapPlace, px: number, py: number): CapPlace {
  const qx = Math.min(Math.max(px, p.x), p.x + p.w);
  const qy = Math.min(Math.max(py, p.y), p.y + p.h);
  const dx = px - qx;
  const dy = py - qy;
  let tail: TailSide;
  if (Math.abs(dy) >= Math.abs(dx)) tail = dy < 0 ? 'top' : 'bottom';
  else tail = dx < 0 ? 'left' : 'right';
  const along = tail === 'top' || tail === 'bottom' ? qx - p.x : qy - p.y;
  const len = tail === 'top' || tail === 'bottom' ? p.w : p.h;
  const margin = Math.min(26, len / 2);
  return { ...p, tail, tailAt: Math.round(Math.min(Math.max(along, margin), len - margin)) };
}
