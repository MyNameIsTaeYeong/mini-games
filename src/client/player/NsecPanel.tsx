// 정확히 N초: 시작 신호가 휴대폰 화면에 그려진 순간부터 버튼을 누른 순간까지 휴대폰 안에서만 잽니다.
// 통신 지연은 기록에 들어가지 않습니다. 누르고 나면 내가 몇 초에 눌렀는지만 보여 주고, 순위는 앞 화면에서 공개합니다.
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { formatTarget } from '../../shared/format.ts';
import { GAME_NAMES } from '../../shared/games.ts';
import { NSEC } from '../../shared/timing.ts';
import type { Note, Send, ViewOf } from './act.ts';
import { beginNsec, LIVE_PHASES, nsecRun, pressTime, type NsecPhase } from './nsecRun.ts';
import { StatusScreen } from './ui.tsx';

type Ending = 'late' | 'hidden' | 'reload';

export const NSEC_NOTES: Record<Ending, Note> = {
  late: { title: '시간이 지났어요', icon: 'clock' },
  hidden: { title: '다른 앱으로 전환되어 이번 기록은 무효예요', icon: 'alert' },
  reload: { title: '화면을 다시 불러와서 이번 기록은 무효예요', icon: 'alert' },
};

const ALREADY = '이미 기록했어요.';

interface Props {
  view: ViewOf<'nsec'>;
  send: Send;
  online: boolean;
  onNote: (note: Note) => void;
}

export function NsecPanel({ view, send, online, onNote }: Props) {
  const run = nsecRun(view.roundNo, view.startedAt);
  const [phase, setPhase] = useState<NsecPhase>(run.phase);
  const [digit, setDigit] = useState(() => Math.ceil(view.countdownMs / 1000));
  const [, redraw] = useState(0);
  const clock = useRef<HTMLSpanElement>(null);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    // 이 화면에서는 당겨서 새로고침이 일어나지 않게 합니다(새로고침하면 기록이 무효)
    const targets = [document.documentElement, document.body];
    const before = targets.map((el) => el.style.overscrollBehaviorY);
    for (const el of targets) el.style.overscrollBehaviorY = 'none';
    return () => {
      mounted.current = false;
      targets.forEach((el, i) => (el.style.overscrollBehaviorY = before[i]));
    };
  }, []);

  const deliver = useCallback(() => {
    const out = run.outcome;
    if (!out || run.sending || run.delivered) return;
    run.sending = true;
    void send({ type: 'nsec', roundNo: run.roundNo, ms: out.ms, status: out.status }).then((ack) => {
      run.sending = false;
      run.tries += 1;
      if (ack.ok || ack.error === ALREADY) {
        run.delivered = true;
        run.error = null;
      } else {
        run.error = ack.error;
      }
      if (mounted.current) redraw((n) => n + 1);
    });
  }, [run, send]);

  const finish = useCallback(
    (ending: Ending) => {
      run.phase = ending;
      if (ending !== 'late') {
        run.outcome = { ms: null, status: ending };
        deliver();
      }
      onNote(NSEC_NOTES[ending]);
      setPhase(ending);
    },
    [run, deliver, onNote],
  );

  // 새로고침으로 들어온 회차: 무효를 한 번 알립니다
  useEffect(() => {
    if (run.phase === 'reload') onNote(NSEC_NOTES.reload);
  }, [run, onNote]);

  // 못 보냈으면 연결되는 대로 다시 보냅니다(값은 이미 휴대폰에서 정해져 있어 늦게 보내도 같음)
  useEffect(() => {
    if (!online || !run.outcome || run.delivered || run.sending) return;
    if (run.tries === 0) return deliver();
    if (run.tries >= 10) return;
    const timer = setTimeout(deliver, 1000);
    return () => clearTimeout(timer);
  });

  // 화면이 보일 때 카운트다운을 시작하고, 측정 중 다른 앱으로 가거나 페이지를 떠나면 무효로 합니다.
  useEffect(() => {
    const begin = () => {
      if (run.phase !== 'idle' || document.visibilityState !== 'visible') return;
      beginNsec(run, view.countdownMs);
      setPhase(run.phase);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') begin();
      else if (LIVE_PHASES.includes(run.phase)) finish('hidden');
    };
    // 새로고침 · 탭 닫기는 pagehide가 visibilitychange보다 먼저 옵니다
    const onPageHide = () => {
      if (LIVE_PHASES.includes(run.phase)) finish('reload');
    };
    begin();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [run, view.countdownMs, finish]);

  // 프레임마다: 카운트다운 → 시작 신호(그 프레임 시각이 측정 시작) → 진행 시간 표시 → 숨김 → 마감
  const live = LIVE_PHASES.includes(phase);
  useEffect(() => {
    if (!live) return;
    let alive = true;
    let raf = 0;
    let shown = -1;
    const stopAt = view.targetMs + NSEC.extraMs;
    const frame = (ts: number) => {
      if (!alive) return;
      if (run.phase === 'countdown') {
        if (ts >= run.countdownEnd) {
          run.phase = 'run';
          run.start = ts;
          // 이 콜백 안에서 DOM을 바꿔야 바로 이 프레임에 “시작!”이 그려집니다
          flushSync(() => setPhase('run'));
        } else {
          const d = Math.ceil((run.countdownEnd - ts) / 1000);
          if (d !== shown) {
            shown = d;
            setDigit(d);
          }
        }
      }
      if (run.phase === 'run' || run.phase === 'blind') {
        const elapsed = ts - run.start;
        if (elapsed >= stopAt) return finish('late');
        if (run.phase === 'run') {
          if (elapsed >= view.visibleMs) {
            run.phase = 'blind';
            setPhase('blind');
          } else if (clock.current) {
            clock.current.textContent = (elapsed / 1000).toFixed(2);
          }
        }
      }
      if (LIVE_PHASES.includes(run.phase)) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [live, run, view.targetMs, view.visibleMs, finish]);

  const record = (eventTimeStamp: number) => {
    if (run.phase !== 'run' && run.phase !== 'blind') return;
    const ms = Math.max(0, Math.round(pressTime(eventTimeStamp) - run.start));
    if (ms >= view.targetMs + NSEC.extraMs) return finish('late');
    run.outcome = { ms, status: 'ok' };
    run.phase = 'pressed';
    deliver();
    setPhase('pressed');
  };

  if (phase === 'pressed') {
    return (
      <StatusScreen icon="check" title="참여 완료!" sub="앞 화면을 봐 주세요">
        {run.outcome?.ms != null && <NsecMine ms={run.outcome.ms} targetMs={view.targetMs} />}
        {!run.delivered && <p className="pl-note">{!online ? '연결되면 바로 보낼게요' : run.tries >= 10 && run.error ? run.error : '기록을 보내는 중…'}</p>}
      </StatusScreen>
    );
  }
  if (phase === 'late' || phase === 'hidden' || phase === 'reload') {
    const note = NSEC_NOTES[phase];
    return <StatusScreen icon={note.icon} tone={note.icon === 'alert' ? 'warn' : 'muted'} title={note.title} sub="앞 화면을 봐 주세요" />;
  }

  const go = phase === 'run' || phase === 'blind';
  return (
    <section className={`pl-screen pl-nsec pl-nsec--${phase}`}>
      <p className="pl-eyebrow pl-eyebrow--center">{GAME_NAMES.nsec}</p>
      <div className="pl-nsec-target">
        <span>목표</span>
        <strong>
          {formatTarget(view.targetMs)}
          <small>초</small>
        </strong>
      </div>
      <div className="pl-nsec-stage">
        {phase === 'run' ? (
          <>
            <p className="pl-nsec-label pl-nsec-label--go">시작!</p>
            <p className="pl-nsec-clock">
              <span ref={clock} />
              <small>초</small>
            </p>
          </>
        ) : phase === 'blind' ? (
          <>
            <p className="pl-nsec-label pl-nsec-label--gut">이제부터는 감으로!</p>
            <p className="pl-nsec-clock pl-nsec-clock--blind">
              ??.??<small>초</small>
            </p>
          </>
        ) : (
          <>
            <p className="pl-nsec-label">시작 신호를 기다려 주세요</p>
            <p key={`${phase}-${digit}`} className="pl-nsec-digit">
              {phase === 'countdown' ? digit : ''}
            </p>
          </>
        )}
      </div>
      <button
        type="button"
        className="pl-nsec-press"
        disabled={!go}
        onPointerDown={(e) => {
          if (e.pointerType !== 'mouse' || e.button === 0) record(e.nativeEvent.timeStamp);
        }}
        onKeyDown={(e) => {
          if (!e.repeat && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            record(e.nativeEvent.timeStamp);
          }
        }}
      >
        {go ? '지금!' : '준비'}
      </button>
      <p className="pl-note">{go ? '목표 시간이 됐다고 느낄 때 딱 한 번 누르세요' : '시작 신호가 뜨면 바로 재기 시작해요'}</p>
    </section>
  );
}

/** 내가 누른 시간(1/1000초). 순위 · 다른 사람 기록은 보여 주지 않습니다 */
export function NsecMine({ ms, targetMs }: { ms: number; targetMs: number }) {
  return (
    <div className="pl-nsec-mine">
      <span className="pl-nsec-mine-k">내가 누른 시간</span>
      <strong className="pl-nsec-mine-v">
        {(ms / 1000).toFixed(3)}
        <small>초</small>
      </strong>
      <span className="pl-nsec-mine-t">목표 {formatTarget(targetMs)}초</span>
    </div>
  );
}

/** 서버가 받은 내 기록으로 그리는 완료 화면(새로고침 · 다른 화면에서 돌아와도 같은 기록) */
export function NsecDone({ record }: { record: { ms: number | null; status: 'ok' | 'hidden' | 'reload' | 'invalid'; targetMs: number } }) {
  if (record.status === 'ok' && record.ms !== null) {
    return (
      <StatusScreen icon="check" title="참여 완료!" sub="앞 화면을 봐 주세요">
        <NsecMine ms={record.ms} targetMs={record.targetMs} />
      </StatusScreen>
    );
  }
  const title = record.status === 'hidden' || record.status === 'reload' ? NSEC_NOTES[record.status].title : '기록을 확인하지 못해 이번 기록은 무효예요';
  return <StatusScreen icon="alert" tone="warn" title={title} sub="앞 화면을 봐 주세요" />;
}
