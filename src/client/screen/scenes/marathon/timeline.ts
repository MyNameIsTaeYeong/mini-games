// 서버가 저장한 경기 타임라인을 재생하기 좋게 한 번만 정리합니다.
// 재생 중에는 시각이 앞으로만 가므로 선수마다 지금 구간 위치(cursor)를 기억해 두고 이어서 찾습니다.
import type { MarathonCaption, MarathonEvent, MarathonRace } from '../../../../shared/types.ts';
import { TRACK, positionAt } from '../../../../shared/marathon.ts';
import { cameraFor } from './geometry.ts';

export const EV_BOOST = 0;
export const EV_SLOW = 1;
export const EV_FALL = 2;
export const EV_CRASH = 3;
export const EV_SCUFFLE = 4;
const KIND_CODE: Record<MarathonEvent['kind'], number> = { boost: EV_BOOST, slow: EV_SLOW, fall: EV_FALL, crash: EV_CRASH, scuffle: EV_SCUFFLE };

export interface RaceData {
  key: string;
  race: MarathonRace;
  n: number;
  ids: string[];
  segs: number[][];
  cursor: Int32Array;
  /** 결승 통과 시각(못 들어오면 Infinity) */
  finishT: Float64Array;
  place: Int32Array;
  events: MarathonEvent[];
  evKind: Uint8Array;
  evRunners: Int16Array[];
  maxEvDur: number;
  captions: MarathonCaption[];
  capRunners: Int16Array[];
  firstFinishT: number;
}

export function raceKey(race: MarathonRace): string {
  return `${race.seed}:${race.startAt}:${race.runners.length}`;
}

export function prepareRace(race: MarathonRace): RaceData {
  const n = race.runners.length;
  const index = new Map(race.runners.map((r, i) => [r.id, i]));
  const toIdx = (ids: string[]) => Int16Array.from(ids.map((id) => index.get(id) ?? -1).filter((i) => i >= 0));
  const finishT = new Float64Array(n);
  const place = new Int32Array(n);
  let firstFinishT = Infinity;
  race.runners.forEach((r, i) => {
    finishT[i] = r.finishT ?? Infinity;
    place[i] = r.place;
    if (r.finishT !== null && r.finishT < firstFinishT) firstFinishT = r.finishT;
  });
  const events = [...race.events].sort((a, b) => a.t - b.t);
  const captions = [...race.captions].sort((a, b) => a.t - b.t);
  return {
    key: raceKey(race),
    race,
    n,
    ids: race.runners.map((r) => r.id),
    segs: race.runners.map((r) => r.seg),
    cursor: new Int32Array(n),
    finishT,
    place,
    events,
    evKind: Uint8Array.from(events.map((e) => KIND_CODE[e.kind] ?? EV_SLOW)),
    evRunners: events.map((e) => toIdx(e.runners)),
    maxEvDur: events.reduce((m, e) => Math.max(m, e.dur), 0),
    captions,
    capRunners: captions.map((c) => toIdx(c.refs)),
    firstFinishT,
  };
}

/** shared/marathon.ts의 positionAt과 같은 값. 구간 위치를 기억해 두고 이어서 찾습니다 */
export function posAt(d: RaceData, i: number, t: number): number {
  const seg = d.segs[i];
  const count = (seg.length / 3) | 0;
  if (count === 0) return 0;
  if (t <= seg[0]) return seg[1];
  let k = d.cursor[i];
  if (k >= count || seg[k * 3] > t) {
    // 시각이 거꾸로 갔으면(시계 보정 · 새로고침) 이분 탐색으로 다시 찾습니다.
    let lo = 0;
    let hi = count - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (seg[mid * 3] <= t) lo = mid;
      else hi = mid - 1;
    }
    k = lo;
  } else {
    while (k + 1 < count && seg[(k + 1) * 3] <= t) k++;
  }
  d.cursor[i] = k;
  const x = seg[k * 3 + 1] + seg[k * 3 + 2] * (t - seg[k * 3]);
  return x < TRACK ? x : TRACK;
}

/** 지금 속도(구간 기울기) */
export function speedAt(d: RaceData, i: number): number {
  const seg = d.segs[i];
  const k = d.cursor[i];
  return seg[k * 3 + 2] ?? 0;
}

/** 정렬된 목록에서 t 이하인 마지막 항목 다음 위치 */
export function upperBound(items: { t: number }[], t: number): number {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (items[mid].t <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** 기록 표시: 62952 → "1:02.95" */
export function formatRaceTime(ms: number): string {
  const total = Math.max(0, ms) / 1000;
  const m = Math.floor(total / 60);
  const s = total - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

/** 거리 표시(코스 = 42.195km) */
export function formatKm(pos: number): string {
  return `${((pos / TRACK) * 42.195).toFixed(1)}km`;
}

/** 경기 시각 t의 카메라 위치(선두 기준). 같은 t면 언제 계산해도 같아서 새로고침해도 같은 화면입니다 */
export function cameraAt(d: RaceData, t: number): number {
  if (t <= 0) return 0;
  let lead = 0;
  for (let i = 0; i < d.n; i++) {
    const p = d.finishT[i] <= t ? TRACK : positionAt(d.segs[i], t);
    if (p > lead) lead = p;
  }
  return cameraFor(lead);
}
