// 기록 · 데이터 탭: 진행 기록, 내보내기(JSON · CSV), 자동 백업 상태, 백업 파일 복원, 기록 전체 초기화
import { useRef, useState } from 'react';
import { RESET_PHRASE } from '../../../shared/games.ts';
import { formatClock } from '../../../shared/format.ts';
import type { LogKind } from '../../../shared/types.ts';
import { downloadFile, inspectBackup, postRestore } from '../backup.ts';
import { useAdmin } from '../context.ts';
import { formatBytes, formatWhen } from '../labels.ts';
import { RoundList } from '../round/common.tsx';
import { Card } from '../ui.tsx';

import './tabs.css';

const KIND_LABELS: Record<LogKind, string> = {
  join: '입장',
  rename: '이름',
  prize: '상품',
  question: '문항',
  settings: '설정',
  show: '화면',
  round: '게임',
  stage: '단계',
  win: '당첨',
  gift: '선물',
  restart: '다시',
  reset: '초기화',
  restore: '복원',
};

export default function DataTab() {
  const { view } = useAdmin();
  return (
    <div>
      <div className="ad-tabhead">
        <h2>기록 · 데이터</h2>
      </div>
      <div className="ad-data-grid">
        <div className="ad-data-side">
          <ExportCard />
          <RestoreCard />
          <ResetCard />
        </div>
        <div className="ad-data-main">
          <LogCard />
          <RoundList view={view} />
        </div>
      </div>
    </div>
  );
}

function ExportCard() {
  const { adminKey, toast, backup, readOnly } = useAdmin();
  const [busy, setBusy] = useState<string | null>(null);
  const get = async (what: 'json' | 'csv') => {
    setBusy(what);
    try {
      const name =
        what === 'json' ? await downloadFile('/api/backup', adminKey, 'lucky-draw-backup.json') : await downloadFile('/api/winners.csv', adminKey, '당첨결과.csv');
      toast(`내려받았어요: ${name}`, 'ok');
    } catch (err) {
      toast(err instanceof Error ? err.message : '내려받지 못했어요.', 'error');
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card title="내보내기">
      <div className="ad-stack">
        <button type="button" className="ad-btn ad-btn--wide" disabled={readOnly || busy !== null} onClick={() => void get('json')}>
          {busy === 'json' ? '받는 중…' : '전체 데이터 JSON 내보내기'}
        </button>
        <button type="button" className="ad-btn ad-btn--wide" disabled={readOnly || busy !== null} onClick={() => void get('csv')}>
          {busy === 'csv' ? '받는 중…' : '당첨 결과 CSV'}
        </button>
        <p className="ad-muted ad-small">JSON은 이미지까지 담은 전체 백업(복원용), CSV는 상품 · 이름 중심 당첨 결과(엑셀용)예요.</p>
        <div className="ad-autobackup">
          <span className="ad-sub-k">이 노트북 자동 백업</span>
          {backup.last ? (
            <span>
              {formatWhen(backup.last.savedAt)} 저장 · 참가자 {backup.last.participants}명 · {formatBytes(backup.last.bytes)}
            </span>
          ) : (
            <span className="ad-muted">아직 없음(진행이 바뀌면 몇 초 뒤 저장)</span>
          )}
          {backup.error && <span className="ad-warn-text">{backup.error}</span>}
        </div>
      </div>
    </Card>
  );
}

function RestoreCard() {
  const { adminKey, toast, readOnly } = useAdmin();
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const restore = async (file: File) => {
    const text = await file.text();
    const info = inspectBackup(text);
    if (!info.ok) return toast(info.error, 'error');
    const when = info.exportedAt ? new Date(info.exportedAt).toLocaleString('ko-KR') : '시각 모름';
    if (!window.confirm(`이 백업(${when}, 참가자 ${info.participants}명 · 게임 ${info.rounds}회)으로 지금 서버 기록을 모두 바꿀까요?\n지금 기록은 사라져요.`)) return;
    setBusy(true);
    const ack = await postRestore(adminKey, text);
    setBusy(false);
    toast(ack.ok ? '백업 파일로 복원했어요.' : ack.error, ack.ok ? 'ok' : 'error');
  };
  return (
    <Card title="백업 파일로 복원">
      <div className="ad-stack">
        <p className="ad-muted ad-small">‘전체 데이터 JSON 내보내기’로 받은 파일로 서버 기록 전체를 되돌려요. 휴대폰은 같은 참가자로 다시 들어와요.</p>
        <button type="button" className="ad-btn ad-btn--wide" disabled={readOnly || busy} onClick={() => input.current?.click()}>
          {busy ? '복원하는 중…' : '백업 파일 고르기…'}
        </button>
        <input
          ref={input}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void restore(file);
          }}
        />
      </div>
    </Card>
  );
}

function ResetCard() {
  const { send, readOnly } = useAdmin();
  const [phrase, setPhrase] = useState('');
  const ok = phrase === RESET_PHRASE;
  return (
    <Card title="기록 전체 초기화" className="ad-danger-card">
      <form
        className="ad-stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ok) return;
          // 초기화 전 데이터의 자동 백업은 backup.ts가 초기화 기록을 보고 정리합니다.
          const ack = await send({ type: 'reset', confirm: phrase }, { key: 'reset', done: '기록을 모두 지웠어요. 상품 · 문항 · 설정은 그대로예요.' });
          if (ack?.ok) setPhrase('');
        }}
      >
        <p className="ad-small">
          <b>참가자 · 게임 기록 · 당첨 · 작은 선물</b>이 모두 지워지고, 접속 중인 휴대폰은 입장 화면으로 돌아가요. <b>상품 · 문항 · 설정</b>은 그대로 남아요. 리허설이 끝난 뒤 한 번 해 주세요.
        </p>
        <label className="ad-reset-label">
          확인 문구 <b className="ad-mono">{RESET_PHRASE}</b>를 그대로 입력하세요
          <input className="ad-input" value={phrase} onChange={(e) => setPhrase(e.target.value)} placeholder={RESET_PHRASE} aria-label="초기화 확인 문구" disabled={readOnly} />
        </label>
        <button type="submit" className="ad-btn ad-btn--danger-solid ad-btn--wide" disabled={!ok || readOnly}>
          기록 전체 초기화
        </button>
      </form>
    </Card>
  );
}

function LogCard() {
  const { view } = useAdmin();
  const [kind, setKind] = useState<'all' | 'flow'>('all');
  const flowKinds = new Set<LogKind>(['show', 'round', 'stage', 'win', 'gift', 'restart', 'reset', 'restore']);
  const rows = kind === 'all' ? view.log : view.log.filter((l) => flowKinds.has(l.kind));
  return (
    <Card
      title="진행 기록"
      meta={`최근 ${view.log.length}건 · 새 것이 위`}
      actions={
        <span className="ad-seg ad-seg--sm">
          <button type="button" className={`ad-seg-item${kind === 'all' ? ' is-on' : ''}`} onClick={() => setKind('all')}>
            전체
          </button>
          <button type="button" className={`ad-seg-item${kind === 'flow' ? ' is-on' : ''}`} onClick={() => setKind('flow')}>
            진행 · 당첨만
          </button>
        </span>
      }
    >
      {rows.length === 0 ? (
        <p className="ad-empty-line">기록이 없어요.</p>
      ) : (
        <ol className="ad-log">
          {rows.map((l) => (
            <li key={l.seq} className={`ad-log-item ad-log--${l.kind}`}>
              <span className="ad-log-time">{formatClock(l.at)}</span>
              <span className="ad-log-kind">{KIND_LABELS[l.kind] ?? l.kind}</span>
              <span className="ad-log-text">{l.text}</span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
