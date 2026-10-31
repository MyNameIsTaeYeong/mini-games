// 5. 종이비행기 메시지 추첨 — 발표용 화면
// 휴대폰에서 보낸 메시지가 종이비행기로 날아와 펼쳐지고 벽의 카드가 됩니다. 추첨 때는 카드가 다시 비행기로 접혀
// 화면을 선회하다 하나씩 빠져나가고, 마지막 하나가 앞으로 와 펼쳐지며 메시지 → 이름 순으로 공개됩니다.
// 겹쳐 그리는 순서: 배경 → 머리글 → 벽(DOM) → 크게 뜬 카드(DOM) → 비행기(캔버스) → 결과 → 진행자 읽기
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { ScreenPlane } from '../../../../shared/types.ts';
import { serverNow } from '../../../lib/realtime.ts';
import { sfx } from '../../sfx.ts';
import type { SceneProps } from '../types.ts';
import { Director, type Arrival, type Hero } from './arrivals.ts';
import { makeDrawPlan, T, type CueKind } from './choreo.ts';
import { fitText } from './fit.ts';
import { wallLayout, type Slot } from './layout.ts';
import { ClosedHeader, ClosedStamp, DrawHeader, EmptyHint, HeroCard, OpenHeader, Reveal, SetupPanel, Spotlight, useGate, WallCard } from './parts.tsx';
import { Sky } from './sky.ts';
import { WallView } from './wall.ts';
import './plane.css';

const STAMP_MS = 2600; // 메시지 마감 안내가 가운데에 떠 있는 시간

interface WallState {
  placed: ReadonlySet<string>; // 벽에 붙은(붙는 중인) 메시지
  entered: ReadonlySet<string>; // 도착 연출을 거쳐 붙은 메시지(벽 카드가 살짝 늦게 나타남)
  heroes: Hero[]; // 지금 크게 떠 있는 카드
}

type WallAction =
  | { type: 'land'; hero: Hero }
  | { type: 'place'; id: string }
  | { type: 'drop'; id: string }
  | { type: 'flush'; ids: readonly string[] }
  | { type: 'prune'; keep: ReadonlySet<string> };

function reduce(s: WallState, a: WallAction): WallState {
  switch (a.type) {
    case 'land':
      return { ...s, heroes: [...s.heroes.filter((h) => h.id !== a.hero.id), a.hero] };
    case 'place': {
      if (s.placed.has(a.id)) return s;
      return {
        placed: new Set(s.placed).add(a.id),
        entered: new Set(s.entered).add(a.id),
        heroes: s.heroes.map((h) => (h.id === a.id ? { ...h, leaving: true } : h)),
      };
    }
    case 'drop':
      return { ...s, heroes: s.heroes.filter((h) => h.id !== a.id) };
    case 'flush': {
      const placed = new Set(s.placed);
      for (const id of a.ids) placed.add(id);
      return { ...s, placed, heroes: [] };
    }
    case 'prune':
      return {
        placed: new Set([...s.placed].filter((id) => a.keep.has(id))),
        entered: s.entered,
        heroes: s.heroes.filter((h) => a.keep.has(h.id)),
      };
  }
}

export default function PlaneScene({ view, round }: SceneProps<ScreenPlane>) {
  const stage = round.stage;
  const draw = round.draw;
  const drawing = stage === 'draw' || stage === 'done';
  const prizeName = view.prize?.name ?? null;

  const wallRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const measurerRef = useRef<HTMLDivElement>(null);
  const skyRef = useRef<Sky | null>(null);
  const directorRef = useRef<Director | null>(null);
  const [wall] = useState(() => new WallView());
  const [mountedAt] = useState(() => serverNow());

  // 장면이 처음 그려질 때 이미 있던 메시지는 날지 않고 바로 벽에 붙음(새로고침 등)
  const knownRef = useRef<Set<string> | null>(null);
  knownRef.current ??= new Set(round.messages.map((m) => m.id));
  const [state, dispatch] = useReducer(reduce, round.messages, (msgs): WallState => ({ placed: new Set(msgs.map((m) => m.id)), entered: new Set(), heroes: [] }));

  const order = useMemo(() => new Map(round.messages.map((m, i) => [m.id, i])), [round.messages]);
  const allIds = useMemo(() => round.messages.map((m) => m.id), [round.messages]);
  const textOf = useMemo(() => new Map(round.messages.map((m) => [m.id, m.text])), [round.messages]);
  const wallIds = drawing ? allIds : allIds.filter((id) => state.placed.has(id));
  const wallKey = wallIds.join(',');
  // 벽에 붙은 메시지 목록(wallKey)이 같으면 같은 배치
  const layout = useMemo(() => wallLayout(wallIds), [wallKey]);
  const slotOf = useCallback((id: string): Slot | null => {
    const i = wallIds.indexOf(id);
    return i >= 0 ? (layout.slots[i] ?? null) : null;
  }, [wallKey, layout]);

  const now = useGate([draw?.revealAt, draw?.nameAt, draw ? draw.at + T.circle : null, round.stageAt + STAMP_MS]);

  // ── 캔버스 · 도착 연출 준비(새로고침으로 추첨 중간에 들어와도 바로 그릴 수 있게 레이아웃 단계에서)
  useLayoutEffect(() => {
    const sky = new Sky(canvasRef.current!, playCue);
    skyRef.current = sky;
    const director = new Director({
      sky,
      measure: (text, w, h, min, max) => (measurerRef.current ? fitText(measurerRef.current, 'plane-hero-text', text, w, h, min, max).size : min),
      land: (hero) => dispatch({ type: 'land', hero }),
      place: (id) => dispatch({ type: 'place', id }),
      drop: (id) => dispatch({ type: 'drop', id }),
      sound: (gain) => sfx.play('plane', { gain }),
    });
    directorRef.current = director;
    return () => {
      director.destroy();
      sky.destroy();
      directorRef.current = null;
      skyRef.current = null;
    };
  }, []);

  // ── 새 메시지 → 도착 순서대로 비행 대기열에
  useEffect(() => {
    const known = knownRef.current!;
    const fresh: Arrival[] = [];
    for (const m of round.messages) {
      if (known.has(m.id)) continue;
      known.add(m.id);
      fresh.push({ id: m.id, text: m.text });
    }
    if (fresh.length && !drawing) directorRef.current?.enqueue(fresh);
    // 사라진 메시지(회차 다시 시작 등)는 정리
    if (known.size > round.messages.length) {
      const keep = new Set(allIds);
      for (const id of [...known]) if (!keep.has(id)) known.delete(id);
      dispatch({ type: 'prune', keep });
    }
  }, [round.messages, drawing, allIds]);

  // ── 추첨이 시작되면 남은 도착 연출은 멈추고 모두 벽에 붙임. 마감 뒤엔 남은 비행기를 조금 빨리
  useEffect(() => {
    const director = directorRef.current;
    if (!director) return;
    director.fast = stage === 'closed';
    if (drawing) {
      director.flush();
      dispatch({ type: 'flush', ids: allIds });
    }
  }, [stage, drawing, allIds]);

  // ── 벽 배치(칸 크기가 바뀌면 지금 자리에서 새 자리로 미끄러지듯)
  const laidOut = useRef(false);
  useLayoutEffect(() => {
    const el = wallRef.current;
    if (!el) return;
    wall.apply(el, layout, wallIds, laidOut.current && stage !== 'draw', state.entered);
    laidOut.current = true;
  }, [layout, stage]);

  // ── 추첨 연출: 벽 카드 접기(DOM) + 비행기(캔버스)를 같은 시간표로
  const drawAt = stage === 'draw' && draw ? draw.at : null;
  const plan = useMemo(() => (drawAt != null && layout.n > 0 ? makeDrawPlan(drawAt, layout.slots, layout.radius) : null), [drawAt, layout]);
  useLayoutEffect(() => {
    if (!plan) return;
    wall.fold(plan, wallIds, serverNow() - plan.at);
    skyRef.current?.setDraw(plan);
    return () => {
      wall.unfold();
      skyRef.current?.setDraw(null);
    };
  }, [plan]);

  // ── 빈 벽 · 안내 화면에서는 장식 비행기 한 대가 점선을 그리며 맴돎
  const empty = stage === 'open' && round.messages.length === 0;
  useEffect(() => {
    const sky = skyRef.current;
    if (!sky) return;
    if (stage === 'setup') sky.setAmbient({ cx: 960, cy: 168, ax: 600, ay: 62, scale: 1.05 });
    else if (empty) sky.setAmbient({ cx: 960, cy: 600, ax: 560, ay: 150, scale: 1.15 });
    else sky.setAmbient(null);
  }, [stage, empty]);

  const register = useCallback((id: string, el: HTMLElement | null) => wall.register(id, el), [wall]);

  // 화면에 나온(벽 · 크게 펼쳐진) 메시지. 나머지는 한 장씩 날아오기를 기다리는 중
  const shown = drawing ? allIds.length : new Set([...wallIds, ...state.heroes.map((h) => h.id)]).size;
  const flying = Math.max(0, allIds.length - shown);
  const spot = stage !== 'draw' ? round.spotlight : null;
  const spotIndex = spot ? (order.get(spot.id) ?? 0) + 1 : 0;
  const showReveal = drawing && draw != null && (stage === 'done' || now >= draw.revealAt - 50);
  const stampElapsed = now - round.stageAt;
  const wallClass = `plane-wall${stage === 'draw' && draw && now >= draw.at + T.circle ? ' is-gone' : ''}${stage === 'done' ? ' is-dim' : ''}`;

  return (
    <div className={`plane-scene is-${stage}`}>
      <div className="plane-bg" aria-hidden />
      {stage === 'setup' ? <SetupPanel prize={view.prize} /> : null}
      {stage === 'open' ? <OpenHeader count={allIds.length} flying={flying} prizeName={prizeName} /> : null}
      {stage === 'closed' ? <ClosedHeader count={round.messages.length} eligible={round.eligible} /> : null}
      {empty ? <EmptyHint /> : null}

      <div className={wallClass} ref={wallRef}>
        {wallIds.map((id) => (
          <WallCard key={id} id={id} text={textOf.get(id) ?? ''} reg={register} />
        ))}
      </div>
      <div className="plane-heroes">
        {drawing ? null : state.heroes.map((h) => <HeroCard key={h.id} hero={h} slot={h.leaving ? slotOf(h.id) : null} />)}
      </div>

      {stage === 'draw' && !showReveal ? <DrawHeader prizeName={prizeName} eligible={round.eligible} /> : null}
      <canvas className="plane-sky" ref={canvasRef} />

      {showReveal ? <Reveal key={draw.at} round={round} prizeName={prizeName} measurer={measurerRef} mountedAt={mountedAt} now={now} /> : null}
      {stage === 'closed' && stampElapsed < STAMP_MS ? <ClosedStamp count={round.messages.length} elapsed={stampElapsed} /> : null}
      <Spotlight spot={spot} origin={spot ? slotOf(spot.id) : null} label={`${spotIndex}번째 종이비행기`} measurer={measurerRef} />
      <div className="plane-measure" ref={measurerRef} aria-hidden />
    </div>
  );
}

function playCue(kind: CueKind): void {
  if (kind === 'whoosh-soft') sfx.play('whoosh', { gain: 0.55 });
  else sfx.play(kind);
}
