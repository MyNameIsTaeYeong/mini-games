// 시상대: 1~3위는 단상 위에, 4위부터(그리고 “또?” 자리)는 오른쪽 목록에, 그 아래에 수상 밖 완주자 기록까지.
// 파티 버전에서 이미 받은 사람이 앞 순위에 와서 빠졌으면, 상품이 누구에게 넘어갔는지 “당첨”을 붙입니다.
// 마운트될 때 한 번 축하 효과와 팡파르.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { ScreenAward, ScreenMarathon } from '../../../../shared/types.ts';
import { MARATHON } from '../../../../shared/timing.ts';
import { positionAt } from '../../../../shared/marathon.ts';
import { serverNow } from '../../../lib/realtime.ts';
import { AgainBadge, GiftNote, WinNote } from '../../components/AgainBadge.tsx';
import { Celebrate } from '../../components/Celebrate.tsx';
import { onFontsChange } from '../../components/FitText.tsx';
import { useParty } from '../../edition.ts';
import { POSE_CHEER, jerseyOf, newPose, paintRunner } from './paint.ts';
import { formatKm, formatRaceTime } from './timeline.ts';

type Vars = CSSProperties & Record<`--${string}`, string | number>;

const BLOCKS = [
  { rank: 2, height: 210, delay: 450 },
  { rank: 1, height: 290, delay: 750 },
  { rank: 3, height: 160, delay: 150 },
];
const NAME_DELAY: Record<number, number> = { 3: 900, 2: 1200, 1: 1650 };
/** 오른쪽 목록이 쓸 수 있는 높이(무대 px) */
const SIDE_H = 790;

/** 수상자가 많아도 목록이 화면 아래로 넘치지 않게: 줄을 낮추고, 그래도 길면 여러 단으로 */
function sideLayout(rows: number, passed: boolean) {
  const cols = rows > 28 ? 3 : rows > 13 ? 2 : 1;
  const perCol = Math.max(1, Math.ceil(rows / cols));
  const gap = perCol > 8 ? 8 : 12;
  const rowH = Math.min(cols > 1 ? 70 : 86, Math.floor((SIDE_H - gap * (perCol - 1)) / perCol));
  // 이름이 쓸 수 있는 너비 = 줄 너비 - 여백 - 순위 칸
  const width = cols > 1 ? (634 - 14 * (cols - 1)) / cols - 24 - 16 - [0, 0, 60, 46][cols] : (passed ? 572 : 480) - 44 - 28 - 82;
  return { cols, perCol, gap, rowH, width };
}

export function Podium({ round, prizeName, imageUrl, series = '' }: { round: ScreenMarathon; prizeName: string | null; imageUrl: string | null; series?: string }) {
  const party = useParty();
  const awards = round.awards ?? [];
  const excluded = party ? awards.filter((a) => a.kind === 'again').length : 0;
  const passed = excluded > 0;
  // 새로고침으로 다시 열었을 때는 연출 없이 바로 보여 줍니다.
  const [fresh] = useState(() => serverNow() - round.stageAt < MARATHON.resultMs + 1500);
  const [burst, setBurst] = useState(!fresh);
  useEffect(() => {
    if (!fresh) return;
    const timer = setTimeout(() => setBurst(true), NAME_DELAY[1]);
    return () => clearTimeout(timer);
  }, [fresh]);

  const records = useMemo(() => {
    const map = new Map<string, string>();
    const race = round.race;
    if (!race) return map;
    for (const r of race.runners) map.set(r.id, r.finishT !== null ? formatRaceTime(r.finishT) : formatKm(positionAt(r.seg, race.durationMs)));
    return map;
  }, [round.race]);

  const byRank = new Map(awards.map((a) => [a.rank ?? 0, a]));
  const rest = awards.filter((a) => (a.rank ?? 99) > 3).sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0));
  // 결승선을 통과했지만 수상 자리 밖인 선수들(결승 기록은 모두 보여 줌)
  const finishers = useMemo(() => {
    const race = round.race;
    if (!race) return [];
    const awarded = new Set(awards.map((a) => a.id));
    const names = new Map(round.runners.map((p) => [p.id, p.name]));
    return race.runners
      .filter((r) => r.finishT !== null && !awarded.has(r.id))
      .sort((a, b) => a.place - b.place)
      .map((r) => ({ id: r.id, place: r.place, name: names.get(r.id) ?? '', time: formatRaceTime(r.finishT!) }));
  }, [round.race, round.runners, awards]);

  const side = sideLayout(rest.length, passed);

  return (
    <div className={`mara-podium${fresh ? '' : ' is-instant'}${passed ? ' is-passed' : ''}`}>
      <header className="mara-podium-head">
        <p className="mara-podium-kicker">매스 마라톤{series ? ` ${series}` : ''} · 결승 순위</p>
        <div className="mara-podium-prize">
          {imageUrl && <img src={imageUrl} alt="" />}
          <h2>{prizeName ?? '수상자'}</h2>
        </div>
        {passed && <p className="mara-podium-pass">이미 당첨된 {excluded}명은 빼고 다음 순위로!</p>}
      </header>

      <div className="mara-stands">
        {BLOCKS.map(({ rank, height, delay }) => {
          const a = byRank.get(rank);
          return (
            <div key={rank} className={`mara-stand s${rank}`} style={{ '--h': `${height}px`, '--d': `${delay}ms`, '--nd': `${NAME_DELAY[rank]}ms` } as Vars}>
              {a ? <Winner award={a} rank={rank} record={records.get(a.id) ?? ''} fresh={fresh} passed={passed} /> : <div className="mara-winner is-empty" />}
              <div className="mara-block">
                <span className="mara-block-rank">{rank}</span>
                <span className="mara-block-label">위</span>
              </div>
            </div>
          );
        })}
      </div>

      {(rest.length > 0 || finishers.length > 0) && (
        <div className={`mara-side${side.cols > 1 ? ' is-cols' : ''}`}>
          {rest.length > 0 && (
            <ol className="mara-rest" style={{ '--per-col': side.perCol, '--rh': `${side.rowH}px`, '--gap': `${side.gap}px`, '--rank': `${[0, 82, 60, 46][side.cols]}px` } as Vars}>
              {rest.map((a, i) => {
                // 줄이 많으면 간격을 줄여 모두 3초 안에 나오게
                const delay = 1900 + i * Math.min(160, 1600 / rest.length);
                const again = a.kind === 'again';
                const wide = side.cols === 1;
                // 이름 옆 · 오른쪽 끝에 붙는 것들이 차지하는 너비(줄 높이 기준)
                const beside = (again ? (wide ? 2.75 : 1.3) : passed ? (wide ? 1.95 : 1.2) : 1.05) * side.rowH;
                return (
                  <li key={a.id} className={again ? 'is-again' : passed ? 'is-win' : ''} style={{ '--d': `${delay}ms` } as Vars}>
                    <span className="mara-rest-rank">{a.rank}위</span>
                    <span className="mara-rest-name">
                      <FitName text={a.name} max={Math.max(60, side.width - beside)} size={Math.round(side.rowH * 0.465)} />
                      {again && <AgainBadge size="md" sound={fresh} delay={fresh ? delay + 200 : 0} />}
                    </span>
                    <span className="mara-rest-meta">
                      {again ? (
                        (wide || !party) && <GiftNote />
                      ) : (
                        <>
                          {passed && <WinNote />}
                          {(wide || !passed) && records.get(a.id)}
                        </>
                      )}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
          {finishers.length > 0 && (
            <section className="mara-finishers" style={{ '--d': `${2000 + rest.length * 160}ms` } as Vars}>
              <p className="mara-finishers-head">결승 기록</p>
              <ol>
                {finishers.map((f, i) => (
                  <li key={f.id} style={{ '--d': `${2150 + rest.length * 160 + i * 90}ms` } as Vars}>
                    <span className="mara-fin-rank">{f.place}위</span>
                    <span className="mara-fin-name">{f.name}</span>
                    <span className="mara-fin-time">{f.time}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      )}
      {awards.length === 0 && <p className="mara-podium-empty">수상 후보가 없어요</p>}
      {burst && <Celebrate sound={fresh} originX={38.5} originY={36} count={56} />}
    </div>
  );
}

function Winner({ award, rank, record, fresh, passed }: { award: ScreenAward; rank: number; record: string; fresh: boolean; passed: boolean }) {
  const again = award.kind === 'again';
  return (
    <div className={`mara-winner${again ? ' is-again' : ''}`}>
      <RunnerIcon id={award.id} size={rank === 1 ? 128 : 108} />
      <p className="mara-winner-name">
        <FitName text={award.name} max={again ? 204 : 326} size={rank === 1 ? 66 : 56} />
        {again && <AgainBadge size="md" sound={fresh} delay={fresh ? NAME_DELAY[rank] + 200 : 0} />}
      </p>
      <p className="mara-winner-meta">
        {again ? (
          <GiftNote />
        ) : (
          <>
            {passed && <WinNote />}
            {record}
          </>
        )}
      </p>
    </div>
  );
}

/** 이름 한 줄을 max(무대 px) 안에 맞춥니다. 옆의 “또?” 뱃지와 겹치지 않게 넘치면 글자를 줄임 */
function FitName({ text, max, size }: { text: string; max: number; size: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.fontSize = `${size}px`;
      if (el.scrollWidth > max) el.style.fontSize = `${Math.max(12, Math.floor((size * max * 0.98) / el.scrollWidth))}px`;
    };
    fit();
    return onFontsChange(fit);
  }, [text, max, size]);
  return (
    <span ref={ref} className="mara-fit" style={{ fontSize: size }}>
      {text}
    </span>
  );
}

/** 경기 때와 같은 셔츠 색의 선수가 만세를 부릅니다 */
function RunnerIcon({ id, size }: { id: string; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const w = Math.round(size * 1.1);
  const h = Math.round(size * 1.35);
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const rect = canvas.getBoundingClientRect();
    const k = Math.min(3, Math.max(1, ((rect.width || w) / w) * (window.devicePixelRatio || 1)));
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
    const pose = newPose();
    pose.jersey = jerseyOf(id);
    pose.pose = POSE_CHEER;
    pose.s = size;
    pose.x = w * 0.45;
    pose.y = h - 6;
    pose.seed = id.length;
    let raf = 0;
    const start = performance.now();
    const draw = (now: number) => {
      pose.u = now - start;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(k, 0, 0, k, 0, 0);
      paintRunner(ctx, pose);
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [id, size, w, h]);
  return <canvas ref={ref} className="mara-icon" style={{ width: w, height: h }} />;
}
