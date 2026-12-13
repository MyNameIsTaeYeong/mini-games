// 휴대폰 중계(파티 경품추첨 버전에서만). 참가자도 휴대폰으로 중계를 보되, 자기 선수 · 자기 기록이 가운데 옵니다.
//   · liveView: 모두에게 같은 장면. 발표용 화면 뷰(ScreenView)에서 휴대폰에 필요한 것만 추려, 앞 화면보다 먼저 알려 주는 일이 없습니다.
//   · liveTally: 참가 · 제출 인원처럼 자주 바뀌는 숫자. 장면과 나눠 두어 장면을 통째로 다시 보내지 않습니다.
//   · MineBook: 사람마다 다른 내 것(내 줄 · 내 기록 · 내 순위 · 당첨). 한 번 보낼 때 공통 계산은 한 번만 합니다.
//   · raceFile: 마라톤 타임라인. 180명에게 함께 나가므로 한 번만 압축해 두고 HTTP로 내려 줍니다.
import { gzipSync } from 'node:zlib';
import type {
  DoorRound,
  Id,
  LiveRound,
  LiveTally,
  LiveView,
  LupiRound,
  MarathonRace,
  MarathonRound,
  MyAward,
  MyRecord,
  MyRound,
  NsecRound,
  Participant,
  PlaneRound,
  PlayerMine,
  RaceFile,
  Round,
  ScreenView,
} from '../shared/types.ts';
import { GAME_NAMES } from '../shared/games.ts';
import { formatError, formatSec, formatTarget } from '../shared/format.ts';
import { formatDecimal } from '../shared/lupi.ts';
import { formatKm, formatRaceTime, positionAt } from '../shared/marathon.ts';
import { LUPI, lupiCellTiming, NSEC, nsecRowOffset } from '../shared/timing.ts';
import { lupiWinCells, nsecRevealRows, type Engine } from './engine.ts';

const NEAR = 3; // 출발선에서 보여 줄 내 앞뒤 줄 수
const CELLS = 7; // 숫자 심리전: 휴대폰에 보낼 최근 칸 수(지난 결과 띠)
const RECENT = 6; // 종이비행기: 막 도착한 메시지 수

/** 휴대폰 중계를 켤지. 파티 버전이고, 지금 보여 주는 게임도 파티 버전으로 시작했을 때만 */
export function isLiveOn(engine: Engine): boolean {
  if (engine.data.settings.edition !== 'party') return false;
  const r = engine.data.show.view === 'round' ? engine.current() : undefined;
  return !r || r.edition === 'party';
}

// ───────────────────────────── 모두에게 같은 장면 ─────────────────────────────

/** 발표용 화면 뷰에서 휴대폰에 필요한 것만 추립니다 */
export function liveView(engine: Engine, screen: ScreenView): LiveView {
  return {
    show: screen.view,
    title: screen.title,
    subtitle: screen.subtitle,
    dateText: screen.dateText,
    prize: screen.prize,
    round: screen.round ? liveRound(engine, screen.round) : null,
    finale: screen.finale,
    credits: screen.credits,
  };
}

function liveRound(engine: Engine, s: NonNullable<ScreenView['round']>): LiveRound {
  switch (s.game) {
    case 'marathon': {
      const r = engine.current();
      const race = s.race && r?.game === 'marathon' ? { url: `/api/race/${raceKeyOf(r)}`, startAt: s.race.startAt, durationMs: s.race.durationMs } : null;
      return { game: 'marathon', no: s.no, stageAt: s.stageAt, stage: s.stage, slots: s.slots, race, awards: s.awards };
    }
    case 'door':
      return {
        game: 'door',
        no: s.no,
        stageAt: s.stageAt,
        stage: s.stage,
        slots: s.slots,
        survivors: s.stage === 'entry' ? 0 : s.survivors, // 참가 인원은 liveTally로
        questionNo: s.questionNo,
        question: s.question && { text: s.question.text, a: s.question.a, b: s.question.b, openedAt: s.question.openedAt, deadline: s.question.deadline },
        counts: s.counts,
        survivorList: s.survivorList,
        cards: s.cards && { reason: s.cards.reason, need: s.cards.need, candidates: s.cards.candidates, shuffled: s.cards.shuffled, picks: s.cards.picks },
        final: s.final,
      };
    case 'nsec': {
      const { entrants: _entrants, submitted: _submitted, ...rest } = s;
      return rest;
    }
    case 'lupi': {
      const { submitted: _submitted, eligible: _eligible, cells, ...rest } = s;
      // 두근두근이 끝나기 전의 칸은 몇 명이 썼는지 · 당첨인지 담지 않습니다(1명 칸과 여러 명 칸이 똑같이 보이게).
      const tail = cells.slice(-CELLS).map((c) => (c.count > 0 && !c.name && !c.names ? { ...c, count: 1, win: false, winNo: 0, again: false } : c));
      return { ...rest, shown: cells.length, cells: tail };
    }
    case 'plane': {
      const { messages: _messages, eligible: _candidates, ...rest } = s;
      return rest;
    }
  }
}

export function liveTally(screen: ScreenView): LiveTally {
  const r = screen.round;
  if (!r) return { n: screen.connected, of: null };
  switch (r.game) {
    case 'marathon':
      return { n: r.runners.length, of: null };
    case 'door':
      return r.question ? { n: r.question.answered, of: r.question.total } : { n: r.entrants, of: null };
    case 'nsec':
      return r.stage === 'setup' || r.stage === 'entry' || r.stage === 'ready' ? { n: r.entrants, of: null } : { n: r.submitted, of: r.entrants };
    case 'lupi':
      return { n: r.submitted, of: r.eligible };
    case 'plane':
      return { n: r.messages.length, of: null, recent: r.messages.slice(-RECENT).map((m) => ({ id: m.id, text: m.text })) };
  }
}

// ───────────────────────────── 사람마다 다른 내 것 ─────────────────────────────

/** 끝난 게임의 기록은 바뀌지 않으므로 회차마다 한 번만 계산해 둡니다(이름은 담지 않음) */
const recordCache = new WeakMap<Round, { key: string; book: Map<Id, MyRecord> }>();

/**
 * 휴대폰으로 한 번 보낼 때 만드는 장부. 180명이 같은 계산(줄 번호 · 순위 · 당첨 자리)을 되풀이하지 않게
 * 처음 한 번만 표로 만들어 두고, 사람마다는 찾아보기만 합니다.
 */
export class MineBook {
  readonly on: boolean;
  private engine: Engine;
  private now: number;
  private round: Round | undefined; // 휴대폰에 게임 장면을 보여 줄 때만
  private names: Map<Id, string> | null = null;
  private lanes: Map<Id, number> | null = null;
  private awards: Map<Id, MyAward> | null = null;
  private prizes: Map<Id, { id: Id; name: string }[]> | null = null;
  private books: Map<Id, MyRecord>[] | null = null;

  constructor(engine: Engine) {
    this.engine = engine;
    this.now = engine.now();
    this.on = isLiveOn(engine);
    this.round = this.on && engine.data.show.view === 'round' ? engine.current() : undefined;
  }

  of(p: Participant): PlayerMine {
    const r = this.round;
    // 기록 목록은 게임 장면이 아닐 때와 게임 안내(준비) 때만 보여 주므로 그때만 담습니다(게임 중에는 보낼 양을 줄임).
    const records = !r || r.stage === 'setup' ? this.recordsOf(p.id) : null;
    return { round: r ? this.mine(r, p.id) : null, records, prizes: this.prizesOf(p.id) };
  }

  // ── 지금 게임에서의 나

  private mine(r: Round, id: Id): MyRound {
    const lane = this.laneOf(r, id);
    const joined = lane >= 0;
    const award = this.awardOf(r, id);
    switch (r.game) {
      case 'marathon': {
        const lining = joined && (r.stage === 'entry' || r.stage === 'ready');
        const near = lining ? r.entrants.slice(Math.max(0, lane - NEAR), lane + NEAR + 1).map((x) => ({ id: x, name: this.nameOf(x) })) : [];
        return { game: 'marathon', joined, lane, near, award };
      }
      case 'door':
        return this.mineDoor(r, id, joined, award);
      case 'nsec':
        return this.mineNsec(r, id, joined, award);
      case 'lupi':
        return this.mineLupi(r, id, award);
      case 'plane': {
        const m = r.messages.find((x) => x.participantId === id);
        return { game: 'plane', joined, message: m ? { id: m.id, text: m.text } : null, award };
      }
    }
  }

  private mineDoor(r: DoorRound, id: Id, joined: boolean, award: MyAward): MyRound {
    const last = r.asked.length - 1;
    const asked = r.asked[last];
    // 마감했어도 집계를 공개하기 전이면 이번 문항의 결과는 아직 모르는 것으로 합니다.
    const open = r.stage === 'question' || r.stage === 'closed' ? last : last + 1;
    let outQ = 0;
    for (let q = 0; q < open && !outQ; q++) if (r.asked[q].result?.eliminated.includes(id)) outQ = q + 1;
    return {
      game: 'door',
      joined,
      alive: joined && outQ === 0,
      outQ,
      choice: asked?.choices[id] ?? null,
      card: r.cards?.pool.includes(id) ?? false,
      award,
    };
  }

  private mineNsec(r: NsecRound, id: Id, joined: boolean, award: MyAward): MyRound {
    const rec = r.records[id];
    const mine: MyRound = { game: 'nsec', joined, record: rec ? { ms: rec.ms, status: rec.status } : null, rank: 0, pos: -1, ranked: 0, top: false, award };
    if (r.stage !== 'reveal' || !r.ranking) return mine;
    mine.ranked = r.ranking.length;
    const i = r.ranking.findIndex((x) => x.participantId === id);
    if (i < 0) return mine;
    const total = nsecRevealRows(r).length;
    if (i >= total) {
      // 앞 화면 순위표(상위 10명)에 나오지 않는 순위는 공개가 시작될 때 바로 알려 줍니다.
      mine.rank = r.ranking[i].rank;
    } else if (this.now >= r.revealAt + nsecRowOffset(total - 1 - i, total)) {
      mine.rank = r.ranking[i].rank;
      mine.pos = i;
    } else {
      mine.top = true;
    }
    return mine;
  }

  private mineLupi(r: LupiRound, id: Id, award: MyAward): MyRound {
    const sub = r.subs[r.subs.length - 1];
    const value = sub?.entries[id]?.value ?? null;
    let result: Extract<MyRound, { game: 'lupi' }>['result'] = null;
    if (value !== null && sub?.cells) {
      const i = sub.cells.findIndex((c) => c.from === value && c.to === value);
      const cell = sub.cells[i];
      const win = lupiWinCells(sub).includes(i);
      const shown = cell && (i < sub.shown - 1 || (i === sub.shown - 1 && this.now >= sub.stepAt + lupiCellTiming(cell.count, win, cell.again).nameIn));
      if (shown) result = { count: cell.count, kind: cell.count > 1 ? 'dup' : win ? 'win' : cell.again ? 'again' : 'unique' };
      else if (r.stage === 'done' && r.boardAt) {
        // 내 숫자까지 가기 전에 끝났으면 전체 숫자를 공개한 뒤에 알려 줍니다(혼자 쓴 숫자였으면 “아까비”).
        const count = Object.values(sub.entries).filter((e) => e.value === value).length;
        result = { count, kind: count > 1 ? 'dup' : 'unique' };
      }
    }
    return { game: 'lupi', joined: value !== null || this.laneOf(r, id) >= 0, value, result, award };
  }

  private nameOf(id: Id): string {
    this.names ??= new Map(this.engine.data.participants.map((p) => [p.id, p.name]));
    return this.names.get(id) ?? '';
  }

  private laneOf(r: Round, id: Id): number {
    this.lanes ??= new Map(r.entrants.map((x, i) => [x, i]));
    return this.lanes.get(id) ?? -1;
  }

  /** 이 회차의 당첨 자리. 앞 화면에서 당첨이 공개된 시각 뒤에만 담습니다 */
  private awardOf(r: Round, id: Id): MyAward {
    this.awards ??= shownAwards(r, this.now);
    return this.awards.get(id) ?? null;
  }

  // ── 내 기록 · 받은 상품

  private prizesOf(id: Id): { id: Id; name: string }[] {
    if (!this.prizes) {
      this.prizes = new Map();
      // 지금 게임의 당첨은 앞 화면에 공개된 것만(기록은 공개를 시작할 때 미리 남습니다)
      const cur = this.engine.current();
      const shown = cur ? shownAwards(cur, this.now) : null;
      for (const w of this.engine.data.wins) {
        if (w.voided || (w.roundId === cur?.id && shown?.get(w.participantId) !== 'win')) continue;
        const prize = this.engine.prize(w.prizeId);
        if (prize) this.prizes.set(w.participantId, [...(this.prizes.get(w.participantId) ?? []), { id: prize.id, name: prize.name }]);
      }
    }
    return this.prizes.get(id) ?? [];
  }

  private recordsOf(id: Id): MyRecord[] {
    if (!this.books) {
      this.books = [];
      const { rounds } = this.engine.data;
      for (let i = rounds.length - 1; i >= 0; i--) {
        const r = rounds[i];
        // 연출이 끝나 결과가 모두 공개된 게임만
        if (r.voided || !this.engine.isFinished(r) || this.now < r.busyUntil) continue;
        this.books.push(recordBook(r));
      }
    }
    const out: MyRecord[] = [];
    for (const book of this.books) {
      const rec = book.get(id);
      if (rec) out.push(rec);
    }
    return out;
  }
}

/** 이 회차에서 지금까지 공개된 당첨 자리 */
function shownAwards(r: Round, now: number): Map<Id, MyAward> {
  const out = new Map<Id, MyAward>();
  switch (r.game) {
    case 'marathon':
      if (r.stage === 'result') for (const a of r.awards ?? []) out.set(a.participantId, a.kind);
      break;
    case 'nsec': {
      // 앞 화면처럼 1위까지 모두 공개된 뒤에만(먼저 보이면 1위가 기당첨자라는 걸 미리 알려 줌).
      // 1위가 기당첨자면 앞 화면에서 상품이 다음 순위로 넘어가는 순간에 맞춰 당첨을 알립니다.
      const total = r.stage === 'reveal' ? nsecRevealRows(r).length : 0;
      if (!total) break;
      const since = now - (r.revealAt + nsecRowOffset(total - 1, total));
      const winMs = r.awards?.[0]?.kind === 'again' ? NSEC.passMs : 0;
      for (const a of r.awards ?? []) if (since >= (a.kind === 'again' ? NSEC.giftMs : winMs)) out.set(a.participantId, a.kind);
      break;
    }
    case 'lupi': {
      const sub = r.subs[r.subs.length - 1];
      if (!sub?.cells) break;
      const wins = lupiWinCells(sub);
      for (let i = 0; i < sub.shown; i++) {
        const cell = sub.cells[i];
        if (cell.count !== 1 || !cell.owner) continue;
        const win = wins.includes(i);
        if (!win && !cell.again) continue;
        if (i === sub.shown - 1 && now < sub.stepAt + lupiCellTiming(1, win, cell.again).nameIn) continue;
        out.set(cell.owner, win ? 'win' : 'again');
      }
      if (sub.drawn && now >= (sub.drawAt ?? 0) + LUPI.drawSpinMs) for (const id of sub.drawn) out.set(id, 'win');
      break;
    }
    case 'door':
      for (const p of r.cards?.picks ?? []) if (now >= p.revealAt) out.set(p.participantId, 'win');
      if (r.final && (r.stage === 'final' || r.stage === 'cards')) {
        for (const id of r.final.direct) out.set(id, 'win');
        if (r.stage === 'final') for (const id of r.final.again) out.set(id, 'again');
      }
      break;
    case 'plane':
      for (const d of r.draws) if (now >= d.nameAt) out.set(d.participantId, 'win');
      break;
  }
  return out;
}

// ───────────────────────────── 끝난 게임의 내 기록 ─────────────────────────────

function recordBook(r: Round): Map<Id, MyRecord> {
  const key = `${r.stage}|${r.stageAt}|${r.game === 'plane' ? r.draws.length : 0}`; // 종이비행기는 끝난 뒤에도 한 번 더 추첨할 수 있음
  const hit = recordCache.get(r);
  if (hit?.key === key) return hit.book;
  const awards = shownAwards(r, Number.POSITIVE_INFINITY);
  const book = new Map<Id, MyRecord>();
  const add = (id: Id, title: string, main: string, sub: string) => book.set(id, { no: r.no, game: r.game, title, main, sub, award: awards.get(id) ?? null });
  switch (r.game) {
    case 'marathon':
      recordMarathon(r, add);
      break;
    case 'door':
      recordDoor(r, add);
      break;
    case 'nsec':
      recordNsec(r, add);
      break;
    case 'lupi':
      recordLupi(r, add);
      break;
    case 'plane':
      recordPlane(r, add);
      break;
  }
  recordCache.set(r, { key, book });
  return book;
}

type Add = (id: Id, title: string, main: string, sub: string) => void;

function recordMarathon(r: MarathonRound, add: Add): void {
  const race = r.race;
  if (!race) return;
  for (const x of race.runners) {
    const how = x.finishT !== null ? `완주 ${formatRaceTime(x.finishT)}` : `${formatKm(positionAt(x.seg, race.durationMs))} 지점`;
    add(x.id, GAME_NAMES.marathon, `${x.place}위`, `${race.runners.length}명 중 · ${how}`);
  }
}

function recordNsec(r: NsecRound, add: Add): void {
  const title = `정확히 ${formatTarget(r.targetMs)}초${r.practice ? ' 연습' : ''}`;
  const rankOf = new Map((r.ranking ?? []).map((x) => [x.participantId, x]));
  for (const id of r.entrants) {
    const row = rankOf.get(id);
    if (row) add(id, title, `${formatSec(row.ms)}초`, `${rankOf.size}명 중 ${row.rank}위 · 오차 ${formatError(row.ms - r.targetMs)}초`);
    else add(id, title, r.records[id] ? '무효' : '기록 없음', r.records[id] ? '화면을 벗어나 기록이 무효예요' : '시간 안에 누르지 않았어요');
  }
}

function recordLupi(r: LupiRound, add: Add): void {
  const sub = r.subs[r.subs.length - 1];
  if (!sub) return;
  const counts = new Map<string, number>();
  for (const e of Object.values(sub.entries)) counts.set(e.value, (counts.get(e.value) ?? 0) + 1);
  for (const [id, e] of Object.entries(sub.entries)) {
    const n = counts.get(e.value) ?? 1;
    add(id, GAME_NAMES.lupi, formatDecimal(e.value, 12), sub.drawn?.includes(id) ? '랜덤 추첨으로 당첨' : n === 1 ? '나 혼자 쓴 숫자' : `${n}명이 같은 숫자`);
  }
}

function recordDoor(r: DoorRound, add: Add): void {
  const out = new Map<Id, number>();
  r.asked.forEach((a, q) => a.result?.eliminated.forEach((id) => out.has(id) || out.set(id, q + 1)));
  for (const id of r.entrants) {
    const q = out.get(id);
    add(id, GAME_NAMES.door, q ? `${q}번째 문항 탈락` : '끝까지 생존', q ? `${r.entrants.length}명 중 · ${q - 1}문항 통과` : `${r.entrants.length}명 중 ${r.survivors.length}명 생존`);
  }
}

function recordPlane(r: PlaneRound, add: Add): void {
  for (const m of r.messages) add(m.participantId, '종이비행기', '메시지 전송', m.text.replace(/\s+/g, ' '));
}

// ───────────────────────────── 마라톤 타임라인 파일 ─────────────────────────────

interface Packed {
  names: string;
  raw: Buffer;
  gz: Buffer;
}

// 회차 · 시드로 찾습니다. 출발 전에 미리 만든 것을 출발 뒤에도 그대로 쓰고, 최근 몇 경기만 남겨 둡니다.
const packed = new Map<string, Packed>();
const PACKED_KEEP = 4;

const keyOf = (roundId: Id, seed: number) => `${roundId}-${seed}`;
const raceKeyOf = (r: MarathonRound) => keyOf(r.id, r.race!.seed);

function pack(engine: Engine, roundId: Id, race: Omit<MarathonRace, 'startAt'>): Packed {
  const key = keyOf(roundId, race.seed);
  const nameOf = new Map(engine.data.participants.map((p) => [p.id, p.name]));
  const names = race.runners.map((x) => nameOf.get(x.id) ?? '');
  const joined = names.join('\n');
  const hit = packed.get(key);
  if (hit?.names === joined) return hit;
  const file: RaceFile = { seed: race.seed, durationMs: race.durationMs, runners: race.runners, events: race.events, captions: race.captions, names };
  const raw = Buffer.from(JSON.stringify(file));
  const out: Packed = { names: joined, raw, gz: gzipSync(raw) };
  packed.delete(key);
  packed.set(key, out);
  if (packed.size > PACKED_KEEP) packed.delete(packed.keys().next().value!);
  return out;
}

/** 출발한 경기의 타임라인(압축본 포함). 출발 전이거나 휴대폰 중계가 아니면 null */
export function raceFile(engine: Engine, key: string): { raw: Buffer; gz: Buffer } | null {
  const r = engine.data.rounds.find((x): x is MarathonRound => x.game === 'marathon' && !x.voided && x.race !== null && raceKeyOf(x) === key);
  return r?.race && r.edition === 'party' ? pack(engine, r.id, r.race) : null;
}

/** 참가 마감 뒤 미리 계산해 둔 경기를 압축까지 해 둡니다(출발하자마자 모두가 받아 가도록) */
export function warmRaceFile(engine: Engine): void {
  const race = engine.prepared();
  const r = engine.current();
  if (race && r && isLiveOn(engine)) pack(engine, r.id, race);
}
