// 설정 탭: 행사 버전(송년회 · 파티 경품추첨), 행사 정보, 게임 제한 시간 · 공개 방식, N초 진행 시간 표시, 효과음
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Settings } from '../../../shared/types.ts';
import { EDITIONS, type Edition } from '../../../shared/editions.ts';
import { formatTarget } from '../../../shared/format.ts';
import { useAdmin } from '../context.ts';
import { parseVisible } from '../round/NsecPanel.tsx';
import { NsecPlanEditor } from '../round/NsecPlan.tsx';
import { Card, Segmented } from '../ui.tsx';

import './tabs.css';

export default function SettingsTab() {
  const { readOnly } = useAdmin();
  return (
    <fieldset className="ad-fs" disabled={readOnly}>
      <div className="ad-tabhead">
        <h2>설정</h2>
      </div>
      <div className="ad-settings">
        <EditionPick />
        <EventInfo />
        <Sound />
        <GameTimes />
        <WinnerCounts />
        <NsecRounds />
        <NsecVisible />
      </div>
    </fieldset>
  );
}

/** 행사 버전: 송년회(원래 규칙)와 파티 경품추첨(수상 인원 설정 · 중복 당첨 없음) */
function EditionPick() {
  const { view, send, pending } = useAdmin();
  const edition = view.settings.edition;
  const cur = view.round;
  const running = cur !== null && cur.edition !== undefined && cur.edition !== edition && cur.stage !== 'setup';
  return (
    <Card title="행사 버전" meta="새로 준비하는 게임부터 적용돼요 · 이미 진행 중인 게임은 시작할 때의 버전 그대로">
      <div className="ad-form">
        <div className="ad-form-row">
          <span>버전</span>
          <span className="ad-inline-form">
            <Segmented
              label="행사 버전"
              value={edition}
              options={(Object.keys(EDITIONS) as Edition[]).map((k) => ({ value: k, label: EDITIONS[k].label }))}
              disabled={pending('settings.update')}
              onChange={(v) =>
                void send({ type: 'settings.update', patch: { edition: v } }, { key: 'settings.edition', done: `${EDITIONS[v].label}으로 바꿨어요. 행사명 · 부제 · 날짜도 그 버전 기본값으로 바뀌어요(직접 고친 문구는 그대로).` })
              }
            />
          </span>
        </div>
        <p className="ad-muted ad-small">{EDITIONS[edition].note}</p>
        {running && <p className="ad-muted ad-small">지금 진행 중인 게임은 이전 버전 규칙으로 끝까지 진행돼요.</p>}
      </div>
    </Card>
  );
}

function EventInfo() {
  const { view, send } = useAdmin();
  const s = view.settings;
  const [draft, setDraft] = useState<Pick<Settings, 'title' | 'subtitle' | 'dateText'> | null>(null);
  const value = draft ?? { title: s.title, subtitle: s.subtitle, dateText: s.dateText };
  const changed = draft !== null && (draft.title !== s.title || draft.subtitle !== s.subtitle || draft.dateText !== s.dateText);
  const set = (key: keyof typeof value) => (e: { target: { value: string } }) => setDraft({ ...value, [key]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    const ack = await send({ type: 'settings.update', patch: { title: draft.title, subtitle: draft.subtitle, dateText: draft.dateText } }, { key: 'settings.info', done: '행사 정보를 저장했어요.' });
    if (ack?.ok) setDraft(null);
  };
  return (
    <Card title="행사 정보" meta="발표용 화면 대기 · 종료 화면에 보여요">
      <form className="ad-form" onSubmit={submit}>
        <label className="ad-form-row">
          <span>행사명</span>
          <input className="ad-input" maxLength={60} value={value.title} onChange={set('title')} />
        </label>
        <label className="ad-form-row">
          <span>부제</span>
          <input className="ad-input" maxLength={80} value={value.subtitle} onChange={set('subtitle')} />
        </label>
        <label className="ad-form-row">
          <span>날짜</span>
          <input className="ad-input" maxLength={40} value={value.dateText} onChange={set('dateText')} />
        </label>
        <div className="ad-form-actions">
          {changed && (
            <button type="button" className="ad-btn" onClick={() => setDraft(null)}>
              되돌리기
            </button>
          )}
          <button type="submit" className="ad-btn ad-btn--gold" disabled={!changed || !value.title.trim()}>
            저장
          </button>
        </div>
      </form>
    </Card>
  );
}

/** 초 단위 정수 입력 + 저장 */
function SecondsField({
  label,
  value,
  min,
  max,
  onSave,
  hint,
  unit = '초',
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onSave: (n: number) => Promise<unknown>;
  hint?: string;
  unit?: string;
}) {
  const { toast } = useAdmin();
  const [draft, setDraft] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (draft === null) return;
    const n = Number(draft);
    if (!Number.isInteger(n) || n < min || n > max) return toast(`${label}은(는) ${min}~${max}${unit} 사이로 정해 주세요.`, 'error');
    await onSave(n);
    setDraft(null);
  };
  return (
    <form className="ad-form-row" onSubmit={submit}>
      <span>{label}</span>
      <span className="ad-inline-form">
        <input className="ad-input ad-input--num" inputMode="numeric" aria-label={label} value={draft ?? String(value)} onChange={(e) => setDraft(e.target.value.replace(/[^\d]/g, ''))} />
        <span className="ad-unit">{unit}</span>
        <button type="submit" className="ad-btn" disabled={draft === null || draft === String(value)}>
          저장
        </button>
        {hint && <span className="ad-muted ad-small">{hint}</span>}
      </span>
    </form>
  );
}

function GameTimes() {
  const { view, send, pending } = useAdmin();
  const s = view.settings;
  return (
    <Card title="게임 시간" meta="아직 시작하지 않은 게임에 바로 적용돼요">
      <div className="ad-form">
        <SecondsField
          label="소수의 문 문항당"
          value={s.doorTimeLimitSec}
          min={5}
          max={120}
          hint="기본 15초"
          onSave={(n) => send({ type: 'settings.update', patch: { doorTimeLimitSec: n } }, { key: 'settings.door', done: '소수의 문 제한 시간을 바꿨어요.' })}
        />
        <SecondsField
          label="숫자 심리전 제출"
          value={s.lupiTimeLimitSec}
          min={10}
          max={600}
          onSave={(n) => send({ type: 'settings.update', patch: { lupiTimeLimitSec: n } }, { key: 'settings.lupi', done: '숫자 심리전 제한 시간을 바꿨어요.' })}
        />
        <div className="ad-form-row">
          <span>숫자 공개 방식</span>
          <span className="ad-inline-form">
            <Segmented
              label="숫자 공개 방식"
              value={s.lupiRevealMode}
              options={[
                { value: 'auto', label: '자동' },
                { value: 'manual', label: '한 칸씩 수동' },
              ]}
              disabled={pending('settings.update')}
              onChange={(v) => void send({ type: 'settings.update', patch: { lupiRevealMode: v } })}
            />
          </span>
        </div>
      </div>
    </Card>
  );
}

function WinnerCounts() {
  const { view, send } = useAdmin();
  const s = view.settings;
  // 송년회 버전은 원래 규칙(마라톤 남은 수량만큼 · N초 1명 · 숫자 심리전 1명)이라 이 설정을 쓰지 않음. 정확히 N초는 라운드마다 정함(NsecRounds)
  if (s.edition !== 'party') return null;
  return (
    <Card title="수상 인원" meta="상품 수량이 더 적으면 수량만큼만 · 결과가 나오기 전 회차에 바로 적용돼요 · 먼저 당첨된 분은 다음 게임에 참여해도 상품에서 제외돼요">
      <div className="ad-form">
        <SecondsField
          label="매스 마라톤 수상 순위"
          unit="위까지"
          value={s.marathonPlaces}
          min={1}
          max={50}
          hint="한 경기에서 1위부터 이 순위까지"
          onSave={(n) => send({ type: 'settings.update', patch: { marathonPlaces: n } }, { key: 'settings.marathonPlaces', done: `매스 마라톤은 ${n}위까지 수상해요.` })}
        />
        <SecondsField
          label="숫자 심리전 당첨 인원"
          unit="명"
          value={s.lupiWinners}
          min={1}
          max={50}
          hint="혼자 쓴 숫자를 작은 것부터 1명씩 이 인원까지, 모자라면 나머지는 숫자를 낸 사람 중 랜덤"
          onSave={(n) => send({ type: 'settings.update', patch: { lupiWinners: n } }, { key: 'settings.lupiWinners', done: `숫자 심리전은 ${n}명을 뽑아요.` })}
        />
      </div>
    </Card>
  );
}

/** 정확히 N초를 몇 초로 몇 번 하고 라운드마다 선물을 몇 개 줄지(파티 버전). 상품마다 따로 정해요 */
function NsecRounds() {
  const { view } = useAdmin();
  if (view.settings.edition !== 'party') return null;
  const prizes = view.prizes.filter((p) => p.game === 'nsec');
  const meta = '위에서부터 차례로 진행해요 · 선물은 오차가 작은 순서로 그 개수만큼';
  if (prizes.length === 0) {
    return (
      <Card title="정확히 N초 라운드" meta={meta}>
        <p className="ad-muted">정확히 N초 상품이 아직 없어요. 상품 탭에서 추가하면 상품마다 라운드를 정할 수 있어요.</p>
      </Card>
    );
  }
  return (
    <>
      {prizes.map((prize, i) => (
        <Card key={prize.id} className="ad-plan-card" title={`정확히 N초${prizes.length > 1 ? ` ${i + 1}차` : ''} 라운드 · ${prize.name}`} meta={meta}>
          <NsecPlanEditor prize={prize} />
        </Card>
      ))}
    </>
  );
}

function NsecVisible() {
  const { view, send, toast } = useAdmin();
  const n = view.settings.nsec;
  const r = view.round;
  // 준비 중인 N초 라운드가 있으면 그 라운드 값이 기준(설정을 바꾸면 그 라운드에도 적용됨)
  const live = r?.game === 'nsec' && (r.stage === 'setup' || r.stage === 'entry' || r.stage === 'ready') ? r : null;
  const cfg = live ? { targetMs: live.targetMs, practice: live.practice, visibleMs: live.visibleMs } : n;
  const party = view.settings.edition === 'party'; // 목표 초는 라운드 계획에서
  const [draft, setDraft] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (draft === null) return;
    const ms = parseVisible(draft);
    if (ms === null) return toast('진행 시간 표시는 0~10초 사이로 입력해 주세요.', 'error');
    const ack = await send({ type: 'nsec.config', ...(party ? {} : { targetMs: cfg.targetMs, practice: cfg.practice }), visibleMs: ms }, { key: 'nsec.config', done: '진행 시간 표시를 바꿨어요.' });
    if (ack?.ok) setDraft(null);
  };
  return (
    <Card title={party ? '정확히 N초 시간 표시' : '정확히 N초'} meta={party ? '시작하고 처음 잠깐만 시간을 보여 줘요' : `다음 라운드: ${formatTarget(cfg.targetMs)}초 ${cfg.practice ? '연습' : '실전'} · 목표 초는 진행 탭에서`}>
      <form className="ad-form" onSubmit={submit}>
        <div className="ad-form-row">
          <span>진행 시간 표시</span>
          <span className="ad-inline-form">
            <input className="ad-input ad-input--num" inputMode="decimal" aria-label="진행 시간 표시(초)" value={draft ?? String(cfg.visibleMs / 1000)} onChange={(e) => setDraft(e.target.value)} />
            <span className="ad-unit">초 보여 주고 숨김</span>
            <button type="submit" className="ad-btn" disabled={draft === null}>
              저장
            </button>
            <span className="ad-muted ad-small">기본 2초</span>
          </span>
        </div>
      </form>
    </Card>
  );
}

function Sound() {
  const { view, send, pending } = useAdmin();
  const sound = view.settings.sound;
  const [volume, setVolume] = useState<number | null>(null); // 슬라이더를 움직이는 동안의 값(0~100)
  const timer = useRef(0);
  const shown = volume ?? Math.round(sound.volume * 100);

  useEffect(() => () => clearTimeout(timer.current), []);

  const change = (v: number) => {
    setVolume(v);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      await send({ type: 'sound.update', volume: v / 100 }, { key: 'sound.volume' });
      setVolume(null);
    }, 250);
  };

  return (
    <Card title="효과음" meta="발표용 화면에서만 재생돼요">
      <div className="ad-form">
        <div className="ad-form-row">
          <span>음량</span>
          <span className="ad-inline-form ad-volume">
            <input type="range" min={0} max={100} step={1} value={shown} aria-label="효과음 음량" onChange={(e) => change(Number(e.target.value))} />
            <b className="ad-volume-num">{shown}%</b>
          </span>
        </div>
        <div className="ad-form-row">
          <span>음소거</span>
          <span className="ad-inline-form">
            <Segmented
              label="음소거"
              value={sound.muted ? 'off' : 'on'}
              options={[
                { value: 'on', label: '소리 켜짐' },
                { value: 'off', label: '음소거' },
              ]}
              disabled={pending('sound.mute')}
              onChange={(v) => void send({ type: 'sound.update', muted: v === 'off' }, { key: 'sound.mute' })}
            />
            <button type="button" className="ad-btn" disabled={pending('sound.test')} onClick={() => void send({ type: 'sound.test' }, { done: '발표용 화면에서 시험 소리를 냈어요.' })}>
              시험 재생
            </button>
          </span>
        </div>
        {sound.muted && <p className="ad-warn">지금 음소거 상태예요. 발표용 화면에서 효과음이 나지 않아요.</p>}
      </div>
    </Card>
  );
}
