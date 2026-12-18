// 매스 마라톤 시뮬레이션. 출발 순간에 경기 전체를 계산해 저장하고, 발표용 화면은 그 타임라인을 재생만 합니다.
// 모든 선수는 같은 분포에서 속도와 이벤트를 받습니다(참가 순서 · 줄 위치와 무관).
import type { Id, MarathonCaption, MarathonEvent, MarathonRace, MarathonRunner } from '../../shared/types.ts';
import { TRACK, positionAt } from '../../shared/marathon.ts';
import { HIGHLIGHT_COLORS, MARATHON } from '../../shared/timing.ts';
import { seededRandom } from '../random.ts';

const STEP = 100; // 계산 간격(ms)
const BASE_MS = 62_000; // 평균 속도로 달리면 결승까지 걸리는 시간(1위가 50초대 중반에 들어와 경기 전체 약 1분). 아래 시간 값은 이 길이 기준
/** 파티 경품추첨 버전(2026-12-18): 출발 버튼부터 끝까지 약 30초(카운트다운 3.6초 + 10명 결승까지 약 25초 + 여운 1.5초) */
export const PARTY_BASE_MS = 28_000;
const PACE_SD = 0.15; // 페이스 흔들림
const PACE_KEEP = 0.8; // 직전 페이스를 얼마나 이어 가는지(클수록 무리가 길게 퍼짐)
const MAX_MS = 140_000;
const EVENT_FROM_MS = 2_500; // 출발 직후에는 이벤트 없음
const EVENT_X_MIN = 3_000;
const EVENT_X_MAX = 93_000; // 결승 직전에는 이벤트 없음
const OVERTAKE_FROM_MS = 8_000; // 출발 직후 뒤엉킨 구간은 추월 자막 없음
const PAIR_LANES = 3; // 몇 줄 떨어진 선수까지 부딪힐 수 있는지
const PAIR_GAP = 1_800; // 앞뒤로 얼마나 가까워야 부딪히는지

type Kind = MarathonEvent['kind'];

const EVENT_RULES: Record<Kind, { weight: number; mult: number; dur: [number, number] }> = {
  boost: { weight: 24, mult: 1.5, dur: [2_200, 3_400] },
  slow: { weight: 20, mult: 0.55, dur: [3_000, 4_500] },
  fall: { weight: 18, mult: 0, dur: [1_600, 2_400] },
  crash: { weight: 20, mult: 0, dur: [1_300, 1_900] },
  scuffle: { weight: 18, mult: 0.3, dur: [1_800, 2_800] },
};

export const CAPTIONS = {
  boost: ['{0} 선수, 갑자기 속도를 끌어올립니다!', '{0} 선수, 폭발적인 스퍼트!', '{0} 선수, 숨겨 둔 힘을 꺼냅니다!', '{0} 선수, 날아오르는 듯한 질주!'],
  slow: ['{0} 선수, 숨이 차오릅니다…', '{0} 선수, 페이스가 떨어집니다…', '{0} 선수, 다리가 무거워 보입니다…', '{0} 선수, 잠시 숨을 고릅니다…'],
  fall: ['{0} 선수, 넘어졌습니다!', '{0} 선수, 발이 꼬였습니다!', '아, {0} 선수가 넘어집니다!', '{0} 선수, 그대로 미끄러집니다!'],
  leadFall: ['선두 {0} 선수, 넘어집니다!', '이럴 수가! 선두 {0} 선수가 넘어집니다!', '선두 {0} 선수, 발이 꼬였습니다!'],
  recover: ['{0} 선수, 먼지를 털고 다시 달립니다!', '{0} 선수, 다시 일어섰습니다!', '{0} 선수, 툭툭 털고 재출발!'],
  crash: ['{0}·{1} 선수, 부딪히며 잠시 멈췄습니다!', '{0} 선수와 {1} 선수가 충돌합니다!', '{0}·{1} 선수, 정면으로 부딪힙니다!'],
  leadCrash: ['선두 {0} 선수, {1} 선수와 부딪힙니다!', '선두 {0} 선수와 {1} 선수가 충돌합니다!'],
  scuffle: ['{0}·{1} 선수, 서로 밀치고 있습니다!', '{0} 선수와 {1} 선수, 치열한 몸싸움!', '{0}·{1} 선수, 신경전이 붙었습니다!'],
  leadScuffle: ['선두 {0} 선수, {1} 선수와 몸싸움!', '선두 {0} 선수, {1} 선수에게 견제당합니다!'],
  overtake: ['{0} 선수, {r}위로 올라섭니다!', '{0} 선수, {r}위까지 치고 올라옵니다!'],
  lead: ['{0} 선수, 선두로 올라섭니다!', '{0} 선수, 드디어 선두!', '{0} 선수, 맨 앞으로 치고 나옵니다!'],
  finishFirst: ['{0} 선수, 1위로 결승선 통과!', '{0} 선수, 가장 먼저 결승선을 끊습니다!'],
  finish: ['{0} 선수, {r}위로 들어옵니다!', '{0} 선수, {r}위로 결승선 통과!'],
};

interface Sim {
  id: Id;
  lane: number;
  seg: number[];
  t0: number;
  x0: number;
  v: number;
  startAfter: number;
  pace: number;
  paceUntil: number;
  mult: number;
  eventUntil: number;
  cooldownUntil: number;
  finishT: number | null;
  candidate: boolean;
  tiebreak: number; // 기록이 완전히 같을 때만 쓰는 무작위 순서
  hlColor: number; // 지금 이 선수를 가리키는 하이라이트 색(링 · 자막 이름 색을 맞추려고)
  hlUntil: number;
}

export interface RaceOptions {
  seed: number;
  slots: number; // 수상 인원
  isPrev: (id: Id) => boolean; // 출발 시점의 기당첨자
  baseMs?: number; // 평균 속도로 결승까지 걸리는 시간(없으면 BASE_MS). 줄이면 페이스 변화 · 이벤트 시간도 비율에 맞춰 줄임
}

export function simulateRace(entrants: Id[], { seed, slots, isPrev, baseMs = BASE_MS }: RaceOptions): Omit<MarathonRace, 'startAt'> {
  // 경기 길이 비율. 페이스 변화 간격 · 이벤트를 시작하는 때는 그대로 줄이고,
  // 스퍼트 · 넘어짐 같은 이벤트 길이는 화면에서 보이도록 덜 줄입니다(√비율). 자막이 떠 있는 시간(읽는 시간)은 그대로.
  const k = baseMs / BASE_MS;
  const kEvent = Math.sqrt(k);
  const V0 = TRACK / baseMs;
  const maxMs = Math.round(MAX_MS * k);
  const paceGap = () => between(2_500 * k, 5_000 * k);
  const rnd = seededRandom(seed);
  const between = (lo: number, hi: number) => lo + rnd() * (hi - lo);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(rnd() * items.length)];
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  // 모든 선수가 같은 분포: 평균 1, 직전 페이스를 조금씩 이어 가는 흔들림
  const clampPace = (p: number) => Math.min(1.25, Math.max(0.75, p));
  const firstPace = () => clampPace(1 + gauss() * PACE_SD);
  const nextPace = (p: number) => clampPace(1 + PACE_KEEP * (p - 1) + gauss() * PACE_SD * Math.sqrt(1 - PACE_KEEP ** 2));

  const runners: Sim[] = entrants.map((id, lane) => ({
    id,
    lane,
    seg: [0, 0, 0],
    t0: 0,
    x0: 0,
    v: 0,
    startAfter: Math.floor(rnd() * 5) * STEP, // 출발 반응 0 ~ 0.4초
    pace: firstPace(),
    paceUntil: paceGap(),
    mult: 1,
    eventUntil: 0,
    cooldownUntil: 0,
    finishT: null,
    candidate: !isPrev(id),
    tiebreak: rnd(),
    hlColor: 0,
    hlUntil: 0,
  }));

  const events: MarathonEvent[] = [];
  const captions: MarathonCaption[] = [];
  let color = 0;
  const nextColor = () => color++ % HIGHLIGHT_COLORS.length;
  /** 이미 하이라이트 중인 선수면 그 색을 그대로 써서 링 색과 자막 속 이름 색이 어긋나지 않게 합니다 */
  const colorFor = (targets: Sim[], t: number) => targets.find((r) => r.hlUntil > t)?.hlColor ?? nextColor();
  const mark = (targets: Sim[], c: number, until: number) => {
    for (const r of targets) {
      r.hlColor = c;
      r.hlUntil = Math.max(r.hlUntil, until);
    }
  };

  const xAt = (r: Sim, t: number) => Math.min(TRACK, r.x0 + r.v * (t - r.t0));

  function setVelocity(r: Sim, t: number, v: number) {
    const rounded = Math.round(v * 1e6) / 1e6;
    if (rounded === r.v || r.finishT !== null) return;
    const x = Math.round(xAt(r, t));
    r.seg.push(t, x, rounded);
    r.t0 = t;
    r.x0 = x;
    r.v = rounded;
  }

  // 그 시간 구간에 동시에 떠 있는 자막이 가장 많을 때의 수
  function captionLoad(from: number, to: number): number {
    const active = captions.filter((c) => c.t < to && c.t + c.dur > from);
    let max = 0;
    for (const probe of [from, ...active.map((c) => c.t).filter((t) => t >= from)]) {
      max = Math.max(max, active.filter((c) => c.t <= probe && c.t + c.dur > probe).length);
    }
    return max;
  }

  function addCaption(c: Omit<MarathonCaption, 'dur'>, limit = MARATHON.maxCaptions): boolean {
    if (captionLoad(c.t, c.t + MARATHON.captionMs) >= limit) return false;
    captions.push({ ...c, dur: MARATHON.captionMs });
    return true;
  }

  /** a가 b보다 앞 순위면 음수 */
  function ahead(a: Sim, b: Sim, t: number): number {
    const af = a.finishT !== null && a.finishT <= t;
    const bf = b.finishT !== null && b.finishT <= t;
    if (af !== bf) return af ? -1 : 1;
    if (af && bf) return a.finishT! - b.finishT! || a.tiebreak - b.tiebreak;
    return xAt(b, t) - xAt(a, t) || a.tiebreak - b.tiebreak;
  }

  /** 앞에서 count명(전체를 정렬하지 않아 100명이어도 가볍게, 순서는 정렬한 결과와 같음) */
  function leaders(t: number, count: number): Sim[] {
    const top: Sim[] = [];
    for (const r of runners) {
      let i = top.length;
      while (i > 0 && ahead(r, top[i - 1], t) < 0) i--;
      if (i < count) {
        top.splice(i, 0, r);
        if (top.length > count) top.pop();
      }
    }
    return top;
  }

  function trySpawnEvent(t: number) {
    if (captionLoad(t, t + MARATHON.captionMs) >= MARATHON.maxCaptions) return;
    const eligible = runners.filter((r) => {
      if (r.finishT !== null || r.eventUntil > t || r.cooldownUntil > t || t < r.startAfter) return false;
      const x = xAt(r, t);
      return x >= EVENT_X_MIN && x <= EVENT_X_MAX;
    });
    if (eligible.length === 0) return;

    let kind = weightedKind(rnd());
    const a = pick(eligible);
    let b: Sim | null = null;
    if (kind === 'crash' || kind === 'scuffle') {
      const ax = xAt(a, t);
      const partners = eligible.filter((r) => r !== a && Math.abs(r.lane - a.lane) <= PAIR_LANES && Math.abs(xAt(r, t) - ax) <= PAIR_GAP);
      if (partners.length) b = pick(partners);
      else kind = rnd() < 0.5 ? 'fall' : 'slow'; // 부딪힐 상대가 없으면 혼자 겪는 이벤트로
    }

    const rule = EVENT_RULES[kind];
    const dur = Math.round((between(rule.dur[0], rule.dur[1]) * kEvent) / STEP) * STEP;
    const targets = b ? [a, b] : [a];
    const [first] = leaders(t, 1);
    const nobodyFinished = first.finishT === null || first.finishT > t;
    const leader = nobodyFinished ? first : null;
    // 선두가 얽힌 사고는 선두 이름을 앞에 둡니다.
    if (b && leader === b) targets.reverse();
    const lead = leader !== null && targets[0] === leader && kind !== 'boost' && kind !== 'slow';

    const id = events.length + 1;
    const c = colorFor(targets, t);
    const x = Math.round(xAt(a, t));
    events.push({ id, kind, t, dur, runners: targets.map((r) => r.id), color: c, x });
    for (const r of targets) {
      r.mult = rule.mult;
      r.eventUntil = t + dur;
      r.cooldownUntil = t + dur + 4_000 * kEvent;
      setVelocity(r, t, V0 * r.pace * r.mult);
    }

    const templates =
      kind === 'fall' ? (lead ? CAPTIONS.leadFall : CAPTIONS.fall)
      : kind === 'crash' ? (lead ? CAPTIONS.leadCrash : CAPTIONS.crash)
      : kind === 'scuffle' ? (lead ? CAPTIONS.leadScuffle : CAPTIONS.scuffle)
      : CAPTIONS[kind];
    mark(targets, c, t + Math.max(dur, MARATHON.captionMs));
    addCaption({ t, text: pick(templates), refs: targets.map((r) => r.id), color: c, big: lead, x, lane: targets[0].lane });
    if (kind === 'fall') {
      // 다시 일어나는 순간도 실제로 일어난 일이라 자막으로 알립니다(자막이 너무 많으면 생략).
      if (addCaption({ t: t + dur, text: pick(CAPTIONS.recover), refs: [a.id], color: c, big: false, x, lane: a.lane })) {
        mark([a], c, t + dur + MARATHON.captionMs);
      }
    }
  }

  function weightedKind(roll: number): Kind {
    const total = Object.values(EVENT_RULES).reduce((s, r) => s + r.weight, 0);
    let acc = 0;
    for (const [kind, rule] of Object.entries(EVENT_RULES) as [Kind, (typeof EVENT_RULES)[Kind]][]) {
      acc += rule.weight / total;
      if (roll < acc) return kind;
    }
    return 'boost';
  }

  const lambda = Math.min(1.5, Math.max(0.15, 0.0145 * runners.length)); // 초당 이벤트 수
  const watchTop = Math.max(1, Math.min(3, slots || 3));
  const candidatesTotal = runners.filter((r) => r.candidate).length;
  const needCandidates = Math.min(slots, candidatesTotal);
  // 결승선을 MARATHON.finishers명이 통과하면 끝(수상 인원이 더 많으면 그만큼, 상품 후보가 모자라면 더 이어 감)
  const needFinishers = Math.min(Math.max(slots, MARATHON.finishers), runners.length);

  let prevTop: Id[] = [];
  let lastOvertakeAt = -Infinity;
  const lastOvertakeOf = new Map<Id, number>();
  let finishedCount = 0;
  let candidatesFinished = 0;
  let endT = maxMs;
  let stopAt: number | null = null; // 결승 인원이 다 차서 경기가 멈춘 시각

  for (let t = 0; t < endT && stopAt === null; t += STEP) {
    // 1) 이벤트가 끝난 선수 · 페이스 바뀌는 선수 · 출발하는 선수
    for (const r of runners) {
      if (r.finishT !== null) continue;
      if (r.eventUntil && r.eventUntil <= t) {
        r.eventUntil = 0;
        r.mult = 1;
      }
      if (r.paceUntil <= t) {
        r.pace = nextPace(r.pace);
        r.paceUntil = t + paceGap();
      }
      setVelocity(r, t, t < r.startAfter ? 0 : V0 * r.pace * r.mult);
    }

    // 2) 새 이벤트
    if (t >= EVENT_FROM_MS * k && rnd() < (lambda * STEP) / 1000) trySpawnEvent(t);

    // 3) 순위 변동 자막(실제로 순위가 오른 경우만)
    if (t >= OVERTAKE_FROM_MS * k && t % 500 === 0) {
      const top = leaders(t, watchTop);
      const anyFinished = top.some((r) => r.finishT !== null && r.finishT <= t);
      if (!anyFinished && t - lastOvertakeAt >= 2_500) {
        for (let rank = 1; rank <= top.length; rank++) {
          const r = top[rank - 1];
          const before = prevTop.indexOf(r.id);
          const movedUp = before === -1 || before + 1 > rank;
          if (!movedUp || t - (lastOvertakeOf.get(r.id) ?? -Infinity) < 6_000) continue;
          const c = colorFor([r], t);
          const ok = addCaption({
            t,
            text: pick(rank === 1 ? CAPTIONS.lead : CAPTIONS.overtake),
            refs: [r.id],
            r: rank,
            color: c,
            big: rank === 1,
            x: Math.round(xAt(r, t)),
            lane: r.lane,
          });
          if (ok) {
            mark([r], c, t + MARATHON.captionMs);
            lastOvertakeAt = t;
            lastOvertakeOf.set(r.id, t);
          }
          break;
        }
      }
      prevTop = top.map((r) => r.id);
    }

    // 4) 결승 통과(대부분의 순간에는 아무도 없으니 배열을 만들지 않음)
    let crossing: { r: Sim; at: number }[] | null = null;
    for (const r of runners) {
      if (r.finishT === null && r.v > 0 && r.x0 + r.v * (t + STEP - r.t0) >= TRACK) (crossing ??= []).push({ r, at: r.t0 + (TRACK - r.x0) / r.v });
    }
    if (crossing) crossing.sort((a, b) => a.at - b.at);
    for (const { r, at } of crossing ?? []) {
      if (stopAt !== null && at > stopAt) break; // 경기가 끝난 뒤에 들어오는 선수는 결승 기록 없음
      r.finishT = Math.round(at * 1000) / 1000;
      finishedCount++;
      if (r.candidate) candidatesFinished++;
      if (finishedCount <= Math.max(3, slots)) {
        const at = Math.ceil(r.finishT);
        const c = colorFor([r], at);
        const ok = addCaption(
          {
            t: at,
            text: pick(finishedCount === 1 ? CAPTIONS.finishFirst : CAPTIONS.finish),
            refs: [r.id],
            r: finishedCount,
            color: c,
            big: finishedCount === 1,
            x: TRACK,
            lane: r.lane,
          },
          MARATHON.maxCaptions + 1,
        );
        if (ok) mark([r], c, at + MARATHON.captionMs);
      }
      if (stopAt === null && candidatesFinished >= needCandidates && finishedCount >= needFinishers) {
        stopAt = Math.ceil(r.finishT);
        endT = Math.min(maxMs, stopAt + MARATHON.tailMs);
      }
    }
    if (stopAt === null && finishedCount === runners.length) endT = t + STEP + 1_500;
  }

  // 경기 종료: 결승선을 넘지 못한 선수는 그 자리에 멈추고(뒤따르던 무리가 결승선을 넘어 기록이 생기지 않게),
  // 결승 기록이 있는 선수만 남은 시간 동안 결승선을 지나 달려 나갑니다. 순위는 멈춘 위치로 매깁니다.
  const stop = stopAt ?? endT;
  for (const r of runners) {
    if (r.finishT !== null && r.finishT > stop) r.finishT = null;
    if (r.finishT === null) setVelocity(r, stop, 0);
  }
  for (const e of events) if (e.t + e.dur > stop) e.dur = Math.max(0, stop - e.t);
  const final = [...runners].sort((a, b) => {
    if ((a.finishT === null) !== (b.finishT === null)) return a.finishT === null ? 1 : -1;
    if (a.finishT !== null && b.finishT !== null) return a.finishT - b.finishT || a.tiebreak - b.tiebreak;
    return positionAt(b.seg, endT) - positionAt(a.seg, endT) || a.tiebreak - b.tiebreak;
  });
  const place = new Map(final.map((r, i) => [r.id, i + 1]));

  const out: MarathonRunner[] = runners.map((r) => ({ id: r.id, seg: r.seg, finishT: r.finishT, place: place.get(r.id)! }));
  return {
    seed,
    durationMs: endT,
    runners: out,
    events: events.filter((e) => e.dur > 0),
    captions: captions.filter((c) => c.t <= stop).sort((a, b) => a.t - b.t),
  };
}

/** 최종 순위(1위부터 참가자 ID) */
export function finishOrder(race: Pick<MarathonRace, 'runners'>): Id[] {
  return [...race.runners].sort((a, b) => a.place - b.place).map((r) => r.id);
}
