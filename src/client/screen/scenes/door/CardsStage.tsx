// 스페어 게임 — 카드 뒤집기
// 후보 공개(이름이 보이게 펼친 카드 + 어느 문항 탈락자인지) → 뒤집어 엎고 섞기 → 누군가 번호를 고르면 진행자가 그 카드를 뽑음
// → 카드가 앞으로 나와 위에서부터 조금씩 벗겨짐 → 마지막에 이름 → 당첨자 칸으로.
// 위치 · 벗겨짐 · 이름은 모두 서버 시각(shuffledAt · at · revealAt)에서 계산하므로 새로고침해도 같은 지점부터 이어집니다.
import { useEffect, useRef, type CSSProperties } from 'react';
import type { ScreenCards, ScreenDoor, ScreenView } from '../../../../shared/types.ts';
import { CARDS } from '../../../../shared/timing.ts';
import { serverNow, useServerTime } from '../../../lib/realtime.ts';
import { Celebrate } from '../../components/Celebrate.tsx';
import { sfx } from '../../sfx.ts';
import { DoorTop } from './parts.tsx';
import {
  LIVE_SLACK,
  SHUFFLE,
  cardSlot,
  clamp01,
  fitCards,
  fitFont,
  flipAt,
  jitterOf,
  lerp,
  peelAt,
  peelStart,
  shufflePose,
  useCue,
  type GridFit,
} from './timeline.ts';
import './cards.css';

type Pick = ScreenCards['picks'][number];

const GRID = { x: 80, y: 300, w: 1290, h: 712 }; // 카드를 놓는 판(무대 좌표)
const PANEL = { x: 1450, y: 268, w: 390, h: 740 }; // 당첨자 칸
const PANEL_HEAD = 76;
const BIG = { w: 420, h: 600, cx: 960, cy: 604 }; // 앞으로 나온 카드
const ASPECT = 0.7;
const CELEBRATE_MS = 2600;

export function CardsStage({ view, round }: { view: ScreenView; round: ScreenDoor }) {
  if (!round.cards) {
    return (
      <div className="cards-stage">
        <DoorTop round={round} label="카드 뒤집기" />
        <p className="door-q-missing">카드를 준비하는 중…</p>
      </div>
    );
  }
  return <CardsTable view={view} round={round} cards={round.cards} />;
}

function CardsTable({ view, round, cards }: { view: ScreenView; round: ScreenDoor; cards: ScreenCards }) {
  const t0 = serverNow();
  // 처음 섞을 때만 앞면(이름)이던 카드를 먼저 뒤집어 엎습니다
  const flipMs = cards.shuffleCount === 1 ? CARDS.flipMs : 0;
  const shuffling = cards.shuffled && t0 - cards.shuffledAt < flipMs + CARDS.shuffleMs;
  const active = cards.picks.find((p) => t0 < p.revealAt + CARDS.afterMs) ?? null;
  useServerTime(shuffling || active !== null);
  const now = serverNow();

  // 이름이 가려진 채로 본 카드만 “방금 공개”로 쳐서 축하 효과를 냅니다(새로고침 뒤에는 결과만).
  const seenHidden = useRef(new Set<number>());
  for (const p of cards.picks) if (p.name === null) seenHidden.current.add(p.position);

  useCue(cards.shuffled && flipMs ? cards.shuffledAt : null, () => sfx.play('peel'), cards.shuffleCount);
  useCue(cards.shuffled ? cards.shuffledAt + flipMs : null, () => sfx.play('whoosh'), cards.shuffleCount);
  useCue(cards.shuffled ? cards.shuffledAt + flipMs + SHUFFLE.gatherEnd : null, () => sfx.play('shuffle', { duration: SHUFFLE.riffleMs * 2 }), cards.shuffleCount);
  useCue(cards.shuffled ? cards.shuffledAt + flipMs + SHUFFLE.dealStart : null, () => sfx.play('shuffle', { duration: 900, gain: 0.8 }), cards.shuffleCount);

  const fit = fitCards(cards.count, GRID.w, GRID.h, ASPECT, 210);
  const picked = new Map<number, { pick: Pick; k: number }>();
  cards.picks.forEach((pick, k) => picked.set(pick.position, { pick, k }));
  const openPositions = Array.from({ length: cards.count }, (_, i) => i).filter((i) => !picked.has(i));
  const openIndex = new Map(openPositions.map((pos, i) => [pos, i]));
  const remaining = Math.max(0, cards.need - cards.picks.length);

  const rows = cards.direct.length + cards.need;
  const rowH = Math.min(112, (PANEL.h - PANEL_HEAD) / Math.max(1, rows));
  const rowCenter = (index: number) => ({ x: PANEL.x + PANEL.w / 2, y: PANEL.y + PANEL_HEAD + index * rowH + rowH / 2 });

  const flipping = cards.shuffled && now - cards.shuffledAt < flipMs;
  const status = !cards.shuffled
    ? '후보 공개'
    : flipping
      ? '뒤집는 중…'
      : shuffling
        ? '섞는 중…'
        : active
          ? `${active.position + 1}번 카드`
          : remaining > 0
            ? `남은 뽑기 ${remaining}장`
            : '뽑기 끝';

  // 누구를 대상으로 하는 카드인지: 직전 문항 탈락자(부족한 자리) 또는 끝까지 살아남은 후보(넘치는 자리)
  const headline = cards.reason === 'short' ? `남은 ${cards.need}자리는 카드로!` : `${cards.count}명 중 ${cards.need}명을 카드로!`;
  const who =
    cards.reason === 'short'
      ? `${cards.source ? `Q${cards.source.no}에서 아쉽게 ` : ''}탈락한 상품 후보 ${cards.count}명 중 ${cards.need}명`
      : `끝까지 살아남은 상품 후보 ${cards.count}명 중 ${cards.need}명`;
  const ready = cards.shuffled && !shuffling && !active && remaining > 0;
  const subline = ready ? `원하는 카드 번호를 골라 주세요 · ${who}` : who;

  return (
    <div className={`cards-stage ${shuffling ? 'is-shuffling' : ''}`}>
      <DoorTop round={round} label="카드 뒤집기" right={<span className={`cards-status ${!cards.shuffled ? 'is-idle' : ''}`}>{status}</span>} />
      <h2 className="cards-headline">{headline}</h2>
      <p className={`cards-subline${ready ? ' is-ready' : ''}`}>{subline}</p>
      {cards.source && (
        <p className="cards-source">
          <b>Q{cards.source.no}</b> {cards.source.text}
        </p>
      )}

      <div className="cards-table" style={{ left: GRID.x, top: GRID.y, width: GRID.w, height: GRID.h }}>
        {Array.from({ length: cards.count }, (_, pos) => {
          const slot = cardSlot(pos, cards.count, fit, GRID.w, GRID.h);
          const taken = picked.get(pos);
          if (taken) {
            const settled = now >= taken.pick.revealAt + CARDS.afterMs;
            return <TakenSlot key={pos} pos={pos} slot={slot} fit={fit} name={settled ? taken.pick.name : null} settled={settled} />;
          }
          // 섞기 전: 후보 이름이 보이는 앞면 · 처음 섞을 때: 한 장씩 뒤집어 엎음
          const name = cards.candidates[pos] ?? '';
          if (!cards.shuffled) return <FaceUp key={pos} pos={pos} slot={slot} fit={fit} name={name} />;
          if (flipping) return <Flipping key={pos} slot={slot} fit={fit} name={name} p={flipAt(now - cards.shuffledAt, pos, cards.count)} />;
          const idx = openIndex.get(pos) ?? 0;
          let pose = null;
          if (shuffling) {
            const sx = GRID.w / 2 - (slot.x + fit.w / 2);
            const sy = GRID.h / 2 - (slot.y + fit.h / 2);
            pose = shufflePose(now - cards.shuffledAt - flipMs, idx, openPositions.length, sx, sy, fit.w * 0.72 + 36, jitterOf(pos));
          }
          return <FaceDown key={pos} pos={pos} slot={slot} fit={fit} numbered={cards.shuffled} pose={pose} z={idx} />;
        })}
      </div>

      <aside className="cards-panel" style={{ left: PANEL.x, top: PANEL.y, width: PANEL.w, height: PANEL.h }}>
        <p className="cards-panel-head">
          <span>당첨자</span>
          <b>
            {cards.direct.length + cards.picks.filter((p) => p.name && now >= p.revealAt + CARDS.afterMs * 0.85).length}
            <small> / {rows}</small>
          </b>
        </p>
        <ol className="cards-rows">
          {cards.direct.map((p) => (
            <li key={p.id} className="cards-row is-direct" style={{ height: rowH }}>
              <span className="cards-row-tag">확정</span>
              <span className="cards-row-name" style={{ fontSize: Math.min(rowH * 0.46, fitFont(p.name, 250, 1, 52, 26)) }}>
                {p.name}
              </span>
            </li>
          ))}
          {Array.from({ length: cards.need }, (_, k) => {
            const pick = cards.picks[k];
            const shown = pick && pick.name !== null && now >= pick.revealAt + CARDS.afterMs * 0.85;
            return (
              <li key={`card-${k}`} className={`cards-row is-card ${shown ? 'is-filled' : pick ? 'is-pending' : 'is-empty'}`} style={{ height: rowH }}>
                <span className="cards-row-tag">{pick ? `${pick.position + 1}번` : '카드'}</span>
                {shown ? (
                  <span key="name" className="cards-row-name is-new" style={{ fontSize: Math.min(rowH * 0.46, fitFont(pick.name ?? '', 250, 1, 52, 26)) }}>
                    {pick.name}
                  </span>
                ) : (
                  <span className="cards-row-wait">?</span>
                )}
              </li>
            );
          })}
        </ol>
      </aside>

      {active && (
        <PickOverlay
          key={active.position}
          pick={active}
          now={now}
          from={{ x: GRID.x + cardSlot(active.position, cards.count, fit, GRID.w, GRID.h).x + fit.w / 2, y: GRID.y + cardSlot(active.position, cards.count, fit, GRID.w, GRID.h).y + fit.h / 2, w: fit.w }}
          to={{ ...rowCenter(cards.direct.length + (picked.get(active.position)?.k ?? 0)), h: rowH }}
          prizeName={view.prize?.name ?? null}
        />
      )}
      {cards.picks
        .filter((p) => p.name !== null && seenHidden.current.has(p.position) && now < p.revealAt + CELEBRATE_MS)
        .map((p) => (
          <Celebrate key={`celebrate-${p.position}`} sound originX={(BIG.cx / 1920) * 100} originY={(BIG.cy / 1080) * 100} />
        ))}
    </div>
  );
}

/** 엎어 놓은 카드. 섞는 중이면 pose만큼 자리에서 벗어나 움직입니다 */
function FaceDown({ pos, slot, fit, numbered, pose, z }: { pos: number; slot: { x: number; y: number }; fit: GridFit; numbered: boolean; pose: ReturnType<typeof shufflePose> | null; z: number }) {
  const numAlpha = !numbered ? 0 : pose ? pose.numAlpha : 1;
  const style = {
    left: slot.x,
    top: slot.y,
    width: fit.w,
    height: fit.h,
    zIndex: pose?.lifted ? 100 + z : 1,
    transform: pose ? `translate(${pose.x.toFixed(1)}px, ${pose.y.toFixed(1)}px) rotate(${pose.rot.toFixed(2)}deg)` : undefined,
    '--cw': `${fit.w}px`,
  } as CSSProperties;
  return (
    <div className={`cards-card ${pose ? 'is-moving' : ''}`} style={style}>
      <CardBack number={numbered ? pos + 1 : null} size={fit.w} numAlpha={numAlpha} />
    </div>
  );
}

/** 섞기 전: 후보 이름이 보이게 펼쳐 둔 카드(차례로 깔림) */
function FaceUp({ pos, slot, fit, name }: { pos: number; slot: { x: number; y: number }; fit: GridFit; name: string }) {
  const style = { left: slot.x, top: slot.y, width: fit.w, height: fit.h, '--cw': `${fit.w}px`, '--i': pos } as CSSProperties;
  return (
    <div className="cards-card is-dealt" style={style}>
      <CardFront name={name} fit={fit} />
    </div>
  );
}

/** 뒤집는 중인 카드: 가로로 접히듯 줄어들며 앞면 → 뒷면(살짝 들렸다 내려앉음) */
function Flipping({ slot, fit, name, p }: { slot: { x: number; y: number }; fit: GridFit; name: string; p: number }) {
  const sx = Math.max(0.02, Math.abs(Math.cos(p * Math.PI)));
  const lift = Math.sin(p * Math.PI) * 18;
  const style = {
    left: slot.x,
    top: slot.y,
    width: fit.w,
    height: fit.h,
    zIndex: p > 0 && p < 1 ? 50 : 1,
    transform: `translateY(${(-lift).toFixed(1)}px) scaleX(${sx.toFixed(3)})`,
    '--cw': `${fit.w}px`,
  } as CSSProperties;
  return <div className="cards-card is-moving" style={style}>{p < 0.5 ? <CardFront name={name} fit={fit} /> : <CardBack number={null} size={fit.w} />}</div>;
}

/** 카드 앞면(후보 이름) */
function CardFront({ name, fit }: { name: string; fit: GridFit }) {
  return (
    <div className="cards-front">
      <span className="cards-front-frame" />
      <span className="cards-front-tag" style={{ fontSize: Math.max(10, Math.min(22, fit.w * 0.095)) }}>
        후보
      </span>
      <span className="cards-front-name" style={{ fontSize: Math.min(fitFont(name, fit.w * 0.8, 1, 54, 10), fit.h * 0.2) }}>
        {name}
      </span>
    </div>
  );
}

/** 카드 뒷면(번호가 있으면 가운데 크게) */
function CardBack({ number, size, numAlpha = 1 }: { number: number | null; size: number; numAlpha?: number }) {
  return (
    <div className="cards-back">
      <span className="cards-back-frame" />
      {number !== null ? (
        <span className="cards-num" style={{ fontSize: Math.min(size * 0.4, 150), width: size * 0.66, height: size * 0.66, opacity: numAlpha }}>
          {number}
        </span>
      ) : (
        <span className="cards-emblem" style={{ width: size * 0.18, height: size * 0.18 }} />
      )}
    </div>
  );
}

/** 이미 뽑힌 자리: 연출 중이면 빈 자리, 끝났으면 앞면(이름) */
function TakenSlot({ pos, slot, fit, name, settled }: { pos: number; slot: { x: number; y: number }; fit: GridFit; name: string | null; settled: boolean }) {
  return (
    <div className={`cards-slot ${settled ? 'is-taken' : 'is-empty'}`} style={{ left: slot.x, top: slot.y, width: fit.w, height: fit.h }}>
      <span className="cards-slot-num" style={{ fontSize: Math.min(fit.w * 0.17, 40) }}>
        {pos + 1}
      </span>
      {settled && (
        <span className="cards-slot-name" style={{ fontSize: Math.min(fitFont(name ?? '…', fit.w * 0.86, 1, 46, 10), fit.h * 0.2) }}>
          {name ?? '…'}
        </span>
      )}
    </div>
  );
}

/** 고른 카드: 앞으로 나옴 → 위에서부터 peelSteps만큼 끊어서 벗겨짐 → 이름 → 당첨자 칸으로 */
function PickOverlay({ pick, now, from, to, prizeName }: { pick: Pick; now: number; from: { x: number; y: number; w: number }; to: { x: number; y: number; h: number }; prizeName: string | null }) {
  const st = peelAt(now - pick.at);

  // 효과음: 앞으로 나올 때 휙, 벗길 때마다 사각
  useEffect(() => {
    const base = pick.at - serverNow();
    const cues: [number, () => void][] = [[0, () => sfx.play('whoosh', { gain: 0.8 })]];
    CARDS.peelSteps.forEach((_, k) => cues.push([peelStart(k), () => sfx.play('peel')]));
    const timers = cues.map(([offset, fn]) => (base + offset < -LIVE_SLACK ? null : setTimeout(fn, Math.max(0, base + offset))));
    return () => timers.forEach((t) => t && clearTimeout(t));
  }, [pick.at]);

  // 자리 → 가운데 → 당첨자 칸
  const f = st.forward;
  let x = lerp(from.x - BIG.cx, 0, f);
  let y = lerp(from.y - BIG.cy, 0, f) - Math.sin(Math.PI * f) * 60;
  let s = lerp(from.w / BIG.w, 1, f);
  let rot = Math.sin(Math.PI * f) * -5;
  let opacity = 1;
  if (st.settle > 0) {
    const e = st.settle;
    x = lerp(0, to.x - BIG.cx, e);
    y = lerp(0, to.y - BIG.cy, e) - Math.sin(Math.PI * e) * 40;
    s = lerp(1, (to.h * 0.84) / BIG.h, e);
    rot = Math.sin(Math.PI * e) * 6;
    opacity = 1 - clamp01((e - 0.72) / 0.28);
  }
  // 멈춘 동안 벗겨진 끝이 살짝 들썩여 긴장감을 줍니다.
  const wobble = st.pausing ? Math.sin(now / 85) * 2.5 : 0;
  const peelPx = st.peel * BIG.h;
  const curl = st.peel > 0.002 && st.peel < 0.998 ? Math.min(peelPx * 0.42, BIG.h * 0.1) + wobble : 0;
  const dim = clamp01(f) * (1 - st.settle) * 0.8;
  const nameSize = pick.name ? fitFont(pick.name, BIG.w * 0.84, 1, 100, 40) : 0;

  return (
    <>
      <div className="cards-dim" style={{ opacity: dim }} />
      <div
        className={`cards-big ${st.reveal && pick.name ? 'is-revealed' : ''}`}
        style={{
          left: BIG.cx - BIG.w / 2,
          top: BIG.cy - BIG.h / 2,
          width: BIG.w,
          height: BIG.h,
          opacity,
          transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${rot.toFixed(2)}deg) scale(${s.toFixed(4)})`,
        }}
      >
        <div className="cards-face">
          <span className="cards-face-frame" />
          <p className="cards-face-band">{pick.position + 1}번 카드</p>
          <p className="cards-face-crest">축하합니다</p>
          <p className="cards-face-prize">{prizeName ?? '당첨'}</p>
          <div className="cards-face-plate">
            {pick.name ? (
              <span key="name" className="cards-face-name" style={{ fontSize: nameSize }}>
                {pick.name}
              </span>
            ) : (
              <span className="cards-face-shimmer" />
            )}
          </div>
        </div>
        {st.peel < 0.999 && (
          <div className="cards-cover" style={{ clipPath: `inset(${peelPx.toFixed(1)}px 0 0 0 round 0 0 22px 22px)` }}>
            <CardBack number={pick.position + 1} size={BIG.w} />
          </div>
        )}
        {curl > 0 && <div className={`cards-curl ${st.moving ? 'is-moving' : ''}`} style={{ top: peelPx, height: curl }} />}
      </div>
    </>
  );
}
