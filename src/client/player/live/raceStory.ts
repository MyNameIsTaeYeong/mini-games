// 내 선수 중계 멘트. 경기 타임라인에서 실제로 일어난 일(이벤트 · 추월 · 거리 통과 · 결승)만 골라 시간 순서대로 만듭니다.
// 발표용 화면 자막은 180명 중 몇 명만 다루므로, 휴대폰에서는 내 이야기를 따로 씁니다. 같은 경기면 언제 만들어도 같은 멘트입니다.
import { TRACK, positionAt } from '../../../shared/marathon.ts';
import type { RaceData } from '../../screen/scenes/marathon/timeline.ts';

export type StoryTone = 'up' | 'down' | 'hit' | 'mark' | 'gold';

export interface StoryItem {
  t: number; // 경기 시각(ms)
  dur: number;
  tone: StoryTone;
  text: string;
}

const STEP = 500; // 순위를 살펴보는 간격(ms)
const CALM_MS = 6_000; // 출발 직후 뒤엉킨 동안은 추월 이야기를 하지 않음
const GAP_MS = 2_600; // 추월 이야기 사이 간격
const UP = 4; // 이만큼 제치면 알려 줌
const DOWN = 6; // 이만큼 밀리면 알려 줌

const MARKS: [number, string][] = [
  [10, '10km'],
  [21.0975, '절반'],
  [30, '30km'],
  [40, '40km'],
];

/** 경기 시각 t에 i번 선수의 순위(1부터) */
export function rankAt(d: RaceData, i: number, t: number): number {
  const mine = d.finishT[i] <= t;
  const key = mine ? d.finishT[i] : -positionAt(d.segs[i], t);
  let rank = 1;
  for (let j = 0; j < d.n; j++) {
    if (j === i) continue;
    const done = d.finishT[j] <= t;
    if (done !== mine) {
      if (done) rank++;
      continue;
    }
    const other = done ? d.finishT[j] : -positionAt(d.segs[j], t);
    if (other < key || (other === key && d.place[j] < d.place[i])) rank++;
  }
  return rank;
}

export function raceStory(d: RaceData, me: number, names: string[]): StoryItem[] {
  const end = d.race.durationMs;
  const found: (StoryItem & { weight: number })[] = [];
  const add = (weight: number, t: number, dur: number, tone: StoryTone, text: string) => {
    if (t < end) found.push({ t, dur, tone, text, weight });
  };

  // 1) 내게 일어난 이벤트
  d.events.forEach((ev, e) => {
    const who = d.evRunners[e];
    if (!who.includes(me)) return;
    const other = [...who].find((i) => i !== me);
    const rival = other === undefined ? '옆 선수' : `${names[other]} 선수`;
    const dur = Math.max(1900, ev.dur);
    switch (ev.kind) {
      case 'boost':
        return add(8, ev.t, dur, 'up', '속도를 끌어올려요!');
      case 'slow':
        return add(8, ev.t, dur, 'down', '숨이 차올라요…');
      case 'fall':
        return add(9, ev.t, dur, 'hit', '넘어졌어요!');
      case 'crash':
        return add(9, ev.t, dur, 'hit', `${rival}와 쾅!`);
      case 'scuffle':
        return add(9, ev.t, dur, 'hit', `${rival}와 몸싸움!`);
    }
  });

  // 2) 순위 변화 · 거리 통과
  const finish = d.finishT[me];
  let base = rankAt(d, me, CALM_MS);
  let best = base;
  let saidAt = 0;
  let mark = 0;
  for (let t = STEP; t < Math.min(end, finish); t += STEP) {
    const km = (positionAt(d.segs[me], t) / TRACK) * 42.195;
    const rank = rankAt(d, me, t);
    if (mark < MARKS.length && km >= MARKS[mark][0]) {
      add(5, t, 2200, 'mark', `${MARKS[mark][1]} 통과 · ${rank}위`);
      mark++;
    }
    if (t < CALM_MS) continue;
    const line = rank === 1 && best > 1 ? '선두로 올라섰어요!' : rank <= 3 && best > 3 ? `${rank}위! 맨 앞이 보여요` : rank <= 10 && best > 10 ? 'TOP 10에 들었어요!' : null;
    if (line) {
      add(7, t, 2600, 'gold', line);
      best = rank;
      base = rank;
      saidAt = t;
      continue;
    }
    best = Math.min(best, rank);
    if (t - saidAt < GAP_MS) continue;
    if (base - rank >= UP) add(4, t, 2000, 'up', `${base - rank}명을 제쳤어요!`);
    else if (rank - base >= DOWN) add(3, t, 2000, 'down', `${rank - base}명에게 따라잡혔어요`);
    else continue;
    base = rank;
    saidAt = t;
  }

  // 3) 결승
  if (finish <= end) add(10, finish, 4000, 'gold', `결승선 통과! ${d.place[me]}위`);

  // 겹치면 중요한 이야기만 남깁니다.
  const kept: typeof found = [];
  for (const item of [...found].sort((a, b) => b.weight - a.weight || a.t - b.t)) {
    if (kept.every((k) => item.t >= k.t + k.dur || item.t + item.dur <= k.t)) kept.push(item);
  }
  return kept.sort((a, b) => a.t - b.t).map(({ t, dur, tone, text }) => ({ t, dur, tone, text }));
}
