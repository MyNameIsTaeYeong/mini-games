// 실제 서버를 띄우고 socket.io 클라이언트 90명 + 관리자 + 발표용 화면으로 확인하는 통합 테스트
import assert from 'node:assert/strict';
import test from 'node:test';
import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import { codeFromPath } from '../shared/joinLink.ts';
import { MARATHON } from '../shared/timing.ts';
import type { Ack, AdminCommand, AdminView, Envelope, PlayerView, ScreenMarathon, ScreenView } from '../shared/types.ts';
import { createApp } from './app.ts';
import { joinCodeFor } from './joinCode.ts';

// 이 파일의 엔진은 송년회 버전으로 시작합니다(서버 기본은 파티 경품추첨). 파티 버전은 테스트에서 설정으로 바꿔요.
process.env.EVENT_EDITION = 'yearend';

const KEY = 'test-admin-key';
const CODE = joinCodeFor(KEY); // 참가 링크(QR)에 들어가는 입장 코드

async function start(t: test.TestContext) {
  let now = Date.UTC(2026, 10, 24, 10, 0, 0);
  const app = await createApp({ adminKey: KEY, dbFile: ':memory:', now: () => now });
  await new Promise<void>((resolve) => app.httpServer.listen(0, resolve));
  const url = `http://localhost:${(app.httpServer.address() as AddressInfo).port}`;
  const sockets: Socket[] = [];
  t.after(async () => {
    for (const s of sockets) s.close();
    await app.close();
    await new Promise((resolve) => app.httpServer.close(resolve));
  });
  const open = (auth: Record<string, unknown>) => {
    const socket = io(url, { auth, transports: ['websocket'], forceNew: true, reconnection: false });
    sockets.push(socket);
    return socket;
  };
  return {
    url,
    app,
    open,
    advance(ms: number) {
      now += ms;
      app.realtime.flush();
    },
  };
}

/** 소켓이 보내는 뷰를 계속 받아 두고, 조건에 맞는 뷰를 기다립니다 */
function watch<V>(socket: Socket) {
  let latest: V | null = null;
  const waiters: { pred: (v: V) => boolean; resolve: (v: V) => void }[] = [];
  socket.on('view', (raw: string) => {
    latest = (JSON.parse(raw) as Envelope<V>).view;
    for (const w of [...waiters]) {
      if (w.pred(latest)) {
        waiters.splice(waiters.indexOf(w), 1);
        w.resolve(latest);
      }
    }
  });
  return {
    get latest() {
      return latest;
    },
    until(pred: (v: V) => boolean, timeoutMs = 5000): Promise<V> {
      if (latest && pred(latest)) return Promise.resolve(latest);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('뷰를 기다리다 시간이 초과됐어요')), timeoutMs);
        waiters.push({ pred, resolve: (v) => (clearTimeout(timer), resolve(v)) });
      });
    },
  };
}

function connectError(socket: Socket): Promise<string> {
  return new Promise((resolve) => socket.once('connect_error', (err) => resolve(err.message)));
}

test('관리자 키 없이는 관리자 · 발표용 화면에 접속할 수 없고, 내보내기도 막힌다', async (t) => {
  const s = await start(t);
  assert.equal(await connectError(s.open({ role: 'admin', key: 'wrong', clientId: 'x' })), 'admin-key');
  assert.equal(await connectError(s.open({ role: 'screen' })), 'admin-key');
  assert.equal((await fetch(`${s.url}/api/backup`)).status, 401);
  assert.equal((await fetch(`${s.url}/api/winners.csv`, { headers: { 'x-admin-key': 'nope' } })).status, 401);
  assert.equal((await fetch(`${s.url}/api/restore`, { method: 'POST' })).status, 401);
  const ok = await fetch(`${s.url}/api/winners.csv`, { headers: { 'x-admin-key': KEY } });
  assert.equal(ok.status, 200);
  const bytes = new Uint8Array(await ok.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]); // 엑셀에서 한글이 깨지지 않게 붙이는 BOM
  assert.ok(new TextDecoder().decode(bytes).startsWith('구분,상품,이름'));
  assert.equal((await fetch(`${s.url}/healthz`)).status, 200);
});

test('입장 코드: 주소만 아는 사람은 접속할 수 없고, 참가 링크로 들어왔거나 이미 입장한 휴대폰만 접속한다', async (t) => {
  const s = await start(t);
  for (const auth of [{}, { code: '' }, { code: 'wrong1' }, { code: null }, { token: 'made-up-token' }]) {
    assert.equal(await connectError(s.open({ role: 'player', token: null, ...auth })), 'join-code');
  }

  // QR로 들어온 휴대폰은 입장할 수 있다(손으로 옮겨 적어 대문자가 섞여도 됨)
  const phone = s.open({ role: 'player', token: null, code: CODE.toUpperCase() });
  await watch<PlayerView>(phone).until((v) => v.kind === 'enter');
  const ack: Ack<{ token: string }> = await phone.emitWithAck('act', { type: 'enter', name: '김민수' });
  assert.ok(ack.ok);

  // 이미 입장했으면 코드 없이 다시 접속해도 같은 참가자
  const back = (await watch<PlayerView>(s.open({ role: 'player', token: ack.data!.token })).until((v) => v.kind === 'lobby')) as { me: { name: string } };
  assert.equal(back.me.name, '김민수');
});

test('입장 코드: 참가 링크는 관리자 키가 있는 발표용 화면만 받고, 키를 바꾸면 예전 링크는 무효가 된다', async (t) => {
  const s = await start(t);
  assert.equal((await fetch(`${s.url}/api/join-info`)).status, 401);
  assert.equal((await fetch(`${s.url}/api/join-info`, { headers: { 'x-admin-key': 'nope' } })).status, 401);
  const res = await fetch(`${s.url}/api/join-info`, { headers: { 'x-admin-key': KEY } });
  assert.equal(res.status, 200);
  const info = (await res.json()) as { url: string; qrSvg: string };
  assert.equal(codeFromPath(new URL(info.url).pathname), CODE);
  assert.ok(info.qrSvg.includes('<svg'));

  // 코드가 휴대폰에 보내는 화면이나 누구나 여는 주소에 섞여 나가지 않는다
  const phone = s.open({ role: 'player', token: null, code: CODE });
  assert.ok(!JSON.stringify(await watch<PlayerView>(phone).until((v) => v.kind === 'enter')).includes(CODE));
  for (const open of ['/', '/healthz', '/admin', '/screen']) assert.ok(!(await (await fetch(s.url + open)).text()).includes(CODE));

  assert.equal(joinCodeFor(KEY), CODE); // 서버가 다시 시작돼도 같은 코드
  assert.notEqual(joinCodeFor(`${KEY}2`), CODE);
});

test('90명이 동시에 입장해 마라톤을 끝까지 진행하고, 휴대폰은 결과를 받지 않는다', async (t) => {
  const s = await start(t);
  const admin = s.open({ role: 'admin', key: KEY, clientId: 'mc' });
  const adminViews = watch<AdminView>(admin);
  const screen = s.open({ role: 'screen', key: KEY });
  const screenViews = watch<ScreenView>(screen);
  await adminViews.until((v) => v.control.mine);

  // 90명 입장
  const players = await Promise.all(
    Array.from({ length: 90 }, async (_, i) => {
      const socket = s.open({ role: 'player', token: null, code: CODE });
      const views = watch<PlayerView>(socket);
      await views.until((v) => v.kind === 'enter');
      const ack: Ack<{ token: string }> = await socket.emitWithAck('act', { type: 'enter', name: `참가자${i + 1}` });
      assert.ok(ack.ok);
      await views.until((v) => v.kind === 'lobby');
      return { socket, views, token: ack.data!.token };
    }),
  );
  await adminViews.until((v) => v.stats.connected === 90);
  assert.equal((await screenViews.until((v) => v.connected === 90)).connected, 90);

  let n = 0;
  const cmd = async (c: AdminCommand) => {
    const ack: Ack = await admin.emitWithAck('cmd', { id: `c${++n}`, rev: adminViews.latest!.flowRev, cmd: c });
    assert.ok(ack.ok, !ack.ok ? ack.error : '');
    s.app.realtime.flush();
  };

  await cmd({ type: 'show.prize', prizeId: 'p1' });
  await screenViews.until((v) => v.view === 'prize' && v.prize?.id === 'p1');
  await cmd({ type: 'round.create', prizeId: 'p1' });
  await cmd({ type: 'entry.open' });
  const join = await Promise.all(players.map((p) => p.views.until((v) => v.kind === 'join')));
  const roundNo = (join[0] as { roundNo: number }).roundNo;
  await Promise.all(players.map((p) => p.socket.emitWithAck('act', { type: 'join', roundNo })));
  // 참가 순서대로 발표용 화면 출발선에 등장
  const entry = await screenViews.until((v) => (v.round as ScreenMarathon | null)?.runners.length === 90);
  assert.equal((entry.round as ScreenMarathon).race, null);
  await Promise.all(players.map((p) => p.views.until((v) => v.kind === 'done')));
  await adminViews.until((v) => v.round?.entrants.length === 90);
  await cmd({ type: 'entry.close' });
  await cmd({ type: 'marathon.start' });
  const racing = await screenViews.until((v) => (v.round as ScreenMarathon | null)?.stage === 'racing');
  const race = (racing.round as ScreenMarathon).race!;
  assert.equal(race.runners.length, 90);
  await Promise.all(players.map((p) => p.views.until((v) => v.kind === 'playing')));

  s.advance(MARATHON.countdownMs + race.durationMs + 50);
  await adminViews.until((v) => v.round?.stage === 'finished');
  await cmd({ type: 'marathon.result' });
  const result = await screenViews.until((v) => (v.round as ScreenMarathon | null)?.stage === 'result');
  const awards = (result.round as ScreenMarathon).awards!;
  assert.equal(awards.filter((a) => a.kind === 'win').length, 3); // 1차 마라톤 상품 3개
  const order = [...race.runners].sort((a, b) => a.place - b.place).map((r) => r.id);
  assert.deepEqual(awards.map((a) => a.id), order.slice(0, 3));

  // 휴대폰은 다시 대기 화면, 받은 뷰 어디에도 결과 정보가 없다
  await Promise.all(players.map((p) => p.views.until((v) => v.kind === 'lobby')));
  for (const p of players) assert.ok(!/award|race|place|rank/.test(JSON.stringify(p.views.latest)));

  // 새로고침(재접속)하면 같은 참가자
  const again = s.open({ role: 'player', token: players[7].token });
  const lobby = (await watch<PlayerView>(again).until((v) => v.kind === 'lobby')) as { me: { name: string } };
  assert.equal(lobby.me.name, '참가자8');

  // 당첨 결과 CSV
  const csv = await (await fetch(`${s.url}/api/winners.csv`, { headers: { 'x-admin-key': KEY } })).text();
  assert.equal(csv.trim().split('\r\n').length, 4); // 머리글 + 당첨 3건
});
