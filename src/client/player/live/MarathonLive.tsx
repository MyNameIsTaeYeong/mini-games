// 휴대폰 마라톤: 출발선(내 줄 · 유니폼 색) → 내 선수를 따라가는 경기 → 최종 순위와 시상
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { LiveMarathon, MyRound, PlayerMe, ScreenAward } from '../../../shared/types.ts';
import { GAME_NAMES } from '../../../shared/games.ts';
import { formatKm, formatRaceTime, positionAt, TRACK } from '../../../shared/marathon.ts';
import { JERSEYS, POSE_CHEER, POSE_STAND, jerseyOf, newPose, paintRunner } from '../../screen/scenes/marathon/paint.ts';
import { useStore } from '../../screen/scenes/marathon/store.ts';
import { FollowEngine, type Caster, type Focus, type Hud, type HudRow } from './followEngine.ts';
import type { GameProps } from './LiveScreen.tsx';
import { AwardCard, LiveTop, Watching } from './parts.tsx';
import { useRace, type LoadedRace } from './raceData.ts';
import './marathon.css';

type Props = GameProps<LiveMarathon, Extract<MyRound, { game: 'marathon' }>>;

const STAGES: Record<string, string> = { entry: '출발 준비', ready: '곧 출발', racing: '중계 중', finished: '경기 종료', result: '시상' };
const SETTLE_MS = 1200; // 출발 직후(모두 출발선에 있을 때)에는 순위를 보이지 않음
const JERSEY_NAMES = ['금색', '파란색', '초록색', '산호색', '보라색', '주황색', '하늘색', '분홍색', '연두색', '아이보리색'];

export default function MarathonLive(props: Props) {
  const { live, round } = props;
  const series = live.prize?.series;
  const title = (
    <>
      {GAME_NAMES.marathon}
      {series && <small> {series}</small>}
    </>
  );
  const race = useRace(round.race);
  return (
    <section className="lv-mara">
      <LiveTop title={title} stage={STAGES[round.stage] ?? ''} on={round.stage === 'racing'} />
      {round.stage === 'result' ? <Result {...props} race={race} /> : <Track {...props} race={race} />}
    </section>
  );
}

// ───────────── 출발선 · 경기 ─────────────

function Track({ me, round, my, live, tally, race }: Props & { race: LoadedRace | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [engine, setEngine] = useState<FollowEngine | null>(null);
  const [focus, setFocus] = useState<Focus>('me');
  const racing = round.stage === 'racing' || round.stage === 'finished';

  useEffect(() => {
    const e = new FollowEngine(canvas.current!);
    setEngine(e);
    return () => e.destroy();
  }, []);

  useEffect(() => engine?.setTitle(live.title), [engine, live.title]);
  useEffect(() => engine?.setFinished(round.stage === 'finished'), [engine, round.stage]);
  useEffect(() => engine?.setFocus(focus), [engine, focus]);
  useEffect(() => {
    if (!racing) engine?.setLine({ lane: my.lane, near: my.near, count: tally?.n ?? 0 });
  }, [engine, racing, my.lane, my.near, tally?.n]);
  useEffect(() => {
    if (engine && race && round.race) engine.setRace(race, round.race.startAt, my.joined ? me.id : null);
  }, [engine, race, round.race, my.joined, me.id]);

  return (
    <>
      <div className="lv-track">
        <canvas ref={canvas} aria-label={my.joined ? '내 선수 중계' : '선두 선수 중계'} />
        {engine && racing && <TrackOverlay engine={engine} />}
        {racing && !race && <p className="lv-track-wait">중계를 불러오는 중…</p>}
        {racing && my.joined && race && (
          <div className="lv-focus" role="radiogroup" aria-label="따라갈 선수">
            {(['me', 'lead'] as const).map((f) => (
              <button key={f} type="button" role="radio" aria-checked={focus === f} className={focus === f ? 'is-on' : undefined} onClick={() => setFocus(f)}>
                {f === 'me' ? '내 선수' : '선두'}
              </button>
            ))}
          </div>
        )}
      </div>
      {racing && engine ? (
        <RacePanel engine={engine} joined={my.joined} ended={round.stage === 'finished'} line={<LinePanel me={me} my={my} ready count={tally?.n ?? 0} />} />
      ) : (
        <LinePanel me={me} my={my} ready={round.stage !== 'entry'} count={tally?.n ?? 0} />
      )}
    </>
  );
}

/** 캔버스 위 글자: 카운트다운 · 내 선수에게 일어난 일 */
function TrackOverlay({ engine }: { engine: FollowEngine }) {
  const count = useStore(engine.countdown);
  const story = useStore(engine.story);
  return (
    <>
      {count && (
        <p key={count} className={`lv-count${count.length > 1 ? ' is-word' : ''}`}>
          {count}
        </p>
      )}
      {story && !count && (
        <p key={story.t} className={`lv-story is-${story.tone}`} style={{ '--dur': `${story.dur}ms` } as CSSProperties}>
          {story.text}
        </p>
      )}
    </>
  );
}

function LinePanel({ me, my, ready, count }: { me: PlayerMe; my: Props['my']; ready: boolean; count: number }) {
  if (!my.joined) {
    return (
      <div className="lv-line">
        <p className="lv-line-head">
          <b>{count}</b>명이 출발선에 섰어요
        </p>
        <Watching>참가가 마감되었어요. 중계를 보며 함께 응원해요</Watching>
      </div>
    );
  }
  const color = jerseyOf(me.id);
  return (
    <div className="lv-line">
      <p className="lv-line-head">{ready ? '곧 출발합니다!' : '내 선수가 출발선에 섰어요'}</p>
      <dl className="lv-facts">
        <div>
          <dt>내 자리</dt>
          <dd>
            {my.lane + 1}
            <small>번 줄</small>
          </dd>
        </div>
        <div>
          <dt>유니폼</dt>
          <dd className="lv-jersey">
            <i style={{ background: JERSEYS[color] }} aria-hidden="true" />
            <small>{JERSEY_NAMES[color]}</small>
          </dd>
        </div>
        <div>
          <dt>출전</dt>
          <dd>
            {count}
            <small>명</small>
          </dd>
        </div>
      </dl>
      <p className="lv-note">앞 화면에서도 위에서 {my.lane + 1}번째 줄, 같은 색 유니폼을 찾아보세요</p>
    </div>
  );
}

// ───────────── 경기 글자판: 내 순위가 가장 크게 ─────────────

function distance(units: number): string {
  const m = (Math.abs(units) / TRACK) * 42_195;
  return m >= 950 ? `${(m / 1000).toFixed(1)}km` : `${Math.max(10, Math.round(m / 10) * 10)}m`;
}

/** line: 출발하고 순위가 갈리기 전까지 그대로 두는 출발선 안내 */
function RacePanel({ engine, joined, ended, line }: { engine: FollowEngine; joined: boolean; ended: boolean; line: ReactNode }) {
  const hud = useStore(engine.hud);
  const caster = useStore(engine.caster);
  if (!hud || hud.t < SETTLE_MS) return line;
  return (
    <div className="lv-panel">
      {joined ? <MyRank hud={hud} over={ended || hud.over} /> : <Watching />}
      <ol className="lv-near" aria-label={joined ? '내 앞뒤 선수' : '선두권'}>
        {hud.rows.map((row) => (
          <NearRow key={row.i} row={row} joined={joined} />
        ))}
      </ol>
      {/* 자막이 뜨고 질 때 위쪽 화면 크기가 흔들리지 않게 자리를 늘 비워 둡니다 */}
      <div className="lv-caster-slot">{caster && <CasterLine key={caster.key} caster={caster} />}</div>
    </div>
  );
}

function MyRank({ hud, over }: { hud: Hud; over: boolean }) {
  const done = hud.finishT !== null;
  return (
    <div className={`lv-rank${over || done ? ' is-final' : ''}`}>
      <div className="lv-rank-main">
        <p className="lv-rank-k">{over ? '최종 순위' : done ? '결승선 통과!' : '지금 내 순위'}</p>
        <p className="lv-rank-v">
          <b>{hud.rank}</b>
          <span>위</span>
          <small>/ {hud.n}명</small>
        </p>
        {!over && !done && hud.trend !== 0 && (
          <span key={Math.sign(hud.trend)} className={`lv-trend${hud.trend > 0 ? ' is-up' : ' is-down'}`}>
            {hud.trend > 0 ? '▲' : '▼'} {Math.abs(hud.trend)}
          </span>
        )}
      </div>
      <dl className="lv-rank-facts">
        {done ? (
          <div>
            <dt>완주 기록</dt>
            <dd>{formatRaceTime(hud.finishT!)}</dd>
          </div>
        ) : (
          <>
            <div>
              <dt>달린 거리</dt>
              <dd>{formatKm(hud.pos)}</dd>
            </div>
            <div>
              <dt>{hud.rank > 1 ? `선두 ${hud.lead}` : '선두'}</dt>
              <dd>{hud.rank === 1 ? '나!' : `+${distance(hud.toLead)}`}</dd>
            </div>
          </>
        )}
      </dl>
    </div>
  );
}

function NearRow({ row, joined }: { row: HudRow; joined: boolean }) {
  return (
    <li className={`${row.me ? 'is-me' : ''}${row.rank <= 3 ? ' is-top' : ''}`}>
      <span className="lv-near-rank">{row.rank}</span>
      <span className="lv-near-name">{row.name}</span>
      <span className="lv-near-gap">
        {row.finishT !== null ? formatRaceTime(row.finishT) : row.me ? '나' : joined ? `${distance(row.gap)} ${row.gap >= 0 ? '앞' : '뒤'}` : row.gap === 0 ? '선두' : `${distance(row.gap)} 뒤`}
      </span>
    </li>
  );
}

/** 앞 화면 중계 자막 한 줄. 내 이름이 나오면 강조 */
function CasterLine({ caster }: { caster: Caster }) {
  return (
    <p className={`lv-caster${caster.mine >= 0 ? ' is-mine' : ''}`} style={{ '--c': caster.color } as CSSProperties}>
      {caster.parts.map((part, i) => (part.kind === 'text' ? <span key={i}>{part.text}</span> : <b key={i}>{caster.names[part.index] ?? ''}</b>))}
    </p>
  );
}

// ───────────── 시상 ─────────────

function Result({ me, my, live, round, race }: Props & { race: LoadedRace | null }) {
  const awards = useMemo(() => round.awards ?? [], [round.awards]);
  const i = race && my.joined ? race.data.ids.indexOf(me.id) : -1;
  const place = i >= 0 ? race!.data.place[i] : 0;
  const finishT = i >= 0 ? race!.data.race.runners[i].finishT : null;
  const podium = [awards.find((a) => a.rank === 2), awards.find((a) => a.rank === 1), awards.find((a) => a.rank === 3)];
  const passed = awards.some((a) => a.kind === 'again'); // 이미 받은 사람이 빠졌으면 누가 받았는지 표시
  // 4위부터: 수상자와 결승선을 통과한 선수(앞 화면의 “결승 기록”과 같음)
  const rest = useMemo(() => {
    const kind = new Map(awards.map((a) => [a.id, a.kind]));
    const runners = race?.data.race.runners ?? [];
    return runners
      .map((x, lane) => ({ id: x.id, place: x.place, finishT: x.finishT, name: race!.names[lane], award: kind.get(x.id) ?? null }))
      .filter((x) => x.place > 3 && (x.finishT !== null || x.award !== null))
      .sort((a, b) => a.place - b.place);
  }, [race, awards]);
  return (
    <div className="lv-result">
      {my.joined ? (
        <>
          <AwardCard award={my.award} prize={live.prize?.name ?? '상품'} at={round.stageAt} lose={null} />
          <section className={`lv-mine${my.award === 'win' ? ' is-win' : ''}`}>
            <RunnerArt id={me.id} size={92} cheer={my.award === 'win' || finishT !== null} />
            <div>
              <p className="lv-rank-k">내 최종 순위</p>
              <p className="lv-rank-v">
                <b>{place || '–'}</b>
                <span>위</span>
                {race && <small>/ {race.data.n}명</small>}
              </p>
              {i >= 0 && <p className="lv-mine-sub">{finishT !== null ? `완주 ${formatRaceTime(finishT)}` : `${formatKm(positionAt(race!.data.segs[i], race!.data.race.durationMs))} 지점까지 달렸어요`}</p>}
            </div>
          </section>
        </>
      ) : (
        <Watching />
      )}
      <section className="lv-podium" aria-label="시상대">
        {podium.map((a, k) => (
          <Stand key={k} award={a} rank={[2, 1, 3][k]} me={me.id} passed={passed} />
        ))}
      </section>
      {rest.length > 0 && (
        <ol className="lv-near lv-podium-rest" aria-label="결승 기록">
          {rest.map((a) => (
            <li key={a.id} className={a.id === me.id ? 'is-me' : undefined}>
              <span className="lv-near-rank">{a.place}</span>
              <span className="lv-near-name">
                {a.name}
                {a.award === 'win' && <em className="lv-tag is-win">당첨</em>}
                {a.award === 'again' && <em className="lv-tag">이미 당첨</em>}
              </span>
              <span className="lv-near-gap">{a.finishT !== null ? formatRaceTime(a.finishT) : ''}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function Stand({ award, rank, me, passed }: { award: ScreenAward | undefined; rank: number; me: string; passed: boolean }) {
  return (
    <div className={`lv-stand is-${rank}${award?.id === me ? ' is-me' : ''}`}>
      {award && (
        <>
          <RunnerArt id={award.id} size={rank === 1 ? 72 : 60} cheer />
          <p className="lv-stand-name">{award.name}</p>
          {award.kind === 'again' && <p className="lv-stand-note">이미 당첨 · 제외</p>}
          {award.kind === 'win' && passed && <em className="lv-tag is-win">당첨</em>}
        </>
      )}
      <p className="lv-stand-block">
        {rank}
        <small>위</small>
      </p>
    </div>
  );
}

/** 경기 때와 같은 유니폼의 선수 */
function RunnerArt({ id, size, cheer = false }: { id: string; size: number; cheer?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const w = Math.round(size * 0.96);
  const h = Math.round(size * 1.3);
  useLayoutEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const k = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = w * k;
    canvas.height = h * k;
    const pose = newPose();
    pose.jersey = jerseyOf(id);
    pose.pose = cheer ? POSE_CHEER : POSE_STAND;
    pose.amp = 0;
    pose.s = size;
    pose.x = w * 0.45;
    pose.y = h - 7;
    pose.seed = id.length;
    let raf = 0;
    const from = performance.now();
    const draw = (now: number) => {
      pose.u = now - from;
      ctx.setTransform(k, 0, 0, k, 0, 0);
      ctx.clearRect(0, 0, w, h);
      paintRunner(ctx, pose);
      if (cheer) raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [id, size, w, h, cheer]);
  return <canvas ref={ref} className="lv-runner" style={{ width: w, height: h }} aria-hidden="true" />;
}
