// 내보내기 · 복원 · 자동 백업.
// 무료 서버는 다시 시작되면 기록이 사라질 수 있어서, 관리자 기기의 브라우저(IndexedDB)에 최신 전체 데이터를 보관해 둡니다.
// 이미지까지 담으면 5MB를 넘을 수 있어 localStorage가 아니라 IndexedDB를 씁니다. 복원은 진행자가 직접 눌러야만 합니다.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Ack, AdminView, BackupFile, DoorQuestion, EventData, Prize, Settings } from '../../shared/types.ts';
import { storage } from '../lib/storage.ts';

export interface BackupMeta {
  epoch: string;
  savedAt: number; // 서버 시각(백업 파일의 exportedAt)
  participants: number;
  rounds: number;
  wins: number;
  bytes: number;
  setup: string; // 상품 · 문항 · 설정 요약(복원을 권할지 판단)
}

interface StoredBackup extends BackupMeta {
  json: string;
}

// ───────────── 서버와 주고받기 ─────────────

/** 인증 헤더를 붙여 파일을 받아 내려받기 창 없이 저장합니다. 저장한 파일 이름을 돌려줌 */
export async function downloadFile(path: string, adminKey: string, fallbackName: string): Promise<string> {
  const res = await fetch(path, { headers: { 'x-admin-key': adminKey }, cache: 'no-store' });
  if (!res.ok) throw new Error(res.status === 401 ? '관리자 키가 맞지 않아 내려받지 못했어요.' : `내려받지 못했어요 (${res.status}).`);
  const blob = await res.blob();
  const name = fileNameOf(res.headers.get('content-disposition')) ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return name;
}

function fileNameOf(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch {
      // 아래 일반 이름으로
    }
  }
  const plain = /filename\s*=\s*"([^"]+)"/i.exec(header) ?? /filename\s*=\s*([^;]+)/i.exec(header);
  return plain ? plain[1].trim() : null;
}

/** 백업 JSON(문자열)으로 서버 기록을 통째로 바꿉니다 */
export async function postRestore(adminKey: string, json: string): Promise<Ack> {
  try {
    const res = await fetch('/api/restore', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-key': adminKey },
      body: json,
    });
    const ack = (await res.json().catch(() => null)) as Ack | null;
    if (ack && typeof ack.ok === 'boolean') return ack;
    return { ok: false, error: res.status === 413 ? '백업 파일이 너무 커요.' : `복원하지 못했어요 (${res.status}).` };
  } catch {
    return { ok: false, error: '서버에 연결하지 못해 복원하지 못했어요.' };
  }
}

/** 고른 파일이 이 프로그램의 백업인지 대강 확인하고 요약을 돌려줍니다 */
export function inspectBackup(text: string): { ok: true; exportedAt: number; participants: number; rounds: number } | { ok: false; error: string } {
  try {
    const file = JSON.parse(text) as Partial<BackupFile>;
    if (file.kind !== 'year-end-lucky-draw-backup' || !file.data || !Array.isArray(file.data.participants)) {
      return { ok: false, error: '이 프로그램의 백업 파일이 아니에요.' };
    }
    return { ok: true, exportedAt: Number(file.exportedAt) || 0, participants: file.data.participants.length, rounds: file.data.rounds?.length ?? 0 };
  } catch {
    return { ok: false, error: 'JSON 파일을 읽지 못했어요.' };
  }
}

// ───────────── IndexedDB ─────────────

const DB_NAME = 'lucky-draw-admin';
const STORE = 'backups';
const KEEP = 4; // 행사(epoch)별 최신 백업을 이만큼만 남김

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(STORE, { keyPath: 'epoch' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbPromise.catch(() => {
      dbPromise = null;
    });
  }
  return dbPromise;
}

async function withStore<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await openDb();
  return new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

async function listBackups(): Promise<StoredBackup[]> {
  const all = (await withStore<StoredBackup[]>('readonly', (s) => s.getAll())) ?? [];
  return all.sort((a, b) => b.savedAt - a.savedAt);
}

async function deleteBackup(epoch: string): Promise<void> {
  await withStore('readwrite', (s) => s.delete(epoch));
}

async function putBackup(record: StoredBackup): Promise<void> {
  await withStore('readwrite', (s) => s.put(record));
  const all = await listBackups();
  for (const old of all.slice(KEEP)) await deleteBackup(old.epoch);
}

function toMeta(b: StoredBackup): BackupMeta {
  return { epoch: b.epoch, savedAt: b.savedAt, participants: b.participants, rounds: b.rounds, wins: b.wins, bytes: b.bytes, setup: b.setup };
}

function setupSig(prizes: readonly Prize[], questions: readonly DoorQuestion[], s: Settings): string {
  return JSON.stringify([
    prizes.map((p) => [p.id, p.name, p.quantity, p.game, p.imageId, p.plan ?? null]),
    questions.map((q) => [q.id, q.text, q.a, q.b]),
    [s.title, s.subtitle, s.dateText, s.doorTimeLimitSec, s.lupiTimeLimitSec, s.lupiRevealMode, s.nsec.visibleMs, s.marathonPlaces, s.nsecPlan, s.lupiWinners],
  ]);
}

const setupOfData = (d: EventData) => setupSig(d.prizes, d.questions, d.settings);
const setupOfView = (v: AdminView) => setupSig(v.prizes, v.questions, v.settings);

async function saveBackupNow(adminKey: string): Promise<BackupMeta> {
  const res = await fetch('/api/backup', { headers: { 'x-admin-key': adminKey }, cache: 'no-store' });
  if (!res.ok) throw new Error(`백업을 받지 못했어요 (${res.status}).`);
  const json = await res.text();
  const file = JSON.parse(json) as BackupFile;
  const d = file.data;
  const record: StoredBackup = {
    epoch: d.epoch,
    savedAt: file.exportedAt,
    participants: d.participants.length,
    rounds: d.rounds.filter((r) => !r.voided).length,
    wins: d.wins.filter((w) => !w.voided).length,
    bytes: json.length,
    setup: setupOfData(d),
    json,
  };
  await putBackup(record);
  return toMeta(record);
}

/** 백업할 만큼 바뀌었는지 가늠하는 값 */
function changeSig(v: AdminView): string {
  const r = v.round;
  let round = '';
  if (r) {
    round = `${r.id}:${r.stage}:${r.entrants.length}`;
    if (r.game === 'door') round += `:${r.asked.length}`;
    if (r.game === 'nsec') round += `:${Object.keys(r.records).length}`;
    if (r.game === 'lupi') round += `:${r.subs.length}:${Object.keys(r.subs[r.subs.length - 1]?.entries ?? {}).length}`;
    if (r.game === 'plane') round += `:${r.messages.length}:${r.draws.length}`;
  }
  // 상품 · 문항 · 설정이 바뀌어도(순서만 바꿔도) 다시 백업합니다.
  return `${v.epoch}|${v.flowRev}|${v.stats.participants}|${v.log[0]?.seq ?? 0}|${round}|${setupOfView(v)}`;
}

// ───────────── 자동 백업 훅 ─────────────

const DISMISS_KEY = 'lucky.admin.restoreDismissed';
const DEBOUNCE_MS = 3000;
const MIN_GAP_MS = 10_000;

export interface AutoBackup {
  /** 지금 행사(epoch)의 마지막 자동 백업 */
  last: BackupMeta | null;
  /** 복원을 권할 이 기기의 백업(서버 기록이 비어 있을 때만) */
  offer: BackupMeta | null;
  error: string | null;
  dismiss: () => void;
  restoreOffer: () => Promise<Ack>;
}

export function useAutoBackup(view: AdminView, adminKey: string, online: boolean): AutoBackup {
  const [last, setLast] = useState<BackupMeta | null>(null);
  const [offer, setOffer] = useState<BackupMeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const offerJson = useRef<string | null>(null);
  const job = useRef({ timer: 0, lastAt: 0, savedSig: '', running: false });

  const sig = changeSig(view);
  const sigRef = useRef(sig);
  sigRef.current = sig;
  // 갓 켜진 빈 서버(기록 한 줄 없음)는 저장할 것이 없고, 저장하면 오히려 쓸모 있는 백업을 밀어냅니다.
  const worthSaving = view.log.length > 0;
  // 조작 중인 창이 백업합니다(조작 창이 닫혀 있으면 보기 전용 창도).
  const responsible = view.control.mine || !view.control.holderOnline;
  const canSave = online && worthSaving && responsible && typeof indexedDB !== 'undefined';

  useEffect(
    () => () => {
      clearTimeout(job.current.timer);
      job.current.timer = 0;
    },
    [],
  );

  useEffect(() => {
    const st = job.current;
    if (!canSave || sig === st.savedSig || st.timer || st.running) return;
    // 바뀌고 3초 뒤에, 그래도 10초에 한 번 넘게는 받지 않음
    const wait = Math.max(DEBOUNCE_MS, st.lastAt + MIN_GAP_MS - Date.now());
    st.timer = window.setTimeout(async () => {
      st.timer = 0;
      st.running = true;
      const target = sigRef.current;
      try {
        const meta = await saveBackupNow(adminKey);
        st.savedSig = target;
        setLast(meta);
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : '자동 백업에 실패했어요.');
      } finally {
        st.running = false;
        st.lastAt = Date.now();
        setTick((n) => n + 1); // 저장하는 사이 또 바뀌었으면 다시 예약
      }
    }, wait);
  }, [sig, canSave, adminKey, tick]);

  // 복원 안내: 서버에 게임 기록이 없고(다시 시작된 듯) 전체 초기화 기록도 없는데, 다른 행사(epoch)의 쓸 만한 백업이 이 기기에 있을 때.
  // 서버가 다시 켜지면 휴대폰이 곧바로 다시 입장할 수 있어서 참가자 수가 아니라 게임 기록이 없는지로 판단합니다.
  const resetAt = view.log.find((l) => l.kind === 'reset')?.at ?? 0;
  const noGames = view.rounds.length === 0;
  const [dismissTick, setDismissTick] = useState(0);
  const viewRef = useRef(view);
  viewRef.current = view;
  useEffect(() => {
    if (typeof indexedDB === 'undefined') return;
    let alive = true;
    (async () => {
      const v = viewRef.current;
      let list: StoredBackup[];
      try {
        list = await listBackups();
      } catch {
        return;
      }
      if (resetAt) {
        // 전체 초기화 전에 만든 다른 행사의 백업은 복원 대상이 아닙니다.
        const stale = list.filter((b) => b.epoch !== v.epoch && b.savedAt < resetAt);
        for (const b of stale) await deleteBackup(b.epoch).catch(() => undefined);
        list = list.filter((b) => !stale.includes(b));
      }
      if (!alive) return;
      const mine = list.find((b) => b.epoch === v.epoch);
      setLast((prev) => (prev && prev.epoch === v.epoch && (!mine || prev.savedAt >= mine.savedAt) ? prev : mine ? toMeta(mine) : null));
      const candidate = list.find((b) => b.epoch !== v.epoch); // 가장 최근 것만 봄
      const dismissed = storage.get(DISMISS_KEY) === v.epoch;
      const useful = candidate && (candidate.participants > 0 || candidate.setup !== setupOfView(v));
      if (v.rounds.length === 0 && !resetAt && !dismissed && candidate && useful) {
        offerJson.current = candidate.json;
        setOffer(toMeta(candidate));
      } else {
        offerJson.current = null;
        setOffer(null);
      }
    })();
    return () => {
      alive = false;
    };
  }, [view.epoch, noGames, resetAt, dismissTick]);

  const dismiss = useCallback(() => {
    storage.set(DISMISS_KEY, viewRef.current.epoch);
    setDismissTick((n) => n + 1);
  }, []);

  const restoreOffer = useCallback(async (): Promise<Ack> => {
    const json = offerJson.current;
    if (!json) return { ok: false, error: '복원할 백업이 없어요.' };
    const ack = await postRestore(adminKey, json);
    if (ack.ok) setDismissTick((n) => n + 1);
    return ack;
  }, [adminKey]);

  return { last, offer, error, dismiss, restoreOffer };
}
