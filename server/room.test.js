// 실제 서버를 띄우고 socket.io 클라이언트로 참가자를 흉내 내는 통합 테스트
const test = require('node:test');
const assert = require('node:assert/strict');
const { io } = require('socket.io-client');
const { createApp } = require('./index');

const HOST_KEY = 'test-key';

test('참가자 100명이 10초 맞추기와 가장 작은 고유 숫자를 끝까지 진행한다', async (t) => {
  const server = await startServer(t);
  const host = server.open({ role: 'host', key: HOST_KEY });
  await waitFor(host, 'state');

  const players = await Promise.all(Array.from({ length: 100 }, (_, i) => joinPlayer(server, i)));
  await waitFor(host, 'stats', (s) => s.connected === 100);

  // --- 10초 맞추기 ---
  host.emit('host:select', { type: 'ten' });
  await waitFor(host, 'state', (s) => s.phase === 'intro');
  const tenStarted = players.map((p) => waitFor(p, 'state', (s) => s.phase === 'playing'));
  host.emit('host:start');
  const tenStates = await Promise.all(tenStarted);

  // i번째 참가자는 카운트다운이 끝나고 (200 + 5i)ms 뒤에 STOP을 누른다 → 가장 늦게 누른 100번째가 10초에 가장 가깝다
  tenStates.forEach((s, i) => {
    const ms = 200 + i * 5;
    setTimeout(() => players[i].emit('ten:stop', { round: s.round, ms }), s.config.ten.countdownMs + ms);
  });
  const ten = (await waitFor(host, 'state', (s) => s.phase === 'results', 10_000)).results;
  assert.equal(ten.ranking.length, 100);
  assert.equal(ten.missing.length, 0);
  assert.equal(ten.ranking[0].nickname, '참가자100');
  assert.equal(ten.ranking[0].ms, 695);

  // --- 가장 작은 고유 숫자 ---
  host.emit('host:select', { type: 'lupi' });
  await waitFor(host, 'state', (s) => s.phase === 'intro');
  const lupiStarted = players.map((p) => waitFor(p, 'state', (s) => s.phase === 'playing'));
  host.emit('host:start');
  const lupiStates = await Promise.all(lupiStarted);

  // 마감 전에 참가자에게 가는 정보에는 다른 사람의 숫자가 없어야 한다
  const playerStats = waitFor(players[0], 'stats');
  // 앞의 50명은 1~25를 두 명씩(모두 겹침), 나머지 50명은 26~75를 한 명씩 → 우승 숫자는 26
  const acks = await Promise.all(
    players.map((p, i) =>
      p.emitWithAck('lupi:submit', { round: lupiStates[i].round, number: i < 50 ? (i % 25) + 1 : i - 24 }),
    ),
  );
  assert.ok(acks.every((a) => a.ok));
  assert.deepEqual(Object.keys(await playerStats).sort(), ['connected', 'participants', 'submitted']);
  assert.equal(lupiStates[0].results, null);

  host.emit('host:end');
  const lupi = (await waitFor(host, 'state', (s) => s.phase === 'results')).results;
  assert.equal(lupi.entries.length, 100);
  assert.equal(lupi.winningNumber, 26);
  assert.equal(lupi.winner.nickname, '참가자51');
});

test('같은 기기로 다시 들어오면 같은 참가자이고, 내보낸 기기는 다시 못 들어온다', async (t) => {
  const server = await startServer(t);
  const host = server.open({ role: 'host', key: HOST_KEY });
  await waitFor(host, 'state');

  const first = server.open({ role: 'player', token: 'same-device' });
  await waitFor(first, 'state');
  await first.emitWithAck('join', { nickname: '민수' });
  first.close();

  const again = server.open({ role: 'player', token: 'same-device' });
  const { me } = await waitFor(again, 'state');
  assert.equal(me.nickname, '민수');

  const other = server.open({ role: 'player', token: 'other-device' });
  await waitFor(other, 'state');
  assert.equal((await other.emitWithAck('join', { nickname: '민수' })).nickname, '민수2');

  const kicked = waitFor(again, 'kicked');
  host.emit('host:kick', { playerId: me.id });
  await kicked;

  const retry = server.open({ role: 'player', token: 'same-device' });
  assert.equal((await waitFor(retry, 'connect_error')).message, 'kicked');
});

test('진행자 키가 틀리면 진행자로 접속할 수 없다', async (t) => {
  const server = await startServer(t);
  const fake = server.open({ role: 'host', key: 'wrong' });
  assert.equal((await waitFor(fake, 'connect_error')).message, 'host-key');
});

test('Render 같은 프록시 뒤에서는 https 참가 주소로 QR을 만들고, 상태 확인 주소가 응답한다', async (t) => {
  const server = await startServer(t);
  const health = await fetch(`${server.url}/healthz`);
  assert.equal(health.status, 200);

  const res = await fetch(`${server.url}/api/join-info`, {
    headers: { 'X-Forwarded-Proto': 'https', 'X-Forwarded-Host': 'mini-games.onrender.com' },
  });
  const info = await res.json();
  assert.equal(info.url, 'https://mini-games.onrender.com');
  assert.match(info.qrSvg, /^<svg/);
});

async function startServer(t) {
  const app = createApp({ hostKey: HOST_KEY });
  await new Promise((resolve) => app.httpServer.listen(0, resolve));
  const url = `http://localhost:${app.httpServer.address().port}`;
  const sockets = [];
  t.after(() => {
    for (const socket of sockets) socket.close();
    app.close();
  });
  return {
    url,
    open(auth) {
      const socket = io(url, { auth, transports: ['websocket'], forceNew: true, reconnection: false });
      sockets.push(socket);
      return socket;
    },
  };
}

async function joinPlayer(server, i) {
  const socket = server.open({ role: 'player', token: `device-${i}` });
  await waitFor(socket, 'state');
  const res = await socket.emitWithAck('join', { nickname: `참가자${i + 1}` });
  assert.equal(res.ok, true);
  return socket;
}

function waitFor(socket, event, predicate = () => true, timeoutMs = 5_000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`'${event}' 이벤트를 기다리다 시간이 초과됐어요`));
    }, timeoutMs);
    function handler(payload) {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    }
    socket.on(event, handler);
  });
}
