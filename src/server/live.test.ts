// 휴대폰 중계(파티 경품추첨 버전) 테스트: 송년회 버전에는 아무것도 보내지 않고, 파티 버전에서도 앞 화면에 공개되기 전의 결과는 담지 않습니다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import type { AddressInfo } from 'node:net';
import { io, type Socket } from 'socket.io-client';
import { DOOR, LUPI, MARATHON, NSEC, PLANE, lupiCellTiming, nsecRowOffset } from '../shared/timing.ts';
import type { Ack, AdminCommand, DoorRound, LiveLupi, LiveMarathon, LiveTally, LiveView, LupiRound, MarathonRound, MyRound, NsecRound, PlaneRound, PlayerAction, RaceFile } from '../shared/types.ts';
import { createApp } from './app.ts';
import { joinCodeFor } from './joinCode.ts';
import { Store } from './db.ts';
import { Engine } from './engine.ts';
import { isLiveOn, liveTally, liveView, raceFile, warmRaceFile } from './live.ts';
import { nextScreenGate, playerView, screenView } from './views.ts';

// 이 파일의 엔진은 송년회 버전으로 시작합니다(서버 기본은 파티 경품추첨). 파티 버전은 테스트에서 설정으로 바꿔요.
process.env.EVENT_EDITION = 'yearend';

type My<G extends MyRound['game']> = Extract<MyRound, { game: G }>;

function setup(edition: 'party' | 'yearend' = 'party') {
  let t = Date.UTC(2026, 11, 19, 10, 0, 0);
  const engine = new Engine(new Store(':memory:'), { now: () => t });
  engine.adminConnected('admin');
  let n = 0;
  const cmd = (c: AdminCommand) => {
    const ack = engine.admin('admin', { id: `c${++n}`, rev: engine.data.flowRev, cmd: c });
    if (!ack.ok) throw new Error(`${c.type}: ${ack.error}`);
  };
  if (edition === 'party') cmd({ type: 'settings.update', patch: { edition } });
  return {
    engine,
    cmd,
    enter(count: number) {
      return Array.from({ length: count }, (_, i) => {
        const ack = engine.player(null, { type: 'enter', name: `참가자${i + 1}` });
        assert.ok(ack.ok);
        return ack.data!.token!;
      });
    },
    act(token: string, a: PlayerAction) {
      const ack = engine.player(token, a);
      assert.ok(ack.ok, ack.ok ? '' : ack.error);
    },
    advance(ms: number) {
      t += ms;
      engine.tick();
    },
    now: () => t,
    idOf: (token: string) => engine.participantByToken(token)!.id,
    round: <R>() => engine.current() as R,
    mine: (token: string) => playerView(engine, token).mine!,
    my: <G extends MyRound['game']>(token: string) => playerView(engine, token).mine!.round as My<G>,
    live: () => liveView(engine, screenView(engine)),
  };
}

const joinAll = (s: ReturnType<typeof setup>, tokens: string[]) => {
  const no = s.round<{ no: number }>().no;
  for (const tk of tokens) s.act(tk, { type: 'join', roundNo: no });
};

test('휴대폰 중계는 파티 버전에서만: 송년회 버전과 송년회 때 시작한 게임에는 내 것도 경기 파일도 없다', () => {
  const s = setup('yearend');
  const tokens = s.enter(6);
  assert.equal(isLiveOn(s.engine), false);
  assert.equal('mine' in playerView(s.engine, tokens[0]), false);
  s.cmd({ type: 'round.create', prizeId: 'p1' });
  s.cmd({ type: 'entry.open' });
  joinAll(s, tokens);
  s.cmd({ type: 'entry.close' });
  // 게임 중에 파티 버전으로 바꿔도 이미 시작한 게임은 예전 화면 그대로
  s.cmd({ type: 'settings.update', patch: { edition: 'party' } });
  assert.equal(isLiveOn(s.engine), false);
  s.cmd({ type: 'marathon.start' });
  const r = s.round<MarathonRound>();
  assert.equal(raceFile(s.engine, `${r.id}-${r.race!.seed}`), null);
  assert.equal('mine' in playerView(s.engine, tokens[0]), false);
  // 게임 화면을 벗어나면 파티 버전 휴대폰(대기)으로
  s.cmd({ type: 'show.idle' });
  assert.equal(isLiveOn(s.engine), true);
  assert.equal(s.mine(tokens[0]).round, null);
});

test('마라톤 중계: 내 줄과 옆 선수, 출발해야 받을 수 있는 경기 파일, 시상대 공개 뒤에만 당첨 · 내 기록', () => {
  const s = setup();
  const tokens = s.enter(30);
  s.cmd({ type: 'round.create', prizeId: 'p1' });
  s.cmd({ type: 'entry.open' });
  joinAll(s, tokens.slice(0, 28));
  let my = s.my<'marathon'>(tokens[9]);
  assert.equal(my.lane, 9);
  assert.deepEqual(my.near.map((p) => p.name), [7, 8, 9, 10, 11, 12, 13].map((i) => `참가자${i}`));
  assert.equal(s.my<'marathon'>(tokens[29]).joined, false);
  assert.deepEqual(liveTally(screenView(s.engine)), { n: 28, of: null });
  s.cmd({ type: 'entry.close' });

  // 출발 전에 미리 계산해 둔 경기는 어디로도 나가지 않음
  s.engine.prepare();
  warmRaceFile(s.engine);
  const seed = s.engine.prepared()!.seed;
  const key = `${s.round<MarathonRound>().id}-${seed}`;
  assert.equal(raceFile(s.engine, key), null);
  assert.equal((s.live().round as LiveMarathon).race, null);

  s.cmd({ type: 'marathon.start' });
  const race = s.round<MarathonRound>().race!;
  assert.equal((s.live().round as LiveMarathon).race!.url, `/api/race/${key}`);
  const file = JSON.parse(gunzipSync(raceFile(s.engine, key)!.gz).toString()) as RaceFile;
  assert.equal(file.names.length, 28);
  assert.equal(file.names[9], '참가자10');
  assert.deepEqual(file.runners.map((x) => x.place), race.runners.map((x) => x.place));
  // 장면과 내 것에는 순위 · 타임라인이 통째로 실리지 않음(180명에게 되풀이해 보내는 것이라 가벼워야 함)
  assert.ok(JSON.stringify(s.live()).length < 1500);
  my = s.my<'marathon'>(tokens[9]);
  assert.deepEqual({ near: my.near, award: my.award }, { near: [], award: null });

  s.advance(MARATHON.countdownMs + race.durationMs + 10);
  const order = [...race.runners].sort((a, b) => a.place - b.place).map((x) => x.id);
  const first = tokens.find((tk) => s.idOf(tk) === order[0])!;
  const last = tokens.find((tk) => s.idOf(tk) === order[27])!;
  assert.equal(s.round<MarathonRound>().stage, 'finished');
  assert.equal(s.my<'marathon'>(first).award, null); // 시상대 공개 전
  s.cmd({ type: 'marathon.result' });
  assert.equal(s.my<'marathon'>(first).award, 'win');
  assert.equal(s.my<'marathon'>(last).award, null);
  assert.deepEqual(s.mine(first).prizes.map((p) => p.id), ['p1']);

  // 대기 화면으로 돌아가면 내 기록이 남음(시상 연출이 끝난 뒤)
  s.cmd({ type: 'show.idle' });
  assert.deepEqual(s.mine(last).records, []);
  s.advance(MARATHON.resultMs + 10);
  assert.equal(s.mine(last).records![0].main, '28위');
  assert.equal(s.mine(first).records![0].award, 'win');
  assert.deepEqual(s.mine(tokens[29]).records, []); // 참가하지 않은 사람
});

test('정확히 N초 중계: 순위표에 든 사람의 순위 · 당첨은 앞 화면에 그 줄이 나올 때까지 비밀', () => {
  const s = setup();
  s.cmd({ type: 'prize.update', id: 'p3', quantity: 3 });
  s.cmd({ type: 'prize.plan', id: 'p3', plan: [{ targetMs: 5000, practice: false, winners: 2 }] });
  const tokens = s.enter(14);
  s.cmd({ type: 'round.create', prizeId: 'p3' });
  s.cmd({ type: 'entry.open' });
  joinAll(s, tokens);
  s.cmd({ type: 'entry.close' });
  s.cmd({ type: 'nsec.start' });
  const no = s.round<NsecRound>().no;
  s.advance(NSEC.countdownMs + 8000);
  // 참가자 1이 가장 정확, 뒤로 갈수록 오차가 큼. 마지막 사람은 화면을 벗어나 무효
  tokens.slice(0, 13).forEach((tk, i) => s.act(tk, { type: 'nsec', roundNo: no, ms: 5000 + i * 20, status: 'ok' }));
  assert.deepEqual(liveTally(screenView(s.engine)), { n: 13, of: 14 });
  s.act(tokens[13], { type: 'nsec', roundNo: no, ms: null, status: 'hidden' });
  assert.equal(s.round<NsecRound>().stage, 'closed');
  assert.deepEqual(s.my<'nsec'>(tokens[0]).record, { ms: 5000, status: 'ok' });
  assert.equal(s.my<'nsec'>(tokens[0]).rank, 0);

  s.cmd({ type: 'nsec.reveal' });
  s.advance(1);
  // 표 밖(11위부터)은 바로, 표에 든 사람은 “들었다”까지만
  assert.deepEqual([s.my<'nsec'>(tokens[11]).rank, s.my<'nsec'>(tokens[11]).ranked], [12, 13]);
  for (const i of [0, 1, 4]) {
    const my = s.my<'nsec'>(tokens[i]);
    assert.deepEqual({ rank: my.rank, pos: my.pos, top: my.top, award: my.award }, { rank: 0, pos: -1, top: true, award: null });
    assert.deepEqual(s.mine(tokens[i]).prizes, []); // 당첨 기록은 공개를 시작할 때 남지만 휴대폰에는 아직
  }
  // 10위는 가장 먼저 공개됨
  assert.equal(s.my<'nsec'>(tokens[9]).rank, 10);
  // 2위까지 나왔지만 1위가 남았으면 2위의 당첨은 아직
  s.advance(nsecRowOffset(8, 10));
  assert.deepEqual([s.my<'nsec'>(tokens[1]).rank, s.my<'nsec'>(tokens[1]).award], [2, null]);
  assert.equal(s.my<'nsec'>(tokens[0]).rank, 0);
  s.advance(nsecRowOffset(9, 10) - nsecRowOffset(8, 10));
  assert.deepEqual([s.my<'nsec'>(tokens[0]).rank, s.my<'nsec'>(tokens[0]).award], [1, 'win']);
  assert.equal(s.my<'nsec'>(tokens[1]).award, 'win');
  assert.equal(s.my<'nsec'>(tokens[2]).award, null);
  assert.deepEqual(s.mine(tokens[0]).prizes.map((p) => p.id), ['p3']);
  s.advance(5000);
  s.cmd({ type: 'show.idle' });
  assert.equal(s.mine(tokens[2]).records![0].main, '5.040초');
  assert.equal(s.mine(tokens[13]).records![0].main, '무효');
});

test('정확히 N초 중계: 1위가 이미 받은 사람이면 다음 순위의 당첨은 앞 화면에서 상품이 넘어가는 순간에', () => {
  const s = setup();
  s.cmd({ type: 'prize.update', id: 'p3', quantity: 5 });
  s.cmd({ type: 'prize.plan', id: 'p3', plan: [1, 2, 2].map((winners) => ({ targetMs: 5000, practice: false, winners })) });
  const tokens = s.enter(8);
  // order: 오차가 작은 순서(참가자 번호 - 1). 공개를 시작하고 1위가 나온 순간까지 진행
  const play = (order: number[]) => {
    s.cmd({ type: 'round.create', prizeId: 'p3' });
    s.cmd({ type: 'entry.open' });
    joinAll(s, tokens);
    s.cmd({ type: 'entry.close' });
    s.cmd({ type: 'nsec.start' });
    const no = s.round<NsecRound>().no;
    s.advance(NSEC.countdownMs + 8000);
    order.forEach((who, i) => s.act(tokens[who], { type: 'nsec', roundNo: no, ms: 5000 + i * 20, status: 'ok' }));
    s.cmd({ type: 'nsec.reveal' });
    s.advance(nsecRowOffset(7, 8));
    return s.now();
  };
  const awards = () => tokens.map((tk) => s.my<'nsec'>(tk).award);
  play([0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(awards(), ['win', null, null, null, null, null, null, null]); // 1위가 처음 받으면 바로
  s.advance(5000);

  // 2라운드: 참가자 1이 또 1위 → 상품은 2위 · 3위에게
  let doneAt = play([0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(s.round<NsecRound>().awards!.map((a) => a.kind), ['again', 'win', 'win']);
  assert.ok(awards().every((a) => a === null));
  assert.deepEqual(s.mine(tokens[1]).prizes, []);
  assert.equal(nextScreenGate(s.engine), doneAt + NSEC.giftMs); // 그 순간마다 휴대폰으로 다시 보냄
  s.advance(NSEC.giftMs);
  assert.deepEqual(awards().slice(0, 4), ['again', null, null, null]);
  assert.equal(nextScreenGate(s.engine), doneAt + NSEC.passMs);
  s.advance(NSEC.passMs - NSEC.giftMs - 1);
  assert.equal(s.my<'nsec'>(tokens[1]).award, null);
  s.advance(1);
  assert.deepEqual(awards().slice(0, 4), ['again', 'win', 'win', null]);
  assert.deepEqual([s.mine(tokens[0]).prizes.length, s.mine(tokens[1]).prizes.length], [1, 1]);
  s.advance(5000);

  // 3라운드: 1위는 처음 받고, 이미 받은 사람은 2위 → 1위 · 3위는 바로 당첨
  doneAt = play([5, 0, 6, 1, 2, 3, 4, 7]);
  assert.deepEqual([s.my<'nsec'>(tokens[5]).award, s.my<'nsec'>(tokens[0]).award, s.my<'nsec'>(tokens[6]).award], ['win', null, 'win']);
  s.advance(NSEC.giftMs);
  assert.equal(s.my<'nsec'>(tokens[0]).award, 'again');
  assert.equal(new Set(s.engine.data.wins.map((w) => w.participantId)).size, 5);
});

test('숫자 심리전 중계: 두근두근이 끝나기 전에는 인원 · 당첨이 장면에도 내 것에도 없고, 못 간 숫자는 전체 공개 뒤에', () => {
  const s = setup();
  const tokens = s.enter(6);
  s.cmd({ type: 'round.create', prizeId: 'p4' });
  s.cmd({ type: 'entry.open' });
  const no = s.round<LupiRound>().no;
  // 1은 둘이 겹치고 2가 당첨, 9는 혼자 썼지만 아까운 숫자
  ['1', '1', '2', '9', '9', '12'].forEach((value, i) => s.act(tokens[i], { type: 'lupi', roundNo: no, sub: 1, value }));
  assert.equal(s.my<'lupi'>(tokens[2]).value, '2');
  s.cmd({ type: 'lupi.close' });
  s.cmd({ type: 'lupi.reveal' });
  const cell = () => {
    const r = s.live().round as LiveLupi;
    return r.cells[r.cells.length - 1];
  };
  // 첫 칸(2명): 이름이 나오기 전에는 1명 칸과 똑같이 보임
  assert.deepEqual([cell().count, cell().names, cell().win], [1, null, false]);
  assert.equal(s.my<'lupi'>(tokens[0]).result, null);
  s.advance(lupiCellTiming(2, false, false).nameIn);
  assert.equal(cell().count, 2);
  assert.deepEqual(s.my<'lupi'>(tokens[0]).result, { count: 2, kind: 'dup' });

  // 둘째 칸이 당첨: 서버 단계는 이미 done이지만 이름이 나올 때까지 비밀
  s.advance(lupiCellTiming(2, false, false).total - lupiCellTiming(2, false, false).nameIn);
  assert.equal(s.round<LupiRound>().stage, 'done');
  assert.deepEqual([cell().count, cell().win, cell().winNo], [1, false, 0]);
  assert.deepEqual([s.my<'lupi'>(tokens[2]).result, s.my<'lupi'>(tokens[2]).award, s.mine(tokens[2]).prizes.length], [null, null, 0]);
  s.advance(lupiCellTiming(1, true, false).nameIn);
  assert.equal(cell().win, true);
  assert.deepEqual([s.my<'lupi'>(tokens[2]).result!.kind, s.my<'lupi'>(tokens[2]).award], ['win', 'win']);
  assert.equal(s.mine(tokens[2]).prizes.length, 1);

  // 12를 혼자 썼다는 건 전체 숫자를 공개해야 알 수 있음
  assert.equal(s.my<'lupi'>(tokens[5]).result, null);
  s.advance(LUPI.holdMs + 10);
  s.cmd({ type: 'lupi.board', show: true });
  assert.deepEqual(s.my<'lupi'>(tokens[5]).result, { count: 1, kind: 'unique' });
  assert.deepEqual(s.my<'lupi'>(tokens[3]).result, { count: 2, kind: 'dup' });
});

test('숫자 심리전 중계: 랜덤 추첨은 이름이 멈춘 뒤에 뽑힌 사람에게만 당첨', () => {
  const s = setup();
  const tokens = s.enter(4);
  s.cmd({ type: 'round.create', prizeId: 'p4' });
  s.cmd({ type: 'entry.open' });
  const no = s.round<LupiRound>().no;
  for (const tk of tokens) s.act(tk, { type: 'lupi', roundNo: no, sub: 1, value: '1' });
  s.cmd({ type: 'lupi.close' });
  s.cmd({ type: 'lupi.reveal' });
  s.advance(lupiCellTiming(4, false, false).total + LUPI.drawGapMs);
  const sub = s.round<LupiRound>().subs[0];
  assert.equal(sub.drawn!.length, 1);
  assert.ok(tokens.every((tk) => s.my<'lupi'>(tk).award === null && s.mine(tk).prizes.length === 0));
  s.advance(LUPI.drawSpinMs);
  assert.deepEqual(tokens.filter((tk) => s.my<'lupi'>(tk).award === 'win').map(s.idOf), sub.drawn);
});

test('소수의 문 중계: 응답이 마감돼도 집계 공개 전에는 탈락을 알리지 않는다', () => {
  const s = setup();
  s.cmd({ type: 'prize.add', name: '문 경품', quantity: 2, game: 'door' });
  const prizeId = s.engine.data.prizes.find((p) => p.game === 'door')!.id;
  const tokens = s.enter(9);
  s.cmd({ type: 'round.create', prizeId });
  s.cmd({ type: 'entry.open' });
  joinAll(s, tokens);
  s.cmd({ type: 'entry.close' });
  s.cmd({ type: 'door.ask' });
  const no = s.round<DoorRound>().no;
  tokens.forEach((tk, i) => s.act(tk, { type: 'door', roundNo: no, q: 0, choice: i < 3 ? 'A' : 'B' }));
  s.advance(s.round<DoorRound>().timeLimitSec * 1000 + DOOR.graceMs + 10);
  assert.equal(s.round<DoorRound>().stage, 'closed');
  let my = s.my<'door'>(tokens[8]);
  assert.deepEqual([my.alive, my.outQ, my.choice], [true, 0, 'B']);
  s.cmd({ type: 'door.counts' });
  my = s.my<'door'>(tokens[8]);
  assert.deepEqual([my.alive, my.outQ], [false, 1]);
  assert.equal(s.my<'door'>(tokens[0]).alive, true);
});

test('종이비행기 중계: 내 메시지는 바로, 당첨은 앞 화면에 이름이 나온 뒤에', () => {
  const s = setup();
  s.cmd({ type: 'prize.add', name: '비행기 경품', quantity: 1, game: 'plane' });
  const prizeId = s.engine.data.prizes.find((p) => p.game === 'plane')!.id;
  const tokens = s.enter(9);
  s.cmd({ type: 'round.create', prizeId });
  s.cmd({ type: 'entry.open' });
  const no = s.round<PlaneRound>().no;
  tokens.forEach((tk, i) => s.act(tk, { type: 'plane', roundNo: no, text: `안녕 ${i}` }));
  assert.equal(s.my<'plane'>(tokens[3]).message!.text, '안녕 3');
  const tally = liveTally(screenView(s.engine));
  assert.equal(tally.n, 9);
  assert.deepEqual(tally.recent!.map((m) => m.text), [3, 4, 5, 6, 7, 8].map((i) => `안녕 ${i}`));
  s.cmd({ type: 'plane.close' });
  s.cmd({ type: 'plane.draw' });
  const who = tokens.find((tk) => s.idOf(tk) === s.round<PlaneRound>().draws[0].participantId)!;
  s.advance(PLANE.revealDelayMs + 10);
  assert.deepEqual([s.my<'plane'>(who).award, s.mine(who).prizes.length], [null, 0]);
  s.advance(PLANE.nameDelayMs);
  assert.deepEqual([s.my<'plane'>(who).award, s.mine(who).prizes.length], ['win', 1]);
});

// ───────── 실제 서버로

async function server(t: test.TestContext) {
  let now = Date.UTC(2026, 11, 19, 10, 0, 0);
  const app = await createApp({ adminKey: 'k', dbFile: ':memory:', now: () => now });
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
  const admin = open({ role: 'admin', key: 'k', clientId: 'mc' });
  let rev = 0;
  admin.on('view', (raw: string) => (rev = JSON.parse(raw).view.flowRev));
  await new Promise((resolve) => admin.once('view', resolve));
  let n = 0;
  return {
    url,
    open,
    cmd: async (c: AdminCommand) => {
      const ack: Ack = await admin.emitWithAck('cmd', { id: `c${++n}`, rev, cmd: c });
      assert.ok(ack.ok, ack.ok ? '' : ack.error);
    },
    advance(ms: number) {
      now += ms;
      app.realtime.flush();
    },
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test('휴대폰 중계 통신: 파티 버전이면 장면을 함께 보내고 인원은 묶어서, 송년회로 되돌리면 거둬들인다', async (t) => {
  const s = await server(t);
  const players = await Promise.all(
    Array.from({ length: 40 }, async (_, i) => {
      const socket = s.open({ role: 'player', token: null, code: joinCodeFor('k') });
      const got = { live: null as LiveView | null, tally: null as LiveTally | null, lives: 0, tallies: 0 };
      socket.on('live', (raw: string) => ((got.live = JSON.parse(raw)), got.lives++));
      socket.on('tally', (raw: string) => ((got.tally = JSON.parse(raw)), got.tallies++));
      await new Promise((resolve) => socket.once('view', resolve));
      const ack: Ack<{ token: string }> = await socket.emitWithAck('act', { type: 'enter', name: `참가자${i + 1}` });
      return { socket, got, token: ack.ok ? ack.data!.token : '' };
    }),
  );
  await sleep(250);
  assert.ok(players.every((p) => p.got.lives === 0)); // 송년회 버전에서는 아무것도 보내지 않음

  await s.cmd({ type: 'settings.update', patch: { edition: 'party' } });
  await s.cmd({ type: 'round.create', prizeId: 'p1' });
  await s.cmd({ type: 'entry.open' });
  await sleep(50);
  assert.ok(players.every((p) => p.got.live?.round?.stage === 'entry'));
  // 마흔 명이 1초 동안 하나씩 참가해도 인원은 몇 번만 다시 옴
  const before = players[0].got.tallies;
  for (const p of players) {
    void p.socket.emitWithAck('act', { type: 'join', roundNo: p.got.live!.round!.no });
    await sleep(25);
  }
  for (let i = 0; i < 80 && players[0].got.tally?.n !== 40; i++) await sleep(25); // 마지막 묶음은 늦어도 1초 뒤
  assert.deepEqual(players[0].got.tally, { n: 40, of: null });
  assert.ok(players[0].got.tallies - before <= 5, `인원을 ${players[0].got.tallies - before}번 보냄`);

  await s.cmd({ type: 'entry.close' });
  await s.cmd({ type: 'marathon.start' });
  await sleep(50);
  const race = (players[5].got.live!.round as LiveMarathon).race!;
  const res = await fetch(s.url + race.url);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-encoding'), 'gzip');
  assert.equal(((await res.json()) as RaceFile).names.length, 40);
  assert.equal((await fetch(`${s.url}/api/race/r1-1`)).status, 404);

  // 새로고침한 휴대폰도 지금 장면을 바로 받음
  const again = s.open({ role: 'player', token: players[3].token });
  const live = await new Promise<string>((resolve) => again.once('live', resolve));
  assert.equal((JSON.parse(live) as LiveView).round!.stage, 'racing');

  await s.cmd({ type: 'settings.update', patch: { edition: 'yearend' } });
  await sleep(50);
  assert.ok(players.every((p) => p.got.live === null && p.got.tally === null));
});
