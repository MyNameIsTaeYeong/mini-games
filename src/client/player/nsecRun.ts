// 정확히 N초 측정 상태. 페이지가 살아 있는 동안 회차마다 하나만 만들어 두고,
// 화면이 다시 그려지거나 재연결돼도 같은 측정을 이어 갑니다. 새로고침은 탭 저장소로 알아챕니다.
import { session } from './act.ts';

export type NsecPhase =
  | 'idle' // 신호는 받았지만 화면이 가려져 있어 카운트다운을 미룸
  | 'countdown'
  | 'run' // 시작 신호 뒤, 진행 시간이 보이는 구간
  | 'blind' // 진행 시간을 숨긴 구간
  | 'pressed'
  | 'late' // 목표 + 10초가 지나 버튼이 닫힘
  | 'hidden' // 측정 중 다른 앱으로 전환 → 무효
  | 'reload'; // 측정 중 새로고침 → 무효

export const LIVE_PHASES: readonly NsecPhase[] = ['countdown', 'run', 'blind'];

export interface NsecOutcome {
  ms: number | null;
  status: 'ok' | 'hidden' | 'reload';
}

export interface NsecRun {
  roundNo: number;
  startedAt: number;
  phase: NsecPhase;
  countdownEnd: number; // performance.now() 기준
  start: number; // 시작 신호가 처음 그려진 프레임의 requestAnimationFrame 시각
  outcome: NsecOutcome | null; // 서버로 보낼 것(누른 뒤 “내가 누른 시간”으로도 보여 줌)
  sending: boolean;
  delivered: boolean;
  tries: number;
  error: string | null;
}

const runs = new Map<string, NsecRun>();
const markKey = (roundNo: number) => `lucky.nsec.${roundNo}`;

/** 이 회차의 측정 상태. 처음 볼 때 이 탭에서 이미 시작했던 회차면(= 새로고침) 바로 무효로 둡니다 */
export function nsecRun(roundNo: number, startedAt: number): NsecRun {
  const key = `${roundNo}:${startedAt}`;
  let run = runs.get(key);
  if (!run) {
    const reload = session.get(markKey(roundNo)) === String(startedAt);
    run = {
      roundNo,
      startedAt,
      phase: reload ? 'reload' : 'idle',
      countdownEnd: 0,
      start: 0,
      outcome: reload ? { ms: null, status: 'reload' } : null,
      sending: false,
      delivered: false,
      tries: 0,
      error: null,
    };
    runs.set(key, run);
  }
  return run;
}

/** 카운트다운 시작. 이 순간부터 이 탭에서 새로고침하면 무효입니다 */
export function beginNsec(run: NsecRun, countdownMs: number): void {
  if (run.phase !== 'idle') return;
  session.set(markKey(run.roundNo), String(run.startedAt));
  run.countdownEnd = performance.now() + countdownMs;
  run.phase = 'countdown';
}

/** 누른 시각. 이벤트 시각은 performance.now()와 같은 시계지만, 이상한 값이면 지금 시각으로 대신합니다 */
export function pressTime(eventTimeStamp: number): number {
  const now = performance.now();
  const t = eventTimeStamp;
  return Number.isFinite(t) && t > 0 && t <= now + 1 && now - t < 1000 ? t : now;
}
