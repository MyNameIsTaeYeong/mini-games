// 마라톤 타임라인 읽기. 서버(순위 확정)와 발표용 화면(재생)이 같은 계산을 씁니다.
import type { Id, MarathonRace } from './types.ts';

export const TRACK = 100_000; // 출발선 0 → 결승선 100000

/** seg = [t0, x0, v0, t1, x1, v1, …]에서 시각 t(ms)의 위치 */
export function positionAt(seg: number[], t: number): number {
  if (seg.length === 0 || t <= seg[0]) return seg[1] ?? 0;
  // 마지막으로 시작한 구간을 이분 탐색으로 찾습니다.
  let lo = 0;
  let hi = seg.length / 3 - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (seg[mid * 3] <= t) lo = mid;
    else hi = mid - 1;
  }
  const i = lo * 3;
  return Math.min(TRACK, seg[i + 1] + seg[i + 2] * (t - seg[i]));
}

/** 그 시각의 순위(1위부터 참가자 ID). 결승을 통과한 사람은 통과 순서, 나머지는 앞선 순서 */
export function standingsAt(race: MarathonRace, t: number): Id[] {
  const rows = race.runners.map((r) => {
    const done = r.finishT !== null && r.finishT <= t;
    return { id: r.id, done, key: done ? r.finishT! : -positionAt(r.seg, t), place: r.place };
  });
  rows.sort((a, b) => {
    if (a.done !== b.done) return a.done ? -1 : 1;
    return a.key - b.key || a.place - b.place;
  });
  return rows.map((r) => r.id);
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

export type CaptionPart = { kind: 'text'; text: string } | { kind: 'name'; index: number };

/** "{0}·{1} 선수, 부딪히며…"를 글자 조각과 이름 조각으로 나눕니다. {r}은 순위 숫자로 바꿉니다 */
export function splitCaption(text: string, r?: number): CaptionPart[] {
  const parts: CaptionPart[] = [];
  const re = /\{(\d+|r)\}/g;
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > last) parts.push({ kind: 'text', text: text.slice(last, m.index) });
    if (m[1] === 'r') parts.push({ kind: 'text', text: String(r ?? '') });
    else parts.push({ kind: 'name', index: Number(m[1]) });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ kind: 'text', text: text.slice(last) });
  // 순위 숫자와 뒤의 글자를 한 조각으로 붙입니다.
  return parts.reduce<CaptionPart[]>((acc, p) => {
    const prev = acc[acc.length - 1];
    if (p.kind === 'text' && prev?.kind === 'text') prev.text += p.text;
    else acc.push(p);
    return acc;
  }, []);
}
