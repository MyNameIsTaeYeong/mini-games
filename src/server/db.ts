// 저장소: 서버 로컬 SQLite 파일(node:sqlite).
// 행사 상태를 문서 몇 종류(설정 · 참가자 · 회차 · 당첨 · 작은 선물)로 나눠 JSON으로 저장하고,
// 명령 하나가 바꾼 문서만 한 트랜잭션으로 씁니다. 쓰기에 실패하면 메모리 상태도 마지막 저장본으로 되돌립니다.
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { EventData, LogEntry } from '../shared/types.ts';

type Meta = Pick<EventData, 'schema' | 'epoch' | 'createdAt' | 'settings' | 'prizes' | 'questions' | 'show' | 'flowRev' | 'seq'>;

export interface StoredImage {
  id: string;
  mime: string;
  data: Uint8Array;
}

export class Store {
  private db: DatabaseSync;
  private cache = new Map<string, string>(); // 마지막으로 저장에 성공한 문서
  /** 테스트용: 다음 저장을 일부러 실패시킵니다 */
  failNextCommit = false;

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS docs (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS log (seq INTEGER PRIMARY KEY, at INTEGER NOT NULL, kind TEXT NOT NULL, text TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS images (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL);
    `);
  }

  /** 저장된 상태를 읽습니다. 처음이면 null */
  load(): EventData | null {
    const rows = this.db.prepare('SELECT key, value FROM docs').all() as { key: string; value: string }[];
    this.cache = new Map(rows.map((r) => [r.key, r.value]));
    if (!this.cache.has('meta')) return null;
    return this.rebuild();
  }

  /** 마지막으로 저장에 성공한 상태(메모리 되돌리기용) */
  rebuild(): EventData {
    const meta = JSON.parse(this.cache.get('meta')!) as Meta;
    const data: EventData = { ...meta, participants: [], rounds: [], wins: [], gifts: [] };
    const order = (key: string) => Number(key.slice(2).replace(/\D/g, '')) || 0;
    const keys = [...this.cache.keys()].filter((k) => k !== 'meta').sort((a, b) => order(a) - order(b));
    for (const key of keys) {
      const value = JSON.parse(this.cache.get(key)!);
      if (key.startsWith('p:')) data.participants.push(value);
      else if (key.startsWith('r:')) data.rounds.push(value);
      else if (key.startsWith('w:')) data.wins.push(value);
      else if (key.startsWith('g:')) data.gifts.push(value);
    }
    return data;
  }

  /**
   * 바뀐 문서와 새 기록을 한 번에 저장. 실패하면 예외(아무것도 바뀌지 않음).
   * only를 주면 그 문서들만 비교합니다(휴대폰 입력처럼 바뀌는 곳이 정해진 경우, 100명이 한꺼번에 눌러도 가볍게).
   */
  commit(data: EventData, logs: readonly LogEntry[] = [], only?: readonly string[]): void {
    let next: Map<string, string>;
    let deletes: string[];
    if (only) {
      next = new Map();
      deletes = [];
      for (const key of only) {
        const value = docOf(data, key);
        if (value === undefined) {
          if (this.cache.has(key)) deletes.push(key);
        } else next.set(key, value);
      }
    } else {
      next = toDocs(data);
      deletes = [...this.cache.keys()].filter((key) => !next.has(key));
    }
    const upserts: [string, string][] = [];
    for (const [key, value] of next) if (this.cache.get(key) !== value) upserts.push([key, value]);
    if (upserts.length === 0 && deletes.length === 0 && logs.length === 0) return;

    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (this.failNextCommit) {
        this.failNextCommit = false;
        throw new Error('저장에 실패했어요(테스트).');
      }
      const put = this.db.prepare('INSERT INTO docs (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
      for (const [key, value] of upserts) put.run(key, value);
      const del = this.db.prepare('DELETE FROM docs WHERE key = ?');
      for (const key of deletes) del.run(key);
      const add = this.db.prepare('INSERT INTO log (seq, at, kind, text) VALUES (?, ?, ?, ?)');
      for (const l of logs) add.run(l.seq, l.at, l.kind, l.text);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    for (const [key, value] of upserts) this.cache.set(key, value);
    for (const key of deletes) this.cache.delete(key);
  }

  /** 전체 초기화 · 백업 복원: 문서와 기록을 통째로 바꿉니다 */
  replaceAll(data: EventData, logs: readonly LogEntry[], images?: readonly StoredImage[]): void {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.exec('DELETE FROM docs; DELETE FROM log;');
      if (images) {
        this.db.exec('DELETE FROM images');
        const putImage = this.db.prepare('INSERT INTO images (id, mime, data) VALUES (?, ?, ?)');
        for (const img of images) putImage.run(img.id, img.mime, img.data);
      }
      const put = this.db.prepare('INSERT INTO docs (key, value) VALUES (?, ?)');
      const next = toDocs(data);
      for (const [key, value] of next) put.run(key, value);
      const add = this.db.prepare('INSERT INTO log (seq, at, kind, text) VALUES (?, ?, ?, ?)');
      for (const l of logs) add.run(l.seq, l.at, l.kind, l.text);
      this.db.exec('COMMIT');
      this.cache = next;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  logs(limit?: number): LogEntry[] {
    const sql = limit ? 'SELECT seq, at, kind, text FROM log ORDER BY seq DESC LIMIT ?' : 'SELECT seq, at, kind, text FROM log ORDER BY seq DESC';
    const rows = (limit ? this.db.prepare(sql).all(limit) : this.db.prepare(sql).all()) as unknown as LogEntry[];
    return rows.map((r) => ({ seq: r.seq, at: r.at, kind: r.kind, text: r.text }));
  }

  putImage(img: StoredImage): void {
    this.db.prepare('INSERT INTO images (id, mime, data) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET mime = excluded.mime, data = excluded.data').run(img.id, img.mime, img.data);
  }

  getImage(id: string): StoredImage | null {
    const row = this.db.prepare('SELECT id, mime, data FROM images WHERE id = ?').get(id) as { id: string; mime: string; data: Uint8Array } | undefined;
    return row ? { id: row.id, mime: row.mime, data: row.data } : null;
  }

  allImages(): StoredImage[] {
    return (this.db.prepare('SELECT id, mime, data FROM images').all() as unknown as StoredImage[]).map((r) => ({ id: r.id, mime: r.mime, data: r.data }));
  }

  /** 상품이 더 이상 쓰지 않는 이미지 정리 */
  dropImagesExcept(keep: ReadonlySet<string>): void {
    for (const { id } of this.db.prepare('SELECT id FROM images').all() as { id: string }[]) {
      if (!keep.has(id)) this.db.prepare('DELETE FROM images WHERE id = ?').run(id);
    }
  }

  close(): void {
    this.db.close();
  }
}

/** 문서 하나(meta, p:참가자, r:회차, w:당첨, g:작은 선물)의 JSON. 없으면 undefined */
function docOf(data: EventData, key: string): string | undefined {
  if (key === 'meta') {
    const { participants: _p, rounds: _r, wins: _w, gifts: _g, ...meta } = data;
    return JSON.stringify(meta satisfies Meta);
  }
  const id = key.slice(2);
  const list = key.startsWith('p:') ? data.participants : key.startsWith('r:') ? data.rounds : key.startsWith('w:') ? data.wins : key.startsWith('g:') ? data.gifts : [];
  const item = (list as { id: string }[]).find((x) => x.id === id);
  return item ? JSON.stringify(item) : undefined;
}

function toDocs(data: EventData): Map<string, string> {
  const { participants, rounds, wins, gifts, ...rest } = data;
  const meta: Meta = rest;
  const docs = new Map<string, string>([['meta', JSON.stringify(meta)]]);
  for (const p of participants) docs.set(`p:${p.id}`, JSON.stringify(p));
  for (const r of rounds) docs.set(`r:${r.id}`, JSON.stringify(r));
  for (const w of wins) docs.set(`w:${w.id}`, JSON.stringify(w));
  for (const g of gifts) docs.set(`g:${g.id}`, JSON.stringify(g));
  return docs;
}
