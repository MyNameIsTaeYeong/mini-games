// 실시간 통신(Socket.IO). 접속할 때 역할을 확인하고, 상태가 바뀌면 소켓마다 자기 뷰를 다시 계산해 바뀐 경우에만 보냅니다.
import { timingSafeEqual } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import type { Ack, PlayerView } from '../shared/types.ts';
import type { Engine } from './engine.ts';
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

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function attachRealtime(io: Server, engine: Engine, adminKey: string): { flush(): void; close(): void } {
  let flushTimer: NodeJS.Timeout | null = null;
  let wakeTimer: NodeJS.Timeout | null = null;
  let prepareTimer: NodeJS.Timeout | null = null;
  let closed = false;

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
    next();
  });

  io.on('connection', (raw) => {
    const socket = raw as unknown as AppSocket;
    socket.on('time', (_: unknown, ack: unknown) => reply(ack, engine.now()));

    if (socket.data.role === 'player') {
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
    send(socket, new Map());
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
    let screenJson: string | null = null;
    for (const raw of io.of('/').sockets.values()) {
      const socket = raw as unknown as AppSocket;
      if (socket.data.role === 'screen') {
        screenJson ??= JSON.stringify(screenView(engine));
        emitIfChanged(socket, screenJson);
      } else {
        send(socket, players);
      }
    }
    planWake();
  }

  function send(socket: AppSocket, players: Map<string | null, PlayerView>) {
    if (socket.data.role === 'admin') return emitIfChanged(socket, JSON.stringify(adminView(engine, socket.data.clientId)));
    if (socket.data.role === 'screen') return emitIfChanged(socket, JSON.stringify(screenView(engine)));
    const token = socket.data.token;
    let view = players.get(token);
    if (!view) {
      view = playerView(engine, token);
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
      if (!closed) engine.prepare();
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
    },
  };
}

function reply(ack: unknown, payload: Ack | number) {
  if (typeof ack === 'function') ack(payload);
}
