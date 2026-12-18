// 서버와 세 화면(휴대폰 · 관리자 · 발표용)이 함께 쓰는 타입.
// 서버 저장 데이터(EventData)는 서버만 들고 있고, 각 화면은 자기에게 허락된 뷰(…View)만 받습니다.
import type { Edition } from './editions.ts';

export type Id = string;
export type GameKind = 'marathon' | 'door' | 'nsec' | 'lupi' | 'plane';
export type Choice = 'A' | 'B';

// ───────────────────────────── 저장 데이터 ─────────────────────────────

export interface SoundSettings {
  volume: number; // 0 ~ 1
  muted: boolean;
}

export interface NsecSettings {
  targetMs: number; // 다음 라운드 목표(1/1000초). 7.7초 → 7700
  practice: boolean;
  visibleMs: number; // 시작 후 진행 시간을 보여 주는 시간(기본 2초)
}

/** 정확히 N초 라운드 계획의 한 줄(파티 경품추첨 버전) */
export interface NsecPlanRound {
  targetMs: number; // 목표(1/1000초)
  practice: boolean; // 연습(상품 없음)
  winners: number; // 이 라운드에 주는 상품 개수(= 수상 인원, 오차가 작은 순). 연습이면 0
}

export interface Settings {
  title: string;
  subtitle: string;
  dateText: string;
  sound: SoundSettings;
  doorTimeLimitSec: number; // 소수의 문 문항당 제한 시간(기본 15초)
  nsec: NsecSettings;
  lupiTimeLimitSec: number; // 숫자 심리전 제출 제한 시간
  lupiRevealMode: 'auto' | 'manual';
  edition: Edition; // 행사 버전(송년회 · 파티 경품추첨)
  marathonPlaces: number; // 매스 마라톤 한 경기에서 상품을 주는 순위(1위부터 이 순위까지)
  nsecPlan: NsecPlanRound[]; // 정확히 N초를 몇 초로 몇 번 하고 라운드마다 상품을 몇 개 줄지(파티 경품추첨 버전). 상품에 따로 정한 계획(Prize.plan)이 없을 때 씀
  lupiWinners: number; // 숫자 심리전 한 라운드 당첨 인원(겹치지 않은 작은 숫자부터 1명씩, 모자라면 나머지는 랜덤 추첨)
}

export interface Prize {
  id: Id;
  name: string;
  quantity: number;
  imageId: string | null;
  game: GameKind;
  plan?: NsecPlanRound[]; // 정확히 N초 상품의 라운드 계획(파티 경품추첨 버전). 없으면 설정의 nsecPlan
}

export interface DoorQuestion {
  id: Id;
  text: string;
  a: string;
  b: string;
}

export interface Participant {
  id: Id;
  token: string; // 휴대폰에 저장되는 비밀 값. 뷰로는 절대 내보내지 않음
  name: string;
  joinedAt: number;
}

export interface Win {
  id: Id;
  prizeId: Id;
  participantId: Id;
  roundId: Id;
  at: number;
  voided: boolean;
}

export interface Gift {
  id: Id;
  participantId: Id;
  prizeId: Id;
  roundId: Id;
  at: number;
  voided: boolean;
}

export type LogKind =
  | 'join'
  | 'rename'
  | 'prize'
  | 'question'
  | 'settings'
  | 'show'
  | 'round'
  | 'stage'
  | 'win'
  | 'gift'
  | 'restart'
  | 'reset'
  | 'restore';

export interface LogEntry {
  seq: number;
  at: number;
  kind: LogKind;
  text: string;
}

/** 결과에서 당첨 자리를 위에서부터 채운 순서. again = 기당첨자라 작은 선물을 받고 다음 사람에게 넘긴 자리 */
export interface AwardSlot {
  participantId: Id;
  kind: 'win' | 'again';
  rank?: number;
}

interface RoundCommon {
  id: Id;
  no: number; // 회차 번호(행사 전체에서 1부터)
  prizeId: Id;
  createdAt: number;
  voided: boolean; // 다시 시작 · 취소로 무효가 된 회차
  stageAt: number; // 지금 단계가 시작된 시각
  busyUntil: number; // 연출이 끝나는 시각. 그 전에는 관리자 다음 동작을 막음
  entrants: Id[]; // 참가 순서
  edition?: Edition; // 회차를 만들 때의 행사 버전(없으면 송년회)
}

// ── 1. 매스 마라톤
export type MarathonStage = 'setup' | 'entry' | 'ready' | 'racing' | 'finished' | 'result';

export interface MarathonEvent {
  id: number;
  kind: 'boost' | 'slow' | 'fall' | 'crash' | 'scuffle';
  t: number; // 경기 시각(ms, 출발 = 0)
  dur: number;
  runners: Id[];
  color: number; // HIGHLIGHT_COLORS 인덱스
  x: number; // 일어난 위치(0 ~ 100000)
}

export interface MarathonCaption {
  t: number;
  dur: number;
  /** 문장 틀. {0} {1}은 refs의 이름, {r}은 순위 */
  text: string;
  refs: Id[];
  r?: number;
  color: number;
  big: boolean;
  x: number; // 자막이 가리키는 위치(0 ~ 100000)
  lane: number;
}

export interface MarathonRunner {
  id: Id;
  /** [t0, x0, v0, t1, x1, v1, …] t는 ms, x는 0 ~ 100000, v는 ms당 이동량. 위치 = x + v·(지금 − t) */
  seg: number[];
  finishT: number | null; // 결승 통과 시각(ms). 재생이 끝날 때까지 못 들어오면 null
  place: number; // 최종 순위(1부터)
}

export interface MarathonRace {
  seed: number;
  startAt: number; // 경기 시각 0의 서버 시각(카운트다운이 끝나는 순간)
  durationMs: number; // 재생 길이
  runners: MarathonRunner[]; // entrants와 같은 순서(= 줄 순서)
  events: MarathonEvent[];
  captions: MarathonCaption[];
}

export interface MarathonRound extends RoundCommon {
  game: 'marathon';
  stage: MarathonStage;
  race: MarathonRace | null;
  awards: AwardSlot[] | null;
  places?: number; // 수상 순위(회차를 만들 때 설정값을 옮겨 둠. 없으면 남은 상품 수량만큼)
}

// ── 2. 소수의 문 + 카드 뒤집기
export type DoorStage = 'setup' | 'entry' | 'ready' | 'question' | 'closed' | 'counts' | 'survivors' | 'cards' | 'final';
export type DoorOutcome = 'A' | 'B' | 'tie' | 'onesided' | 'nobody';

export interface DoorResult {
  a: number;
  b: number;
  none: number; // 시간 안에 고르지 않은 사람(탈락)
  outcome: DoorOutcome; // A/B = 그쪽이 소수라 생존
  survivors: Id[];
  eliminated: Id[];
}

export interface DoorAsked {
  questionId: Id;
  text: string;
  a: string;
  b: string;
  openedAt: number;
  deadline: number;
  participants: Id[]; // 이 문항에 참여하는 생존자
  choices: Record<Id, Choice>;
  result: DoorResult | null; // 마감 때 정해짐
}

export interface CardPick {
  position: number;
  participantId: Id;
  at: number;
  revealAt: number; // 이름이 공개되는 시각
}

export interface CardGame {
  reason: 'short' | 'over'; // short = 부족한 자리 채우기, over = 생존 후보 중 고르기
  pool: Id[]; // 상품 후보만
  fromQ?: number | null; // short: 후보가 탈락한 문항(asked 순번, 0부터)
  need: number;
  assignment: (Id | null)[] | null; // 카드 위치 → 후보. 섞을 때 정해짐
  shuffleCount: number;
  shuffledAt: number;
  picks: CardPick[];
}

export interface DoorFinal {
  direct: Id[]; // 카드 없이 바로 당첨
  again: Id[]; // 끝까지 살아남은 기당첨자(작은 선물)
  unfilled: number; // 후보가 모자라 비는 자리
}

export interface DoorRound extends RoundCommon {
  game: 'door';
  stage: DoorStage;
  timeLimitSec: number;
  survivors: Id[];
  asked: DoorAsked[];
  final: DoorFinal | null;
  cards: CardGame | null;
}

// ── 3. 정확히 N초
export type NsecStage = 'setup' | 'entry' | 'ready' | 'running' | 'closed' | 'reveal';

export interface NsecRecord {
  ms: number | null;
  status: 'ok' | 'hidden' | 'reload' | 'invalid';
  at: number;
}

export interface NsecRank {
  participantId: Id;
  ms: number;
  error: number;
  rank: number; // 오차가 같으면 같은 순위
  tie: boolean; // 같은 순위가 있어 서버 추첨으로 순서를 정함
}

export interface NsecRound extends RoundCommon {
  game: 'nsec';
  stage: NsecStage;
  targetMs: number;
  practice: boolean;
  visibleMs: number;
  startedAt: number; // 시작 명령 시각
  closeAt: number; // 자동 마감 시각
  records: Record<Id, NsecRecord>;
  ranking: NsecRank[] | null;
  revealAt: number;
  awards: AwardSlot[] | null;
  winners?: number; // 수상 인원(회차를 만들 때 설정값을 옮겨 둠. 없으면 1명)
  plan?: number; // 이 상품의 라운드 계획(Prize.plan, 없으면 settings.nsecPlan)의 몇 번째 줄인지(0부터, 파티 경품추첨 버전에서만)
}

// ── 4. 숫자 심리전
export type LupiStage = 'setup' | 'entry' | 'closed' | 'reveal' | 'draw' | 'nowinner' | 'done'; // draw = 유일한 숫자가 모자라 나머지 랜덤 추첨 대기

export interface LupiCell {
  from: string; // 십진수 문자열
  to: string; // 묶음 칸이면 from < to, 아니면 from === to
  count: number;
  owner: Id | null; // 1명만 낸 숫자의 주인
  again: boolean; // 혼자 쓴 숫자인데 주인이 기당첨자(상품 대상에서 제외, 다음 유일한 숫자로 넘김)
}

export interface LupiSub {
  no: number; // 재제출 회차(1부터)
  eligible: Id[] | null; // null = 누구나, 재제출이면 앞 회차 제출자
  openedAt: number;
  deadline: number;
  closedAt: number;
  entries: Record<Id, { value: string; at: number }>;
  cells: LupiCell[] | null;
  winnerCell: number; // 공개를 멈출 칸(마지막 당첨 칸). 없으면 -1
  winnerCells?: number[]; // 당첨 칸(작은 숫자부터, 당첨 인원까지). 예전 기록은 winnerCell 하나
  target?: number; // 이 회차에 뽑을 인원(마감 때 정함. 예전 기록은 1)
  drawn?: Id[] | null; // 유일한 숫자가 모자라 랜덤으로 뽑은 사람
  drawAt?: number; // 랜덤 추첨 시각
  shown: number; // 공개한 칸 수
  stepAt: number; // 마지막 칸 공개 시각
}

export interface LupiRound extends RoundCommon {
  game: 'lupi';
  stage: LupiStage;
  timeLimitSec: number;
  subs: LupiSub[];
  winners?: number; // 당첨 인원(회차를 만들 때 설정값을 옮겨 둠. 없으면 1)
  boardAt?: number | null; // 끝난 뒤 전체 숫자 공개를 연 시각(닫으면 null)
}

// ── 5. 종이비행기
export type PlaneStage = 'setup' | 'open' | 'closed' | 'draw' | 'done';

export interface PlaneMessage {
  id: Id;
  participantId: Id;
  text: string;
  at: number;
}

export interface PlaneDraw {
  messageId: Id;
  participantId: Id;
  at: number;
  revealAt: number; // 메시지 공개
  nameAt: number; // 이름 공개
}

export interface PlaneRound extends RoundCommon {
  game: 'plane';
  stage: PlaneStage;
  messages: PlaneMessage[];
  spotlight: Id | null;
  draws: PlaneDraw[];
}

export type Round = MarathonRound | DoorRound | NsecRound | LupiRound | PlaneRound;

export type ShowView = 'idle' | 'prize' | 'round' | 'finale' | 'credits';

export interface Show {
  view: ShowView;
  prizeId: Id | null;
  roundId: Id | null;
}

export interface EventData {
  schema: 1;
  epoch: string; // 전체 초기화마다 바뀜(기존 휴대폰 토큰 무효)
  createdAt: number;
  settings: Settings;
  prizes: Prize[];
  questions: DoorQuestion[];
  participants: Participant[];
  rounds: Round[];
  wins: Win[];
  gifts: Gift[];
  show: Show;
  flowRev: number; // 진행 단계 번호. 관리자 진행 명령은 이 값을 함께 보내야 함
  seq: Record<'participant' | 'round' | 'win' | 'gift' | 'prize' | 'question' | 'message' | 'log', number>;
}

// ───────────────────────────── 휴대폰 뷰 ─────────────────────────────
// 결과 · 순위 · 당첨 정보는 담지 않습니다. 파티 경품추첨 버전에서만 mine에 “내 것”을 더 담습니다(공개 시점이 지난 것만).

export interface PlayerMe {
  id: Id;
  name: string;
}

export type PlayerView = PlayerViewBody & {
  brand?: string; // 휴대폰 머리글
  edition?: Edition; // 화면 디자인(행사 버전에 따라)
  mine?: PlayerMine; // 파티 경품추첨 버전: 휴대폰 중계에 쓰는 내 것
};

export type PlayerViewBody =
  /** fresh: 서버에 기록이 하나도 없는 새 상태(재시작으로 저장 파일이 사라졌을 수 있음). 이때는 토큰을 지우지 말고 복구를 기다림 */
  | { kind: 'enter'; fresh?: boolean }
  | { kind: 'lobby'; me: PlayerMe }
  | { kind: 'join'; me: PlayerMe; roundNo: number; game: GameKind }
  /** nsec: 정확히 N초에서 내가 누른 기록(내 것만, 순위는 없음) */
  | { kind: 'done'; me: PlayerMe; text: string; nsec?: { ms: number | null; status: NsecRecord['status']; targetMs: number } }
  | { kind: 'playing'; me: PlayerMe }
  | { kind: 'closed'; me: PlayerMe }
  | {
      kind: 'door';
      me: PlayerMe;
      roundNo: number;
      q: number; // 이번 회차의 몇 번째 문항(0부터)
      text: string;
      a: string;
      b: string;
      deadline: number;
      choice: Choice | null;
    }
  | {
      kind: 'nsec';
      me: PlayerMe;
      roundNo: number;
      targetMs: number;
      visibleMs: number;
      countdownMs: number;
      startedAt: number;
      closeAt: number;
    }
  | { kind: 'lupi'; me: PlayerMe; roundNo: number; sub: number; deadline: number; winners: number; party: boolean }
  | { kind: 'plane'; me: PlayerMe; roundNo: number; maxLength: number };

// ── 휴대폰 중계(파티 경품추첨 버전)
// 참가자도 휴대폰으로 중계를 보되 자기 선수 · 자기 기록이 가운데 옵니다.
// 모두에게 같은 장면(LiveView)과 자주 바뀌는 인원(LiveTally)은 한 번만 만들어 함께 보내고, 내 것(PlayerMine)은 사람마다 PlayerView에 담습니다.
// 셋 다 발표용 화면에 공개된 뒤의 정보만 담습니다.

/** win = 상품 당첨, again = 당첨 자리에 왔지만 이미 상품을 받은 사람(제외) */
export type MyAward = 'win' | 'again' | null;

export interface PlayerMine {
  round: MyRound | null; // 지금 게임에서의 나(게임 장면이 아니면 null)
  records: MyRecord[] | null; // 끝난 게임의 내 기록(최근 것이 위). 기록을 보여 주는 장면에서만 담음
  prizes: { id: Id; name: string }[]; // 내가 받은 상품
}

export type MyRound =
  | {
      game: 'marathon';
      joined: boolean;
      lane: number; // 내 줄(위에서부터, 0부터). 참가하지 않았으면 -1
      near: PlayerMe[]; // 출발선에서 내 앞뒤 줄 선수(출발 전까지만)
      award: MyAward;
    }
  | {
      game: 'door';
      joined: boolean;
      alive: boolean; // 공개된 집계까지 살아남았는지
      outQ: number; // 탈락한 문항 번호(1부터, 아직이면 0)
      choice: Choice | null; // 지금 문항에서 내가 고른 쪽
      card: boolean; // 카드 뒤집기 후보인지
      award: MyAward;
    }
  | {
      game: 'nsec';
      joined: boolean;
      record: { ms: number | null; status: NsecRecord['status'] } | null;
      rank: number; // 공개된 내 순위(아직이면 0)
      pos: number; // 공개된 순위표에서 내 자리(0 = 맨 위, 아직이거나 표 밖이면 -1)
      ranked: number; // 순위가 매겨진 인원(공개 단계부터)
      top: boolean; // 순위표에 들었지만 아직 공개 전
      award: MyAward;
    }
  | {
      game: 'lupi';
      joined: boolean;
      value: string | null; // 이번 회차에 내가 낸 숫자
      result: { count: number; kind: 'dup' | 'win' | 'again' | 'unique' } | null; // 내 숫자 칸이 공개된 뒤
      award: MyAward;
    }
  | { game: 'plane'; joined: boolean; message: { id: Id; text: string } | null; award: MyAward };

export interface MyRecord {
  no: number; // 회차 번호
  game: GameKind;
  title: string; // "매스 마라톤", "정확히 7.7초"
  main: string; // "37위", "7.013초"
  sub: string; // "180명 중 · 38.2km"
  award: MyAward;
}

export interface LiveView {
  show: ShowView;
  title: string;
  subtitle: string;
  dateText: string;
  prize: ScreenPrize | null;
  round: LiveRound | null;
  finale: ScreenFinale | null;
  credits: string[] | null;
}

/** 자주 바뀌는 인원. n = 접속 · 참가 · 제출 인원, of = 전체(없으면 null) */
export interface LiveTally {
  n: number;
  of: number | null;
  recent?: { id: Id; text: string }[]; // 종이비행기: 막 도착한 메시지(새 것이 뒤)
}

export interface LiveMarathon {
  game: 'marathon';
  no: number;
  stageAt: number;
  stage: MarathonStage;
  slots: number;
  race: { url: string; startAt: number; durationMs: number } | null; // 경기 타임라인(RaceFile)을 받는 주소. racing 이후
  awards: ScreenAward[] | null;
}

export interface LiveDoor {
  game: 'door';
  no: number;
  stageAt: number;
  stage: DoorStage;
  slots: number;
  survivors: number;
  questionNo: number;
  question: { text: string; a: string; b: string; openedAt: number; deadline: number } | null;
  counts: ScreenDoor['counts'];
  survivorList: ScreenPerson[] | null;
  cards: Pick<ScreenCards, 'reason' | 'need' | 'candidates' | 'shuffled' | 'picks'> | null;
  final: ScreenAward[] | null;
}

export type LiveNsec = Omit<ScreenNsec, 'entrants' | 'submitted'>;

export type LiveLupi = Omit<ScreenLupi, 'submitted' | 'eligible' | 'cells'> & {
  shown: number; // 공개한 칸 수
  cells: ScreenLupiCell[]; // 공개한 칸 중 최근 몇 개(마지막이 지금 칸)
};

export type LivePlane = Omit<ScreenPlane, 'messages' | 'eligible'>;

export type LiveRound = LiveMarathon | LiveDoor | LiveNsec | LiveLupi | LivePlane;

/** 휴대폰이 경기 시작 때 한 번 받는 경기 파일(모두 같은 내용, 압축해서 보냄) */
export interface RaceFile extends Omit<MarathonRace, 'startAt'> {
  names: string[]; // runners와 같은 순서
}

// ───────────────────────────── 발표용 화면 뷰 ─────────────────────────────
// 공개 시점이 지난 정보만 담습니다. 시각(…At)은 서버 시각(ms)이고 now로 시계를 맞춥니다.

export interface ScreenPerson {
  id: Id;
  name: string;
  again: boolean; // 이름 옆에 “또?” 뱃지를 붙일지
}

export interface ScreenAward {
  id: Id;
  name: string;
  kind: 'win' | 'again';
  rank?: number;
  detail?: string;
}

export interface ScreenPrize {
  order: number; // 진행 순서(1부터)
  series: string; // 같은 게임을 여러 번 하면 '1차' · '2차', 한 번이면 ''
  id: Id;
  name: string;
  quantity: number;
  remaining: number;
  imageUrl: string | null;
  game: GameKind;
  gameName: string;
}

export interface ScreenMarathon {
  game: 'marathon';
  no: number;
  stageAt: number; // 지금 단계가 시작된 서버 시각(새로고침해도 연출 위치를 맞추는 데 씀)
  stage: MarathonStage;
  slots: number; // 수상 인원(리더보드 금색 순위)
  runners: ScreenPerson[]; // 참가 순서 = 줄 순서
  race: MarathonRace | null; // racing 이후
  awards: ScreenAward[] | null; // result
}

export interface ScreenCards {
  reason: 'short' | 'over';
  count: number;
  need: number;
  candidates: string[]; // 카드 후보 이름(섞기 전 앞면에 보여 주는 순서)
  source: { no: number; text: string } | null; // short: 후보가 탈락한 문항(번호는 1부터)
  direct: ScreenPerson[]; // 카드 없이 이미 확정된 사람
  shuffled: boolean;
  shuffleCount: number;
  shuffledAt: number;
  picks: { position: number; at: number; revealAt: number; name: string | null }[]; // name은 revealAt 이후에만
}

export interface ScreenDoor {
  game: 'door';
  no: number;
  stageAt: number; // 지금 단계가 시작된 서버 시각(새로고침해도 연출 위치를 맞추는 데 씀)
  stage: DoorStage;
  slots: number;
  entrants: number;
  survivors: number;
  candidates: number; // 생존자 중 상품 후보
  questionNo: number; // 1부터, 아직 없으면 0
  questionTotal: number;
  question: { text: string; a: string; b: string; openedAt: number; deadline: number; answered: number; total: number } | null;
  counts: { a: number; b: number; none: number; outcome: DoorOutcome } | null; // counts 단계부터
  survivorList: ScreenPerson[] | null; // survivors 단계
  cards: ScreenCards | null;
  final: ScreenAward[] | null;
}

export interface NsecRow {
  rank: number;
  name: string;
  ms: number;
  error: number;
  again: boolean;
  win: boolean;
  tie: boolean;
  revealAt: number;
}

export interface ScreenNsec {
  game: 'nsec';
  no: number;
  stageAt: number; // 지금 단계가 시작된 서버 시각(새로고침해도 연출 위치를 맞추는 데 씀)
  stage: NsecStage;
  targetMs: number;
  practice: boolean;
  winners: number; // 한 라운드 수상 인원
  realNo: number; // 실전 몇 번째 라운드인지(연습이면 0)
  realTotal: number; // 실전이 모두 몇 라운드인지(라운드 계획이 없는 송년회 버전은 0)
  visibleMs: number;
  countdownMs: number;
  entrants: number;
  submitted: number;
  startedAt: number;
  closeAt: number;
  reveal: { startedAt: number; total: number; rows: NsecRow[]; doneAt: number } | null; // rows는 공개된 것만(하위 순위부터)
}

export interface ScreenLupiCell {
  from: string;
  to: string;
  count: number;
  name: string | null; // 1명 칸: 이름 공개 시각 이후에만
  names: string[] | null; // 2명 이상 칸: 이 숫자를 쓴 사람들(제출 순서, 공개 시각 이후에만)
  winNo: number; // 당첨 칸이면 몇 번째 당첨인지(1부터), 아니면 0
  again: boolean;
  win: boolean;
  at: number; // 이 칸의 공개가 시작된 시각
  nameAt: number; // 1명 칸이면 이름이 나오는 시각
}

export interface ScreenLupi {
  game: 'lupi';
  no: number;
  stageAt: number; // 지금 단계가 시작된 서버 시각(새로고침해도 연출 위치를 맞추는 데 씀)
  stage: LupiStage;
  sub: number;
  resubmit: boolean;
  deadline: number;
  submitted: number;
  eligible: number | null;
  totalCells: number; // 공개 목록 전체 칸 수(공개 단계부터)
  cells: ScreenLupiCell[]; // 공개된 칸
  target: number; // 이 라운드에 뽑을 인원
  winners: { name: string; value: string | null }[]; // 이름이 공개된 당첨자(작은 숫자부터, 랜덤 추첨은 value가 null)
  draw: ScreenLupiDraw | null; // 유일한 숫자가 모자랄 때 나머지 랜덤 추첨
  board: ScreenLupiBoard | null; // 끝난 뒤 전체 숫자 공개
}

/** 숫자 심리전 전체 공개: 숫자마다 쓴 사람(작은 숫자부터) */
export interface ScreenLupiDraw {
  need: number; // 랜덤으로 뽑을 인원
  pool: number; // 추첨 대상(이번에 숫자를 낸 사람 중 아직 당첨되지 않은 사람)
  excluded: number; // 숫자를 냈지만 이미 당첨되어 추첨에서 빠진 사람
  sample: string[]; // 돌아가는 이름(추첨 대상 중 일부)
  at: number; // 추첨 시작 시각(아직이면 0)
  names: string[] | null; // 뽑힌 사람(공개 시각 이후에만)
}

export interface ScreenLupiBoard {
  at: number; // 연 시각(새로고침이면 연출 없이)
  total: number; // 제출 인원
  winValue: string | null;
  rows: { value: string; count: number; names: string[]; win: boolean; again: boolean }[];
  drawn: string[]; // 랜덤 추첨으로 뽑힌 사람
}

export interface ScreenPlane {
  game: 'plane';
  no: number;
  stageAt: number; // 지금 단계가 시작된 서버 시각(새로고침해도 연출 위치를 맞추는 데 씀)
  stage: PlaneStage;
  messages: { id: Id; text: string; at: number }[];
  spotlight: { id: Id; text: string } | null;
  draw: {
    at: number;
    revealAt: number;
    nameAt: number;
    messageId: Id | null; // revealAt 이후
    text: string | null; // revealAt 이후
    name: string | null; // nameAt 이후
  } | null;
  winners: { messageId: Id; name: string; text: string }[]; // 지난 추첨(이번 회차)
  eligible: number;
}

export type ScreenRound = ScreenMarathon | ScreenDoor | ScreenNsec | ScreenLupi | ScreenPlane;

export interface ScreenFinale {
  prizes: { id: Id; name: string; imageUrl: string | null; winners: string[] }[];
  gifts: number;
}

export interface ScreenView {
  epoch: string;
  edition: Edition;
  brand: string;
  title: string;
  subtitle: string;
  dateText: string;
  connected: number;
  sound: SoundSettings;
  soundTest: number; // 관리자가 시험 재생을 누를 때마다 1씩 증가
  view: ShowView;
  prize: ScreenPrize | null;
  round: ScreenRound | null;
  finale: ScreenFinale | null;
  credits: string[] | null;
}

// ───────────────────────────── 관리자 뷰 ─────────────────────────────

export interface AdminPrize extends Prize {
  imageUrl: string | null;
  remaining: number;
  winners: { participantId: Id; name: string }[];
  planDone?: number; // 파티 버전 정확히 N초: 라운드 계획에서 결과까지 공개한 줄 수
}

export interface AdminParticipant {
  id: Id;
  name: string;
  joinedAt: number;
  online: boolean;
  dup: boolean; // 같은 이름이 또 있음
  wonPrizeId: Id | null;
  gifts: number;
}

export interface AdminWin {
  id: Id;
  prizeId: Id;
  prizeName: string;
  participantId: Id;
  name: string;
  roundNo: number;
  at: number;
}

export interface AdminGift {
  id: Id;
  participantId: Id;
  name: string;
  prizeName: string;
  game: GameKind;
  roundNo: number;
  at: number;
}

export interface AdminRoundSummary {
  id: Id;
  no: number;
  game: GameKind;
  prizeId: Id;
  prizeName: string;
  stage: string;
  voided: boolean;
  createdAt: number;
  entrants: number;
  label: string;
}

/** 관리자에게 보내는 현재 회차. 마라톤은 타임라인 대신 최종 순위만 보냄 */
export type AdminRound =
  | (Omit<MarathonRound, 'race'> & { race: { startAt: number; endAt: number; order: Id[] } | null })
  | DoorRound
  | NsecRound
  | LupiRound
  | PlaneRound;

export interface AdminAction {
  cmd: FlowCommand; // 그대로 보내면 되는 명령
  label: string;
  primary?: boolean;
  disabled?: string; // 막힌 이유
  confirm?: string; // 누르기 전에 확인할 문장
  danger?: boolean;
}

export interface AdminView {
  epoch: string;
  flowRev: number;
  control: { mine: boolean; holderOnline: boolean };
  settings: Settings;
  prizes: AdminPrize[];
  questions: (DoorQuestion & { usedIn: number[] })[];
  participants: AdminParticipant[];
  names: Record<Id, string>; // 참가자 ID → 이름(회차 상세 표시용)
  prev: Id[]; // 기당첨자 ID
  wins: AdminWin[];
  gifts: AdminGift[];
  show: Show;
  round: AdminRound | null;
  rounds: AdminRoundSummary[];
  log: LogEntry[]; // 최근 기록(새 것이 앞)
  actions: AdminAction[];
  busyUntil: number;
  stats: { connected: number; participants: number };
  empty: boolean; // 참가자 · 회차가 하나도 없는 새 상태(백업 복원 안내용)
}

// ───────────────────────────── 주고받는 메시지 ─────────────────────────────

export type Ack<T = unknown> = { ok: true; data?: T } | { ok: false; error: string };

/** 서버 → 화면: 뷰는 항상 서버 시각과 함께 옵니다 */
export interface Envelope<V> {
  now: number;
  view: V;
}

export type PlayerAction =
  | { type: 'enter'; name: string }
  | { type: 'rename'; name: string }
  | { type: 'join'; roundNo: number }
  | { type: 'door'; roundNo: number; q: number; choice: Choice }
  | { type: 'nsec'; roundNo: number; ms: number | null; status: 'ok' | 'hidden' | 'reload' }
  | { type: 'lupi'; roundNo: number; sub: number; value: string }
  | { type: 'plane'; roundNo: number; text: string };

/** 진행 명령: 현재 단계 번호(flowRev)가 맞아야 실행됩니다 */
export type FlowCommand =
  | { type: 'show.idle' }
  | { type: 'show.prize'; prizeId: Id }
  | { type: 'show.round' }
  | { type: 'show.finale' }
  | { type: 'show.credits' }
  | { type: 'round.create'; prizeId: Id; force?: boolean }
  | { type: 'round.restart' }
  | { type: 'entry.open' }
  | { type: 'entry.close' }
  | { type: 'marathon.start' }
  | { type: 'marathon.result' }
  | { type: 'door.ask' }
  | { type: 'door.counts' }
  | { type: 'door.survivors' }
  | { type: 'door.final' }
  | { type: 'cards.shuffle' }
  | { type: 'cards.pick'; position: number }
  | { type: 'cards.done' }
  | { type: 'nsec.start' }
  | { type: 'nsec.close' }
  | { type: 'nsec.reveal' }
  | { type: 'lupi.close' }
  | { type: 'lupi.reveal' }
  | { type: 'lupi.step' }
  | { type: 'lupi.draw' }
  | { type: 'lupi.resubmit' }
  | { type: 'lupi.board'; show: boolean }
  | { type: 'plane.close' }
  | { type: 'plane.draw' };

/** 설정 명령: 단계 번호와 상관없이 실행됩니다 */
export type SetupCommand =
  | { type: 'settings.update'; patch: Partial<Pick<Settings, 'title' | 'subtitle' | 'dateText' | 'doorTimeLimitSec' | 'lupiTimeLimitSec' | 'lupiRevealMode' | 'marathonPlaces' | 'nsecPlan' | 'lupiWinners' | 'edition'>> }
  | { type: 'sound.update'; volume?: number; muted?: boolean }
  | { type: 'sound.test' }
  | { type: 'prize.add'; name: string; quantity: number; game: GameKind }
  | { type: 'prize.update'; id: Id; name?: string; quantity?: number; game?: GameKind }
  | { type: 'prize.remove'; id: Id }
  | { type: 'prize.move'; id: Id; delta: number }
  | { type: 'prize.image'; id: Id; dataUrl: string | null }
  | { type: 'prize.plan'; id: Id; plan: NsecPlanRound[] }
  | { type: 'question.add'; text: string; a: string; b: string }
  | { type: 'question.update'; id: Id; text?: string; a?: string; b?: string }
  | { type: 'question.remove'; id: Id }
  | { type: 'question.move'; id: Id; delta: number }
  | { type: 'nsec.config'; targetMs?: number; practice?: boolean; visibleMs?: number }
  | { type: 'plane.spotlight'; messageId: Id | null }
  | { type: 'lock.take' }
  | { type: 'reset'; confirm: string };

export type AdminCommand = FlowCommand | SetupCommand;

export interface AdminEnvelope {
  id: string; // 명령 식별자(같은 명령이 두 번 오면 한 번만 실행)
  rev: number; // 보낸 화면이 알고 있던 flowRev
  cmd: AdminCommand;
}

/** 전체 데이터 내보내기 · 백업 파일 형식 */
export interface BackupFile {
  kind: 'year-end-lucky-draw-backup';
  exportedAt: number;
  data: EventData;
  log: LogEntry[];
  images: { id: string; mime: string; base64: string }[];
}
