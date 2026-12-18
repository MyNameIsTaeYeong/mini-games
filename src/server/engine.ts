// 행사 진행의 단일 기준. 모든 명령은 검사 → 상태 변경 → 저장(한 트랜잭션) 순서로 처리하고,
// 저장에 실패하면 상태를 마지막 저장본으로 되돌린 뒤 실패를 알립니다(다음 단계로 넘어가지 않음).
import type {
  Ack,
  AdminCommand,
  AdminEnvelope,
  BackupFile,
  DoorRound,
  EventData,
  FlowCommand,
  GameKind,
  Gift,
  Id,
  LogEntry,
  LogKind,
  LupiRound,
  LupiSub,
  MarathonRace,
  MarathonRound,
  NsecPlanRound,
  NsecRound,
  Participant,
  PlayerAction,
  Prize,
  Round,
  Settings,
  ShowView,
  Win,
} from '../shared/types.ts';
import { GAME_KINDS, GAME_NAMES, NSEC_PLAN_MAX, NSEC_PRESETS, RESET_PHRASE, defaultNsecPlan } from '../shared/games.ts';
import { formatTarget } from '../shared/format.ts';
import { parseLupi } from '../shared/lupi.ts';
import { NAME_MAX, normalizeName } from '../shared/names.ts';
import { CARDS, DOOR, LUPI, MARATHON, NSEC, PLANE, lupiCellTiming, nsecRowOffset } from '../shared/timing.ts';
import type { Store } from './db.ts';
import { fillSlots } from './games/awards.ts';
import { openPositions, shuffleCards } from './games/cards.ts';
import { judgeQuestion, planFinal, shouldEnd } from './games/door.ts';
import { lastCell, judgeLupi } from './games/lupi.ts';
import { PARTY_BASE_MS, finishOrder, simulateRace } from './games/marathon.ts';
import { rankNsec } from './games/nsec.ts';
import { drawMessage } from './games/plane.ts';
import { newSeed, newToken, shuffled } from './random.ts';
import { defaultPrizes, defaultSettings, freshData } from './seed.ts';
import { EDITIONS, isEdition } from '../shared/editions.ts';

/** 정확히 N초 한 라운드의 설정. winners · plan은 파티 경품추첨 버전에서만 */
interface NsecConfig {
  targetMs: number;
  practice: boolean;
  visibleMs: number;
  winners?: number;
  plan?: number;
}

/** 검사에서 걸린 명령. 상태를 바꾸기 전에만 던집니다 */
export class Rejection extends Error {}

function reject(message: string): never {
  throw new Rejection(message);
}

const FLOW_TYPES = new Set<string>([
  'show.idle',
  'show.prize',
  'show.round',
  'show.finale',
  'show.credits',
  'round.create',
  'round.restart',
  'entry.open',
  'entry.close',
  'marathon.start',
  'marathon.result',
  'door.ask',
  'door.counts',
  'door.survivors',
  'door.final',
  'cards.shuffle',
  'cards.pick',
  'cards.done',
  'nsec.start',
  'nsec.close',
  'nsec.reveal',
  'lupi.close',
  'lupi.reveal',
  'lupi.step',
  'lupi.resubmit',
  'lupi.board',
  'plane.close',
  'plane.draw',
] satisfies FlowCommand['type'][]);

// 화면 전환은 몇 번 눌러도 결과가 같아서 단계 번호를 따지지 않습니다.
const REV_EXEMPT = new Set<string>(['show.idle', 'show.prize', 'show.round', 'show.finale', 'show.credits']);

export function isFlowCommand(cmd: AdminCommand): cmd is FlowCommand {
  return FLOW_TYPES.has(cmd.type);
}

const LOG_KEEP = 400;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

export interface EngineOptions {
  now?: () => number;
}

export class Engine {
  data: EventData;
  readonly store: Store;
  readonly now: () => number;
  recentLogs: LogEntry[];
  // 저장하지 않는 실행 상태
  readonly presence = new Map<string, number>(); // 참가자 토큰 → 연결 수
  readonly adminPresence = new Map<string, number>(); // 관리자 창 ID → 연결 수
  lockHolder: string | null = null;
  soundTest = 0;
  private pendingLogs: LogEntry[] = [];
  private listeners = new Set<() => void>();
  private recentCmds = new Map<string, Ack>();
  private tickBackoffUntil = 0;
  private preparedRace: { key: string; race: Omit<MarathonRace, 'startAt'> } | null = null; // 참가 마감 뒤 미리 계산해 둔 경기

  constructor(store: Store, options: EngineOptions = {}) {
    this.store = store;
    this.now = options.now ?? Date.now;
    const loaded = store.load();
    if (loaded) {
      this.data = loaded;
      this.data.settings = withDefaults(loaded.settings);
    } else {
      this.data = freshData(this.now());
      store.replaceAll(this.data, []);
    }
    this.recentLogs = store.logs(LOG_KEEP).reverse();
  }

  // ───────────── 변경 알림 · 저장 ─────────────

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** 저장할 것은 없지만 화면을 다시 보내야 할 때(접속 상태 등) */
  touch(): void {
    for (const listener of this.listeners) listener();
  }

  /** only: 이 명령이 바꾸는 문서(휴대폰 입력). 없으면 전체를 비교해 바뀐 것만 저장 */
  private commit<T>(change: () => T, only?: () => string[]): T {
    try {
      const out = change();
      this.store.commit(this.data, this.pendingLogs, only?.());
      this.recentLogs.push(...this.pendingLogs);
      if (this.recentLogs.length > LOG_KEEP) this.recentLogs.splice(0, this.recentLogs.length - LOG_KEEP);
      this.pendingLogs = [];
      this.touch();
      return out;
    } catch (err) {
      this.pendingLogs = [];
      this.data = this.store.rebuild();
      if (!(err instanceof Rejection)) console.error('[저장 실패]', err);
      throw err;
    }
  }

  private log(kind: LogKind, text: string): void {
    this.data.seq.log += 1;
    this.pendingLogs.push({ seq: this.data.seq.log, at: this.now(), kind, text });
  }

  // ───────────── 조회 도우미 ─────────────

  participant(id: Id): Participant | undefined {
    return this.data.participants.find((p) => p.id === id);
  }

  participantByToken(token: string | undefined | null): Participant | undefined {
    if (!token) return undefined;
    return this.data.participants.find((p) => p.token === token);
  }

  nameOf(id: Id): string {
    return this.participant(id)?.name ?? '(알 수 없음)';
  }

  prize(id: Id | null | undefined): Prize | undefined {
    return id ? this.data.prizes.find((p) => p.id === id) : undefined;
  }

  /** 상품을 이미 받은 참가자(기당첨자) */
  prevSet(): Set<Id> {
    return new Set(this.data.wins.filter((w) => !w.voided).map((w) => w.participantId));
  }

  isPrev = (id: Id): boolean => this.data.wins.some((w) => !w.voided && w.participantId === id);

  /** 마라톤 한 경기의 수상 자리: 정한 순위까지, 남은 상품 수량을 넘지 않게 */
  marathonSlots(r: MarathonRound): number {
    const left = this.remaining(r.prizeId);
    return r.places === undefined ? left : Math.min(r.places, left);
  }

  /** 정확히 N초 한 라운드의 수상 자리 */
  nsecSlots(r: NsecRound): number {
    return Math.min(r.winners ?? 1, this.remaining(r.prizeId));
  }

  /** 파티 버전 정확히 N초: 이 상품의 라운드 계획(상품에 따로 정하지 않았으면 설정의 기본 계획) */
  planOf(prizeId: Id): NsecPlanRound[] {
    return this.prize(prizeId)?.plan ?? this.data.settings.nsecPlan;
  }

  /** 이 상품의 라운드 계획을 바꿉니다(따로 정한 계획이 없었으면 이때부터 이 상품만의 계획. 다른 상품에는 영향 없음) */
  private setPlanOf(prizeId: Id, plan: NsecPlanRound[]): void {
    const prize = this.prize(prizeId);
    if (prize) prize.plan = plan;
  }

  /**
   * 파티 버전 정확히 N초: 이 상품으로 다음에 할 라운드 계획의 줄(결과까지 공개한 라운드 다음).
   * 계획을 다 했으면 계획의 길이를 돌려줍니다.
   */
  nsecNextIndex(prizeId: Id): number {
    let next = 0;
    for (const r of this.data.rounds) {
      if (r.game !== 'nsec' || r.edition !== 'party' || r.prizeId !== prizeId || r.voided || r.stage !== 'reveal') continue;
      next = r.plan === undefined ? next + 1 : Math.max(next, r.plan + 1); // 계획이 생기기 전 기록은 한 줄씩 센 것으로
    }
    return Math.min(next, this.planOf(prizeId).length);
  }

  /** 파티 버전 정확히 N초: 다음 라운드가 남아 있으면 그 줄. 계획을 다 했거나 줄 상품이 없으면 null */
  nsecNextRow(prizeId: Id): { row: NsecPlanRound; index: number } | null {
    const index = this.nsecNextIndex(prizeId);
    const row = this.planOf(prizeId)[index];
    return row && this.remaining(prizeId) > 0 ? { row, index } : null;
  }

  remaining(prizeId: Id): number {
    const prize = this.prize(prizeId);
    if (!prize) return 0;
    const given = this.data.wins.filter((w) => !w.voided && w.prizeId === prizeId).length;
    return Math.max(0, prize.quantity - given);
  }

  /**
   * 마라톤 참가 마감 뒤 한가할 때 경기를 미리 계산해 둡니다(출발을 누르면 바로 카운트다운).
   * 결과는 메모리에만 두고 출발 전에는 저장하거나 화면에 보내지 않습니다. 그 사이 남은 수량 · 기당첨자가 바뀌면 출발 때 다시 계산합니다.
   * 새로 계산했으면 true
   */
  prepare(): boolean {
    const r = this.current();
    if (!r || r.game !== 'marathon' || r.stage !== 'ready' || r.entrants.length === 0) return false;
    const input = this.raceInput(r);
    if (this.preparedRace?.key === input.key) return false;
    this.preparedRace = { key: input.key, race: simulateRace(r.entrants, { seed: newSeed(), ...input.options }) };
    return true;
  }

  /** 미리 계산해 둔 경기(아직 출발 전). 화면에 보내지 않고 파일을 미리 압축해 두는 데만 씁니다 */
  prepared(): Omit<MarathonRace, 'startAt'> | null {
    return this.preparedRace?.race ?? null;
  }

  /** 경기 계산에 들어가는 것(회차 · 참가 순서 · 남은 수량 · 기당첨자)과 그 열쇠. 파티 버전은 짧은 경기(약 30초) */
  private raceInput(r: MarathonRound) {
    const slots = this.marathonSlots(r);
    const prev = this.prevSet();
    const key = `${r.id}|${slots}|${r.entrants.map((id) => (prev.has(id) ? `*${id}` : id)).join(',')}`;
    return { key, options: { slots, isPrev: (id: Id) => prev.has(id), baseMs: r.edition === 'party' ? PARTY_BASE_MS : undefined } };
  }

  /** 지금 진행 중인(화면이 가리키는) 회차 */
  current(): Round | undefined {
    const id = this.data.show.roundId;
    const round = id ? this.data.rounds.find((r) => r.id === id) : undefined;
    return round && !round.voided ? round : undefined;
  }

  /** 참가자 · 회차가 하나도 없고 전체 초기화 기록도 없는 새 상태(무료 서버가 재시작돼 저장 파일이 사라졌을 수 있음) */
  isFresh(): boolean {
    return this.data.participants.length === 0 && this.data.rounds.length === 0 && !this.recentLogs.some((l) => l.kind === 'reset');
  }

  isOnline(p: Participant): boolean {
    return (this.presence.get(p.token) ?? 0) > 0;
  }

  connectedCount(): number {
    return this.data.participants.filter((p) => this.isOnline(p)).length;
  }

  isFinished(round: Round): boolean {
    switch (round.game) {
      case 'marathon':
        return round.stage === 'result';
      case 'door':
        return round.stage === 'final';
      case 'nsec':
        return round.stage === 'reveal';
      case 'lupi':
        return round.stage === 'done';
      case 'plane':
        return round.stage === 'done';
    }
  }

  // ───────────── 관리자 잠금 ─────────────

  adminConnected(clientId: string): void {
    this.adminPresence.set(clientId, (this.adminPresence.get(clientId) ?? 0) + 1);
    // 조작 중인 창이 없거나 그 창이 닫혀 있으면 새로 연 창이 조작 권한을 가져갑니다.
    if (!this.lockHolder || !this.adminPresence.get(this.lockHolder)) this.lockHolder = clientId;
    this.touch();
  }

  adminDisconnected(clientId: string): void {
    const left = (this.adminPresence.get(clientId) ?? 1) - 1;
    if (left > 0) this.adminPresence.set(clientId, left);
    else this.adminPresence.delete(clientId);
    this.touch();
  }

  playerConnected(token: string): void {
    this.presence.set(token, (this.presence.get(token) ?? 0) + 1);
    this.touch();
  }

  playerDisconnected(token: string): void {
    const left = (this.presence.get(token) ?? 1) - 1;
    if (left > 0) this.presence.set(token, left);
    else this.presence.delete(token);
    this.touch();
  }

  // ───────────── 관리자 명령 ─────────────

  admin(clientId: string, env: AdminEnvelope): Ack {
    if (!env || typeof env.id !== 'string' || !env.cmd || typeof env.cmd.type !== 'string') {
      return { ok: false, error: '잘못된 명령이에요.' };
    }
    const cached = this.recentCmds.get(env.id);
    if (cached) return cached; // 같은 명령이 두 번 와도 한 번만 실행
    let ack: Ack;
    try {
      const cmd = env.cmd;
      if (cmd.type === 'lock.take') {
        this.lockHolder = clientId;
        this.touch();
        ack = { ok: true };
      } else if (cmd.type === 'reset') {
        ack = this.reset(clientId, cmd.confirm);
      } else {
        if (this.lockHolder !== clientId) reject('다른 관리자 화면이 조작하고 있어요. 이 화면은 보기 전용입니다.');
        const flow = isFlowCommand(cmd);
        if (flow && !REV_EXEMPT.has(cmd.type) && env.rev !== this.data.flowRev) {
          reject('그사이 진행 단계가 바뀌어 이 명령은 무시했어요. 화면을 확인하고 다시 눌러 주세요.');
        }
        const data = this.commit(() => {
          const out = this.runAdmin(cmd);
          if (flow) this.data.flowRev += 1;
          return out;
        });
        ack = { ok: true, data };
      }
    } catch (err) {
      ack = { ok: false, error: errorText(err) };
    }
    this.recentCmds.set(env.id, ack);
    if (this.recentCmds.size > 500) this.recentCmds.delete(this.recentCmds.keys().next().value!);
    return ack;
  }

  private runAdmin(cmd: AdminCommand): unknown {
    const now = this.now();
    switch (cmd.type) {
      // ── 설정
      case 'settings.update':
        return this.updateSettings(cmd.patch ?? {});
      case 'sound.update': {
        const sound = { ...this.data.settings.sound };
        if (cmd.volume !== undefined) {
          if (typeof cmd.volume !== 'number' || !(cmd.volume >= 0 && cmd.volume <= 1)) reject('음량은 0~100% 사이로 정해 주세요.');
          sound.volume = Math.round(cmd.volume * 100) / 100;
        }
        if (cmd.muted !== undefined) sound.muted = Boolean(cmd.muted);
        this.data.settings.sound = sound;
        return null;
      }
      case 'sound.test':
        this.soundTest += 1;
        return null;
      case 'prize.add':
        return this.addPrize(cmd.name, cmd.quantity, cmd.game);
      case 'prize.update':
        return this.updatePrize(cmd.id, cmd);
      case 'prize.remove':
        return this.removePrize(cmd.id);
      case 'prize.move':
        return moveItem(this.data.prizes, cmd.id, cmd.delta);
      case 'prize.image':
        return this.setPrizeImage(cmd.id, cmd.dataUrl);
      case 'prize.plan':
        return this.setPrizePlan(cmd.id, cmd.plan);
      case 'question.add':
        return this.addQuestion(cmd);
      case 'question.update':
        return this.updateQuestion(cmd.id, cmd);
      case 'question.remove': {
        const i = this.data.questions.findIndex((q) => q.id === cmd.id);
        if (i < 0) reject('문항을 찾을 수 없어요.');
        const [q] = this.data.questions.splice(i, 1);
        this.log('question', `문항 삭제: ${q.text}`);
        return null;
      }
      case 'question.move':
        return moveItem(this.data.questions, cmd.id, cmd.delta);
      case 'nsec.config':
        return this.configNsec(cmd);
      case 'plane.spotlight': {
        const r = this.current();
        if (r?.game !== 'plane') reject('메시지 게임이 진행 중이 아니에요.');
        if (cmd.messageId !== null && !r.messages.some((m) => m.id === cmd.messageId)) reject('메시지를 찾을 수 없어요.');
        if (r.stage === 'draw') reject('추첨 중에는 메시지를 띄울 수 없어요.');
        r.spotlight = cmd.messageId;
        return null;
      }
      case 'reset':
        // 전체 초기화는 commit이 아니라 저장소를 통째로 바꿉니다.
        return reject('내부 오류: 초기화 경로가 잘못됐어요.');
      case 'lock.take':
        return null;

      // ── 화면 전환
      case 'show.idle':
        return this.setView('idle');
      case 'show.prize': {
        const prize = this.prize(cmd.prizeId) ?? reject('상품을 찾을 수 없어요.');
        this.data.show.prizeId = prize.id;
        this.setView('prize');
        this.log('show', `상품 소개: ${prize.name}`);
        return null;
      }
      case 'show.round':
        if (!this.current()) reject('진행 중인 게임이 없어요.');
        return this.setView('round');
      case 'show.finale':
        this.log('show', '최종 수상자 화면');
        return this.setView('finale');
      case 'show.credits':
        return this.setView('credits');

      // ── 회차
      case 'round.create':
        return this.createRound(cmd.prizeId, Boolean(cmd.force));
      case 'round.restart':
        return this.restartRound();
      case 'entry.open':
        return this.openEntry(now);
      case 'entry.close':
        return this.closeEntry();

      // ── 마라톤
      case 'marathon.start': {
        const r = this.need('marathon', 'ready');
        if (r.entrants.length === 0) reject('참가자가 없어요.');
        const input = this.raceInput(r);
        const sim = this.preparedRace?.key === input.key ? this.preparedRace.race : simulateRace(r.entrants, { seed: newSeed(), ...input.options });
        this.preparedRace = null;
        // 경기 계산이 끝난 시각부터 카운트다운(서버가 느려도 3 · 2 · 1이 온전히 보이게)
        r.race = { ...sim, startAt: this.now() + MARATHON.countdownMs };
        this.setStage(r, 'racing');
        r.busyUntil = r.race.startAt + r.race.durationMs;
        this.log('stage', `마라톤 출발 (${r.entrants.length}명, 시드 ${sim.seed})`);
        return null;
      }
      case 'marathon.result': {
        const r = this.need('marathon', 'finished');
        this.notBusy(r);
        const prev = this.prevSet();
        r.awards = fillSlots(finishOrder(r.race!), this.marathonSlots(r), (id) => prev.has(id));
        this.grant(r, r.awards);
        this.setStage(r, 'result');
        r.busyUntil = now + MARATHON.resultMs;
        return null;
      }

      // ── 소수의 문
      case 'door.ask': {
        const r = this.need('door', 'ready', 'survivors');
        this.notBusy(r);
        // 생존 후보가 상품 수 이하가 돼도 진행자가 원하면 문항을 더 낼 수 있습니다(최종 결과는 그때도 언제든).
        const q = this.nextQuestion(r) ?? reject('남은 문항이 없어요.');
        r.asked.push({
          questionId: q.id,
          text: q.text,
          a: q.a,
          b: q.b,
          openedAt: now,
          deadline: now + r.timeLimitSec * 1000,
          participants: [...r.survivors],
          choices: {},
          result: null,
        });
        this.setStage(r, 'question');
        this.log('stage', `소수의 문 Q${r.asked.length}: ${q.text}`);
        return null;
      }
      case 'door.counts': {
        const r = this.need('door', 'closed');
        this.setStage(r, 'counts');
        r.busyUntil = now + DOOR.countsMs;
        return null;
      }
      case 'door.survivors': {
        const r = this.need('door', 'counts');
        this.notBusy(r);
        this.setStage(r, 'survivors');
        const n = r.survivors.length;
        r.busyUntil = now + (n <= DOOR.oneByOneMax ? n * DOOR.oneByOneMs + 600 : DOOR.listMs);
        return null;
      }
      case 'door.final': {
        const r = this.need('door', 'ready', 'survivors');
        this.notBusy(r);
        if (!this.doorShouldEnd(r)) reject('아직 생존 후보가 상품 수보다 많고 문항도 남아 있어요.');
        const prev = this.prevSet();
        const plan = planFinal(r, this.remaining(r.prizeId), (id) => prev.has(id));
        r.final = plan.final;
        this.grant(r, [
          ...plan.final.direct.map((id) => ({ participantId: id, kind: 'win' as const })),
          ...plan.final.again.map((id) => ({ participantId: id, kind: 'again' as const })),
        ]);
        if (plan.cards) {
          r.cards = { ...plan.cards, assignment: null, shuffleCount: 0, shuffledAt: 0, picks: [] };
          this.setStage(r, 'cards');
          this.log('stage', `카드 뒤집기: 후보 ${plan.cards.pool.length}명 중 ${plan.cards.need}명`);
        } else {
          this.setStage(r, 'final');
          r.busyUntil = now + DOOR.finalMs;
        }
        return null;
      }

      // ── 카드 뒤집기
      case 'cards.shuffle': {
        const r = this.need('door', 'cards');
        this.notBusy(r);
        const cards = r.cards!;
        if (cards.picks.length >= cards.need) reject('필요한 카드를 모두 뒤집었어요.');
        // 처음에는 후보 이름이 보이게 펼쳐 둔 카드를 먼저 뒤집어 엎고 섞습니다.
        const first = cards.shuffleCount === 0;
        shuffleCards(cards, now);
        r.busyUntil = now + (first ? CARDS.flipMs : 0) + CARDS.shuffleMs;
        return null;
      }
      case 'cards.pick': {
        const r = this.need('door', 'cards');
        this.notBusy(r);
        const cards = r.cards!;
        if (!cards.assignment) reject('먼저 카드를 섞어 주세요.');
        if (cards.picks.length >= cards.need) reject('필요한 카드를 모두 뒤집었어요.');
        if (!Number.isInteger(cmd.position) || !openPositions(cards).includes(cmd.position)) reject('고를 수 없는 카드예요.');
        const participantId = cards.assignment[cmd.position]!;
        const revealAt = now + CARDS.revealMs;
        cards.picks.push({ position: cmd.position, participantId, at: now, revealAt });
        this.grant(r, [{ participantId, kind: 'win' }], revealAt);
        r.busyUntil = revealAt + CARDS.afterMs;
        return null;
      }
      case 'cards.done': {
        const r = this.need('door', 'cards');
        this.notBusy(r);
        const cards = r.cards!;
        if (cards.picks.length < cards.need && openPositions(cards).length > 0) reject(`카드를 ${cards.need - cards.picks.length}장 더 뒤집어야 해요.`);
        this.setStage(r, 'final');
        r.busyUntil = now + DOOR.finalMs;
        return null;
      }

      // ── 정확히 N초
      case 'nsec.start': {
        const r = this.need('nsec', 'ready');
        if (r.entrants.length === 0) reject('참가자가 없어요.');
        r.startedAt = now;
        r.closeAt = now + NSEC.countdownMs + r.targetMs + NSEC.extraMs + NSEC.graceMs;
        this.setStage(r, 'running');
        this.log('stage', `정확히 ${formatTarget(r.targetMs)}초 시작 (${r.practice ? '연습' : '실전'}, ${r.entrants.length}명)`);
        return null;
      }
      case 'nsec.close': {
        const r = this.need('nsec', 'running');
        this.closeNsec(r);
        return null;
      }
      case 'nsec.reveal': {
        const r = this.need('nsec', 'closed');
        const ranking = r.ranking ?? [];
        const prev = this.prevSet();
        r.awards = r.practice ? [] : fillSlots(ranking.map((x) => x.participantId), this.nsecSlots(r), (id) => prev.has(id));
        r.revealAt = now;
        this.grant(r, r.awards);
        this.setStage(r, 'reveal');
        r.busyUntil = now + nsecRevealLength(r) + 1500;
        return null;
      }

      // ── 숫자 심리전
      case 'lupi.close': {
        const r = this.need('lupi', 'entry');
        this.closeLupi(r);
        return null;
      }
      case 'lupi.reveal': {
        const r = this.need('lupi', 'closed');
        this.setStage(r, 'reveal');
        this.stepLupi(r);
        return null;
      }
      case 'lupi.step': {
        const r = this.need('lupi', 'reveal');
        this.notBusy(r);
        this.stepLupi(r);
        return null;
      }
      case 'lupi.draw': {
        const r = this.need('lupi', 'draw');
        this.notBusy(r);
        this.drawLupi(r);
        return null;
      }
      case 'lupi.resubmit': {
        const r = this.need('lupi', 'nowinner');
        this.notBusy(r);
        const last = r.subs[r.subs.length - 1];
        const submitted = Object.keys(last.entries);
        r.subs.push(newSub(r.subs.length + 1, submitted.length ? submitted : null, now, r.timeLimitSec));
        this.setStage(r, 'entry');
        this.log('stage', `숫자 심리전 재제출 ${r.subs.length}회차 (${submitted.length}명)`);
        return null;
      }

      case 'lupi.board': {
        const r = this.need('lupi', 'done');
        this.notBusy(r);
        const show = cmd.show === true;
        if (show === Boolean(r.boardAt)) return null;
        r.boardAt = show ? now : null;
        this.data.flowRev += 1;
        this.log('stage', show ? '숫자 심리전 전체 숫자 공개' : '숫자 심리전 전체 숫자 닫기');
        return null;
      }

      // ── 종이비행기
      case 'plane.close': {
        const r = this.need('plane', 'open');
        this.setStage(r, 'closed');
        this.log('stage', `메시지 마감 (${r.messages.length}개)`);
        return null;
      }
      case 'plane.draw': {
        const r = this.need('plane', 'closed', 'done');
        this.notBusy(r);
        if (this.remaining(r.prizeId) < 1) reject('남은 상품이 없어요.');
        const prev = this.prevSet();
        const msg = drawMessage(r, (id) => prev.has(id)) ?? reject('추첨할 수 있는 메시지가 없어요.');
        const revealAt = now + PLANE.revealDelayMs;
        const nameAt = revealAt + PLANE.nameDelayMs;
        r.draws.push({ messageId: msg.id, participantId: msg.participantId, at: now, revealAt, nameAt });
        r.spotlight = null;
        this.grant(r, [{ participantId: msg.participantId, kind: 'win' }], nameAt);
        this.setStage(r, 'draw');
        r.busyUntil = nameAt + 1500;
        return null;
      }
    }
  }

  private need<G extends GameKind>(game: G, ...stages: string[]): Extract<Round, { game: G }> {
    const r = this.current();
    if (!r || r.game !== game) reject(`${GAME_NAMES[game]} 게임이 진행 중이 아니에요.`);
    if (stages.length && !stages.includes(r.stage)) reject('지금 단계에서는 할 수 없는 동작이에요.');
    return r as Extract<Round, { game: G }>;
  }

  private notBusy(r: Round): void {
    if (this.now() < r.busyUntil) reject('연출이 끝난 뒤에 눌러 주세요.');
  }

  private setStage<R extends Round>(r: R, stage: R['stage']): void {
    r.stage = stage;
    r.stageAt = this.now();
    this.data.flowRev += 1;
  }

  private setView(view: ShowView): null {
    this.data.show.view = view;
    return null;
  }

  /** 당첨 · 작은 선물 기록. 파티 경품추첨 버전의 again(기당첨자)은 기록 없이 제외 */
  private grant(r: Round, slots: { participantId: Id; kind: 'win' | 'again' }[], at = this.now()): void {
    const prize = this.prize(r.prizeId);
    for (const slot of slots) {
      const name = this.nameOf(slot.participantId);
      if (slot.kind === 'win') {
        this.data.seq.win += 1;
        const win: Win = { id: `w${this.data.seq.win}`, prizeId: r.prizeId, participantId: slot.participantId, roundId: r.id, at, voided: false };
        this.data.wins.push(win);
        this.log('win', `당첨: ${name} — ${prize?.name ?? '(상품)'} (${GAME_NAMES[r.game]} #${r.no})`);
      } else if (r.edition === 'party') {
        // 파티 경품추첨: 중복 당첨 없음. 기당첨자는 상품 대상에서 빼고(작은 선물도 없음) 다음 사람에게 넘깁니다.
        this.log('gift', `기당첨 제외: ${name} (${GAME_NAMES[r.game]} #${r.no})`);
      } else {
        this.data.seq.gift += 1;
        const gift: Gift = { id: `g${this.data.seq.gift}`, participantId: slot.participantId, prizeId: r.prizeId, roundId: r.id, at, voided: false };
        this.data.gifts.push(gift);
        this.log('gift', `작은 선물(또?): ${name} (${GAME_NAMES[r.game]} #${r.no})`);
      }
    }
  }

  // ── 설정 · 상품 · 문항

  private updateSettings(patch: Record<string, unknown>): null {
    const s = this.data.settings;
    const text = (v: unknown, label: string, max: number) => {
      if (typeof v !== 'string' || v.trim().length === 0 || v.length > max) reject(`${label}을(를) 1~${max}자로 입력해 주세요.`);
      return v.trim();
    };
    const sec = (v: unknown, label: string, min: number, max: number) => {
      if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) reject(`${label}은(는) ${min}~${max}초 사이로 정해 주세요.`);
      return v as number;
    };
    const next = { ...s };
    if ('title' in patch) next.title = text(patch.title, '행사명', 60);
    if ('subtitle' in patch) next.subtitle = typeof patch.subtitle === 'string' ? patch.subtitle.trim().slice(0, 80) : s.subtitle;
    if ('dateText' in patch) next.dateText = typeof patch.dateText === 'string' ? patch.dateText.trim().slice(0, 40) : s.dateText;
    if ('doorTimeLimitSec' in patch) next.doorTimeLimitSec = sec(patch.doorTimeLimitSec, '소수의 문 제한 시간', 5, 120);
    if ('lupiTimeLimitSec' in patch) next.lupiTimeLimitSec = sec(patch.lupiTimeLimitSec, '숫자 심리전 제한 시간', 10, 600);
    if ('lupiRevealMode' in patch) {
      if (patch.lupiRevealMode !== 'auto' && patch.lupiRevealMode !== 'manual') reject('공개 방식은 자동 또는 수동이에요.');
      next.lupiRevealMode = patch.lupiRevealMode;
    }
    const people = (v: unknown, label: string, min: number, max: number, unit: string) => {
      if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) reject(`${label}은(는) ${min}~${max}${unit} 사이로 정해 주세요.`);
      return v as number;
    };
    if ('marathonPlaces' in patch) next.marathonPlaces = people(patch.marathonPlaces, '매스 마라톤 수상 순위', 1, MAX_PLACES, '위');
    if ('nsecPlan' in patch) next.nsecPlan = this.cleanPlan(patch.nsecPlan, null);
    if ('edition' in patch) {
      if (!isEdition(patch.edition)) reject('행사 버전은 송년회 또는 파티 경품추첨이에요.');
      const before = EDITIONS[s.edition];
      const after = EDITIONS[patch.edition];
      next.edition = patch.edition;
      // 제목 · 부제 · 날짜가 이전 버전 기본값 그대로면 새 버전 기본값으로(직접 고친 문구는 그대로)
      if (!('title' in patch) && s.title === before.title) next.title = after.title;
      if (!('subtitle' in patch) && s.subtitle === before.subtitle) next.subtitle = after.subtitle;
      if (!('dateText' in patch) && s.dateText === before.dateText) next.dateText = after.dateText;
    }
    if ('lupiWinners' in patch) next.lupiWinners = people(patch.lupiWinners, '숫자 심리전 당첨 인원', 1, MAX_PLACES, '명');
    this.data.settings = next;
    // 아직 시작하지 않은 회차에는 바뀐 제한 시간을 바로 적용합니다.
    const r = this.current();
    if (r?.game === 'door' && (r.stage === 'setup' || r.stage === 'entry' || r.stage === 'ready' || r.stage === 'survivors' || r.stage === 'counts' || r.stage === 'closed')) {
      r.timeLimitSec = next.doorTimeLimitSec;
    }
    if (r?.game === 'lupi' && r.stage === 'setup') r.timeLimitSec = next.lupiTimeLimitSec;
    if (r?.game === 'lupi' && r.edition === 'party' && (r.stage === 'setup' || r.stage === 'entry')) r.winners = next.lupiWinners;
    // 수상 인원도 아직 결과가 나오지 않은 회차에 바로 적용합니다.
    if (r?.game === 'marathon' && r.edition === 'party' && (r.stage === 'setup' || r.stage === 'entry' || r.stage === 'ready')) r.places = next.marathonPlaces;
    // 기본 계획은 따로 정한 계획이 없는 상품의 라운드에만 적용됩니다.
    if (r?.game === 'nsec' && r.plan !== undefined && nsecOpen(r) && 'nsecPlan' in patch && !this.prize(r.prizeId)?.plan) applyPlanRow(r, next.nsecPlan[r.plan]);
    // 상품 목록이 이전 버전 처음 목록 그대로이고 아직 진행한 게임이 없으면 새 버전의 처음 목록으로 바꿉니다.
    if (next.edition !== s.edition && this.data.rounds.every((x) => x.voided) && samePrizes(this.data.prizes, defaultPrizes(s.edition))) {
      this.data.prizes = defaultPrizes(next.edition);
      this.data.seq.prize = Math.max(this.data.seq.prize, ...this.data.prizes.map((p) => Number(p.id.slice(1)) || 0));
      if (this.data.show.prizeId && !this.prize(this.data.show.prizeId)) this.data.show = { view: 'idle', prizeId: null, roundId: null };
      this.data.flowRev += 1;
    }
    this.log(
      'settings',
      next.edition !== s.edition ? `행사 버전 변경: ${EDITIONS[next.edition].label}` : 'nsecPlan' in patch ? `정확히 N초 라운드: ${next.nsecPlan.map(planText).join(' → ')}` : '행사 설정 변경',
    );
    return null;
  }

  /** 정확히 N초 상품 하나의 라운드 계획(파티 버전). 준비 중인 그 상품의 라운드에는 바로 적용합니다 */
  private setPrizePlan(id: Id, raw: unknown): null {
    const prize = this.prize(id) ?? reject('상품을 찾을 수 없어요.');
    if (prize.game !== 'nsec') reject('라운드 계획은 정확히 N초 상품에만 정할 수 있어요.');
    const plan = this.cleanPlan(raw, id);
    prize.plan = plan;
    const r = this.current();
    if (r?.game === 'nsec' && r.prizeId === id && r.plan !== undefined && nsecOpen(r)) applyPlanRow(r, plan[r.plan]);
    this.log('settings', `정확히 N초 라운드 — ${prize.name}: ${plan.map(planText).join(' → ')}`);
    return null;
  }

  /**
   * 관리자가 보낸 정확히 N초 라운드 계획을 검사합니다. 지금 라운드가 이 계획을 따르면 이미 시작한 줄은 바꿀 수 없습니다.
   * owner: 이 계획을 쓰는 상품(null이면 설정의 기본 계획 = 따로 정한 계획이 없는 상품들)
   */
  private cleanPlan(raw: unknown, owner: Id | null): NsecPlanRound[] {
    if (!Array.isArray(raw) || raw.length < 1 || raw.length > NSEC_PLAN_MAX) reject(`정확히 N초 라운드는 1~${NSEC_PLAN_MAX}개로 정해 주세요.`);
    const plan = raw.map((x: unknown, i): NsecPlanRound => {
      const row = (x ?? {}) as Partial<NsecPlanRound>;
      if (!isTarget(row.targetMs)) reject(TARGET_RULE);
      const practice = row.practice === true;
      if (!practice && (!Number.isInteger(row.winners) || row.winners! < 1 || row.winners! > MAX_PLACES)) reject(`${i + 1}번째 라운드의 선물은 1~${MAX_PLACES}개 사이로 정해 주세요.`);
      return { targetMs: row.targetMs!, practice, winners: practice ? 0 : row.winners! };
    });
    if (plan.every((row) => row.practice)) reject('상품을 주는 실전 라운드가 하나는 있어야 해요.');
    const r = this.current();
    const cur = r?.game === 'nsec' && r.plan !== undefined && (owner === null ? !this.prize(r.prizeId)?.plan : r.prizeId === owner) ? r : null;
    // 잠기는 줄: 지금 라운드가 이미 시작했으면 그 줄까지. 상품의 계획이면 결과까지 공개한 줄도(다른 게임을 하는 중이어도)
    const locked = Math.max(cur ? cur.plan! + (nsecOpen(cur) ? 0 : 1) : 0, owner === null ? 0 : this.nsecNextIndex(owner));
    const before = (owner === null ? this.data.settings.nsecPlan : this.planOf(owner)).slice(0, locked);
    if (JSON.stringify(plan.slice(0, locked)) !== JSON.stringify(before)) reject('이미 진행한 라운드는 바꿀 수 없어요.');
    if (cur && nsecOpen(cur) && !plan[cur.plan!]) reject('지금 준비 중인 라운드는 뺄 수 없어요.');
    return plan;
  }

  private addPrize(name: unknown, quantity: unknown, game: unknown): Id {
    const n = cleanText(name, '상품명', 60);
    const q = quantityOf(quantity);
    if (!GAME_KINDS.includes(game as GameKind)) reject('연결 게임을 골라 주세요.');
    this.data.seq.prize += 1;
    const id = `p${this.data.seq.prize}`;
    this.data.prizes.push({ id, name: n, quantity: q, imageId: null, game: game as GameKind });
    this.log('prize', `상품 추가: ${n} ${q}개 (${GAME_NAMES[game as GameKind]})`);
    return id;
  }

  private updatePrize(id: Id, patch: { name?: unknown; quantity?: unknown; game?: unknown }): null {
    const prize = this.prize(id) ?? reject('상품을 찾을 수 없어요.');
    const next = { ...prize };
    if (patch.name !== undefined) next.name = cleanText(patch.name, '상품명', 60);
    if (patch.quantity !== undefined) {
      next.quantity = quantityOf(patch.quantity);
      const given = this.data.wins.filter((w) => !w.voided && w.prizeId === id).length;
      if (next.quantity < given) reject(`이미 ${given}개를 지급해서 그보다 적게 할 수 없어요.`);
    }
    if (patch.game !== undefined) {
      if (!GAME_KINDS.includes(patch.game as GameKind)) reject('연결 게임을 골라 주세요.');
      if (patch.game !== prize.game && this.data.rounds.some((r) => r.prizeId === id && !r.voided)) {
        reject('이미 이 상품으로 진행한 게임이 있어서 연결 게임을 바꿀 수 없어요.');
      }
      next.game = patch.game as GameKind;
    }
    Object.assign(prize, next);
    this.log('prize', `상품 수정: ${prize.name} ${prize.quantity}개 (${GAME_NAMES[prize.game]})`);
    return null;
  }

  private removePrize(id: Id): null {
    const i = this.data.prizes.findIndex((p) => p.id === id);
    if (i < 0) reject('상품을 찾을 수 없어요.');
    if (this.data.wins.some((w) => !w.voided && w.prizeId === id)) reject('당첨 기록이 있는 상품은 지울 수 없어요.');
    if (this.data.rounds.some((r) => r.prizeId === id && !r.voided)) reject('이 상품으로 진행한 게임이 있어서 지울 수 없어요.');
    const [prize] = this.data.prizes.splice(i, 1);
    if (this.data.show.prizeId === id) {
      this.data.show.prizeId = null;
      if (this.data.show.view === 'prize') this.data.show.view = 'idle';
    }
    this.log('prize', `상품 삭제: ${prize.name}`);
    return null;
  }

  private setPrizeImage(id: Id, dataUrl: string | null): null {
    const prize = this.prize(id) ?? reject('상품을 찾을 수 없어요.');
    if (dataUrl === null) {
      prize.imageId = null;
      return null;
    }
    const m = typeof dataUrl === 'string' ? /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl) : null;
    if (!m) reject('PNG · JPG · WEBP · GIF 이미지만 올릴 수 있어요.');
    const bytes = Buffer.from(m[2], 'base64');
    if (bytes.length > MAX_IMAGE_BYTES) reject('이미지가 너무 커요(4MB 이하).');
    const imageId = `${prize.id}-${newToken().slice(0, 10)}`;
    this.store.putImage({ id: imageId, mime: m[1], data: new Uint8Array(bytes) });
    prize.imageId = imageId;
    this.log('prize', `상품 이미지 변경: ${prize.name}`);
    return null;
  }

  private addQuestion(q: { text: unknown; a: unknown; b: unknown }): Id {
    const text = cleanText(q.text, '질문', 120);
    const a = cleanText(q.a, '선택지 A', 40);
    const b = cleanText(q.b, '선택지 B', 40);
    this.data.seq.question += 1;
    const id = `q${this.data.seq.question}`;
    this.data.questions.push({ id, text, a, b });
    this.log('question', `문항 추가: ${text}`);
    return id;
  }

  private updateQuestion(id: Id, patch: { text?: unknown; a?: unknown; b?: unknown }): null {
    const q = this.data.questions.find((x) => x.id === id) ?? reject('문항을 찾을 수 없어요.');
    const next = { ...q };
    if (patch.text !== undefined) next.text = cleanText(patch.text, '질문', 120);
    if (patch.a !== undefined) next.a = cleanText(patch.a, '선택지 A', 40);
    if (patch.b !== undefined) next.b = cleanText(patch.b, '선택지 B', 40);
    Object.assign(q, next);
    this.log('question', `문항 수정: ${q.text}`);
    return null;
  }

  private configNsec(cmd: { targetMs?: unknown; practice?: unknown; visibleMs?: unknown }): null {
    const next = { ...this.data.settings.nsec };
    if (cmd.targetMs !== undefined) {
      if (!isTarget(cmd.targetMs)) reject(TARGET_RULE);
      next.targetMs = cmd.targetMs;
    }
    if (cmd.practice !== undefined) next.practice = Boolean(cmd.practice);
    if (cmd.visibleMs !== undefined) {
      const v = cmd.visibleMs;
      if (!Number.isInteger(v) || (v as number) < 0 || (v as number) > 10_000) reject('진행 시간 표시는 0~10초 사이로 정해 주세요.');
      next.visibleMs = v as number;
    }
    this.data.settings.nsec = next;
    const r = this.current();
    if (r?.game === 'nsec' && nsecOpen(r)) {
      r.visibleMs = next.visibleMs;
      const plan = this.planOf(r.prizeId);
      const row = r.plan === undefined ? undefined : plan[r.plan];
      if (r.plan === undefined) {
        r.targetMs = next.targetMs;
        r.practice = next.practice;
      } else if (row) {
        // 파티 버전은 라운드 계획이 기준이라, 지금 라운드를 바꾸면 계획의 그 줄도 함께 바꿉니다.
        const targetMs = cmd.targetMs === undefined ? row.targetMs : next.targetMs;
        const practice = cmd.practice === undefined ? row.practice : next.practice;
        const changed: NsecPlanRound = { targetMs, practice, winners: practice ? 0 : row.winners || 1 };
        this.setPlanOf(r.prizeId, plan.map((x, i) => (i === r.plan ? changed : x)));
        applyPlanRow(r, changed);
      }
    }
    this.log('settings', `정확히 N초 설정: ${formatTarget(next.targetMs)}초 ${next.practice ? '연습' : '실전'}, 시간 표시 ${next.visibleMs / 1000}초`);
    return null;
  }

  // ── 회차 만들기 · 다시 시작

  private createRound(prizeId: Id, force: boolean): Id {
    const prize = this.prize(prizeId) ?? reject('상품을 찾을 수 없어요.');
    const cur = this.current();
    if (cur && !this.isFinished(cur) && cur.stage !== 'setup' && !force) {
      reject('CONFIRM:진행 중인 게임이 있어요. 그 게임을 취소하고 새 게임을 준비할까요?');
    }
    if (cur && !this.isFinished(cur)) {
      if (cur.stage === 'setup') {
        // 아무것도 하지 않은 준비 단계 회차는 흔적 없이 바꿉니다.
        this.data.rounds = this.data.rounds.filter((r) => r.id !== cur.id);
      } else {
        this.voidRound(cur, '취소');
      }
    }
    const round = this.newRound(prize, prize.game === 'nsec' ? this.nsecNextConfig(prize.id) : undefined);
    this.data.rounds.push(round);
    this.data.show = { view: 'round', prizeId: prize.id, roundId: round.id };
    this.data.flowRev += 1;
    this.log('round', `게임 준비: ${GAME_NAMES[round.game]} #${round.no} — ${prize.name}`);
    return round.id;
  }

  private restartRound(): Id {
    const cur = this.current() ?? reject('다시 시작할 게임이 없어요.');
    const prize = this.prize(cur.prizeId) ?? reject('상품을 찾을 수 없어요.');
    const voided = this.voidRound(cur, '다시 시작');
    // 정확히 N초는 같은 라운드를 다시 합니다(그사이 버전을 바꿨으면 그 버전의 다음 라운드).
    const sameRule = cur.game === 'nsec' && (this.data.settings.edition === 'party') === (cur.plan !== undefined);
    const config: NsecConfig | undefined =
      cur.game !== 'nsec' ? undefined : sameRule ? { targetMs: cur.targetMs, practice: cur.practice, visibleMs: cur.visibleMs, winners: cur.winners, plan: cur.plan } : this.nsecNextConfig(prize.id);
    const round = this.newRound(prize, config);
    this.data.rounds.push(round);
    this.data.show = { view: 'round', prizeId: prize.id, roundId: round.id };
    this.data.flowRev += 1;
    this.log(
      'restart',
      `게임 다시 시작: ${GAME_NAMES[cur.game]} #${cur.no} → #${round.no} (당첨 ${voided.wins}건 · 작은 선물 ${voided.gifts}건 무효, 수량 복구)`,
    );
    return round.id;
  }

  private voidRound(r: Round, reason: string): { wins: number; gifts: number } {
    r.voided = true;
    let wins = 0;
    let gifts = 0;
    for (const w of this.data.wins) if (w.roundId === r.id && !w.voided) {
      w.voided = true;
      wins++;
    }
    for (const g of this.data.gifts) if (g.roundId === r.id && !g.voided) {
      g.voided = true;
      gifts++;
    }
    if (reason === '취소') this.log('restart', `게임 취소: ${GAME_NAMES[r.game]} #${r.no} (당첨 ${wins}건 · 작은 선물 ${gifts}건 무효)`);
    return { wins, gifts };
  }

  /** 정확히 N초 다음 라운드의 설정. 파티 버전은 라운드 계획의 다음 줄, 송년회 버전은 앞 라운드 다음 프리셋 */
  private nsecNextConfig(prizeId: Id): NsecConfig {
    const s = this.data.settings;
    if (s.edition !== 'party') return this.nsecDefaults(prizeId);
    const index = this.nsecNextIndex(prizeId);
    let plan = this.planOf(prizeId);
    if (index >= plan.length) {
      // 계획한 라운드를 다 했는데 더 하려는 것: 마지막 실전과 같은 목표로 한 줄을 늘립니다(선물은 남은 상품까지만).
      if (plan.length >= NSEC_PLAN_MAX) reject(`정확히 N초 라운드는 ${NSEC_PLAN_MAX}개까지 할 수 있어요.`);
      const last = [...plan].reverse().find((row) => !row.practice)!;
      plan = [...plan, { ...last, winners: Math.max(1, Math.min(last.winners, this.remaining(prizeId))) }];
      this.setPlanOf(prizeId, plan);
    }
    const row = plan[index];
    return { targetMs: row.targetMs, practice: row.practice, visibleMs: s.nsec.visibleMs, winners: Math.max(1, row.winners), plan: index };
  }

  /** 송년회 버전 정확히 N초 다음 라운드 기본값: 앞 라운드가 프리셋이면 그다음 프리셋 */
  private nsecDefaults(prizeId: Id): NsecConfig {
    const s = this.data.settings.nsec;
    const last = [...this.data.rounds].reverse().find((r): r is NsecRound => r.game === 'nsec' && r.prizeId === prizeId && !r.voided && r.stage === 'reveal');
    if (last) {
      const i = NSEC_PRESETS.findIndex((p) => p.targetMs === last.targetMs && p.practice === last.practice);
      const next = i >= 0 ? NSEC_PRESETS[i + 1] : undefined;
      if (next) {
        this.data.settings.nsec = { ...s, targetMs: next.targetMs, practice: next.practice };
        return { ...next, visibleMs: s.visibleMs };
      }
    }
    return { targetMs: s.targetMs, practice: s.practice, visibleMs: s.visibleMs };
  }

  private newRound(prize: Prize, nsec?: NsecConfig): Round {
    const now = this.now();
    this.data.seq.round += 1;
    const base = {
      id: `r${this.data.seq.round}`,
      no: this.data.seq.round,
      prizeId: prize.id,
      createdAt: now,
      voided: false,
      stageAt: now,
      busyUntil: 0,
      entrants: [] as Id[],
      edition: this.data.settings.edition,
    };
    // 수상 인원 설정은 파티 경품추첨 버전에서만(송년회 버전은 원래 규칙 그대로)
    const party = this.data.settings.edition === 'party';
    switch (prize.game) {
      case 'marathon':
        return { ...base, game: 'marathon', stage: 'setup', race: null, awards: null, ...(party ? { places: this.data.settings.marathonPlaces } : {}) };
      case 'door':
        return { ...base, game: 'door', stage: 'setup', timeLimitSec: this.data.settings.doorTimeLimitSec, survivors: [], asked: [], final: null, cards: null };
      case 'nsec': {
        const c = nsec ?? this.data.settings.nsec;
        return {
          ...base,
          game: 'nsec',
          stage: 'setup',
          targetMs: c.targetMs,
          practice: c.practice,
          visibleMs: c.visibleMs,
          startedAt: 0,
          closeAt: 0,
          records: {},
          ranking: null,
          revealAt: 0,
          awards: null,
          ...(party && nsec ? { winners: nsec.winners, plan: nsec.plan } : {}),
        };
      }
      case 'lupi':
        return { ...base, game: 'lupi', stage: 'setup', timeLimitSec: this.data.settings.lupiTimeLimitSec, subs: [], boardAt: null, ...(party ? { winners: this.data.settings.lupiWinners } : {}) };
      case 'plane':
        return { ...base, game: 'plane', stage: 'setup', messages: [], spotlight: null, draws: [] };
    }
  }

  private openEntry(now: number): null {
    const r = this.current() ?? reject('먼저 게임을 준비해 주세요.');
    if (r.stage !== 'setup') reject('이미 참가를 열었어요.');
    switch (r.game) {
      case 'marathon':
      case 'door':
      case 'nsec':
        this.setStage(r, 'entry');
        break;
      case 'lupi':
        r.subs = [newSub(1, null, now, r.timeLimitSec)];
        this.setStage(r, 'entry');
        break;
      case 'plane':
        this.setStage(r, 'open');
        break;
    }
    this.log('stage', `${r.game === 'plane' ? '메시지' : r.game === 'lupi' ? '제출' : '참가'} 열기: ${GAME_NAMES[r.game]} #${r.no}`);
    return null;
  }

  private closeEntry(): null {
    const r = this.current() ?? reject('진행 중인 게임이 없어요.');
    if (r.game !== 'marathon' && r.game !== 'door' && r.game !== 'nsec') reject('이 게임은 참가 마감이 따로 없어요.');
    if (r.stage !== 'entry') reject('참가를 받는 중이 아니에요.');
    if (r.entrants.length === 0) reject('아직 참가자가 없어요.');
    if (r.game === 'door') r.survivors = [...r.entrants];
    this.setStage(r, 'ready');
    this.log('stage', `참가 마감: ${GAME_NAMES[r.game]} #${r.no} (${r.entrants.length}명)`);
    return null;
  }

  // ── 게임별 내부 진행

  doorShouldEnd(r: DoorRound): boolean {
    const prev = this.prevSet();
    return shouldEnd(r, this.remaining(r.prizeId), (id) => prev.has(id), this.nextQuestion(r) ? 1 : 0);
  }

  nextQuestion(r: DoorRound) {
    const used = new Set(r.asked.map((a) => a.questionId));
    return this.data.questions.find((q) => !used.has(q.id));
  }

  private closeQuestion(r: DoorRound): void {
    const asked = r.asked[r.asked.length - 1];
    asked.result = judgeQuestion(asked.participants, asked.choices);
    r.survivors = asked.result.survivors;
    this.setStage(r, 'closed');
    const res = asked.result;
    this.log('stage', `Q${r.asked.length} 마감: A ${res.a} · B ${res.b} · 미응답 ${res.none} → 생존 ${res.survivors.length}명`);
  }

  private closeNsec(r: NsecRound): void {
    r.ranking = rankNsec(r.entrants, r.records, r.targetMs);
    this.setStage(r, 'closed');
    this.log('stage', `정확히 ${formatTarget(r.targetMs)}초 마감 (기록 ${r.ranking.length}명)`);
  }

  private closeLupi(r: LupiRound): void {
    const sub = r.subs[r.subs.length - 1];
    sub.closedAt = this.now();
    const prev = this.prevSet();
    // 뽑을 인원은 마감 때 정합니다(남은 상품 수량까지)
    sub.target = r.edition === 'party' ? Math.max(0, Math.min(r.winners ?? 1, this.remaining(r.prizeId))) : 1;
    const judged = judgeLupi(sub.entries, (id) => prev.has(id), sub.target);
    sub.cells = judged.cells;
    sub.winnerCell = judged.winnerCell;
    sub.winnerCells = judged.winnerCells;
    sub.drawn = null;
    sub.drawAt = 0;
    this.setStage(r, 'closed');
    this.log('stage', `숫자 심리전 ${sub.no}회차 마감 (제출 ${Object.keys(sub.entries).length}명)`);
  }

  /** 다음 칸 공개. 당첨 칸이면 당첨, 기당첨자 칸은 상품 대상에서 빼고 다음 칸으로 */
  private stepLupi(r: LupiRound): void {
    const now = this.now();
    const sub = r.subs[r.subs.length - 1];
    const cells = sub.cells ?? [];
    const end = lastCell(cells, sub.winnerCell);
    if (cells.length === 0 || sub.shown > end) {
      this.endLupiReveal(r, sub);
      return;
    }
    const index = sub.shown;
    const cell = cells[index];
    sub.shown += 1;
    sub.stepAt = now;
    const isWinner = lupiWinCells(sub).includes(index);
    const timing = lupiCellTiming(cell.count, isWinner, cell.again);
    r.busyUntil = now + (cell.count === 1 ? timing.nameIn + 900 : timing.total);
    if (cell.count === 1 && cell.owner) {
      if (isWinner || cell.again) this.grant(r, [{ participantId: cell.owner, kind: isWinner ? 'win' : 'again' }], now + timing.nameIn);
    }
    if (index === end) {
      this.endLupiReveal(r, sub);
      r.busyUntil = now + timing.total;
    } else {
      this.data.flowRev += 1;
    }
  }

  /** 마지막 칸까지 공개함: 다 뽑았으면 끝, 모자라면 랜덤 추첨 대기, 아무도 내지 않았으면 재제출 */
  private endLupiReveal(r: LupiRound, sub: LupiSub): void {
    if (!sub.cells || sub.cells.length === 0) {
      this.setStage(r, 'nowinner');
      return;
    }
    const need = lupiTarget(sub) - lupiWinCells(sub).length;
    if (need > 0 && r.edition !== 'party') {
      // 송년회 버전: 유일한 숫자가 없으면 같은 참가자가 다시 제출
      this.setStage(r, 'nowinner');
      return;
    }
    if (need > 0 && this.lupiPool(sub).length > 0) {
      this.setStage(r, 'draw');
      this.log('stage', `숫자 심리전: 유일한 숫자 당첨 ${lupiWinCells(sub).length}명, 나머지 ${need}명은 랜덤 추첨`);
      return;
    }
    if (need > 0) this.log('stage', `숫자 심리전: 랜덤으로 뽑을 사람이 없어 ${lupiWinCells(sub).length}명만 당첨`);
    this.setStage(r, 'done');
  }

  /** 랜덤 추첨 대상: 이번 회차에 숫자를 낸 사람 중 아직 당첨되지 않은 사람(기당첨자 제외) */
  private lupiPool(sub: LupiSub): Id[] {
    const prev = this.prevSet();
    return Object.keys(sub.entries).filter((id) => !prev.has(id));
  }

  /** 유일한 숫자가 모자란 만큼 랜덤으로 뽑습니다 */
  private drawLupi(r: LupiRound): void {
    const now = this.now();
    const sub = r.subs[r.subs.length - 1];
    const need = Math.max(0, lupiTarget(sub) - lupiWinCells(sub).length);
    const picks = shuffled(this.lupiPool(sub)).slice(0, Math.min(need, this.remaining(r.prizeId)));
    sub.drawn = picks;
    sub.drawAt = now;
    this.grant(r, picks.map((id) => ({ participantId: id, kind: 'win' as const })), now + LUPI.drawSpinMs);
    this.log('stage', `숫자 심리전 랜덤 추첨 ${picks.length}명`);
    this.setStage(r, 'done');
    r.busyUntil = now + LUPI.drawSpinMs + LUPI.drawHoldMs;
  }

  // ───────────── 시간이 지나면 일어나는 일 ─────────────

  /** 지금 처리해야 할 시간 기반 전환 */
  private dueTransition(r: Round, now: number): (() => void) | null {
    switch (r.game) {
      case 'marathon':
        if (r.stage === 'racing' && r.race && now >= r.race.startAt + r.race.durationMs) return () => this.setStage(r, 'finished');
        return null;
      case 'door': {
        const asked = r.asked[r.asked.length - 1];
        if (r.stage === 'question' && asked && now >= asked.deadline + DOOR.graceMs) return () => this.closeQuestion(r);
        return null;
      }
      case 'nsec':
        if (r.stage === 'running' && now >= r.closeAt) return () => this.closeNsec(r);
        return null;
      case 'lupi': {
        const sub = r.subs[r.subs.length - 1];
        if (r.stage === 'entry' && sub && now >= sub.deadline + LUPI.graceMs) return () => this.closeLupi(r);
        if (r.stage === 'reveal' && this.data.settings.lupiRevealMode === 'auto' && sub?.cells) {
          const cell = sub.cells[sub.shown - 1];
          const t = cell ? lupiCellTiming(cell.count, lupiWinCells(sub).includes(sub.shown - 1), cell.again).total : 0;
          if (now >= sub.stepAt + t) return () => this.stepLupi(r);
        }
        if (r.stage === 'draw' && this.data.settings.lupiRevealMode === 'auto' && sub && now >= lupiDrawDue(sub)) return () => this.drawLupi(r);
        return null;
      }
      case 'plane': {
        const draw = r.draws[r.draws.length - 1];
        if (r.stage === 'draw' && draw && now >= draw.nameAt) return () => this.setStage(r, 'done');
        return null;
      }
    }
  }

  /** 시간 기반 전환을 처리합니다. 저장에 실패하면 잠시 뒤 다시 시도 */
  tick(): void {
    const now = this.now();
    if (now < this.tickBackoffUntil) return;
    for (let i = 0; i < 20; i++) {
      const r = this.current();
      const due = r && this.dueTransition(r, now);
      if (!due) return;
      try {
        this.commit(due);
      } catch {
        this.tickBackoffUntil = now + 1000;
        return;
      }
    }
  }

  /** 다음에 tick이 필요한 시각 */
  nextTransitionAt(): number | null {
    const r = this.current();
    if (!r) return null;
    const later = (t: number) => Math.max(t, this.tickBackoffUntil);
    switch (r.game) {
      case 'marathon':
        return r.stage === 'racing' && r.race ? later(r.race.startAt + r.race.durationMs) : null;
      case 'door': {
        const asked = r.asked[r.asked.length - 1];
        return r.stage === 'question' && asked ? later(asked.deadline + DOOR.graceMs) : null;
      }
      case 'nsec':
        return r.stage === 'running' ? later(r.closeAt) : null;
      case 'lupi': {
        const sub = r.subs[r.subs.length - 1];
        if (r.stage === 'entry' && sub) return later(sub.deadline + LUPI.graceMs);
        if (r.stage === 'reveal' && this.data.settings.lupiRevealMode === 'auto' && sub?.cells) {
          const cell = sub.cells[sub.shown - 1];
          return later(sub.stepAt + (cell ? lupiCellTiming(cell.count, lupiWinCells(sub).includes(sub.shown - 1), cell.again).total : 0));
        }
        if (r.stage === 'draw' && this.data.settings.lupiRevealMode === 'auto' && sub) return later(lupiDrawDue(sub));
        return null;
      }
      case 'plane': {
        const draw = r.draws[r.draws.length - 1];
        return r.stage === 'draw' && draw ? later(draw.nameAt) : null;
      }
    }
  }

  // ───────────── 휴대폰 입력 ─────────────

  /** enter는 토큰을 새로 발급하고, 나머지는 토큰으로 참가자를 찾습니다 */
  player(token: string | null, action: PlayerAction): Ack<{ token?: string; id?: Id }> {
    try {
      if (!action || typeof action.type !== 'string') reject('잘못된 요청이에요.');
      if (action.type === 'enter') {
        if (this.participantByToken(token)) reject('이미 입장했어요.');
        const name = normalizeName(action.name) ?? reject(`이름을 1~${NAME_MAX}자로 입력해 주세요.`);
        return this.commit(
          () => {
            this.data.seq.participant += 1;
            const p: Participant = { id: `u${this.data.seq.participant}`, token: newToken(), name, joinedAt: this.now() };
            this.data.participants.push(p);
            this.log('join', `입장: ${name}`);
            return { ok: true as const, data: { token: p.token, id: p.id } };
          },
          () => ['meta', `p:u${this.data.seq.participant}`],
        );
      }
      const p = this.participantByToken(token) ?? reject('입장 정보가 없어요. 다시 입장해 주세요.');
      // 휴대폰 입력이 바꾸는 곳: 그 참가자, 지금 회차, 설정 문서(기록 번호 · 단계 번호)
      const round = this.current();
      return this.commit(
        () => {
          this.runPlayer(p, action);
          return { ok: true as const };
        },
        () => ['meta', `p:${p.id}`, ...(round ? [`r:${round.id}`] : [])],
      );
    } catch (err) {
      return { ok: false, error: errorText(err) };
    }
  }

  private runPlayer(p: Participant, action: Exclude<PlayerAction, { type: 'enter' }>): void {
    const now = this.now();
    if (action.type === 'rename') {
      const name = normalizeName(action.name) ?? reject(`이름을 1~${NAME_MAX}자로 입력해 주세요.`);
      if (name === p.name) return;
      this.log('rename', `이름 정정: ${p.name} → ${name}`);
      p.name = name;
      return;
    }
    const r = this.current();
    if (!r || r.no !== action.roundNo) reject('지금 진행 중인 게임이 아니에요.');
    switch (action.type) {
      case 'join': {
        if (r.game !== 'marathon' && r.game !== 'door' && r.game !== 'nsec') reject('참가 버튼이 없는 게임이에요.');
        if (r.stage !== 'entry') reject('참가가 마감되었습니다.');
        if (!r.entrants.includes(p.id)) r.entrants.push(p.id);
        return;
      }
      case 'door': {
        if (r.game !== 'door' || r.stage !== 'question') reject('지금은 선택할 수 없어요.');
        const asked = r.asked[r.asked.length - 1];
        if (action.q !== r.asked.length - 1) reject('지난 문항이에요.');
        if (!asked.participants.includes(p.id)) reject('이 문항에 참여할 수 없어요.');
        if (now > asked.deadline + DOOR.graceMs) reject('시간이 지났어요.');
        if (action.choice !== 'A' && action.choice !== 'B') reject('A나 B를 골라 주세요.');
        asked.choices[p.id] = action.choice;
        return;
      }
      case 'nsec': {
        if (r.game !== 'nsec' || r.stage !== 'running') reject('지금은 기록할 수 없어요.');
        if (!r.entrants.includes(p.id)) reject('참가하지 않은 라운드예요.');
        if (r.records[p.id]) reject('이미 기록했어요.');
        let status: 'ok' | 'hidden' | 'reload' | 'invalid' = action.status;
        let ms: number | null = null;
        if (status === 'ok') {
          const value = action.ms;
          const observed = now - r.startedAt - NSEC.countdownMs;
          // 휴대폰이 잰 시간은 서버가 지켜본 시간보다 길 수 없습니다(조금의 오차는 허용).
          if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > r.targetMs + NSEC.extraMs || value > observed + 400) {
            status = 'invalid';
          } else {
            ms = Math.round(value);
          }
        } else if (status !== 'hidden' && status !== 'reload') {
          reject('잘못된 기록이에요.');
        }
        r.records[p.id] = { ms, status, at: now };
        if (r.entrants.every((id) => r.records[id])) this.closeNsec(r);
        return;
      }
      case 'lupi': {
        if (r.game !== 'lupi' || r.stage !== 'entry') reject('제출이 마감되었습니다.');
        const sub = r.subs[r.subs.length - 1];
        if (action.sub !== sub.no) reject('지난 회차예요.');
        if (sub.eligible && !sub.eligible.includes(p.id)) reject('이번 재제출 대상이 아니에요.');
        if (sub.entries[p.id]) reject('이미 제출했어요. 제출한 숫자는 바꿀 수 없어요.');
        if (now > sub.deadline + LUPI.graceMs) reject('제출이 마감되었습니다.');
        const parsed = parseLupi(action.value);
        if (!parsed.ok) reject(parsed.error);
        sub.entries[p.id] = { value: parsed.value, at: now };
        if (!r.entrants.includes(p.id)) r.entrants.push(p.id);
        if (sub.eligible && sub.eligible.every((id) => sub.entries[id])) this.closeLupi(r);
        return;
      }
      case 'plane': {
        if (r.game !== 'plane' || r.stage !== 'open') reject('메시지를 받지 않고 있어요.');
        if (r.messages.some((m) => m.participantId === p.id)) reject('메시지는 한 번만 보낼 수 있어요.');
        const text = cleanMessage(action.text) ?? reject(`메시지를 1~${PLANE.maxLength}자로 써 주세요.`);
        this.data.seq.message += 1;
        r.messages.push({ id: `m${this.data.seq.message}`, participantId: p.id, text, at: now });
        r.entrants.push(p.id);
        return;
      }
    }
  }

  // ───────────── 전체 초기화 · 백업 ─────────────

  reset(clientId: string, confirm: string): Ack {
    if (this.lockHolder !== clientId) return { ok: false, error: '다른 관리자 화면이 조작하고 있어요.' };
    if (confirm !== RESET_PHRASE) return { ok: false, error: `확인 문구 "${RESET_PHRASE}"를 정확히 입력해 주세요.` };
    const { settings, prizes, questions, seq } = this.data;
    const counts = { participants: this.data.participants.length, rounds: this.data.rounds.length, wins: this.data.wins.filter((w) => !w.voided).length };
    const next = freshData(this.now(), { settings, prizes, questions, seq });
    next.seq.log = 1;
    const entry: LogEntry = {
      seq: 1,
      at: this.now(),
      kind: 'reset',
      text: `기록 전체 초기화 (참가자 ${counts.participants}명 · 회차 ${counts.rounds}개 · 당첨 ${counts.wins}건 삭제, 상품 · 문항 · 설정은 유지)`,
    };
    try {
      this.store.replaceAll(next, [entry]);
    } catch (err) {
      console.error('[초기화 실패]', err);
      return { ok: false, error: '저장소에 쓰지 못해 초기화하지 못했어요.' };
    }
    this.data = next;
    this.recentLogs = [entry];
    this.touch();
    return { ok: true };
  }

  backup(): BackupFile {
    return {
      kind: 'year-end-lucky-draw-backup',
      exportedAt: this.now(),
      data: this.data,
      log: this.store.logs().reverse(),
      images: this.store.allImages().map((img) => ({ id: img.id, mime: img.mime, base64: Buffer.from(img.data).toString('base64') })),
    };
  }

  restore(file: BackupFile): Ack {
    if (!file || file.kind !== 'year-end-lucky-draw-backup' || file.data?.schema !== 1) return { ok: false, error: '이 프로그램의 백업 파일이 아니에요.' };
    const data = file.data;
    if (!Array.isArray(data.participants) || !Array.isArray(data.rounds) || !Array.isArray(data.prizes)) return { ok: false, error: '백업 파일 내용이 올바르지 않아요.' };
    const logs = Array.isArray(file.log) ? file.log : [];
    const seq = Math.max(data.seq.log, ...logs.map((l) => l.seq)) + 1;
    data.seq.log = seq;
    const entry: LogEntry = { seq, at: this.now(), kind: 'restore', text: `백업 복원 (${new Date(file.exportedAt).toLocaleString('ko-KR')} 백업, 참가자 ${data.participants.length}명)` };
    const images = (file.images ?? []).map((img) => ({ id: img.id, mime: img.mime, data: new Uint8Array(Buffer.from(img.base64, 'base64')) }));
    try {
      this.store.replaceAll(data, [...logs, entry], images);
    } catch (err) {
      console.error('[복원 실패]', err);
      return { ok: false, error: '저장소에 쓰지 못해 복원하지 못했어요.' };
    }
    this.data = this.store.load()!;
    this.data.settings = withDefaults(this.data.settings);
    this.recentLogs = this.store.logs(LOG_KEEP).reverse();
    this.touch();
    return { ok: true };
  }
}

// ───────────── 작은 도우미 ─────────────

/** 수상 순위 · 인원 설정의 최대값 */
export const MAX_PLACES = 50;

/** 상품 목록이 같은지(이름 · 수량 · 게임 · 사진 · 정확히 N초 라운드까지) */
function samePrizes(a: readonly Prize[], b: readonly Prize[]): boolean {
  return (
    a.length === b.length &&
    a.every((p, i) => p.id === b[i].id && p.name === b[i].name && p.quantity === b[i].quantity && p.game === b[i].game && p.imageId === b[i].imageId && JSON.stringify(p.plan) === JSON.stringify(b[i].plan))
  );
}

/** 예전 저장 파일 · 백업에 없는 설정은 기본값으로 채웁니다 */
function withDefaults(saved: Settings): Settings {
  const d = defaultSettings();
  // 라운드 계획이 생기기 전에는 모든 라운드의 수상 인원이 nsecWinners 하나였습니다 → 기본 계획에 그 인원을 옮김
  const { nsecWinners, ...s } = saved as Settings & { nsecWinners?: number };
  return { ...d, ...s, sound: { ...d.sound, ...s.sound }, nsec: { ...d.nsec, ...s.nsec }, nsecPlan: s.nsecPlan ?? defaultNsecPlan(nsecWinners ?? 1) };
}

// ── 정확히 N초 라운드

const TARGET_RULE = '목표 초는 1~60초, 소수점 둘째 자리까지 입력해 주세요.';

function isTarget(t: unknown): t is number {
  return Number.isInteger(t) && (t as number) >= 1000 && (t as number) <= 60_000 && (t as number) % 10 === 0;
}

/** 아직 시작하지 않아 목표 초 · 선물 개수를 바꿀 수 있는 라운드인지 */
function nsecOpen(r: NsecRound): boolean {
  return r.stage === 'setup' || r.stage === 'entry' || r.stage === 'ready';
}

/** 라운드 계획의 한 줄을 지금 라운드에 옮깁니다 */
function applyPlanRow(r: NsecRound, row: NsecPlanRound): void {
  r.targetMs = row.targetMs;
  r.practice = row.practice;
  r.winners = Math.max(1, row.winners);
}

/** 기록에 남기는 한 줄: "연습 5초", "7초 3개" */
function planText(row: NsecPlanRound): string {
  return row.practice ? `연습 ${formatTarget(row.targetMs)}초` : `${formatTarget(row.targetMs)}초 ${row.winners}개`;
}

/** 당첨 칸(예전 기록은 winnerCell 하나) */
export function lupiWinCells(sub: LupiSub): number[] {
  return sub.winnerCells ?? (sub.winnerCell >= 0 ? [sub.winnerCell] : []);
}

/** 이 회차에 뽑을 인원(예전 기록은 1) */
export function lupiTarget(sub: LupiSub): number {
  return sub.target ?? 1;
}

/** (자동 공개) 랜덤 추첨을 시작할 시각: 마지막 칸 연출이 끝나고 잠깐 뒤 */
function lupiDrawDue(sub: LupiSub): number {
  const cell = sub.cells?.[sub.shown - 1];
  const t = cell ? lupiCellTiming(cell.count, lupiWinCells(sub).includes(sub.shown - 1), cell.again).total : 0;
  return sub.stepAt + t + LUPI.drawGapMs;
}

function newSub(no: number, eligible: Id[] | null, now: number, limitSec: number): LupiSub {
  return { no, eligible, openedAt: now, deadline: now + limitSec * 1000, closedAt: 0, entries: {}, cells: null, winnerCell: -1, winnerCells: [], target: 1, drawn: null, drawAt: 0, shown: 0, stepAt: 0 };
}

export function nsecRevealLength(r: NsecRound): number {
  const rows = nsecRevealRows(r).length;
  return rows ? nsecRowOffset(rows - 1, rows) : 0;
}

/** 공개할 순위표: 상위 10명, 당첨자가 10위 밖이면 당첨자까지 */
export function nsecRevealRows(r: NsecRound) {
  const ranking = r.ranking ?? [];
  const winner = (r.awards ?? []).findIndex((a) => a.kind === 'win');
  const lastAward = (r.awards ?? []).length;
  const count = Math.min(ranking.length, Math.max(NSEC.topN, winner + 1, lastAward));
  return ranking.slice(0, count);
}

function moveItem<T extends { id: Id }>(list: T[], id: Id, delta: number): null {
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) reject('항목을 찾을 수 없어요.');
  const j = Math.min(list.length - 1, Math.max(0, i + Math.sign(delta)));
  if (i !== j) [list[i], list[j]] = [list[j], list[i]];
  return null;
}

function cleanText(raw: unknown, label: string, max: number): string {
  if (typeof raw !== 'string') reject(`${label}을(를) 입력해 주세요.`);
  const s = raw.normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim();
  if (s.length === 0 || Array.from(s).length > max) reject(`${label}은(는) 1~${max}자로 입력해 주세요.`);
  return s;
}

function quantityOf(raw: unknown): number {
  if (!Number.isInteger(raw) || (raw as number) < 0 || (raw as number) > 999) reject('수량은 0~999 사이 정수로 입력해 주세요.');
  return raw as number;
}

function cleanMessage(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/[\p{Cc}\p{Cf}]/gu, (c) => (c === '\n' ? c : ''))
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const length = Array.from(s).length;
  return length >= 1 && length <= PLANE.maxLength ? s : null;
}

function errorText(err: unknown): string {
  if (err instanceof Rejection) return err.message;
  return '저장에 실패해서 진행하지 않았어요. 잠시 뒤 다시 시도해 주세요.';
}
