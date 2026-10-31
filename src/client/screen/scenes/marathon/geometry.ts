// 마라톤 무대 배치. 모든 값은 1920×1080 무대 기준 px입니다.
// 코스는 왼쪽 출발선 → 오른쪽 결승선의 가로 직선, 줄(레인)은 위에서 아래로 쌓입니다.
// 코스는 화면보다 ZOOM배 길고, 경기 중에는 카메라가 선두를 따라 오른쪽으로 계속 이동합니다(속도감).
import { TRACK } from '../../../../shared/marathon.ts';

export const STAGE_W = 1920;
export const STAGE_H = 1080;

/** 코스 바닥: 화면 오른쪽 끝까지 깔리고 리더보드가 그 위에 겹쳐 보입니다 */
export const COURSE = { x0: 40, y0: 180, x1: 1896, y1: 930 };
/** 선수 · 이름표 · 자막이 쓰는 영역의 오른쪽 끝(그 오른쪽은 선두보다 앞이라 비어 있어 리더보드 · 자막 자리) */
export const FIELD_X1 = 1488;
/** 카메라가 처음(출발) · 끝(결승)에 있을 때 출발선 · 결승선이 보이는 화면 x */
export const START_X = 300;
export const FINISH_X = 1400;
/** 결승선을 지난 선수가 조금 더 달려 나가 멈추는 거리 */
export const RUNOUT = 58;
export const RUNOUT_MS = 1400;

/** 오른쪽 열: 위는 리더보드, 아래는 자막 */
export const SIDE = { x0: 1512, x1: 1896 };
/** 왼쪽 위 제목 블록(자막이 가리지 않게) */
export const HEADER_BOX = { x0: 40, y0: 18, x1: 436, y1: 94 };

/** 리더보드: 상위 BOARD_ROWS명(수상 순위는 금색 번호와 구분선으로) */
export const BOARD = { x: 1512, y: 24, w: 384, head: 60, row: 46 };
export const BOARD_ROWS = 15;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
export function boardBottom(rows: number): number {
  return BOARD.y + BOARD.head + rows * BOARD.row + 14;
}

/** 자막이 뜰 수 있는 빈 공간 */
export const BAND_TOP = { x0: 40, y0: 18, x1: FIELD_X1, y1: 168 };
export const BAND_BOTTOM = { x0: 40, y0: 940, x1: FIELD_X1, y1: 1074 };
export const SIDE_BOTTOM = 1074;

// ── 카메라
export const ZOOM = 5;
/** 카메라가 끝에 있을 때 출발선(또는 결승선)까지 보이는 너비 */
export const VIEW_SPAN = FINISH_X - START_X;
/** 코스 전체 길이(무대 px) */
export const WORLD_W = VIEW_SPAN * ZOOM;
export const CAM_MAX = WORLD_W - VIEW_SPAN;
/** 출발 직후 선두가 화면에서 출발선보다 이만큼 오른쪽에 오면 카메라가 따라가기 시작합니다 */
const LEAD_EARLY = 560;

/** 코스 위치(0 ~ TRACK) → 화면 x */
export function screenX(pos: number, cam: number): number {
  return START_X + (pos / TRACK) * WORLD_W - cam;
}

export function finishScreenX(cam: number): number {
  return START_X + WORLD_W - cam;
}

/**
 * 선두 위치로 카메라 위치를 정합니다. 처음엔 선두를 화면 가운데쯤 두고, 갈수록 오른쪽(결승 쪽)으로 옮겨
 * 뒤따르는 무리가 더 많이 보이게 합니다. 선두는 앞으로만 가므로 카메라도 오른쪽으로만 움직입니다.
 */
export function cameraFor(lead: number): number {
  const p = lead / TRACK;
  const u = clamp((p - 0.06) / (0.55 - 0.06), 0, 1);
  const leadAt = LEAD_EARLY + (VIEW_SPAN - LEAD_EARLY) * u * u * (3 - 2 * u);
  return clamp(p * WORLD_W - leadAt, 0, CAM_MAX);
}

export interface LaneMetrics {
  /** 줄 수(참가자가 늘어날 때 부드럽게 바뀌는 실수 값) */
  n: number;
  gap: number;
  /** 0번 줄 발끝 y */
  first: number;
  /** 캐릭터 키 */
  charH: number;
  labelFont: number;
  bigFont: number;
}

const LANE_BOTTOM = COURSE.y1 - 14;
const MIN_LANES = 12;

/** 줄 간격 = 코스 높이 / max(N, 12). 캐릭터 · 이름표 크기는 줄 간격에 맞춰 커지고 작아집니다 */
export function laneMetrics(nEff: number, out?: LaneMetrics): LaneMetrics {
  const n = Math.max(1, nEff);
  const lanes = Math.max(n, MIN_LANES);
  let gap = 8;
  let charH = 0;
  let labelFont = 0;
  let top = 0;
  for (let k = 0; k < 4; k++) {
    // 90명이면 줄 간격(약 7.7px)보다 캐릭터가 커서 이웃과 조금씩 겹칩니다(위 줄부터 그려 앞뒤 느낌).
    charH = clamp(14 + gap * 1.1, 22, 50);
    labelFont = clamp(10 + gap * 0.3, 12.5, 20);
    top = COURSE.y0 + 10 + charH + labelFont * 1.2 + 6;
    gap = (LANE_BOTTOM - top) / (lanes - 1);
  }
  const m = out ?? { n: 0, gap: 0, first: 0, charH: 0, labelFont: 0, bigFont: 0 };
  m.n = n;
  m.gap = gap;
  m.first = top + ((lanes - n) * gap) / 2;
  m.charH = charH;
  m.labelFont = labelFont;
  m.bigFont = clamp(gap * 2.4, 21, 30);
  return m;
}

export function laneY(m: LaneMetrics, i: number): number {
  return m.first + i * m.gap;
}

const CORRAL_DEPTH = START_X - COURSE.x0 - 34;

/** 출발 전 대기 구역: 같은 열의 위아래 선수끼리 캐릭터 · 이름표가 겹치지 않게 몇 열로 엇갈려 섭니다 */
export function corralCols(m: LaneMetrics): { cols: number; colGap: number } {
  const labelH = m.labelFont * 1.35 + 3;
  const cols = clamp(Math.ceil((m.charH + labelH - 4) / m.gap), 1, 6);
  const colGap = cols > 1 ? Math.min(clamp(m.labelFont * 3.4 + 10, 50, 80), CORRAL_DEPTH / (cols - 1)) : 0;
  return { cols, colGap };
}

export function corralX(m: LaneMetrics, i: number): number {
  const { cols, colGap } = corralCols(m);
  return START_X - 10 - m.charH * 0.35 - (i % cols) * colGap;
}
