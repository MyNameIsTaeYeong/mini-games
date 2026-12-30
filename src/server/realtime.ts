// 실시간 통신(Socket.IO). 접속할 때 역할을 확인하고, 상태가 바뀌면 소켓마다 자기 뷰를 다시 계산해 바뀐 경우에만 보냅니다.
// 파티 경품추첨 버전에서는 휴대폰에도 중계(live · tally)를 보냅니다. 모두에게 같은 내용이라 한 번만 만들어 방(LIVE_ROOM) 전체로 보냅니다.
import { timingSafeEqual } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import type { Ack, PlayerView, ScreenView } from '../shared/types.ts';
import type { Engine } from './engine.ts';
import { isLiveOn, liveTally, liveView, MineBook, warmRaceFile } from './live.ts';
import { adminView, nextScreenGate, playerView, screenView } from './views.ts';

type Role = 'player' | 'admin' | 'screen';

interface SocketData {
  role: Role;
  token: string | null; // 참가자
  clientId: string; // 관리자 창
  last: string; // 마지막으로 보낸 뷰(JSON)
}

type AppSocket = Socket<Record<string, (...args: any[]) => void>, Record<string, (...args: any[]) => void>, Record<string, never>, SocketData>;

const FLUSH_MS = 100; // 몰려드는 변경을 모아 보내는 간격(100명이 한꺼번에 눌러도 CPU를 아끼게)
const PREPARE_MS = 300; // 관리자 명령 뒤 화면을 다 보내고 나서 미리 계산을 시작하기까지
const TALLY_MS = 1000; // 휴대폰 중계의 인원 수를 다시 보내는 간격(여럿이 한꺼번에 눌러도 휴대폰에는 1초에 한 번만)
const LIVE_ROOM = 'live';

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function attachRealtime(io: Server, engine: Engine, adminKey: string, joinCode: string): { flush(): void; close(): void } {
  let flushTimer: NodeJS.Timeout | null = null;
  let wakeTimer: NodeJS.Timeout | null = null;
  let prepareTimer: NodeJS.Timeout | null = null;
  let tallyTimer: NodeJS.Timeout | null = null;
  let closed = false;
  // 휴대폰 중계로 마지막에 보낸 것(JSON). 파티 버전이 아니면 'null'
  let live = 'null';
  let tally = 'null';
  let tallyAt = 0;

  io.use((socket, next) => {
    const s = socket as unknown as AppSocket;
    const auth = (socket.handshake.auth ?? {}) as Record<string, unknown>;
    s.data.last = '';
    if (auth.role === 'admin' || auth.role === 'screen') {
      if (typeof auth.key !== 'string' || !safeEqual(auth.key, adminKey)) return next(new Error('admin-key'));
      s.data.role = auth.role;
      s.data.clientId = typeof auth.clientId === 'string' && auth.clientId ? auth.clientId.slice(0, 64) : socket.id;
      return next();
    }
    s.data.role = 'player';
    s.data.token = typeof auth.token === 'string' && auth.token ? auth.token.slice(0, 64) : null;
    // 참가 링크(QR)로 들어온 휴대폰과 이미 입장한 참가자만 접속시킵니다. 주소만 아는 사람은 입장도 중계 보기도 할 수 없습니다.
    const invited = typeof auth.code === 'string' && safeEqual(auth.code.toLowerCase(), joinCode);
    if (!invited && !engine.participantByToken(s.data.token)) return next(new Error('join-code'));
    next();
  });

  io.on('connection', (raw) => {
    const socket = raw as unknown as AppSocket;
    socket.on('time', (_: unknown, ack: unknown) => reply(ack, engine.now()));

    if (socket.data.role === 'player') {
      void socket.join(LIVE_ROOM);
      if (live !== 'null') {
        socket.emit('live', live);
        socket.emit('tally', tally);
      }
      if (socket.data.token) engine.playerConnected(socket.data.token);
      socket.on('act', (action: unknown, ack: unknown) => {
        const res = engine.player(socket.data.token, action as never);
        const issued = res.ok ? (res.data as { token?: string } | undefined)?.token : undefined;
        if (issued) {
          if (socket.data.token) engine.playerDisconnected(socket.data.token);
          socket.data.token = issued;
          engine.playerConnected(issued);
        }
        reply(ack, res);
        schedule();
      });
      socket.on('disconnect', () => {
        if (socket.data.token) engine.playerDisconnected(socket.data.token);
      });
    } else if (socket.data.role === 'admin') {
      const { clientId } = socket.data;
      engine.adminConnected(clientId);
      socket.on('cmd', (env: unknown, ack: unknown) => {
        const res = engine.admin(clientId, env as never);
        // 바뀐 화면을 먼저 보내고 응답합니다(같은 연결은 순서가 지켜지므로 관리자 화면은 응답을 받을 때 이미 새 단계 번호를 알고 있음).
        flush();
        reply(ack, res);
        prepareSoon();
      });
      socket.on('disconnect', () => engine.adminDisconnected(clientId));
    }
    send(socket, new Map(), new MineBook(engine));
  });

  const unsubscribe = engine.onChange(schedule);

  function schedule() {
    if (closed || flushTimer) return;
    flushTimer = setTimeout(flush, FLUSH_MS);
  }

  function flush() {
    if (closed) return;
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = null;
    engine.tick();
    const players = new Map<string | null, PlayerView>();
    const book = new MineBook(engine);
    let screen: ScreenView | null = null;
    const screenOnce = () => (screen ??= screenView(engine));
    let screenJson: string | null = null;
    // 장면을 먼저 보내야 휴대폰이 새 장면과 내 것을 같은 순간에 맞춰 그립니다.
    flushLive(screenOnce);
    for (const raw of io.of('/').sockets.values()) {
      const socket = raw as unknown as AppSocket;
      if (socket.data.role === 'screen') {
        screenJson ??= JSON.stringify(screenOnce());
        emitIfChanged(socket, screenJson);
      } else {
        send(socket, players, book);
      }
    }
    planWake();
  }

  /** 휴대폰 중계: 장면은 바뀌면 바로, 인원 수는 TALLY_MS에 한 번까지만 */
  function flushLive(screenOnce: () => ScreenView) {
    const on = isLiveOn(engine);
    const nextLive = on ? JSON.stringify(liveView(engine, screenOnce())) : 'null';
    const nextTally = on ? JSON.stringify(liveTally(screenOnce())) : 'null';
    const changed = nextLive !== live;
    if (changed) {
      live = nextLive;
      io.to(LIVE_ROOM).emit('live', live);
    }
    if (nextTally === tally) return;
    const wait = tallyAt + TALLY_MS - Date.now();
    if (!changed && wait > 0) {
      tallyTimer ??= setTimeout(() => {
        tallyTimer = null;
        if (!closed) flushLive(() => screenView(engine));
      }, wait);
      return;
    }
    tally = nextTally;
    tallyAt = Date.now();
    io.to(LIVE_ROOM).emit('tally', tally);
  }

  function send(socket: AppSocket, players: Map<string | null, PlayerView>, book: MineBook) {
    if (socket.data.role === 'admin') return emitIfChanged(socket, JSON.stringify(adminView(engine, socket.data.clientId)));
    if (socket.data.role === 'screen') return emitIfChanged(socket, JSON.stringify(screenView(engine)));
    const token = socket.data.token;
    let view = players.get(token);
    if (!view) {
      view = playerView(engine, token, book);
      players.set(token, view);
    }
    emitIfChanged(socket, JSON.stringify(view));
  }

  function emitIfChanged(socket: AppSocket, json: string) {
    if (socket.data.last === json) return;
    socket.data.last = json;
    // now는 매번 달라지므로 비교에서 빼고, 보낼 때만 붙입니다. 이미 만든 JSON을 그대로 보내 두 번 직렬화하지 않습니다(받는 쪽은 Envelope 문자열).
    socket.emit('view', `{"now":${engine.now()},"view":${json}}`);
  }

  /** 응답과 화면을 다 보낸 뒤 한가할 때 다음 계산을 미리 해 둡니다(마라톤 참가 마감 → 출발) */
  function prepareSoon() {
    if (closed || prepareTimer) return;
    prepareTimer = setTimeout(() => {
      prepareTimer = null;
      if (closed) return;
      engine.prepare();
      warmRaceFile(engine);
    }, PREPARE_MS);
  }

  /** 마감 · 공개처럼 시간이 되면 일어나는 일에 맞춰 다시 깨어납니다 */
  function planWake() {
    if (wakeTimer) clearTimeout(wakeTimer);
    wakeTimer = null;
    // 연출이 끝나 관리자 다음 동작이 풀리는 시각에도 관리자 화면을 다시 보냅니다.
    const busyUntil = engine.current()?.busyUntil ?? 0;
    const times = [engine.nextTransitionAt(), nextScreenGate(engine), busyUntil > engine.now() ? busyUntil : null].filter(
      (t): t is number => t !== null,
    );
    if (!times.length) return;
    const delay = Math.max(0, Math.min(...times) - engine.now()) + 15;
    wakeTimer = setTimeout(flush, Math.min(delay, 60_000));
  }

  return {
    flush,
    close() {
      closed = true;
      unsubscribe();
      if (flushTimer) clearTimeout(flushTimer);
      if (wakeTimer) clearTimeout(wakeTimer);
      if (prepareTimer) clearTimeout(prepareTimer);
      if (tallyTimer) clearTimeout(tallyTimer);
    },
  };
}

function reply(ack: unknown, payload: Ack | number) {
  if (typeof ack === 'function') ack(payload);
}
