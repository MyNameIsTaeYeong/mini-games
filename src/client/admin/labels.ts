// 관리자 화면에서 쓰는 한국어 이름표와 작은 계산
import type { AdminCommand, AdminRound, AdminView, DoorOutcome, FlowCommand, GameKind, Id, ShowView } from '../../shared/types.ts';
import { GAME_NAMES } from '../../shared/games.ts';
import { formatTarget } from '../../shared/format.ts';

/** 서버가 연출 중일 때 동작에 붙이는 이유(views.ts의 busy 문구와 같아야 함) */
export const BUSY_TEXT = '연출 중…';

const STAGE_LABELS: Record<GameKind, Record<string, string>> = {
  marathon: { setup: '준비', entry: '참가 받는 중', ready: '참가 마감 · 출발 대기', racing: '레이스 중', finished: '결승 · 시상 대기', result: '시상 완료' },
  door: {
    setup: '준비',
    entry: '참가 받는 중',
    ready: '참가 마감 · 첫 문항 대기',
    question: '응답 받는 중',
    closed: '응답 마감 · 집계 대기',
    counts: '집계 공개',
    survivors: '생존자 공개',
    cards: '카드 뒤집기',
    final: '최종 결과',
  },
  nsec: { setup: '준비', entry: '참가 받는 중', ready: '참가 마감 · 시작 대기', running: '측정 중', closed: '마감 · 공개 대기', reveal: '결과 공개' },
  lupi: { setup: '준비', entry: '제출 받는 중', closed: '마감 · 공개 대기', reveal: '숫자 공개 중', draw: '랜덤 추첨 대기', nowinner: '제출 없음', done: '당첨 확정' },
  plane: { setup: '준비', open: '메시지 받는 중', closed: '마감 · 추첨 대기', draw: '추첨 중', done: '추첨 완료' },
};

export function stageLabel(game: GameKind, stage: string): string {
  return STAGE_LABELS[game][stage] ?? stage;
}

export const VIEW_LABELS: Record<ShowView, string> = {
  idle: '대기 화면',
  prize: '상품 소개',
  round: '게임',
  finale: '최종 수상자',
  credits: '메시지 엔딩',
};

export const OUTCOME_LABELS: Record<DoorOutcome, string> = { A: 'A 생존', B: 'B 생존', tie: '동률', onesided: '쏠림', nobody: '무응답' };

export function isFinished(r: Pick<AdminRound, 'game' | 'stage'>): boolean {
  switch (r.game) {
    case 'marathon':
      return r.stage === 'result';
    case 'door':
      return r.stage === 'final';
    case 'nsec':
      return r.stage === 'reveal';
    case 'lupi':
    case 'plane':
      return r.stage === 'done';
  }
}

/** 단계 색: 대기 · 받는 중 · 마감 · 연출 · 끝 */
export type Phase = 'wait' | 'open' | 'closed' | 'show' | 'done';

const PHASES: Record<string, Phase> = {
  setup: 'wait',
  entry: 'open',
  open: 'open',
  question: 'open',
  running: 'open',
  ready: 'closed',
  closed: 'closed',
  finished: 'closed',
  nowinner: 'closed',
  racing: 'show',
  counts: 'show',
  survivors: 'show',
  cards: 'show',
  reveal: 'show',
  draw: 'show',
};

export function phaseOf(r: Pick<AdminRound, 'game' | 'stage'>): Phase {
  return isFinished(r) ? 'done' : (PHASES[r.stage] ?? 'wait');
}

export function roundTitle(r: AdminRound): string {
  if (r.game === 'nsec') return `${GAME_NAMES.nsec} #${r.no} · ${formatTarget(r.targetMs)}초 ${r.practice ? '연습' : '실전'}`;
  return `${GAME_NAMES[r.game]} #${r.no}`;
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
  'lupi.draw',
  'lupi.resubmit',
  'lupi.board',
  'plane.close',
  'plane.draw',
] satisfies FlowCommand['type'][]);

/** 진행 명령(단계 번호를 함께 보내야 하는 명령)인지 */
export function isFlow(cmd: AdminCommand): cmd is FlowCommand {
  return FLOW_TYPES.has(cmd.type);
}

/** 이 회차보다 앞서 상품을 받은 사람 · 이 회차에서 받은 사람 · 이 회차의 작은 선물 */
export interface Marks {
  before: Set<Id>;
  won: Set<Id>;
  gift: Set<Id>;
}

export function marksFor(view: AdminView, roundNo: number | null): Marks {
  const before = new Set<Id>();
  const won = new Set<Id>();
  for (const w of view.wins) (w.roundNo === roundNo ? won : before).add(w.participantId);
  const gift = new Set(view.gifts.filter((g) => g.roundNo === roundNo).map((g) => g.participantId));
  return { before, won, gift };
}

/** 72000 → "1:12" */
export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)}KB`;
  return `${(n / 1024 / 1024).toFixed(1)}MB`;
}

/** 오늘이면 시각만, 다른 날이면 날짜도 */
export function formatWhen(at: number): string {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, '0');
  const time = `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  const today = new Date();
  const same = d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate();
  return same ? time : `${d.getMonth() + 1}월 ${d.getDate()}일 ${time}`;
}
