// 휴대폰 중계 중 게임이 아닌 장면: 대기(내 이름 · 내 기록) · 상품 소개 · 게임 안내 · 최종 수상자 · 메시지 엔딩
import type { CSSProperties } from 'react';
import type { LiveRound, PlayerMine, ScreenPrize } from '../../../shared/types.ts';
import { GAME_NAMES, gameRules, lupiRules } from '../../../shared/games.ts';
import { formatTarget } from '../../../shared/format.ts';
import { GiftIcon } from '../../screen/components/icons.tsx';
import type { LiveProps } from './LiveScreen.tsx';
import { Records } from './parts.tsx';

type Renamable = LiveProps & { onRename: () => void };

function Dots() {
  return (
    <span className="pl-dots" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

function MyPrizes({ prizes }: { prizes: PlayerMine['prizes'] }) {
  if (prizes.length === 0) return null;
  return (
    <section className="lv-won">
      <GiftIcon className="lv-won-icon" strokeWidth={2.2} />
      <div>
        <p className="lv-won-k">내가 받은 상품</p>
        {prizes.map((p) => (
          <p key={p.id} className="lv-won-name">
            {p.name}
          </p>
        ))}
      </div>
    </section>
  );
}

/** 이름 + 수정 단추(장면이 바뀌어도 늘 같은 모양) */
function NameLine({ name, onRename }: { name: string; onRename: () => void }) {
  return (
    <p className="lv-nameline">
      <b>{name}</b> 님으로 참가 중
      <button type="button" onClick={onRename}>
        이름 수정
      </button>
    </p>
  );
}

// ───────────── 대기 ─────────────

export function HomeLive({ me, mine, live, tally, onRename }: Renamable) {
  const records = mine.records ?? [];
  return (
    <section className="lv-home">
      <div className="lv-home-hero">
        <p className="pl-eyebrow">입장 완료</p>
        <h1 className="pl-lobby-name">
          {me.name}
          <small> 님</small>
        </h1>
        <p className="lv-home-event">
          {live.title}
          {live.dateText && <span>{live.dateText}</span>}
        </p>
        <button type="button" className="pl-btn pl-btn--quiet lv-home-rename" onClick={onRename}>
          이름 수정
        </button>
      </div>
      <MyPrizes prizes={mine.prizes} />
      <div className="lv-home-wait">
        <p className="pl-waiting">
          곧 게임이 시작됩니다
          <Dots />
        </p>
        {tally && tally.n > 1 && (
          <p className="lv-home-count">
            지금 <b>{tally.n}</b>명이 함께하고 있어요
          </p>
        )}
        {records.length === 0 && <p className="pl-status-sub">게임이 열리면 이 화면에서 바로 참가하고, 내 선수와 내 기록을 중계로 볼 수 있어요.</p>}
      </div>
      <Records records={records} />
    </section>
  );
}

// ───────────── 상품 소개 ─────────────

export function PrizeLive({ me, mine, live, onRename }: Renamable) {
  const prize = live.prize;
  if (!prize) return null;
  return (
    <section className="lv-prize">
      <p className="pl-eyebrow pl-eyebrow--center">이번 상품</p>
      <PrizeFrame prize={prize} />
      <h1 className="lv-prize-name">{prize.name}</h1>
      <p className="lv-prize-facts">
        <span>
          <b>{prize.quantity}</b>개
        </span>
        <span>{prize.gameName}</span>
      </p>
      <p className="lv-note">{mine.prizes.length > 0 ? '이미 상품을 받으셔서 게임은 함께하고, 상품은 다른 분께 넘어가요.' : '곧 참가가 열려요. 이 화면을 켜 두세요.'}</p>
      <NameLine name={me.name} onRename={onRename} />
      <Records records={mine.records ?? []} />
    </section>
  );
}

function PrizeFrame({ prize }: { prize: ScreenPrize }) {
  return (
    <div className={`lv-prize-art${prize.imageUrl ? ' has-photo' : ''}`}>
      {prize.imageUrl ? <img src={prize.imageUrl} alt={prize.name} /> : <GiftIcon className="lv-prize-icon" strokeWidth={1.3} />}
    </div>
  );
}

// ───────────── 게임 안내(준비) ─────────────

function rulesOf(round: LiveRound): string[] {
  return round.game === 'lupi' ? lupiRules(round.target, true) : gameRules(round.game, true);
}

function winnersLine(round: LiveRound): string {
  switch (round.game) {
    case 'marathon':
      return round.slots > 1 ? `1위부터 ${round.slots}위까지 수상` : '1위 수상';
    case 'nsec':
      return round.practice ? '연습 라운드 · 상품 없음' : round.winners > 1 ? `상위 ${round.winners}명 수상` : '1명 수상';
    case 'lupi':
      return `${round.target}명 당첨`;
    case 'door':
      return `${round.slots}명 수상`;
    case 'plane':
      return '1명 추첨';
  }
}

export function IntroLive({ me, live, onRename }: Renamable) {
  const round = live.round!;
  const series = live.prize?.series;
  return (
    <section className="lv-intro">
      <p className="pl-eyebrow pl-eyebrow--center">{round.game === 'nsec' && !round.practice && round.realTotal > 1 ? `실전 ${round.realNo} / ${round.realTotal}라운드` : '다음 게임'}</p>
      <h1 className="lv-intro-title">
        {round.game === 'nsec' ? `정확히 ${formatTarget(round.targetMs)}초` : GAME_NAMES[round.game]}
        {series && <small> {series}</small>}
      </h1>
      <p className="lv-intro-win">{winnersLine(round)}</p>
      <ol className="lv-rules">
        {rulesOf(round).map((rule, i) => (
          <li key={rule} style={{ '--i': i } as CSSProperties}>
            <b>{i + 1}</b>
            {rule}
          </li>
        ))}
      </ol>
      {live.prize && !(round.game === 'nsec' && round.practice) && (
        <div className="lv-intro-prize">
          <PrizeFrame prize={live.prize} />
          <p>{live.prize.name}</p>
        </div>
      )}
      <p className="lv-note">
        곧 참가가 열려요
        <Dots />
      </p>
      <NameLine name={me.name} onRename={onRename} />
    </section>
  );
}

// ───────────── 최종 수상자 ─────────────

export function FinaleLive({ me, mine, live }: LiveProps) {
  const finale = live.finale;
  if (!finale) return null;
  const won = new Set(mine.prizes.map((p) => p.name));
  return (
    <section className="lv-finale">
      <p className="pl-eyebrow pl-eyebrow--center">{live.title}</p>
      <h1 className="lv-intro-title">최종 수상자</h1>
      <MyPrizes prizes={mine.prizes} />
      <ol className="lv-finale-list">
        {finale.prizes.map((p) => {
          // 같은 이름이 여럿이어도 내 것은 하나만 표시합니다.
          const mineAt = won.has(p.name) ? p.winners.indexOf(me.name) : -1;
          return (
            <li key={p.id}>
              <p className="lv-finale-prize">{p.name}</p>
              {p.winners.length ? (
                <ul>
                  {p.winners.map((name, i) => (
                    <li key={i} className={i === mineAt ? 'is-me' : undefined}>
                      {name}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="lv-finale-none">아직 수상자가 없어요</p>
              )}
            </li>
          );
        })}
      </ol>
      <Records records={mine.records ?? []} />
      <p className="lv-note">함께해 주셔서 고맙습니다</p>
    </section>
  );
}

// ───────────── 메시지 엔딩 ─────────────

export function CreditsLive({ live, mine }: LiveProps) {
  const messages = live.credits ?? [];
  return (
    <section className="lv-credits">
      <p className="pl-eyebrow pl-eyebrow--center">우리가 남긴 메시지</p>
      <div className="lv-credits-window">
        <ul style={{ animationDuration: `${Math.max(16, messages.length * 1.9)}s` }}>
          {messages.map((text, i) => (
            <li key={i}>{text}</li>
          ))}
        </ul>
      </div>
      <MyPrizes prizes={mine.prizes} />
      <p className="lv-note">{live.title} · 함께해 주셔서 고맙습니다</p>
    </section>
  );
}
