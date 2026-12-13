// 대기 화면: 행사 제목 · 부서 · 날짜, 입장권 모양의 접속 QR, 지금 접속한 인원.
import { Beams, GoldDust } from '../components/Ambient.tsx';
import { splitTitle } from '../components/eventTitle.ts';
import { FitText } from '../components/FitText.tsx';
import { PhoneScanIcon } from '../components/icons.tsx';
import { displayJoinUrl, JoinQr, useJoinInfo } from '../components/JoinQr.tsx';
import type { SceneProps } from './types.ts';
import './IdleScene.css';

// 입장권 모양(가운데 양옆이 반달로 파인 카드). 무대 px 기준 고정 크기
const T_W = 560;
const T_H = 668;
const T_CUT = 536; // 절취선 위치
const T_R = 30;
const T_N = 22;

function ticketPath(inset: number): string {
  const x0 = inset;
  const y0 = inset;
  const x1 = T_W - inset;
  const y1 = T_H - inset;
  const r = T_R - inset;
  return [
    `M${x0 + r},${y0}`,
    `H${x1 - r}`,
    `A${r},${r} 0 0 1 ${x1},${y0 + r}`,
    `V${T_CUT - T_N}`,
    `A${T_N},${T_N} 0 0 0 ${x1},${T_CUT + T_N}`,
    `V${y1 - r}`,
    `A${r},${r} 0 0 1 ${x1 - r},${y1}`,
    `H${x0 + r}`,
    `A${r},${r} 0 0 1 ${x0},${y1 - r}`,
    `V${T_CUT + T_N}`,
    `A${T_N},${T_N} 0 0 0 ${x0},${T_CUT - T_N}`,
    `V${y0 + r}`,
    `A${r},${r} 0 0 1 ${x0 + r},${y0}`,
    'Z',
  ].join(' ');
}

const TICKET_PATH = ticketPath(1);

export default function IdleScene({ view }: SceneProps) {
  const { year, rest } = splitTitle(view.title);
  const join = useJoinInfo();
  return (
    <div className="idle">
      <Beams />
      <GoldDust count={26} />

      <section className="idle-head">
        {year && <p className="idle-year">{year}</p>}
        <FitText className="idle-title" text={rest || view.title} max={132} min={72} lines={2} lineHeight={1.06} />
        <span className="idle-rule" />
        <div className="idle-meta">
          {view.subtitle && <p className="idle-subtitle">{view.subtitle}</p>}
          {view.dateText && <p className="idle-date">{view.dateText}</p>}
        </div>
      </section>

      <aside className="idle-ticket" style={{ width: T_W, height: T_H }}>
        <svg className="idle-ticket-shape" viewBox={`0 0 ${T_W} ${T_H}`} aria-hidden>
          <defs>
            <linearGradient id="idle-ticket-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" style={{ stopColor: 'var(--pc-1d2848, #1d2848)' }} />
              <stop offset="1" style={{ stopColor: 'var(--pc-111830, #111830)' }} />
            </linearGradient>
            <linearGradient id="idle-ticket-line" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" style={{ stopColor: 'var(--pc-f3dc9a, #f3dc9a)' }} />
              <stop offset="0.5" style={{ stopColor: 'var(--pc-c9a24a, #c9a24a)' }} />
              <stop offset="1" style={{ stopColor: 'var(--pc-f0d58b, #f0d58b)' }} />
            </linearGradient>
          </defs>
          <path d={TICKET_PATH} fill="url(#idle-ticket-fill)" stroke="url(#idle-ticket-line)" strokeWidth="2" strokeOpacity="0.75" />
          <line x1={T_N + 14} y1={T_CUT} x2={T_W - T_N - 14} y2={T_CUT} style={{ stroke: 'var(--gold)' }} strokeOpacity="0.45" strokeWidth="2" strokeDasharray="2 12" strokeLinecap="round" />
        </svg>
        <div className="idle-ticket-main" style={{ height: T_CUT }}>
          <JoinQr size={380} showUrl={false} className="idle-qr" />
          <FitText className="idle-url" text={join ? displayJoinUrl(join.url) : ''} max={36} min={22} lines={1} lineHeight={1.2} />
        </div>
        <div className="idle-ticket-stub" style={{ top: T_CUT, height: T_H - T_CUT }}>
          <span className="idle-live" aria-hidden />
          <span className="idle-count-label">현재</span>
          <span className="idle-count-num">
            <b className="idle-count" key={view.connected}>
              {view.connected}
            </b>
            <span className="idle-count-label">명 접속</span>
          </span>
        </div>
      </aside>

      <p className="idle-guide">
        <PhoneScanIcon className="idle-guide-icon" />
        <span>
          휴대폰 카메라로 QR을 찍고
          <br />
          실명으로 입장해 주세요
        </span>
      </p>
    </div>
  );
}
