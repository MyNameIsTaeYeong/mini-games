// 화면별 뷰 만들기. 휴대폰에는 참여에 필요한 정보만, 발표용 화면에는 공개 시점이 지난 정보만 담습니다.
import type {
  AdminAction,
  AdminRound,
  AdminView,
  DoorRound,
  FlowCommand,
  Id,
  LupiRound,
  NsecRound,
  Participant,
  PlaneRound,
  PlayerMe,
  PlayerView,
  PlayerViewBody,
  Prize,
  Round,
  ScreenAward,
  ScreenLupiBoard,
  ScreenLupiDraw,
  ScreenPerson,
  ScreenPrize,
  ScreenRound,
  ScreenView,
} from '../shared/types.ts';
import { GAME_NAMES, NSEC_PRESETS, nsecPlace } from '../shared/games.ts';
import { EDITIONS } from '../shared/editions.ts';
import { formatTarget } from '../shared/format.ts';
import { compareDecimal } from '../shared/lupi.ts';
import { nameKey } from '../shared/names.ts';
import { DOOR, NSEC, PLANE, LUPI, lupiCellTiming, nsecRowOffset } from '../shared/timing.ts';
import { Engine, lupiTarget, lupiWinCells, nsecRevealRows } from './engine.ts';
import { MineBook } from './live.ts';
import { finishOrder } from './games/marathon.ts';
import { openPositions } from './games/cards.ts';
import { eligibleMessages } from './games/plane.ts';

const imageUrl = (prize: Prize | undefined) => (prize?.imageId ? `/img/${encodeURIComponent(prize.imageId)}` : null);

// ───────────────────────────── 휴대폰 ─────────────────────────────

const DONE = '참여 완료! 앞 화면을 봐 주세요';

/** book: 여러 명에게 한꺼번에 보낼 때 공통 계산을 나눠 쓰는 장부(휴대폰 중계, 파티 버전에서만 내용이 있음) */
export function playerView(engine: Engine, token: string | null, book = new MineBook(engine)): PlayerView {
  const edition = engine.data.settings.edition;
  const p = engine.participantByToken(token);
  const view: PlayerView = { ...playerBody(engine, p), brand: EDITIONS[edition].brand, edition };
  if (p && book.on) view.mine = book.of(p);
  return view;
}

function playerBody(engine: Engine, p: Participant | undefined): PlayerViewBody {
  if (!p) return engine.isFresh() ? { kind: 'enter', fresh: true } : { kind: 'enter' };
  const me: PlayerMe = { id: p.id, name: p.name };
  const lobby: PlayerViewBody = { kind: 'lobby', me };
  const r = engine.current();
  if (!r) return lobby;
  const now = engine.now();
  const joined = r.entrants.includes(p.id);
  const done = (text = DONE): PlayerViewBody => ({ kind: 'done', me, text });
  const closed: PlayerViewBody = { kind: 'closed', me };
  const playing: PlayerViewBody = { kind: 'playing', me };

  switch (r.game) {
    case 'marathon':
      switch (r.stage) {
        case 'setup':
        case 'result':
          return lobby;
        case 'entry':
          return joined ? done() : { kind: 'join', me, roundNo: r.no, game: r.game };
        case 'ready':
          return joined ? done() : closed;
        case 'racing':
        case 'finished':
          return joined ? playing : closed;
      }
      break;
    case 'door': {
      const asked = r.asked[r.asked.length - 1];
      switch (r.stage) {
        case 'setup':
        case 'final':
          return lobby;
        case 'entry':
          return joined ? done() : { kind: 'join', me, roundNo: r.no, game: r.game };
        case 'ready':
          return joined ? playing : closed;
        case 'question':
          if (asked.participants.includes(p.id)) {
            if (now <= asked.deadline) {
              return { kind: 'door', me, roundNo: r.no, q: r.asked.length - 1, text: asked.text, a: asked.a, b: asked.b, deadline: asked.deadline, choice: asked.choices[p.id] ?? null };
            }
            return playing;
          }
          return joined ? done() : closed;
        case 'closed':
          // 결과가 공개되기 전에는 탈락 여부를 알려 주지 않습니다.
          return asked.participants.includes(p.id) ? playing : joined ? done() : closed;
        case 'counts':
        case 'survivors':
          return r.survivors.includes(p.id) ? playing : joined ? done() : closed;
        case 'cards':
          return joined ? done() : closed;
      }
      break;
    }
    case 'nsec': {
      // 누른 뒤에는 내 기록(내가 잰 시간)만 휴대폰에 보여 줍니다. 순위 · 다른 사람 기록은 앞 화면에서
      const rec = r.records[p.id];
      const mine = (): PlayerViewBody => ({ kind: 'done', me, text: DONE, nsec: { ms: rec!.ms, status: rec!.status, targetMs: r.targetMs } });
      switch (r.stage) {
        case 'setup':
          return lobby;
        case 'reveal':
          return rec ? mine() : lobby;
        case 'entry':
          return joined ? done() : { kind: 'join', me, roundNo: r.no, game: r.game };
        case 'ready':
          return joined ? playing : closed;
        case 'running':
          if (!joined) return closed;
          if (rec) return mine();
          return { kind: 'nsec', me, roundNo: r.no, targetMs: r.targetMs, visibleMs: r.visibleMs, countdownMs: NSEC.countdownMs, startedAt: r.startedAt, closeAt: r.closeAt };
        case 'closed':
          return rec ? mine() : joined ? done() : closed;
      }
      break;
    }
    case 'lupi': {
      const sub = r.subs[r.subs.length - 1];
      const submittedAny = r.subs.some((s) => s.entries[p.id]);
      switch (r.stage) {
        case 'setup':
        case 'done':
          return lobby;
        case 'entry':
          if (sub.entries[p.id]) return done('제출 완료! 앞 화면을 봐 주세요');
          if (sub.eligible && !sub.eligible.includes(p.id)) return submittedAny ? done() : closed;
          if (now > sub.deadline) return submittedAny ? done() : closed;
          return { kind: 'lupi', me, roundNo: r.no, sub: sub.no, deadline: sub.deadline, winners: r.edition === 'party' ? (r.winners ?? 1) : 1, party: r.edition === 'party' };
        case 'closed':
        case 'reveal':
        case 'draw':
        case 'nowinner':
          return submittedAny ? done() : closed;
      }
      break;
    }
    case 'plane': {
      const sent = r.messages.some((m) => m.participantId === p.id);
      switch (r.stage) {
        case 'setup':
        case 'done':
          return lobby;
        case 'open':
          return sent ? done('전송 완료! 앞 화면을 봐 주세요') : { kind: 'plane', me, roundNo: r.no, maxLength: PLANE.maxLength };
        case 'closed':
        case 'draw':
          return sent ? done('전송 완료! 앞 화면을 봐 주세요') : closed;
      }
      break;
    }
  }
  return lobby;
}

// ───────────────────────────── 발표용 화면 ─────────────────────────────

export function screenView(engine: Engine): ScreenView {
  const d = engine.data;
  const prize = engine.prize(d.show.prizeId);
  const r = engine.current();
  const roundPrize = r ? engine.prize(r.prizeId) : prize;
  const shownPrize = d.show.view === 'round' ? roundPrize : prize;
  return {
    epoch: d.epoch,
    // 게임 문구는 지금 보여 주는 회차가 만들어질 때의 버전을 따름(예전 기록은 송년회)
    edition: d.show.view === 'round' && r ? (r.edition ?? 'yearend') : d.settings.edition,
    brand: EDITIONS[d.settings.edition].brand,
    title: d.settings.title,
    subtitle: d.settings.subtitle,
    dateText: d.settings.dateText,
    connected: engine.connectedCount(),
    sound: d.settings.sound,
    soundTest: engine.soundTest,
    view: d.show.view,
    prize: shownPrize ? screenPrize(engine, shownPrize) : null,
    round: d.show.view === 'round' && r ? screenRound(engine, r) : null,
    finale: d.show.view === 'finale' ? finale(engine) : null,
    credits: d.show.view === 'credits' ? credits(engine) : null,
  };
}

function screenPrize(engine: Engine, prize: Prize): ScreenPrize {
  const prizes = engine.data.prizes;
  const sameGame = prizes.filter((p) => p.game === prize.game);
  const series = sameGame.length > 1 ? `${sameGame.indexOf(prize) + 1}차` : '';
  return {
    order: prizes.indexOf(prize) + 1,
    series,
    id: prize.id,
    name: prize.name,
    quantity: prize.quantity,
    remaining: engine.remaining(prize.id),
    imageUrl: imageUrl(prize),
    game: prize.game,
    gameName: series ? `${GAME_NAMES[prize.game]} ${series}` : GAME_NAMES[prize.game],
  };
}

function person(engine: Engine, id: Id, prev: Set<Id>, showAgain = true): ScreenPerson {
  return { id, name: engine.nameOf(id), again: showAgain && prev.has(id) };
}

function awardsOf(engine: Engine, slots: { participantId: Id; kind: 'win' | 'again'; rank?: number }[], detail?: (id: Id) => string | undefined): ScreenAward[] {
  return slots.map((s) => ({ id: s.participantId, name: engine.nameOf(s.participantId), kind: s.kind, rank: s.rank, detail: detail?.(s.participantId) }));
}

/** 이 회차에 걸린 상품 수(남은 수량 + 이 회차에서 이미 준 수량) */
function roundSlots(engine: Engine, r: Round): number {
  return engine.remaining(r.prizeId) + engine.data.wins.filter((w) => !w.voided && w.roundId === r.id).length;
}

/** 이 회차보다 앞서 상품을 받은 사람(이 회차에서 받은 당첨은 빼고 봄) */
function prevBefore(engine: Engine, r: Round): Set<Id> {
  return new Set(engine.data.wins.filter((w) => !w.voided && w.roundId !== r.id).map((w) => w.participantId));
}

function screenRound(engine: Engine, r: Round): ScreenRound {
  switch (r.game) {
    case 'marathon': {
      const prev = prevBefore(engine, r);
      const racing = r.stage === 'racing' || r.stage === 'finished' || r.stage === 'result';
      return {
        game: 'marathon',
        no: r.no,
        stageAt: r.stageAt,
        stage: r.stage,
        // 파티 버전은 정한 수상 순위까지(상품이 모자라면 남은 만큼). 송년회 버전은 남은 상품 수만큼
        slots: r.places !== undefined ? Math.max(1, Math.min(r.places, roundSlots(engine, r))) : Math.min(6, roundSlots(engine, r) || 3),
        runners: r.entrants.map((id) => person(engine, id, prev)),
        race: racing ? r.race : null,
        awards: r.stage === 'result' && r.awards ? awardsOf(engine, r.awards) : null,
      };
    }
    case 'door':
      return screenDoor(engine, r);
    case 'nsec':
      return screenNsec(engine, r);
    case 'lupi':
      return screenLupi(engine, r);
    case 'plane':
      return screenPlane(engine, r);
  }
}

function screenDoor(engine: Engine, r: DoorRound): ScreenRound {
  const now = engine.now();
  const prev = prevBefore(engine, r);
  const asked = r.asked[r.asked.length - 1];
  const hidden = r.stage === 'question' || r.stage === 'closed'; // 결과 공개 전
  const survivorIds = hidden && asked ? asked.participants : r.stage === 'entry' || r.stage === 'setup' ? r.entrants : r.survivors;
  const showQuestion = asked && (r.stage === 'question' || r.stage === 'closed' || r.stage === 'counts' || r.stage === 'survivors');
  let cards = null;
  if (r.cards && (r.stage === 'cards' || r.stage === 'final')) {
    const c = r.cards;
    const from = c.reason === 'short' && c.fromQ != null ? r.asked[c.fromQ] : undefined;
    cards = {
      reason: c.reason,
      count: c.pool.length,
      need: c.need,
      candidates: c.pool.map((id) => engine.nameOf(id)),
      source: from ? { no: (c.fromQ ?? 0) + 1, text: from.text } : null,
      direct: (r.final?.direct ?? []).map((id) => person(engine, id, prev)),
      shuffled: c.assignment !== null,
      shuffleCount: c.shuffleCount,
      shuffledAt: c.shuffledAt,
      picks: c.picks.map((p) => ({ position: p.position, at: p.at, revealAt: p.revealAt, name: now >= p.revealAt ? engine.nameOf(p.participantId) : null })),
    };
  }
  let final: ScreenAward[] | null = null;
  if (r.stage === 'final' && r.final) {
    const picked = (r.cards?.picks ?? []).map((p) => p.participantId);
    final = [
      ...r.final.direct.map((id) => ({ id, name: engine.nameOf(id), kind: 'win' as const })),
      ...picked.map((id) => ({ id, name: engine.nameOf(id), kind: 'win' as const, detail: '카드' })),
      ...r.final.again.map((id) => ({ id, name: engine.nameOf(id), kind: 'again' as const })),
    ];
  }
  const counts = asked?.result && (r.stage === 'counts' || r.stage === 'survivors')
    ? { a: asked.result.a, b: asked.result.b, none: asked.result.none, outcome: asked.result.outcome }
    : null;
  return {
    game: 'door',
    no: r.no,
    stageAt: r.stageAt,
    stage: r.stage,
    slots: roundSlots(engine, r),
    entrants: r.entrants.length,
    survivors: survivorIds.length,
    candidates: survivorIds.filter((id) => !prev.has(id)).length,
    questionNo: r.asked.length,
    questionTotal: engine.data.questions.length,
    question: showQuestion
      ? { text: asked.text, a: asked.a, b: asked.b, openedAt: asked.openedAt, deadline: asked.deadline, answered: Object.keys(asked.choices).length, total: asked.participants.length }
      : null,
    counts,
    survivorList: r.stage === 'survivors' ? r.survivors.map((id) => person(engine, id, prev, r.survivors.length <= DOOR.againMax)) : null,
    cards,
    final,
  };
}

function screenNsec(engine: Engine, r: NsecRound): ScreenRound {
  const now = engine.now();
  const prev = prevBefore(engine, r);
  const place = r.plan === undefined ? null : nsecPlace(engine.planOf(r.prizeId), r.plan);
  const realRounds = engine.data.rounds.filter((x): x is NsecRound => x.game === 'nsec' && x.prizeId === r.prizeId && !x.voided && !x.practice);
  let reveal = null;
  if (r.stage === 'reveal' && r.ranking) {
    const rows = nsecRevealRows(r);
    const total = rows.length;
    const winners = new Set((r.awards ?? []).filter((a) => a.kind === 'win').map((a) => a.participantId));
    const gifts = new Set((r.awards ?? []).filter((a) => a.kind === 'again').map((a) => a.participantId));
    // 하위 순위부터 공개: 아래에서 i번째 줄
    const timed = rows
      .map((row, idx) => ({ row, revealAt: r.revealAt + nsecRowOffset(total - 1 - idx, total) }))
      .filter((x) => now >= x.revealAt)
      .sort((a, b) => a.revealAt - b.revealAt) // 공개된 순서(하위 순위부터)
      .map(({ row, revealAt }) => ({
        rank: row.rank,
        name: engine.nameOf(row.participantId),
        ms: row.ms,
        error: row.ms - r.targetMs,
        again: prev.has(row.participantId) && (row.rank <= NSEC.againTop || gifts.has(row.participantId)),
        win: winners.has(row.participantId),
        tie: row.tie,
        revealAt,
      }));
    reveal = { startedAt: r.revealAt, total, rows: timed, doneAt: r.revealAt + (total ? nsecRowOffset(total - 1, total) : 0) };
  }
  return {
    game: 'nsec',
    no: r.no,
    stageAt: r.stageAt,
    stage: r.stage,
    targetMs: r.targetMs,
    winners: Math.min(r.winners ?? 1, engine.remaining(r.prizeId) + (r.awards ?? []).filter((a) => a.kind === 'win').length),
    practice: r.practice,
    realNo: place ? place.no : r.practice ? 0 : realRounds.findIndex((x) => x.id === r.id) + 1,
    realTotal: place?.total ?? 0,
    visibleMs: r.visibleMs,
    countdownMs: NSEC.countdownMs,
    entrants: r.entrants.length,
    submitted: Object.keys(r.records).length,
    startedAt: r.startedAt,
    closeAt: r.closeAt,
    reveal,
  };
}

function screenLupi(engine: Engine, r: LupiRound): ScreenRound {
  const now = engine.now();
  const sub = r.subs[r.subs.length - 1];
  const revealing = r.stage === 'reveal' || r.stage === 'draw' || r.stage === 'nowinner' || r.stage === 'done';
  const winCells = sub ? lupiWinCells(sub) : [];
  const winners: { name: string; value: string | null }[] = [];
  const cells = revealing && sub?.cells
    ? sub.cells.slice(0, sub.shown).map((cell, i) => {
        const isLast = i === sub.shown - 1;
        const at = isLast ? sub.stepAt : 0; // 지난 칸은 연출 없이 결과만
        const winNo = winCells.indexOf(i) + 1;
        const timing = lupiCellTiming(cell.count, winNo > 0, cell.again);
        const nameAt = at + timing.nameIn;
        const named = now >= nameAt;
        const name = cell.count === 1 && cell.owner && named ? engine.nameOf(cell.owner) : null;
        if (winNo > 0 && name) winners.push({ name, value: cell.from });
        return {
          from: cell.from,
          to: cell.to,
          count: cell.count,
          name,
          names:
            cell.count >= 2 && named
              ? Object.entries(sub.entries)
                  .filter(([, e]) => e.value === cell.from)
                  .sort((a, b) => a[1].at - b[1].at)
                  .map(([id]) => engine.nameOf(id))
              : null,
          again: cell.again,
          win: winNo > 0,
          winNo,
          at,
          nameAt,
        };
      })
    : [];
  // 유일한 숫자가 모자라면 나머지 랜덤 추첨
  let draw: ScreenLupiDraw | null = null;
  if (sub && (r.stage === 'draw' || sub.drawn)) {
    const drawn = sub.drawn ?? null;
    const prevNow = engine.prevSet();
    const pool = drawn ? Object.keys(sub.entries).filter((id) => drawn.includes(id) || !prevNow.has(id)) : Object.keys(sub.entries).filter((id) => !prevNow.has(id));
    const named = drawn !== null && now >= (sub.drawAt ?? 0) + LUPI.drawSpinMs;
    draw = {
      need: drawn ? drawn.length : Math.min(pool.length, Math.max(0, lupiTarget(sub) - winCells.length)), // 뽑을 사람이 모자라면 있는 만큼만
      pool: pool.length,
      excluded: Object.keys(sub.entries).length - pool.length,
      sample: pool.slice(0, 40).map((id) => engine.nameOf(id)),
      at: drawn ? (sub.drawAt ?? 0) : 0,
      names: named && drawn ? drawn.map((id) => engine.nameOf(id)) : null,
    };
    if (draw.names) for (const name of draw.names) winners.push({ name, value: null });
  }
  // 끝난 뒤 전체 공개: 이번 회차에 낸 숫자를 작은 순으로, 숫자마다 쓴 사람(제출 순)
  let board: ScreenLupiBoard | null = null;
  if (r.stage === 'done' && r.boardAt && sub) {
    const groups = new Map<string, { id: Id; at: number }[]>();
    for (const [id, e] of Object.entries(sub.entries)) {
      const list = groups.get(e.value) ?? [];
      list.push({ id, at: e.at });
      groups.set(e.value, list);
    }
    const winValues = new Set(winCells.map((i) => sub.cells![i].from));
    const winValue = winCells.length ? sub.cells![winCells[winCells.length - 1]].from : null;
    const againValues = new Set((sub.cells ?? []).filter((c) => c.again).map((c) => c.from));
    board = {
      at: r.boardAt,
      total: Object.keys(sub.entries).length,
      winValue,
      rows: [...groups.keys()].sort(compareDecimal).map((value) => {
        const who = groups.get(value)!.sort((a, b) => a.at - b.at);
        return { value, count: who.length, names: who.map((w) => engine.nameOf(w.id)), win: winValues.has(value), again: againValues.has(value) };
      }),
      drawn: (sub.drawn ?? []).map((id) => engine.nameOf(id)),
    };
  }
  return {
    game: 'lupi',
    no: r.no,
    stageAt: r.stageAt,
    stage: r.stage,
    sub: sub?.no ?? 0,
    resubmit: (sub?.no ?? 1) > 1,
    deadline: sub?.deadline ?? 0,
    submitted: sub ? Object.keys(sub.entries).length : 0,
    eligible: sub?.eligible ? sub.eligible.length : null,
    totalCells: revealing && sub?.cells ? sub.cells.length : 0,
    cells,
    target: sub?.cells ? lupiTarget(sub) : (r.winners ?? 1),
    winners,
    draw,
    board,
  };
}

function screenPlane(engine: Engine, r: PlaneRound): ScreenRound {
  const now = engine.now();
  const prev = engine.prevSet();
  const last = r.stage === 'draw' || r.stage === 'done' ? r.draws[r.draws.length - 1] : undefined;
  const byId = new Map(r.messages.map((m) => [m.id, m]));
  const spot = r.spotlight ? byId.get(r.spotlight) : undefined;
  return {
    game: 'plane',
    no: r.no,
    stageAt: r.stageAt,
    stage: r.stage,
    messages: r.messages.map((m) => ({ id: m.id, text: m.text, at: m.at })),
    spotlight: spot ? { id: spot.id, text: spot.text } : null,
    draw: last
      ? {
          at: last.at,
          revealAt: last.revealAt,
          nameAt: last.nameAt,
          messageId: now >= last.revealAt ? last.messageId : null,
          text: now >= last.revealAt ? byId.get(last.messageId)?.text ?? '' : null,
          name: now >= last.nameAt ? engine.nameOf(last.participantId) : null,
        }
      : null,
    winners: r.draws
      .filter((dr) => dr !== last || now >= dr.nameAt)
      .map((dr) => ({ messageId: dr.messageId, name: engine.nameOf(dr.participantId), text: byId.get(dr.messageId)?.text ?? '' })),
    eligible: eligibleMessages(r, (id) => prev.has(id)).length,
  };
}

function finale(engine: Engine) {
  const d = engine.data;
  // 같은 상품을 여러 번에 나눠 진행했으면(이름이 같으면) 한 줄로 모아 보여 줍니다(예: 마라톤 1차 · 2차 텀블러).
  const groups = new Map<string, { prize: Prize; ids: Set<Id> }>();
  for (const prize of d.prizes) {
    const g = groups.get(prize.name);
    if (g) {
      g.ids.add(prize.id);
      if (!g.prize.imageId && prize.imageId) g.prize = { ...g.prize, imageId: prize.imageId };
    } else groups.set(prize.name, { prize, ids: new Set([prize.id]) });
  }
  return {
    prizes: [...groups.values()].map(({ prize, ids }) => ({
      id: prize.id,
      name: prize.name,
      imageUrl: imageUrl(prize),
      winners: d.wins.filter((w) => !w.voided && ids.has(w.prizeId)).sort((a, b) => a.at - b.at).map((w) => engine.nameOf(w.participantId)),
    })),
    gifts: d.gifts.filter((g) => !g.voided).length,
  };
}

function credits(engine: Engine): string[] {
  return engine.data.rounds
    .filter((r): r is PlaneRound => r.game === 'plane' && !r.voided)
    .flatMap((r) => r.messages.map((m) => m.text));
}

/** 발표용 화면을 다시 보내야 하는 다음 시각(이름 공개 등) */
export function nextScreenGate(engine: Engine): number | null {
  const now = engine.now();
  const r = engine.current();
  if (!r || engine.data.show.view !== 'round') return null;
  const times: number[] = [];
  if (r.game === 'door' && r.cards) for (const p of r.cards.picks) times.push(p.revealAt);
  if (r.game === 'plane') for (const dr of r.draws) times.push(dr.revealAt, dr.nameAt);
  if (r.game === 'nsec' && r.stage === 'reveal') {
    const total = nsecRevealRows(r).length;
    for (let i = 0; i < total; i++) times.push(r.revealAt + nsecRowOffset(i, total));
    // 1위 공개 뒤 기당첨자 안내 · 상품이 넘어가는 순간(휴대폰 당첨 표시)
    const doneAt = total ? r.revealAt + nsecRowOffset(total - 1, total) : 0;
    if (total && r.awards?.length) times.push(doneAt + NSEC.giftMs, doneAt + NSEC.passMs);
  }
  if (r.game === 'lupi') {
    const sub = r.subs[r.subs.length - 1];
    if (sub?.cells && sub.shown > 0) {
      const i = sub.shown - 1;
      const cell = sub.cells[i];
      times.push(sub.stepAt + lupiCellTiming(cell.count, lupiWinCells(sub).includes(i), cell.again).nameIn);
    }
    if (sub?.drawn && sub.drawAt) times.push(sub.drawAt + LUPI.drawSpinMs);
  }
  const future = times.filter((t) => t > now);
  return future.length ? Math.min(...future) : null;
}

// ───────────────────────────── 관리자 ─────────────────────────────

export function adminView(engine: Engine, clientId: string): AdminView {
  const d = engine.data;
  const prev = engine.prevSet();
  const r = engine.current();
  const roundOf = new Map(d.rounds.map((x) => [x.id, x]));
  const keyCount = new Map<string, number>();
  for (const p of d.participants) keyCount.set(nameKey(p.name), (keyCount.get(nameKey(p.name)) ?? 0) + 1);
  const wonPrize = new Map(d.wins.filter((w) => !w.voided).map((w) => [w.participantId, w.prizeId]));
  const giftCount = new Map<Id, number>();
  for (const g of d.gifts) if (!g.voided) giftCount.set(g.participantId, (giftCount.get(g.participantId) ?? 0) + 1);
  const usedIn = new Map<Id, number[]>();
  for (const round of d.rounds) {
    if (round.game !== 'door') continue;
    for (const a of round.asked) usedIn.set(a.questionId, [...(usedIn.get(a.questionId) ?? []), round.no]);
  }
  const holderOnline = Boolean(engine.lockHolder && engine.adminPresence.get(engine.lockHolder));

  return {
    epoch: d.epoch,
    flowRev: d.flowRev,
    control: { mine: engine.lockHolder === clientId, holderOnline },
    settings: d.settings,
    prizes: d.prizes.map((prize) => ({
      ...prize,
      imageUrl: imageUrl(prize),
      remaining: engine.remaining(prize.id),
      winners: d.wins.filter((w) => !w.voided && w.prizeId === prize.id).map((w) => ({ participantId: w.participantId, name: engine.nameOf(w.participantId) })),
      planDone: prize.game === 'nsec' && d.settings.edition === 'party' ? engine.nsecNextIndex(prize.id) : undefined,
    })),
    questions: d.questions.map((q) => ({ ...q, usedIn: usedIn.get(q.id) ?? [] })),
    participants: d.participants.map((p) => ({
      id: p.id,
      name: p.name,
      joinedAt: p.joinedAt,
      online: engine.isOnline(p),
      dup: (keyCount.get(nameKey(p.name)) ?? 0) > 1,
      wonPrizeId: wonPrize.get(p.id) ?? null,
      gifts: giftCount.get(p.id) ?? 0,
    })),
    names: Object.fromEntries(d.participants.map((p) => [p.id, p.name])),
    prev: [...prev],
    wins: d.wins
      .filter((w) => !w.voided)
      .map((w) => ({
        id: w.id,
        prizeId: w.prizeId,
        prizeName: engine.prize(w.prizeId)?.name ?? '(삭제된 상품)',
        participantId: w.participantId,
        name: engine.nameOf(w.participantId),
        roundNo: roundOf.get(w.roundId)?.no ?? 0,
        at: w.at,
      })),
    gifts: d.gifts
      .filter((g) => !g.voided)
      .map((g) => {
        const round = roundOf.get(g.roundId);
        return {
          id: g.id,
          participantId: g.participantId,
          name: engine.nameOf(g.participantId),
          prizeName: engine.prize(g.prizeId)?.name ?? '(삭제된 상품)',
          game: round?.game ?? 'marathon',
          roundNo: round?.no ?? 0,
          at: g.at,
        };
      }),
    show: d.show,
    round: r ? adminRound(r) : null,
    rounds: [...d.rounds].reverse().map((x) => ({
      id: x.id,
      no: x.no,
      game: x.game,
      prizeId: x.prizeId,
      prizeName: engine.prize(x.prizeId)?.name ?? '(삭제된 상품)',
      stage: x.stage,
      voided: x.voided,
      createdAt: x.createdAt,
      entrants: x.entrants.length,
      label: x.game === 'nsec' ? `${formatTarget(x.targetMs)}초 ${x.practice ? '연습' : '실전'}` : GAME_NAMES[x.game],
    })),
    log: [...engine.recentLogs].reverse().slice(0, 200),
    actions: adminActions(engine),
    busyUntil: r?.busyUntil ?? 0,
    stats: { connected: engine.connectedCount(), participants: d.participants.length },
    empty: engine.isFresh(),
  };
}

function adminRound(r: Round): AdminRound {
  if (r.game !== 'marathon') return r;
  const { race, ...rest } = r;
  return { ...rest, race: race ? { startAt: race.startAt, endAt: race.startAt + race.durationMs, order: finishOrder(race) } : null };
}

/** 지금 누를 수 있는 진행 동작. primary가 큰 “다음 동작” 버튼 */
function adminActions(engine: Engine): AdminAction[] {
  const d = engine.data;
  const r = engine.current();
  const now = engine.now();
  const actions: AdminAction[] = [];
  const add = (cmd: FlowCommand, label: string, extra: Partial<AdminAction> = {}) => actions.push({ cmd, label, ...extra });
  const busy = r && now < r.busyUntil ? '연출 중…' : undefined;

  const nextPrize = (): Prize | undefined =>
    d.prizes.find((p) => {
      if (engine.remaining(p.id) <= 0 || p.id === r?.prizeId) return false;
      // 이미 끝까지 진행한 게임의 상품은 건너뜁니다(정확히 N초는 라운드가 남아 있으면 그 상품. 파티 버전은 라운드 계획을 다 할 때까지).
      const rounds = d.rounds.filter((x) => x.prizeId === p.id && !x.voided);
      if (p.game === 'nsec') return d.settings.edition !== 'party' || engine.nsecNextRow(p.id) !== null;
      return !rounds.some((x) => engine.isFinished(x));
    });
  const nextStep = (primary = true, disabled?: string) => {
    const next = nextPrize();
    if (next) add({ type: 'show.prize', prizeId: next.id }, `다음 상품 소개: ${next.name}`, { primary, disabled });
    else add({ type: 'show.finale' }, '최종 수상자 발표', { primary, disabled });
  };

  if (!r) {
    if (d.show.view === 'prize' && d.show.prizeId) {
      const prize = engine.prize(d.show.prizeId)!;
      add({ type: 'round.create', prizeId: prize.id }, `게임 준비: ${GAME_NAMES[prize.game]}`, { primary: true });
    } else {
      nextStep();
    }
  } else {
    const prize = engine.prize(r.prizeId);
    // 다른 상품을 소개하는 중이면 그 상품의 게임 준비가 다음 동작
    if (d.show.view === 'prize' && d.show.prizeId && d.show.prizeId !== r.prizeId) {
      const shown = engine.prize(d.show.prizeId)!;
      add({ type: 'round.create', prizeId: shown.id }, `게임 준비: ${GAME_NAMES[shown.game]}`, {
        primary: true,
        confirm: engine.isFinished(r) || r.stage === 'setup' ? undefined : '진행 중인 게임이 있어요. 그 게임을 취소하고 새 게임을 준비할까요?',
      });
    } else if (d.show.view !== 'round' && !engine.isFinished(r)) {
      add({ type: 'show.round' }, '게임 화면으로 돌아가기', { primary: true });
    } else {
      roundActions(engine, r, add, busy, nextStep, prize);
    }
  }

  // 언제나 쓸 수 있는 보조 동작
  if (r && d.show.view !== 'round') add({ type: 'show.round' }, '게임 화면');
  if (d.show.view !== 'idle') add({ type: 'show.idle' }, '대기 화면');
  if (r) add({ type: 'round.restart' }, '게임 다시 시작', { danger: true, confirm: `${GAME_NAMES[r.game]} #${r.no}의 입력 · 결과 · 당첨 기록을 모두 무효로 하고 처음부터 다시 진행할까요?` });
  if (d.show.view !== 'finale') add({ type: 'show.finale' }, '최종 수상자');
  if (d.rounds.some((x) => x.game === 'plane' && !x.voided && x.messages.length) && d.show.view !== 'credits') add({ type: 'show.credits' }, '메시지 엔딩');

  // 첫 번째 primary만 남깁니다.
  let seen = false;
  for (const a of actions) {
    if (a.primary && seen) a.primary = false;
    if (a.primary) seen = true;
  }
  return actions;
}

function roundActions(
  engine: Engine,
  r: Round,
  add: (cmd: FlowCommand, label: string, extra?: Partial<AdminAction>) => void,
  busy: string | undefined,
  nextStep: (primary?: boolean, disabled?: string) => void,
  prize: Prize | undefined,
): void {
  switch (r.game) {
    case 'marathon':
      switch (r.stage) {
        case 'setup':
          return add({ type: 'entry.open' }, '참가 열기', { primary: true });
        case 'entry':
          return add({ type: 'entry.close' }, `참가 마감 (${r.entrants.length}명)`, { primary: true, disabled: r.entrants.length ? undefined : '아직 참가자가 없어요' });
        case 'ready':
          return add({ type: 'marathon.start' }, '출발!', { primary: true });
        case 'racing':
          return add({ type: 'marathon.result' }, '시상대 공개', { primary: true, disabled: '레이스 진행 중…' });
        case 'finished':
          return add({ type: 'marathon.result' }, '시상대 공개 (당첨 확정)', { primary: true, disabled: busy });
        case 'result':
          return nextStep();
      }
      return;
    case 'door': {
      const end = engine.doorShouldEnd(r);
      const nextQ = engine.nextQuestion(r);
      switch (r.stage) {
        case 'setup':
          return add({ type: 'entry.open' }, '참가 열기', { primary: true });
        case 'entry':
          return add({ type: 'entry.close' }, `참가 마감 (${r.entrants.length}명)`, { primary: true, disabled: r.entrants.length ? undefined : '아직 참가자가 없어요' });
        case 'ready':
        case 'survivors': {
          const askLabel = r.asked.length ? `다음 문항 (Q${r.asked.length + 1})` : '첫 문항 내기';
          if (end) {
            // 생존 후보가 상품 수 이하(또는 문항 소진): 규칙상 최종 결과가 다음 동작이지만, 문항을 더 낼 수도 있게 둡니다.
            add({ type: 'door.final' }, '최종 결과', { primary: true, disabled: busy });
            if (nextQ) add({ type: 'door.ask' }, r.asked.length ? `문항 더 내기 (Q${r.asked.length + 1})` : '그래도 첫 문항 내기', { disabled: busy });
            return;
          }
          return add({ type: 'door.ask' }, askLabel, { primary: true, disabled: busy ?? (nextQ ? undefined : '남은 문항이 없어요') });
        }
        case 'question':
          return add({ type: 'door.counts' }, '집계 공개', { primary: true, disabled: '응답 받는 중… 제한 시간이 끝나면 자동으로 마감돼요' });
        case 'closed':
          return add({ type: 'door.counts' }, '집계 공개', { primary: true });
        case 'counts':
          return add({ type: 'door.survivors' }, '생존자 공개', { primary: true, disabled: busy });
        case 'cards': {
          const cards = r.cards!;
          const remainingPicks = cards.need - cards.picks.length;
          // 처음: 후보 이름이 보이게 펼친 카드를 뒤집어 엎고 섞음 → 누군가 번호를 고르면 아래 번호 버튼으로 뽑음
          if (!cards.assignment) return add({ type: 'cards.shuffle' }, '카드 뒤집어 섞기', { primary: true, disabled: busy });
          if (remainingPicks > 0 && openPositions(cards).length > 0) {
            add({ type: 'cards.done' }, `카드를 고르세요 (${remainingPicks}장 남음)`, { primary: true, disabled: busy ?? '카드 번호를 눌러 그 카드를 뒤집어요' });
            return add({ type: 'cards.shuffle' }, '다시 섞기', { disabled: busy });
          }
          return add({ type: 'cards.done' }, '최종 결과 보기', { primary: true, disabled: busy });
        }
        case 'final':
          return nextStep();
      }
      return;
    }
    case 'nsec':
      switch (r.stage) {
        case 'setup':
          return add({ type: 'entry.open' }, `참가 열기 (${nsecName(engine, r.prizeId, r.plan, r)})`, { primary: true });
        case 'entry':
          return add({ type: 'entry.close' }, `참가 마감 (${r.entrants.length}명)`, { primary: true, disabled: r.entrants.length ? undefined : '아직 참가자가 없어요' });
        case 'ready':
          return add({ type: 'nsec.start' }, '시작', { primary: true });
        case 'running':
          add({ type: 'nsec.reveal' }, '결과 공개', { primary: true, disabled: '측정 중… 모두 누르거나 목표 + 10초가 지나면 자동 마감' });
          return add({ type: 'nsec.close' }, '지금 마감');
        case 'closed':
          return add({ type: 'nsec.reveal' }, r.practice ? '결과 공개 (연습)' : '결과 공개 (당첨 확정)', { primary: true });
        case 'reveal': {
          if (r.plan !== undefined) {
            // 파티 버전: 라운드 계획대로. 다 했거나 상품이 떨어지면 다음 상품으로(남은 상품이 있으면 한 라운드 더 할 수 있게 둠)
            const next = engine.nsecNextRow(r.prizeId);
            const left = engine.remaining(r.prizeId);
            const create: FlowCommand = { type: 'round.create', prizeId: r.prizeId };
            if (!next) {
              nextStep(true, busy);
              if (!busy && left > 0) add(create, `한 라운드 더 하기 (남은 상품 ${left}개)`);
              return;
            }
            add(create, `다음 라운드 준비: ${nsecName(engine, r.prizeId, next.index, next.row)}`, { primary: true, disabled: busy });
            return busy ? undefined : nextStep(false);
          }
          if (busy) return add({ type: 'round.create', prizeId: r.prizeId }, '다음 라운드 준비', { primary: true, disabled: busy });
          if (prize && engine.remaining(prize.id) > 0) {
            const next = nextPresetLabel(r);
            add({ type: 'round.create', prizeId: r.prizeId }, `다음 라운드 준비${next ? `: ${next}` : ''}`, { primary: true });
            return nextStep(false);
          }
          return nextStep();
        }
      }
      return;
    case 'lupi':
      switch (r.stage) {
        case 'setup':
          return add({ type: 'entry.open' }, '제출 열기', { primary: true });
        case 'entry': {
          const sub = r.subs[r.subs.length - 1];
          return add({ type: 'lupi.close' }, `지금 마감 (${Object.keys(sub.entries).length}명 제출)`, { primary: true });
        }
        case 'closed':
          return add({ type: 'lupi.reveal' }, '공개 시작', { primary: true });
        case 'reveal':
          if (engine.data.settings.lupiRevealMode === 'auto') return add({ type: 'lupi.step' }, '자동 공개 중…', { primary: true, disabled: '자동으로 한 칸씩 공개하고 있어요' });
          return add({ type: 'lupi.step' }, '다음 칸 공개', { primary: true, disabled: busy });
        case 'draw':
          if (engine.data.settings.lupiRevealMode === 'auto') return add({ type: 'lupi.draw' }, '곧 랜덤 추첨…', { primary: true, disabled: '마지막 칸 공개가 끝나면 자동으로 뽑아요' });
          return add({ type: 'lupi.draw' }, '나머지 랜덤 추첨', { primary: true, disabled: busy });
        case 'nowinner':
          return add({ type: 'lupi.resubmit' }, '재제출 받기', { primary: true, disabled: busy });
        case 'done':
          // 당첨자 공개 뒤: 누가 어떤 숫자를 썼는지 전체 공개(아까운 숫자 · 엉뚱하게 큰 숫자 보는 재미)
          if (!r.boardAt) {
            add({ type: 'lupi.board', show: true }, '전체 숫자 공개', { primary: true, disabled: busy });
            return nextStep(false);
          }
          nextStep();
          return add({ type: 'lupi.board', show: false }, '전체 숫자 닫기');
      }
      return;
    case 'plane':
      switch (r.stage) {
        case 'setup':
          return add({ type: 'entry.open' }, '메시지 열기', { primary: true });
        case 'open':
          return add({ type: 'plane.close' }, `메시지 마감 (${r.messages.length}개)`, { primary: true });
        case 'closed':
          return add({ type: 'plane.draw' }, '추첨', { primary: true, disabled: r.messages.length ? undefined : '메시지가 없어요' });
        case 'draw':
          return add({ type: 'plane.draw' }, '추첨 연출 중…', { primary: true, disabled: '추첨 연출 중…' });
        case 'done': {
          const more = prize && engine.remaining(prize.id) > 0;
          nextStep();
          if (more) add({ type: 'plane.draw' }, '한 번 더 추첨', { disabled: busy });
          return;
        }
      }
      return;
  }
}

/** 정확히 N초 라운드 이름. 파티 버전(라운드 계획)은 "실전 2/3 · 7.7초 · 선물 2개", 송년회 버전은 "7.7초 실전" */
function nsecName(engine: Engine, prizeId: Id, index: number | undefined, r: { targetMs: number; practice: boolean; winners?: number }): string {
  const target = `${formatTarget(r.targetMs)}초`;
  if (index === undefined) return `${target} ${r.practice ? '연습' : '실전'}`;
  if (r.practice) return `연습 · ${target}`;
  const { no, total } = nsecPlace(engine.planOf(prizeId), index);
  return `실전 ${no}/${total} · ${target} · 선물 ${Math.min(r.winners ?? 1, engine.remaining(prizeId))}개`;
}

function nextPresetLabel(r: NsecRound): string | null {
  const i = NSEC_PRESETS.findIndex((p) => p.targetMs === r.targetMs && p.practice === r.practice);
  const next = i >= 0 ? NSEC_PRESETS[i + 1] : undefined;
  return next ? `${formatTarget(next.targetMs)}초 ${next.practice ? '연습' : '실전'}` : null;
}

