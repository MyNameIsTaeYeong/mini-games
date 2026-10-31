// 종이비행기 장면의 화면 조각들(머리글 · 안내 · 카드 · 진행자 읽기 · 추첨 결과)
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { GAME_RULES } from '../../../../shared/games.ts';
import type { ScreenPlane, ScreenPrize } from '../../../../shared/types.ts';
import { serverNow } from '../../../lib/realtime.ts';
import { Celebrate } from '../../components/Celebrate.tsx';
import { displayJoinUrl, JoinQr, useJoinInfo } from '../../components/JoinQr.tsx';
import { sfx } from '../../sfx.ts';
import type { Hero } from './arrivals.ts';
import { useFit } from './fit.ts';
import { REVEAL, type Slot } from './layout.ts';

/** 정해진 서버 시각이 되면 다시 그리도록 타이머를 걸어 둡니다(매 프레임 다시 그리지 않음) */
export function useGate(times: readonly (number | null | undefined)[]): number {
  const [tick, setTick] = useState(0);
  const now = serverNow();
  let next: number | null = null;
  for (const t of times) if (t != null && t > now && (next == null || t < next)) next = t;
  useEffect(() => {
    if (next == null) return;
    const id = setTimeout(() => setTick((x) => x + 1), Math.max(0, next - serverNow()) + 4);
    return () => clearTimeout(id);
  }, [next, tick]);
  return now;
}

// ───────────── 머리글 ─────────────

export function OpenHeader({ count, flying, prizeName }: { count: number; flying: number; prizeName: string | null }) {
  return (
    <>
      <header className="plane-head">
        <p className="plane-label">종이비행기 메시지</p>
        <h1 className="plane-title">휴대폰으로 부서원들에게 하고 싶은 말을 보내 주세요</h1>
        <p className="plane-sub">
          보낸 메시지는 바로 이 화면으로 날아옵니다{prizeName ? <> · 추첨으로 한 분께 <b>{prizeName}</b></> : null}
        </p>
        {flying > 0 ? (
          <p className="plane-flying">
            ✈ {flying}개의 메시지가 차례로 날아오는 중
          </p>
        ) : null}
      </header>
      <div className="plane-side">
        <div className="plane-count">
          <p className="plane-count-label">도착한 메시지</p>
          <p className="plane-count-num" key={count}>
            {count}
          </p>
        </div>
        <JoinCard />
      </div>
    </>
  );
}

/** 오른쪽 위 접속 QR. 주소 글자는 QR 아래 오른쪽 끝에 맞춰 두어, 주소가 길어도 옆 숫자와 겹치지 않습니다 */
function JoinCard() {
  const info = useJoinInfo();
  return (
    <div className="plane-join">
      <JoinQr size={150} showUrl={false} />
      {info ? <p className="plane-join-url">{displayJoinUrl(info.url)}</p> : null}
    </div>
  );
}

export function ClosedHeader({ count, eligible }: { count: number; eligible: number }) {
  return (
    <>
      <header className="plane-head is-closed">
        <p className="plane-label">메시지 마감</p>
        <h1 className="plane-title">
          메시지 마감 — <span className="plane-gold">{count}개</span>
        </h1>
        <p className="plane-sub">
          {count === 0 ? '도착한 메시지가 없어요' : <>곧 추첨을 시작합니다 · 추첨 대상 {eligible}개</>}
          {count > eligible && eligible > 0 ? <span className="plane-sub-note"> (이미 상품을 받은 분의 메시지는 추첨에서 빠져요)</span> : null}
        </p>
      </header>
      <div className="plane-side">
        <div className="plane-count">
          <p className="plane-count-label">모인 메시지</p>
          <p className="plane-count-num">{count}</p>
        </div>
      </div>
    </>
  );
}

export function DrawHeader({ prizeName, eligible }: { prizeName: string | null; eligible: number }) {
  return (
    <header className="plane-drawhead">
      <p className="plane-label">{prizeName ? `${prizeName} 추첨` : '메시지 추첨'}</p>
      <p className="plane-drawhead-sub">추첨 대상 {eligible}개의 메시지 중 하나</p>
    </header>
  );
}

/** 메시지 마감 순간: 가운데에 크게 떴다가 사라짐(새로고침으로 늦게 보면 건너뜀) */
export function ClosedStamp({ count, elapsed }: { count: number; elapsed: number }) {
  return (
    <div className="plane-stamp" style={{ '--plane-delay': `${-elapsed}ms` } as CSSProperties}>
      <div className="plane-stamp-card">
        <p className="plane-stamp-main">메시지 마감</p>
        <p className="plane-stamp-sub">{count}개의 메시지가 모였어요</p>
      </div>
    </div>
  );
}

// ───────────── 안내 화면(setup) · 빈 벽 ─────────────

export function SetupPanel({ prize }: { prize: ScreenPrize | null }) {
  return (
    <section className="plane-setup">
      {prize?.imageUrl ? <img className="plane-setup-img" src={prize.imageUrl} alt="" /> : null}
      <p className="plane-setup-prize">
        {prize ? (
          <>
            {prize.name} <span>{prize.quantity}개</span>
          </>
        ) : (
          '상품 추첨'
        )}
      </p>
      <h1 className="plane-setup-title">종이비행기 메시지 추첨</h1>
      <div className="plane-ornament" aria-hidden>
        <i />
        <span>✦</span>
        <i />
      </div>
      <ol className="plane-rules">
        {GAME_RULES.plane.map((rule, i) => (
          <li key={rule} style={{ animationDelay: `${300 + i * 140}ms` }}>
            <b>{i + 1}</b>
            {rule}
          </li>
        ))}
      </ol>
    </section>
  );
}

export function EmptyHint() {
  return (
    <div className="plane-empty">
      <p className="plane-empty-main">첫 번째 종이비행기를 기다리고 있어요</p>
      <p className="plane-empty-sub">휴대폰에 메시지 입력 칸이 열렸어요</p>
    </div>
  );
}

// ───────────── 카드 ─────────────

/** 벽 카드. 위치 · 크기는 WallView가 직접 정하므로 React는 글만 그립니다 */
export const WallCard = memo(function WallCard({ id, text, reg }: { id: string; text: string; reg: (id: string, el: HTMLElement | null) => void }) {
  const ref = useCallback((el: HTMLDivElement | null) => reg(id, el), [id, reg]);
  return (
    <div className="plane-card plane-paper" ref={ref}>
      <div className="plane-card-text">{text}</div>
    </div>
  );
});

/** 도착해서 잠깐 크게 펼쳐진 카드. leaving이 되면 벽 자리(slot)로 줄어들며 사라지고 그 자리에 벽 카드가 나타남 */
export function HeroCard({ hero, slot }: { hero: Hero; slot: Slot | null }) {
  const to = hero.leaving ? slot : null;
  const transform = to
    ? `translate(${to.cx - hero.w / 2}px, ${to.cy - hero.h / 2}px) rotate(${to.rot}deg) scale(${to.w / hero.w})`
    : `translate(${hero.cx - hero.w / 2}px, ${hero.cy - hero.h / 2}px) rotate(${hero.rot}deg) scale(1)`;
  return (
    <div
      className={`plane-hero plane-paper${hero.leaving ? ' is-leaving' : ''}`}
      style={{ width: hero.w, height: hero.h, padding: hero.pad, borderRadius: hero.radius, fontSize: hero.fs, transform }}
    >
      <div className="plane-hero-text" style={{ WebkitLineClamp: hero.lines }}>
        {hero.text}
      </div>
    </div>
  );
}

// ───────────── 진행자 읽기(크게 띄우기) ─────────────

const SPOT_W = 1480;
const SPOT_PAD_X = 92;
const SPOT_PAD_Y = 62;
const SPOT_LABEL = 58;
const SPOT_MAX_H = 860;
const SPOT_CY = 566;

interface SpotItem {
  key: number;
  id: string;
  text: string;
  label: string;
  origin: Slot | null;
  leaving: boolean;
}

export function Spotlight({ spot, origin, label, measurer }: { spot: { id: string; text: string } | null; origin: Slot | null; label: string; measurer: RefObject<HTMLElement | null> }) {
  const [items, setItems] = useState<SpotItem[]>([]);
  const seq = useRef(0);
  const spotId = spot?.id ?? null;
  useEffect(() => {
    setItems((prev) => {
      const next = prev.map((it) => (it.id === spotId && !it.leaving ? it : { ...it, leaving: true }));
      if (spot && !prev.some((it) => it.id === spot.id && !it.leaving)) next.push({ key: ++seq.current, id: spot.id, text: spot.text, label, origin, leaving: false });
      return next;
    });
    // origin · label · spot은 새로 띄울 때 한 번만 씀
  }, [spotId]);
  const gone = useCallback((key: number) => setItems((prev) => prev.filter((it) => it.key !== key)), []);
  const on = items.some((it) => !it.leaving);
  return (
    <div className="plane-spot-layer">
      <div className={`plane-dim${on ? ' is-on' : ''}`} />
      {items.map((it) => (
        <SpotCard key={it.key} item={it} measurer={measurer} onGone={gone} />
      ))}
    </div>
  );
}

function SpotCard({ item, measurer, onGone }: { item: SpotItem; measurer: RefObject<HTMLElement | null>; onGone: (key: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const fit = useFit(measurer, item.text, 'plane-spot-text', SPOT_W - SPOT_PAD_X * 2, SPOT_MAX_H - SPOT_PAD_Y * 2 - SPOT_LABEL, 20, 104);
  const h = fit ? Math.max(400, Math.min(SPOT_MAX_H, fit.height + SPOT_PAD_Y * 2 + SPOT_LABEL)) : 400;
  const from = (o: Slot | null) =>
    o ? `translate(${o.cx - 960}px, ${o.cy - SPOT_CY}px) rotate(${o.rot}deg) scale(${o.w / SPOT_W})` : 'translate(0px, 30px) rotate(0deg) scale(0.92)';
  // 벽의 자기 자리에서 떠올라 가운데로(자리가 없으면 가운데에서 부드럽게)
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !fit) return;
    const a = el.animate(
      [
        { transform: from(item.origin), opacity: item.origin ? 0.5 : 0 },
        { transform: 'translate(0px, 0px) rotate(0deg) scale(1)', opacity: 1 },
      ],
      { duration: 680, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'backwards' },
    );
    return () => a.cancel();
    // 처음 한 번만
  }, [fit != null]);
  useEffect(() => {
    if (!item.leaving) return;
    const el = ref.current;
    if (!el) {
      onGone(item.key);
      return;
    }
    const a = el.animate(
      [
        { transform: 'translate(0px, 0px) rotate(0deg) scale(1)', opacity: 1 },
        { transform: from(item.origin), opacity: 0 },
      ],
      { duration: 480, easing: 'cubic-bezier(0.5, 0, 0.75, 0.4)', fill: 'forwards' },
    );
    a.finished.then(() => onGone(item.key), () => undefined);
    return () => a.cancel();
  }, [item.leaving]);
  return (
    <div
      ref={ref}
      className="plane-spot plane-paper"
      style={{ width: SPOT_W, height: h, left: 960 - SPOT_W / 2, top: SPOT_CY - h / 2, padding: `${SPOT_PAD_Y}px ${SPOT_PAD_X}px`, visibility: fit ? 'visible' : 'hidden' }}
    >
      <p className="plane-spot-label">{item.label}</p>
      <div className="plane-spot-text" style={{ fontSize: fit?.size ?? 40 }}>
        {item.text}
      </div>
    </div>
  );
}

// ───────────── 추첨 결과(메시지 → 이름) ─────────────

const REVEAL_PAD_X = 92;
const REVEAL_PAD_Y = 66;

export function Reveal({
  round,
  prizeName,
  measurer,
  mountedAt,
  now,
}: {
  round: ScreenPlane;
  prizeName: string | null;
  measurer: RefObject<HTMLElement | null>;
  mountedAt: number;
  now: number;
}) {
  const draw = round.draw!;
  const text = now >= draw.revealAt - 50 ? draw.text : null;
  const name = draw.name;
  const fit = useFit(measurer, text, 'plane-reveal-text', REVEAL.w - REVEAL_PAD_X * 2, REVEAL.h - REVEAL_PAD_Y * 2, 20, 116);
  const liveText = draw.revealAt > mountedAt - 400;
  const liveName = draw.nameAt > mountedAt - 400;
  const shownText = text != null && fit != null;
  useEffect(() => {
    if (shownText && liveText) sfx.play('chime');
  }, [shownText, liveText]);
  const others = round.stage === 'done' ? round.winners.filter((w) => w.messageId !== draw.messageId) : [];
  return (
    <div className={`plane-reveal${liveText ? ' is-live' : ''}`}>
      <p className="plane-reveal-label">{name ? (prizeName ? `${prizeName} 당첨` : '당첨') : '뽑힌 메시지'}</p>
      <div
        className="plane-reveal-card plane-paper"
        style={{ left: REVEAL.cx - REVEAL.w / 2, top: REVEAL.cy - REVEAL.h / 2, width: REVEAL.w, height: REVEAL.h, padding: `${REVEAL_PAD_Y}px ${REVEAL_PAD_X}px` }}
      >
        {shownText ? (
          <div className="plane-reveal-text" style={{ fontSize: fit.size }}>
            {text}
          </div>
        ) : (
          <div className="plane-reveal-wait" aria-hidden>
            <i />
            <i />
            <i />
          </div>
        )}
      </div>
      <div className="plane-reveal-name" style={{ top: REVEAL.cy + REVEAL.h / 2 + 30 }}>
        {name ? (
          <div className={`plane-who${liveName ? ' is-live' : ''}`}>
            <span className="plane-who-by">보낸 사람</span>
            <strong className="plane-who-name">{name}</strong>
          </div>
        ) : shownText ? (
          <p className="plane-who-wait">
            이 메시지를 보낸 사람은<span className="plane-dots" aria-hidden>…</span>
          </p>
        ) : null}
      </div>
      {name && liveName ? <Celebrate sound originX={50} originY={84} /> : null}
      {others.length ? (
        <div className="plane-others">
          <span>앞선 추첨</span>
          {others.map((w) => (
            <b key={w.messageId}>{w.name}</b>
          ))}
        </div>
      ) : null}
    </div>
  );
}
