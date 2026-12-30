// 웹 서버 조립: HTTP 경로(QR · 이미지 · 내보내기 · 복원) + Socket.IO + 화면(개발 중에는 Vite, 배포에서는 dist)
import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import QRCode from 'qrcode';
import { Server } from 'socket.io';
import { GAME_NAMES } from '../shared/games.ts';
import { EDITIONS } from '../shared/editions.ts';
import { JOIN_PATH } from '../shared/joinLink.ts';
import { Store } from './db.ts';
import { Engine } from './engine.ts';
import { joinCodeFor } from './joinCode.ts';
import { raceFile } from './live.ts';
import { attachRealtime, safeEqual } from './realtime.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DIST = path.join(ROOT, 'dist');
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

export interface AppOptions {
  adminKey: string;
  dbFile: string; // ':memory:'이면 저장하지 않음(테스트)
  publicUrl?: string;
  dev?: boolean; // true면 Vite 개발 서버를 붙임
  now?: () => number;
}

export async function createApp(options: AppOptions) {
  const { adminKey } = options;
  const joinCode = joinCodeFor(adminKey);
  const store = new Store(options.dbFile);
  const engine = new Engine(store, { now: options.now });
  const app = express();
  const httpServer = http.createServer(app);
  app.disable('x-powered-by');
  app.set('trust proxy', true); // Render 같은 프록시 뒤에서 https 주소를 제대로 알아내기 위해

  app.get('/healthz', (_req, res) => {
    res.send('ok');
  });

  const requireKey: express.RequestHandler = (req, res, next) => {
    if (safeEqual(req.get('x-admin-key') ?? '', adminKey)) return next();
    res.status(401).json({ ok: false, error: '관리자 키가 필요해요.' });
  };

  // 발표용 화면에 띄울 참가 링크와 QR 코드. 입장 코드가 들어 있어 관리자 키가 있어야 받을 수 있습니다.
  app.get('/api/join-info', requireKey, async (req, res) => {
    const url = `${options.publicUrl || guessJoinUrl(req)}/${joinCode}`;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ url, qrSvg: await QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }) });
  });

  app.get('/img/:id', (req, res) => {
    const img = store.getImage(req.params.id);
    if (!img) return void res.status(404).end();
    res.setHeader('Content-Type', img.mime);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.end(Buffer.from(img.data));
  });

  // 휴대폰 중계(파티 버전): 출발한 마라톤의 타임라인. 주소가 경기마다 달라 오래 저장해 두어도 됩니다.
  app.get('/api/race/:key', (req, res) => {
    const file = raceFile(engine, req.params.key);
    if (!file) return void res.status(404).end();
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    res.setHeader('Vary', 'Accept-Encoding');
    if (!req.acceptsEncodings('gzip')) return void res.end(file.raw);
    res.setHeader('Content-Encoding', 'gzip');
    res.end(file.gz);
  });

  app.get('/api/backup', requireKey, (_req, res) => {
    res.setHeader('Content-Disposition', `attachment; filename="lucky-draw-${stamp(engine.now())}.json"`);
    res.setHeader('Cache-Control', 'no-store');
    res.json(engine.backup());
  });

  app.get('/api/winners.csv', requireKey, (_req, res) => {
    const name = `${EDITIONS[engine.data.settings.edition].csv}-당첨결과-${stamp(engine.now())}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="winners.csv"; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(winnersCsv(engine));
  });

  app.post('/api/restore', requireKey, express.json({ limit: '60mb' }), (req, res) => {
    const ack = engine.restore(req.body);
    res.status(ack.ok ? 200 : 400).json(ack);
  });

  // 화면(휴대폰 /입장코드, 관리자 /admin, 발표용 /screen). 코드 없이 /만 열면 QR로 들어오라는 안내가 나옵니다.
  let closeVite: (() => Promise<void>) | null = null;
  if (options.dev) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      root: ROOT,
      server: { middlewareMode: true, hmr: { server: httpServer } },
      appType: 'spa',
      cacheDir: process.env.VITE_CACHE_DIR || undefined, // 여러 서버를 동시에 띄울 때 캐시가 섞이지 않게
    });
    app.use(vite.middlewares);
    closeVite = () => vite.close();
  } else if (existsSync(path.join(DIST, 'index.html'))) {
    const indexHtml = readFileSync(path.join(DIST, 'index.html'));
    app.use('/assets', express.static(path.join(DIST, 'assets'), { immutable: true, maxAge: '1y', index: false }));
    app.use(express.static(DIST, { index: false, maxAge: '1h' }));
    app.get(['/', '/admin', '/screen', JOIN_PATH], (_req, res) => {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.end(indexHtml);
    });
  } else {
    app.get(['/', '/admin', '/screen', JOIN_PATH], (_req, res) => {
      res.status(503).send('화면 파일이 없어요. npm run build를 먼저 실행해 주세요.');
    });
  }

  const io = new Server(httpServer, { maxHttpBufferSize: 8e6, pingInterval: 20_000, pingTimeout: 25_000 });
  const realtime = attachRealtime(io, engine, adminKey, joinCode);

  return {
    httpServer,
    engine,
    store,
    realtime,
    joinCode,
    async close() {
      realtime.close();
      io.close();
      await closeVite?.();
      store.close();
    },
  };
}

/** 진행자가 노트북에서 localhost로 열었다면 휴대폰이 들어올 수 있게 같은 와이파이 주소로 바꿉니다 */
function guessJoinUrl(req: express.Request): string {
  const url = new URL(`${req.protocol}://${req.host}`);
  if (LOCAL_HOSTNAMES.has(url.hostname)) {
    const lan = lanAddress();
    if (lan) url.hostname = lan;
  }
  return url.origin;
}

export function lanAddress(): string | null {
  const candidates: { name: string; address: string }[] = [];
  for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
    for (const a of addresses ?? []) {
      if (a.family === 'IPv4' && !a.internal) candidates.push({ name, address: a.address });
    }
  }
  const score = ({ name, address }: { name: string; address: string }) =>
    (/^(en|eth|wl)/.test(name) ? 0 : 1) + (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address) ? 0 : 2);
  candidates.sort((a, b) => score(a) - score(b));
  return candidates[0]?.address ?? null;
}

function stamp(at: number): string {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** 당첨 결과 CSV(엑셀에서 한글이 깨지지 않게 BOM을 붙임) */
export function winnersCsv(engine: Engine): string {
  const d = engine.data;
  const roundOf = new Map(d.rounds.map((r) => [r.id, r]));
  const cell = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
  };
  const time = (at: number) => new Date(at).toLocaleString('ko-KR', { hour12: false });
  const rows: (string | number)[][] = [['구분', '상품', '이름', '게임', '회차', '시각']];
  for (const prize of d.prizes) {
    for (const w of d.wins.filter((x) => !x.voided && x.prizeId === prize.id).sort((a, b) => a.at - b.at)) {
      const r = roundOf.get(w.roundId);
      rows.push(['상품', prize.name, engine.nameOf(w.participantId), r ? GAME_NAMES[r.game] : '', r?.no ?? '', time(w.at)]);
    }
  }
  for (const g of d.gifts.filter((x) => !x.voided).sort((a, b) => a.at - b.at)) {
    const r = roundOf.get(g.roundId);
    rows.push(['작은 선물(또?)', engine.prize(g.prizeId)?.name ?? '', engine.nameOf(g.participantId), r ? GAME_NAMES[r.game] : '', r?.no ?? '', time(g.at)]);
  }
  return '\uFEFF' + rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
