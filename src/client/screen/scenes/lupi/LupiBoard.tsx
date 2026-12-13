// 숫자 심리전 — 끝난 뒤 전체 숫자 공개: 누가 어떤 숫자를 썼는지 작은 숫자부터 한 화면에.
// 재미 포인트를 옆에 따로 모아 보여 줍니다: 당첨 숫자(여럿이면 작은 것부터) · 랜덤 추첨, 아깝게 진 유일한 숫자(마지막 당첨 숫자보다 컸을 뿐),
// 가장 많이 겹친 숫자, 엉뚱하게 큰 숫자. 목록이 길면 글자를 줄여 모두 들어가게 합니다.
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { ScreenLupiBoard } from '../../../../shared/types.ts';
import { compareDecimal, formatDecimal } from '../../../../shared/lupi.ts';
import { serverNow } from '../../../lib/realtime.ts';
import { onFontsChange } from '../../components/FitText.tsx';
import './board.css';

type Row = ScreenLupiBoard['rows'][number];

const HUGE_DIGITS = 4; // 이 자릿수 이상이면 “통 큰 숫자”
const LIST_FONT = { max: 34, min: 13 };

/** 목록에 쓰는 숫자 글자: 아주 긴 숫자는 앞뒤만 */
function numText(value: string, maxChars = 13): string {
  return formatDecimal(value, maxChars);
}

function digitsNote(value: string): string | null {
  return value.length >= 8 ? `${value.length.toLocaleString()}자리` : null;
}

export function LupiBoard({ board, prizeName }: { board: ScreenLupiBoard; prizeName: string }) {
  const [fresh] = useState(() => serverNow() - board.at < 2500);
  const wins = board.rows.filter((r) => r.win);
  const drawn = board.drawn ?? [];
  const drawnSet = useMemo(() => new Set(board.drawn ?? []), [board]);

  const picks = useMemo(() => {
    const rows = board.rows;
    const winValue = board.winValue;
    // 혼자 썼는데 더 작은 유일한 숫자가 있어 진 사람들(당첨 숫자에 가까운 것부터)
    const near = winValue === null ? [] : rows.filter((r) => r.count === 1 && !r.win && !r.again && compareDecimal(r.value, winValue) > 0).slice(0, 3);
    const most = rows.reduce<Row | null>((best, r) => (r.count >= 2 && (!best || r.count > best.count) ? r : best), null);
    const huge = rows.filter((r) => r.value.length >= HUGE_DIGITS).sort((a, b) => compareDecimal(b.value, a.value)).slice(0, 2);
    return { near, most, huge, uniques: rows.filter((r) => r.count === 1).length };
  }, [board]);
  const nearSet = useMemo(() => new Set(picks.near.map((r) => r.value)), [picks]);

  // 목록 글자 크기: 세 단으로 흘려 넣고 높이에 맞을 때까지 줄임
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const [font, setFont] = useState<number>(LIST_FONT.max);
  useLayoutEffect(() => {
    const box = boxRef.current;
    const list = listRef.current;
    if (!box || !list) return;
    const fit = () => {
      let lo = LIST_FONT.min;
      let hi = LIST_FONT.max;
      list.style.fontSize = `${hi}px`;
      if (list.scrollHeight <= box.clientHeight) return setFont(hi);
      while (hi - lo > 0.5) {
        const mid = (lo + hi) / 2;
        list.style.fontSize = `${mid}px`;
        if (list.scrollHeight <= box.clientHeight) lo = mid;
        else hi = mid;
      }
      list.style.fontSize = `${lo}px`;
      setFont(lo);
    };
    fit();
    return onFontsChange(fit);
  }, [board]);

  return (
    <div className={`lupi-board${fresh ? '' : ' is-instant'}`}>
      <header className="lb-head">
        <p className="lb-kicker">숫자 심리전 · 전체 공개</p>
        <h1 className="lb-title">누가 어떤 숫자를 썼을까?</h1>
        <p className="lb-stats">
          제출 <b>{board.total}</b>명 · 숫자 <b>{board.rows.length}</b>가지 · 혼자 쓴 숫자 <b>{picks.uniques}</b>개
        </p>
      </header>

      <div className="lb-main" ref={boxRef}>
        <ol className="lb-list" ref={listRef} style={{ fontSize: font }}>
          {board.rows.map((row, i) => {
            const near = nearSet.has(row.value);
            const huge = row.value.length >= HUGE_DIGITS;
            const cls = row.win ? 'is-win' : row.again ? 'is-again' : near ? 'is-near' : row.count === 1 ? 'is-solo' : 'is-dup';
            return (
              <li key={row.value} className={`lb-row ${cls}${huge ? ' is-huge' : ''}`} style={{ '--i': Math.min(i, 60) } as CSSProperties}>
                <b className="lb-num">{numText(row.value)}</b>
                <span className="lb-names">
                  {row.names.join(' · ')}
                  {row.count >= 2 && <em className="lb-count">{row.count}명</em>}
                  {row.win && <em className="lb-tag lb-tag--win">당첨</em>}
                  {row.names.some((n) => drawnSet.has(n)) && <em className="lb-tag lb-tag--win">랜덤 당첨</em>}
                  {row.again && <em className="lb-tag lb-tag--again">또?</em>}
                  {near && <em className="lb-tag lb-tag--near">아까비</em>}
                </span>
              </li>
            );
          })}
        </ol>
      </div>

      <aside className="lb-side">
        {wins.length === 1 && drawn.length === 0 && (
          <section className="lb-card lb-card--win" style={{ '--d': '300ms' } as CSSProperties}>
            <p className="lb-card-k">당첨 숫자 · {prizeName}</p>
            <p className="lb-card-big">
              <b>{numText(wins[0].value, 12)}</b>
              <span>{wins[0].names[0]}</span>
            </p>
          </section>
        )}
        {(wins.length > 1 || drawn.length > 0) && (
          <section className="lb-card lb-card--win" style={{ '--d': '300ms' } as CSSProperties}>
            <p className="lb-card-k">당첨 {wins.length + drawn.length}명 · {prizeName}</p>
            <ul className="lb-card-list">
              {wins.slice(0, 8).map((r) => (
                <li key={r.value}>
                  <b>{numText(r.value, 10)}</b>
                  <span>{r.names[0]}</span>
                </li>
              ))}
              {wins.length > 8 && <li className="lb-card-more">외 {wins.length - 8}명</li>}
              {drawn.length > 0 && (
                <li>
                  <b>랜덤</b>
                  <span>{drawn.join(' · ')}</span>
                </li>
              )}
            </ul>
          </section>
        )}
        {picks.near.length > 0 && (
          <section className="lb-card lb-card--near" style={{ '--d': '520ms' } as CSSProperties}>
            <p className="lb-card-k">아까운 숫자</p>
            <p className="lb-card-note">혼자 썼는데, 더 작은 유일한 숫자가 있었어요</p>
            <ul className="lb-card-list">
              {picks.near.map((r) => (
                <li key={r.value}>
                  <b>{numText(r.value, 10)}</b>
                  <span>{r.names[0]}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {picks.most && (
          <section className="lb-card lb-card--crowd" style={{ '--d': '740ms' } as CSSProperties}>
            <p className="lb-card-k">가장 많이 겹친 숫자</p>
            <p className="lb-card-big">
              <b>{numText(picks.most.value, 10)}</b>
              <span>{picks.most.count}명이 같은 생각</span>
            </p>
          </section>
        )}
        {picks.huge.length > 0 && (
          <section className="lb-card lb-card--huge" style={{ '--d': '960ms' } as CSSProperties}>
            <p className="lb-card-k">통 큰 숫자</p>
            <ul className="lb-card-list">
              {picks.huge.map((r) => (
                <li key={r.value}>
                  <b>{numText(r.value, 11)}</b>
                  <span>
                    {r.names.join(' · ')}
                    {digitsNote(r.value) && <small> ({digitsNote(r.value)})</small>}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </aside>
    </div>
  );
}
