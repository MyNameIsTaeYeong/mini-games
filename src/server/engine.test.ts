// 엔진 통합 테스트: 가짜 시계로 시간을 앞당기며 행사 전체 흐름과 완료 기준을 확인합니다.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { RESET_PHRASE, defaultNsecPlan } from '../shared/games.ts';
import { CARDS, DOOR, LUPI, MARATHON, NSEC, PLANE, lupiCellTiming } from '../shared/timing.ts';
import type { AdminCommand, DoorRound, LupiRound, MarathonRound, NsecRound, PlaneRound, PlayerAction, ScreenNsec } from '../shared/types.ts';
import { Store } from './db.ts';
import { Engine } from './engine.ts';
import { defaultPrizes } from './seed.ts';
import { adminView, playerView, screenView } from './views.ts';

// 이 파일의 엔진은 송년회 버전으로 시작합니다(서버 기본은 파티 경품추첨). 파티 버전은 테스트에서 설정으로 바꿔요.
process.env.EVENT_EDITION = 'yearend';

function setup(file = ':memory:') {
  let t = Date.UTC(2026, 10, 24, 10, 0, 0);
  const store = new Store(file);
  const engine = new Engine(store, { now: () => t });
  engine.adminConnected('admin');
  let n = 0;
  const run = (cmd: AdminCommand) => engine.admin('admin', { id: `c${++n}`, rev: engine.data.flowRev, cmd });
  const cmd = (c: AdminCommand) => {
    const ack = run(c);
    if (!ack.ok) throw new Error(`${c.type}: ${ack.error}`);
    return ack.data;
  };
  const players: string[] = [];
  const enter = (name: string) => {
    const ack = engine.player(null, { type: 'enter', name });
    assert.ok(ack.ok, !ack.ok ? ack.error : '');
    players.push(ack.data!.token!);
    return ack.data!.token!;
  };
  const act = (token: string, a: PlayerAction) => engine.player(token, a);
  const advance = (ms: number) => {
    t += ms;
    engine.tick();
  };
  const idOf = (token: string) => engine.participantByToken(token)!.id;
  const round = <R>() => engine.current() as R;
  return { engine, store, cmd, run, enter, act, advance, idOf, round, players, now: () => t };
}

function seedPlayers(s: ReturnType<typeof setup>, count: number) {
  return Array.from({ length: count }, (_, i) => s.enter(`참가자${i + 1}`));
}

// ───────── 입장 · 재접속 · 이름

test('입장: 같은 이름도 들어오고 관리자 화면에 중복 표시, 토큰으로 같은 참가자 복귀, 이름 정정', () => {
  const s = setup();
  const a = s.enter('김민수');
  const b = s.enter('김 민수'); // 띄어쓰기만 다른 같은 이름
  s.enter('이영희');
  let admin = adminView(s.engine, 'admin');
  assert.deepEqual(admin.participants.map((p) => p.dup), [true, true, false]);
  // 같은 토큰 = 같은 참가자
  assert.equal(playerView(s.engine, a).kind, 'lobby');
  assert.equal((playerView(s.engine, a) as { me: { name: string } }).me.name, '김민수');
  // 이름 정정 후 중복 해소, 발표용 화면 이름도 바뀜
  assert.ok(s.act(b, { type: 'rename', name: '김민수B' }).ok);
  admin = adminView(s.engine, 'admin');
  assert.deepEqual(admin.participants.map((p) => p.dup), [false, false, false]);
  assert.ok(s.engine.recentLogs.some((l) => l.kind === 'rename' && l.text.includes('김 민수 → 김민수B')));
  // 잘못된 이름
  assert.equal(s.engine.player(null, { type: 'enter', name: '   ' }).ok, false);
  assert.equal(s.engine.player(null, { type: 'enter', name: '가'.repeat(21) }).ok, false);
  // 없는 토큰은 입장 화면
  assert.equal(playerView(s.engine, 'nope').kind, 'enter');
});

// ───────── 마라톤 + 당첨 기록 + 수량

test('마라톤: 참가 마감 후 참가 불가, 1~3위 당첨(1차 3개), 수량 차감, 휴대폰에는 결과 없음', () => {
  const s = setup();
  const tokens = seedPlayers(s, 20);
  s.cmd({ type: 'show.prize', prizeId: 'p1' });
  assert.equal(screenView(s.engine).view, 'prize');
  s.cmd({ type: 'round.create', prizeId: 'p1' });
  s.cmd({ type: 'entry.open' });
  const r = s.round<MarathonRound>();
  for (const tk of tokens.slice(0, 18)) assert.ok(s.act(tk, { type: 'join', roundNo: r.no }).ok);
  assert.equal(playerView(s.engine, tokens[0]).kind, 'done');
  assert.equal(playerView(s.engine, tokens[19]).kind, 'join');
  // 참가 순서대로 화면에 등장
  const sv = screenView(s.engine).round as { runners: { name: string }[] };
  assert.deepEqual(sv.runners.slice(0, 3).map((x) => x.name), ['참가자1', '참가자2', '참가자3']);
  s.cmd({ type: 'entry.close' });
  const late = s.act(tokens[19], { type: 'join', roundNo: r.no });
  assert.equal(late.ok, false);
  assert.equal(playerView(s.engine, tokens[19]).kind, 'closed');

  s.cmd({ type: 'marathon.start' });
  assert.equal(playerView(s.engine, tokens[0]).kind, 'playing');
  // 레이스 중에는 시상대 공개 불가
  assert.equal(s.run({ type: 'marathon.result' }).ok, false);
  const race = s.round<MarathonRound>().race!; // 거절된 명령 뒤에는 상태 객체가 새로 만들어지므로 다시 읽습니다
  s.advance(MARATHON.countdownMs + race.durationMs + 10);
  assert.equal(s.round<MarathonRound>().stage, 'finished');
  s.cmd({ type: 'marathon.result' });
  const wins = s.engine.data.wins.filter((w) => !w.voided);
  assert.equal(wins.length, 3);
  assert.equal(s.engine.remaining('p1'), 0);
  // 당첨자는 1~3위
  const order = [...race.runners].sort((a, b) => a.place - b.place).map((x) => x.id);
  assert.deepEqual(wins.map((w) => w.participantId), order.slice(0, 3));
  // 휴대폰 뷰에는 순위 · 당첨 정보가 없음
  for (const tk of tokens) assert.ok(!JSON.stringify(playerView(s.engine, tk)).match(/place|award|win|rank/));
});

test('마라톤 두 번(3개씩): 2차에는 1차 당첨자도 달리지만 상위권이면 또?·작은 선물, 상품은 다음 후보에게 · 최종 수상자는 한 줄', () => {
  const s = setup();
  const tokens = seedPlayers(s, 12);
  const prizes = s.engine.data.prizes;
  assert.deepEqual(prizes.filter((p) => p.game === 'marathon').map((p) => [p.id, p.quantity]), [['p1', 3], ['p6', 3]]);
  assert.deepEqual(prizes.map((p) => p.game), ['marathon', 'marathon', 'door', 'nsec', 'lupi', 'plane']);
  assert.equal(prizes.reduce((n, p) => n + p.quantity, 0), 17);
  const race = (prizeId: string) => {
    s.cmd({ type: 'show.prize', prizeId });
    s.cmd({ type: 'round.create', prizeId });
    s.cmd({ type: 'entry.open' });
    for (const tk of tokens) s.act(tk, { type: 'join', roundNo: s.round<MarathonRound>().no });
    s.cmd({ type: 'entry.close' });
    s.cmd({ type: 'marathon.start' });
    s.advance(MARATHON.countdownMs + s.round<MarathonRound>().race!.durationMs + 10);
    s.cmd({ type: 'marathon.result' });
    return s.round<MarathonRound>();
  };
  // 발표용 화면 상품 소개: 진행 순서 · 1차 / 2차
  s.cmd({ type: 'show.prize', prizeId: 'p6' });
  assert.deepEqual(
    (({ order, series, gameName }) => ({ order, series, gameName }))(screenView(s.engine).prize!),
    { order: 2, series: '2차', gameName: '매스 마라톤 2차' },
  );
  const r1 = race('p1');
  const first = s.engine.data.wins.filter((w) => !w.voided && w.prizeId === 'p1').map((w) => w.participantId);
  assert.equal(first.length, 3);
  assert.equal(r1.awards!.length, 3);
  // 1차가 끝나면 다음 동작은 2차 마라톤 상품 소개
  assert.deepEqual(adminView(s.engine, 'admin').actions.find((a) => a.primary)?.cmd, { type: 'show.prize', prizeId: 'p6' });
  const r2 = race('p6');
  const second = s.engine.data.wins.filter((w) => !w.voided && w.prizeId === 'p6').map((w) => w.participantId);
  assert.equal(second.length, 3);
  assert.ok(second.every((id) => !first.includes(id))); // 한 사람은 전체에서 한 번만
  // 2차에서 1차 당첨자가 수상 자리에 오면 또?·작은 선물
  const again = r2.awards!.filter((a) => a.kind === 'again').map((a) => a.participantId);
  assert.ok(again.every((id) => first.includes(id)));
  assert.deepEqual(s.engine.data.gifts.filter((g) => !g.voided && g.prizeId === 'p6').map((g) => g.participantId).sort(), [...again].sort());
  // 최종 수상자 화면: 같은 텀블러는 한 줄에 6명
  s.cmd({ type: 'show.finale' });
  const fin = screenView(s.engine).finale!;
  const tumbler = fin.prizes.filter((p) => p.name === '냉(COLD) 전용 591ML 스탠리텀블러');
  assert.equal(tumbler.length, 1);
  assert.equal(tumbler[0].winners.length, 6);
  assert.equal(fin.prizes.length, 5);
});

test('발표용 화면을 새로고침해도 같은 경기 · 같은 결과(서버 재시작 포함)', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'lucky-'));
  try {
    const file = path.join(dir, 'event.db');
    const s = setup(file);
    const tokens = seedPlayers(s, 30);
    s.cmd({ type: 'round.create', prizeId: 'p1' });
    s.cmd({ type: 'entry.open' });
    for (const tk of tokens) s.act(tk, { type: 'join', roundNo: s.round<MarathonRound>().no });
    s.cmd({ type: 'entry.close' });
    s.cmd({ type: 'marathon.start' });
    const before = JSON.stringify(screenView(s.engine).round);
    const memory = JSON.stringify(s.engine.data);
    s.store.close();
    // 서버 재시작: 휴대폰 입력은 바뀐 문서만 저장하므로, 다시 읽은 상태가 메모리와 완전히 같은지 확인
    const again = new Engine(new Store(file), { now: s.now });
    assert.deepEqual(again.data, JSON.parse(memory)); // 문서 순서와 상관없이 값이 모두 같아야 함
    assert.equal(JSON.stringify(screenView(again).round), before);
    assert.equal(again.participantByToken(tokens[3])?.name, '참가자4');
    again.store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ───────── 중복 당첨(또?) · 소수의 문 · 카드

/** 마라톤으로 6명을 기당첨자로 만들고 그 ID를 돌려줍니다 */
/** 다른 게임 시험용 기당첨자 6명 만들기(1차 마라톤 수량을 6개로 늘려 한 번에) */
function runMarathon(s: ReturnType<typeof setup>, tokens: string[]) {
  if (!s.engine.data.rounds.length) s.cmd({ type: 'prize.update', id: 'p1', quantity: 6 });
  s.cmd({ type: 'round.create', prizeId: 'p1', force: true });
  s.cmd({ type: 'entry.open' });
  for (const tk of tokens) s.act(tk, { type: 'join', roundNo: s.round<MarathonRound>().no });
  s.cmd({ type: 'entry.close' });
  s.cmd({ type: 'marathon.start' });
  s.advance(MARATHON.countdownMs + s.round<MarathonRound>().race!.durationMs + 10);
  s.cmd({ type: 'marathon.result' });
  return s.engine.data.wins.filter((w) => !w.voided).map((w) => w.participantId);
}

test('소수의 문: 동률은 탈락 없음, 생존 후보가 6명 이하가 되면 끝, 부족한 자리는 카드, 살아남은 기당첨자는 또?·작은 선물', () => {
  const s = setup();
  const tokens = seedPlayers(s, 20);
  const prevIds = new Set(runMarathon(s, tokens));
  const prevTokens = tokens.filter((tk) => prevIds.has(s.idOf(tk)));
  const fresh = tokens.filter((tk) => !prevIds.has(s.idOf(tk))); // 14명

  s.cmd({ type: 'show.prize', prizeId: 'p2' });
  s.cmd({ type: 'round.create', prizeId: 'p2' });
  s.cmd({ type: 'entry.open' });
  const no = s.round<DoorRound>().no;
  for (const tk of [...prevTokens.slice(0, 2), ...fresh]) assert.ok(s.act(tk, { type: 'join', roundNo: no }).ok);
  s.cmd({ type: 'entry.close' });

  // Q1: 8 대 8 동률 → 탈락 없음
  s.cmd({ type: 'door.ask' });
  const all = [...prevTokens.slice(0, 2), ...fresh];
  all.forEach((tk, i) => assert.ok(s.act(tk, { type: 'door', roundNo: no, q: 0, choice: i % 2 ? 'A' : 'B' }).ok));
  // 마감 전까지 선택 변경 가능(같은 쪽으로 다시 보내도 됨)
  assert.ok(s.act(all[0], { type: 'door', roundNo: no, q: 0, choice: 'B' }).ok);
  // 공개 전에는 발표용 화면에 집계가 없다
  assert.equal((screenView(s.engine).round as { counts: unknown }).counts, null);
  s.advance(s.round<DoorRound>().timeLimitSec * 1000 + DOOR.graceMs + 1);
  assert.equal(s.round<DoorRound>().stage, 'closed');
  assert.equal((screenView(s.engine).round as { counts: unknown }).counts, null);
  s.cmd({ type: 'door.counts' });
  assert.deepEqual((screenView(s.engine).round as { counts: { outcome: string } }).counts.outcome, 'tie');
  s.advance(DOOR.countsMs);
  s.cmd({ type: 'door.survivors' });
  assert.equal(s.round<DoorRound>().survivors.length, 16);
  s.advance(DOOR.listMs);

  // Q2: 기당첨자 2명 + 후보 3명이 소수(A) → 생존 후보 3명 ≤ 6 → 끝, 부족한 3자리는 직전 문항 탈락 후보(11명) 중 카드
  s.cmd({ type: 'door.ask' });
  const minority = [...prevTokens.slice(0, 2), ...fresh.slice(0, 3)];
  for (const tk of all) s.act(tk, { type: 'door', roundNo: no, q: 1, choice: minority.includes(tk) ? 'A' : 'B' });
  // 휴대폰은 마감 전후 모두 결과를 모른다
  s.advance(s.round<DoorRound>().timeLimitSec * 1000 + DOOR.graceMs + 1);
  assert.equal(playerView(s.engine, fresh[10]).kind, 'playing');
  s.cmd({ type: 'door.counts' });
  // 공개 후 탈락자 휴대폰은 참여 완료
  assert.equal(playerView(s.engine, fresh[10]).kind, 'done');
  s.advance(DOOR.countsMs);
  s.cmd({ type: 'door.survivors' });
  const list = (screenView(s.engine).round as { survivorList: { name: string; again: boolean }[] }).survivorList;
  assert.equal(list.length, 5);
  assert.equal(list.filter((p) => p.again).length, 2); // 생존자 20명 이하라 또? 표시
  s.advance(5 * DOOR.oneByOneMs + 600);
  // 생존 후보가 상품 수 이하: 다음 동작은 최종 결과, 원하면 문항을 더 낼 수도 있음
  const actions = adminView(s.engine, 'admin').actions;
  assert.equal(actions.find((a) => a.primary)?.cmd.type, 'door.final');
  assert.ok(actions.some((a) => !a.primary && a.cmd.type === 'door.ask' && !a.disabled));
  s.cmd({ type: 'door.final' });
  const r = s.round<DoorRound>();
  assert.equal(r.stage, 'cards');
  assert.equal(r.cards!.need, 3);
  assert.equal(r.cards!.pool.length, 11);
  assert.ok(r.cards!.pool.every((id) => !prevIds.has(id))); // 카드 후보는 상품 후보만
  assert.equal(s.engine.data.gifts.filter((g) => !g.voided).length, 2); // 살아남은 기당첨자 2명
  // 섞기 전: 발표용 화면에 후보 이름(앞면)과 어느 문항에서 탈락한 사람들인지 보여 줌
  const preview = (screenView(s.engine).round as { cards: { candidates: string[]; source: { no: number; text: string } | null } }).cards;
  assert.equal(preview.candidates.length, 11);
  assert.equal(preview.source?.no, r.asked.length);
  assert.equal(preview.source?.text, r.asked.at(-1)!.text);
  // 섞기 전에는 고를 수 없음
  assert.equal(s.run({ type: 'cards.pick', position: 0 }).ok, false);
  s.cmd({ type: 'cards.shuffle' });
  // 뒤집어 엎고 섞는 연출 중에는 고를 수 없음(연타 방지)
  assert.equal(s.run({ type: 'cards.pick', position: 0 }).ok, false);
  s.advance(CARDS.shuffleMs);
  assert.equal(s.run({ type: 'cards.pick', position: 0 }).ok, false); // 처음 섞을 때는 뒤집는 시간만큼 더 걸림
  s.advance(CARDS.flipMs);
  for (const position of [4, 7, 1]) {
    s.cmd({ type: 'cards.pick', position });
    // 이름은 공개 시각 전에는 발표용 화면에 없다
    const pick = (screenView(s.engine).round as { cards: { picks: { name: string | null }[] } }).cards.picks.at(-1)!;
    assert.equal(pick.name, null);
    s.advance(CARDS.revealMs + CARDS.afterMs);
    assert.ok((screenView(s.engine).round as { cards: { picks: { name: string | null }[] } }).cards.picks.at(-1)!.name);
  }
  assert.equal(s.run({ type: 'cards.pick', position: 2 }).ok, false); // 필요한 수만큼만
  s.cmd({ type: 'cards.done' });
  assert.equal(s.engine.data.wins.filter((w) => !w.voided && w.prizeId === 'p2').length, 6);
  assert.equal(s.engine.remaining('p2'), 0);
  // 한 사람은 전체에서 한 번만 당첨
  const winners = s.engine.data.wins.filter((w) => !w.voided).map((w) => w.participantId);
  assert.equal(new Set(winners).size, winners.length);
});

// ───────── 정확히 N초

test('정확히 N초: 연습은 당첨 없음, 실전은 가장 높은 상품 후보가 수상하고 위의 기당첨자는 작은 선물', () => {
  const s = setup();
  const tokens = seedPlayers(s, 12);
  const prevIds = new Set(runMarathon(s, tokens));
  const prevToken = tokens.find((tk) => prevIds.has(s.idOf(tk)))!;
  const others = tokens.filter((tk) => !prevIds.has(s.idOf(tk)));

  const play = (targetMs: number, practice: boolean, records: [string, number][]) => {
    s.cmd({ type: 'round.create', prizeId: 'p3', force: true });
    s.cmd({ type: 'nsec.config', targetMs, practice });
    s.cmd({ type: 'entry.open' });
    const no = s.round<NsecRound>().no;
    for (const [tk] of records) assert.ok(s.act(tk, { type: 'join', roundNo: no }).ok);
    s.cmd({ type: 'entry.close' });
    s.cmd({ type: 'nsec.start' });
    assert.equal(playerView(s.engine, records[0][0]).kind, 'nsec');
    s.advance(NSEC.countdownMs + targetMs + 3000);
    for (const [tk, ms] of records) assert.ok(s.act(tk, { type: 'nsec', roundNo: no, ms, status: 'ok' }).ok);
    // 모두 누르면 바로 마감
    assert.equal(s.round<NsecRound>().stage, 'closed');
    s.cmd({ type: 'nsec.reveal' });
    return s.round<NsecRound>();
  };

  const practice = play(5000, true, [[others[0], 5001], [others[1], 4900]]);
  assert.deepEqual(practice.awards, []);
  assert.equal(s.engine.remaining('p3'), 3);

  // 기당첨자가 1위(오차 1ms), 상품 후보가 2위 → 1위 작은 선물, 2위 마우스
  const real = play(7700, false, [[prevToken, 7701], [others[0], 7710], [others[1], 7600]]);
  assert.deepEqual(real.awards!.map((a) => a.kind), ['again', 'win']);
  assert.equal(real.awards![1].participantId, s.idOf(others[0]));
  assert.equal(s.engine.remaining('p3'), 2);
  // 순위표: 하위부터 공개되고 1위는 마지막
  s.advance(0);
  let sv = screenView(s.engine).round as { reveal: { rows: { rank: number; again: boolean }[] } };
  assert.deepEqual(sv.reveal.rows.map((r) => r.rank), [3]);
  s.advance(NSEC.rowMs * 2 + NSEC.firstDelayMs);
  sv = screenView(s.engine).round as { reveal: { rows: { rank: number; again: boolean }[] } };
  assert.deepEqual(sv.reveal.rows.map((r) => r.rank), [3, 2, 1]);
  assert.equal(sv.reveal.rows.at(-1)!.again, true);
});

test('정확히 N초: 서버가 지켜본 시간보다 긴 기록 · 화면 전환 기록은 무효, 버튼은 한 번만', () => {
  const s = setup();
  const [a, b, c] = seedPlayers(s, 3);
  s.cmd({ type: 'round.create', prizeId: 'p3' });
  s.cmd({ type: 'entry.open' });
  const no = s.round<NsecRound>().no;
  for (const tk of [a, b, c]) s.act(tk, { type: 'join', roundNo: no });
  s.cmd({ type: 'entry.close' });
  s.cmd({ type: 'nsec.start' });
  s.advance(NSEC.countdownMs + 2000);
  assert.ok(s.act(a, { type: 'nsec', roundNo: no, ms: 5000, status: 'ok' }).ok); // 2초 지났는데 5초라고 주장
  assert.equal(s.act(a, { type: 'nsec', roundNo: no, ms: 1900, status: 'ok' }).ok, false);
  assert.ok(s.act(b, { type: 'nsec', roundNo: no, ms: null, status: 'hidden' }).ok);
  const r = s.round<NsecRound>();
  assert.equal(r.records[s.idOf(a)].status, 'invalid');
  assert.equal(r.records[s.idOf(b)].status, 'hidden');
  // 누르지 않은 사람이 있어 목표 + 10초 뒤 자동 마감
  s.advance(r.targetMs + NSEC.extraMs + NSEC.graceMs);
  assert.equal(s.round<NsecRound>().stage, 'closed');
  assert.equal(s.round<NsecRound>().ranking!.length, 0);
});

test('정확히 N초: 누른 뒤 휴대폰에는 내 기록만(순위 · 다른 사람 기록 없음), 공개 중에도 그대로', () => {
  const s = setup();
  const [a, b, c] = seedPlayers(s, 3);
  s.cmd({ type: 'round.create', prizeId: 'p3' });
  s.cmd({ type: 'entry.open' });
  const no = s.round<NsecRound>().no;
  for (const tk of [a, b, c]) s.act(tk, { type: 'join', roundNo: no });
  s.cmd({ type: 'entry.close' });
  s.cmd({ type: 'nsec.start' });
  s.advance(NSEC.countdownMs + 7200);
  assert.ok(s.act(a, { type: 'nsec', roundNo: no, ms: 7123, status: 'ok' }).ok);
  const target = s.round<NsecRound>().targetMs;
  assert.deepEqual(playerView(s.engine, a), { kind: 'done', me: { id: s.idOf(a), name: '참가자1' }, text: '참여 완료! 앞 화면을 봐 주세요', nsec: { ms: 7123, status: 'ok', targetMs: target }, brand: '송년회 추첨', edition: 'yearend' });
  assert.equal(playerView(s.engine, b).kind, 'nsec'); // 아직 안 누른 사람은 측정 화면
  assert.ok(s.act(b, { type: 'nsec', roundNo: no, ms: null, status: 'hidden' }).ok);
  assert.deepEqual((playerView(s.engine, b) as { nsec?: unknown }).nsec, { ms: null, status: 'hidden', targetMs: target });
  s.advance(target + NSEC.extraMs + NSEC.graceMs);
  s.cmd({ type: 'nsec.reveal' });
  assert.equal((playerView(s.engine, a) as { nsec?: { ms: number } }).nsec?.ms, 7123); // 공개 중에도 내 기록
  assert.equal(playerView(s.engine, c).kind, 'lobby'); // 누르지 않은 사람
});

// ───────── 숫자 심리전

test('숫자 심리전: 큰 숫자 · 앞의 0, 제출 후 변경 불가, 기당첨자 유일값은 또?·작은 선물 후 다음 유일값, 공개 전 집계 비공개', () => {
  const s = setup();
  const tokens = seedPlayers(s, 10);
  const prevIds = new Set(runMarathon(s, tokens));
  const prev = tokens.filter((tk) => prevIds.has(s.idOf(tk)));
  const fresh = tokens.filter((tk) => !prevIds.has(s.idOf(tk)));
  s.cmd({ type: 'round.create', prizeId: 'p4' });
  s.cmd({ type: 'entry.open' });
  const no = s.round<LupiRound>().no;
  const submit = (tk: string, value: string) => s.act(tk, { type: 'lupi', roundNo: no, sub: 1, value });
  assert.equal(submit(fresh[0], '0').ok, false);
  assert.equal(submit(fresh[0], '-1').ok, false);
  assert.equal(submit(fresh[0], '1.5').ok, false);
  assert.ok(submit(prev[0], '0001').ok); // 기당첨자의 1(유일)
  assert.equal(submit(prev[0], '2').ok, false); // 바꿀 수 없음
  assert.ok(submit(fresh[0], '2').ok);
  assert.ok(submit(fresh[1], '2').ok);
  assert.ok(submit(fresh[2], '123456789012345678901234567890').ok);
  assert.ok(submit(fresh[3], '123456789012345678901234567891').ok);
  assert.equal(playerView(s.engine, fresh[0]).kind, 'done');
  // 마감 전후로 발표용 화면에 숫자별 집계 없음
  assert.deepEqual((screenView(s.engine).round as { cells: unknown[] }).cells, []);
  s.cmd({ type: 'lupi.close' });
  assert.deepEqual((screenView(s.engine).round as { cells: unknown[] }).cells, []);
  assert.equal(s.run({ type: 'lupi.board', show: true }).ok, false); // 전체 숫자 공개는 끝난 뒤에만
  s.cmd({ type: 'lupi.reveal' }); // 자동 공개
  // 칸: 1(1명, 기당첨자) → 2(2명) → 3~…889(묶음) → …890(1명, 우승)
  const current = () => {
    const sub = s.round<LupiRound>().subs[0];
    const i = sub.shown - 1;
    return { cell: sub.cells![i], timing: lupiCellTiming(sub.cells![i].count, i === sub.winnerCell, sub.cells![i].again) };
  };
  const shownCell = () => (screenView(s.engine).round as { cells: { count: number; names: string[] | null }[] }).cells.at(-1)!;
  s.advance(current().timing.total);
  // 2명 칸: 두근두근이 끝나기 전에는 쓴 사람 목록이 없고, 끝나면 제출 순서대로 나옴
  const dup = current();
  assert.equal(dup.cell.count, 2);
  assert.equal(shownCell().names, null);
  s.advance(dup.timing.nameIn);
  assert.deepEqual(shownCell().names, [0, 1].map((i) => s.engine.nameOf(s.idOf(fresh[i]))));
  s.advance(dup.timing.total - dup.timing.nameIn);
  s.advance(current().timing.total); // 묶음 0명 칸
  const r = s.round<LupiRound>();
  assert.equal(r.stage, 'done');
  const win = s.engine.data.wins.find((w) => !w.voided && w.prizeId === 'p4')!;
  assert.equal(win.participantId, s.idOf(fresh[2]));
  assert.ok(s.engine.data.gifts.some((g) => !g.voided && g.participantId === s.idOf(prev[0]) && g.prizeId === 'p4'));
  // 우승자 이름은 0 → 1, 두근두근 뒤에 공개
  type Winners = { winners: { name: string; value: string | null }[] };
  assert.deepEqual((screenView(s.engine).round as Winners).winners, []);
  s.advance(LUPI.introMs + LUPI.riseMs + LUPI.heartMs);
  assert.deepEqual((screenView(s.engine).round as Winners).winners.map((w) => w.value), ['123456789012345678901234567890']);
  // 끝난 뒤 전체 숫자 공개: 진행자가 열기 전에는 없고, 열면 숫자마다 쓴 사람(작은 숫자부터, 제출 순)
  type Board = { total: number; winValue: string | null; rows: { value: string; count: number; names: string[]; win: boolean; again: boolean }[] };
  const boardOf = () => (screenView(s.engine).round as { board: Board | null }).board;
  assert.equal(boardOf(), null);
  s.advance(10_000); // 당첨 연출이 끝난 뒤
  assert.equal(adminView(s.engine, 'admin').actions.find((a) => a.primary)?.cmd.type, 'lupi.board');
  s.cmd({ type: 'lupi.board', show: true });
  const board = boardOf()!;
  assert.equal(board.total, 5);
  assert.equal(board.winValue, '123456789012345678901234567890');
  assert.deepEqual(
    board.rows.map((x) => [x.value, x.count, x.win, x.again]),
    [
      ['1', 1, false, true], // 기당첨자가 혼자 쓴 1(또?)
      ['2', 2, false, false],
      ['123456789012345678901234567890', 1, true, false],
      ['123456789012345678901234567891', 1, false, false], // 혼자 썼지만 더 작은 유일값에 진 “아까운 숫자”
    ],
  );
  assert.deepEqual(board.rows[1].names, [0, 1].map((i) => s.engine.nameOf(s.idOf(fresh[i]))));
  // 연 뒤에는 다음 상품이 다음 동작, 닫기도 가능
  const after = adminView(s.engine, 'admin').actions;
  assert.notEqual(after.find((a) => a.primary)?.cmd.type, 'lupi.board');
  assert.ok(after.some((a) => a.cmd.type === 'lupi.board' && !a.primary));
  s.cmd({ type: 'lupi.board', show: false });
  assert.equal(boardOf(), null);
});

test('숫자 심리전: 유일한 숫자가 없으면 같은 참가자에게 재제출, 이전 회차 기록은 보관', () => {
  const s = setup();
  const [a, b, c, d] = seedPlayers(s, 4);
  s.cmd({ type: 'settings.update', patch: { lupiRevealMode: 'manual' } });
  s.cmd({ type: 'round.create', prizeId: 'p4' });
  s.cmd({ type: 'entry.open' });
  const no = s.round<LupiRound>().no;
  for (const [tk, v] of [[a, '3'], [b, '3'], [c, '9'], [d, '9']] as const) s.act(tk, { type: 'lupi', roundNo: no, sub: 1, value: v });
  s.advance(s.round<LupiRound>().timeLimitSec * 1000 + LUPI.graceMs + 1); // 시간이 지나 자동 마감
  assert.equal(s.round<LupiRound>().stage, 'closed');
  s.cmd({ type: 'lupi.reveal' });
  while (s.round<LupiRound>().stage === 'reveal') {
    s.advance(10_000); // 한 칸 연출이 끝나야 다음 칸(2명 이상 칸은 쓴 사람 목록까지 보여 줌)
    s.cmd({ type: 'lupi.step' });
  }
  assert.equal(s.round<LupiRound>().stage, 'nowinner');
  s.advance(10_000); // 마지막 칸 연출이 끝난 뒤 재제출
  s.cmd({ type: 'lupi.resubmit' });
  const r = s.round<LupiRound>();
  assert.equal(r.subs.length, 2);
  assert.equal(Object.keys(r.subs[0].entries).length, 4); // 이전 회차 보관
  // 지난 회차 번호로 낸 숫자는 막힘
  assert.equal(s.act(a, { type: 'lupi', roundNo: no, sub: 1, value: '5' }).ok, false);
  for (const [tk, v] of [[a, '1'], [b, '2'], [c, '2']] as const) assert.ok(s.act(tk, { type: 'lupi', roundNo: no, sub: 2, value: v }).ok);
  assert.ok(s.act(d, { type: 'lupi', roundNo: no, sub: 2, value: '2' }).ok);
  // 대상자 모두 내면 바로 마감
  assert.equal(s.round<LupiRound>().stage, 'closed');
});

// ───────── 종이비행기

test('종이비행기: 1인 1메시지, 이름은 마지막에 공개, 기당첨자 메시지는 추첨 제외', () => {
  const s = setup();
  const tokens = seedPlayers(s, 8);
  const prevIds = new Set(runMarathon(s, tokens));
  s.cmd({ type: 'round.create', prizeId: 'p5' });
  s.cmd({ type: 'entry.open' });
  const no = s.round<PlaneRound>().no;
  tokens.forEach((tk, i) => assert.ok(s.act(tk, { type: 'plane', roundNo: no, text: `메시지 ${i}` }).ok));
  assert.equal(s.act(tokens[0], { type: 'plane', roundNo: no, text: '두 번째' }).ok, false);
  assert.equal(s.act(tokens[1], { type: 'plane', roundNo: no, text: 'x'.repeat(PLANE.maxLength + 1) }).ok, false);
  // 벽에는 내용만
  const wall = screenView(s.engine).round as { messages: Record<string, unknown>[] };
  assert.equal(wall.messages.length, 8);
  assert.ok(wall.messages.every((m) => !('participantId' in m) && !('name' in m)));
  s.cmd({ type: 'plane.spotlight', messageId: wall.messages[2].id as string });
  assert.equal((screenView(s.engine).round as { spotlight: { text: string } }).spotlight.text, '메시지 2');
  s.cmd({ type: 'plane.close' });
  s.cmd({ type: 'plane.draw' });
  const draw = () => (screenView(s.engine).round as { draw: { text: string | null; name: string | null } }).draw;
  assert.deepEqual([draw().text, draw().name], [null, null]);
  s.advance(PLANE.revealDelayMs);
  assert.ok(draw().text);
  assert.equal(draw().name, null);
  s.advance(PLANE.nameDelayMs);
  assert.ok(draw().name);
  const r = s.round<PlaneRound>();
  assert.equal(r.stage, 'done');
  assert.ok(!prevIds.has(r.draws[0].participantId));
});

// ───────── 다시 시작 · 초기화 · 명령 안전장치

test('게임 다시 시작: 그 회차의 입력 · 결과 · 당첨이 무효가 되고 수량이 복구되며 변경 이력에 남는다', () => {
  const s = setup();
  const tokens = seedPlayers(s, 10);
  runMarathon(s, tokens);
  assert.equal(s.engine.remaining('p1'), 0);
  const old = s.round<MarathonRound>();
  s.cmd({ type: 'round.restart' });
  assert.equal(s.engine.remaining('p1'), 6);
  assert.equal(s.engine.data.wins.filter((w) => !w.voided).length, 0);
  assert.equal(s.engine.data.rounds.find((r) => r.id === old.id)!.voided, true);
  const fresh = s.round<MarathonRound>();
  assert.notEqual(fresh.id, old.id);
  assert.equal(fresh.stage, 'setup');
  assert.equal(fresh.entrants.length, 0);
  assert.ok(s.engine.recentLogs.some((l) => l.kind === 'restart' && l.text.includes('당첨 6건')));
  // 지난 회차 번호로 온 참가는 막힘
  s.cmd({ type: 'entry.open' });
  assert.equal(s.act(tokens[0], { type: 'join', roundNo: old.no }).ok, false);
});

test('기록 전체 초기화: 확인 문구 필요, 참가자 삭제 · 토큰 무효, 상품 · 문항 · 목표 초 설정은 유지', () => {
  const s = setup();
  const tokens = seedPlayers(s, 6);
  runMarathon(s, tokens);
  s.cmd({ type: 'nsec.config', targetMs: 7770, practice: false });
  s.cmd({ type: 'question.add', text: '새 문항', a: '가', b: '나' });
  const epoch = s.engine.data.epoch;
  assert.equal(s.run({ type: 'reset', confirm: '초기화' }).ok, false);
  assert.ok(s.run({ type: 'reset', confirm: RESET_PHRASE }).ok);
  const d = s.engine.data;
  assert.notEqual(d.epoch, epoch);
  assert.deepEqual([d.participants.length, d.rounds.length, d.wins.length, d.gifts.length], [0, 0, 0, 0]);
  assert.equal(d.prizes.length, 6);
  assert.equal(s.engine.remaining('p1'), 6);
  assert.equal(d.questions.at(-1)!.text, '새 문항');
  assert.equal(d.settings.nsec.targetMs, 7770);
  // 초기화 뒤의 입장 화면은 ‘새 서버’가 아니므로 휴대폰은 토큰을 지우고 다시 입장
  assert.deepEqual(playerView(s.engine, tokens[0]), { kind: 'enter', brand: '송년회 추첨', edition: 'yearend' });
  assert.equal(s.engine.recentLogs.length, 1);
  assert.equal(s.engine.recentLogs[0].kind, 'reset');
  assert.equal(adminView(s.engine, 'admin').empty, false); // 일부러 비운 것이라 백업 복원 안내도 없음
});

test('관리자 명령: 같은 명령 ID는 한 번만, 지난 단계 번호는 무시, 다른 창은 보기 전용', () => {
  const s = setup();
  seedPlayers(s, 3);
  s.cmd({ type: 'round.create', prizeId: 'p1' });
  const rev = s.engine.data.flowRev;
  const first = s.engine.admin('admin', { id: 'same', rev, cmd: { type: 'entry.open' } });
  const dup = s.engine.admin('admin', { id: 'same', rev, cmd: { type: 'entry.open' } });
  assert.ok(first.ok && dup.ok);
  assert.equal(s.engine.recentLogs.filter((l) => l.text.startsWith('참가 열기')).length, 1);
  // 연타: 같은 단계 번호로 다른 명령 ID가 또 오면 무시
  const stale = s.engine.admin('admin', { id: 'other', rev, cmd: { type: 'entry.close' } });
  assert.equal(stale.ok, false);
  // 다른 창
  s.engine.adminConnected('second');
  const ro = s.engine.admin('second', { id: 'x', rev: s.engine.data.flowRev, cmd: { type: 'show.idle' } });
  assert.equal(ro.ok, false);
  assert.equal(adminView(s.engine, 'second').control.mine, false);
  assert.ok(s.engine.admin('second', { id: 'y', rev: 0, cmd: { type: 'lock.take' } }).ok);
  assert.equal(adminView(s.engine, 'admin').control.mine, false);
});

test('저장에 실패하면 다음 단계로 넘어가지 않고 상태도 그대로', () => {
  const s = setup();
  const tokens = seedPlayers(s, 8);
  s.cmd({ type: 'round.create', prizeId: 'p1' });
  s.cmd({ type: 'entry.open' });
  for (const tk of tokens) s.act(tk, { type: 'join', roundNo: s.round<MarathonRound>().no });
  s.cmd({ type: 'entry.close' });
  s.cmd({ type: 'marathon.start' });
  s.advance(MARATHON.countdownMs + s.round<MarathonRound>().race!.durationMs + 10);
  const rev = s.engine.data.flowRev;
  s.store.failNextCommit = true;
  const ack = s.run({ type: 'marathon.result' });
  assert.equal(ack.ok, false);
  assert.equal(s.round<MarathonRound>().stage, 'finished');
  assert.equal(s.engine.data.wins.length, 0);
  assert.equal(s.engine.data.flowRev, rev);
  // 다시 누르면 정상 진행(1차 마라톤 상품 3개)
  s.cmd({ type: 'marathon.result' });
  assert.equal(s.engine.data.wins.length, 3);
});

test('서버 재시작: 진행 중이던 문항의 마감 시각이 지나 있으면 다시 켜질 때 마감 처리', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'lucky-'));
  try {
    const file = path.join(dir, 'event.db');
    const s = setup(file);
    const tokens = seedPlayers(s, 9);
    s.cmd({ type: 'round.create', prizeId: 'p2' });
    s.cmd({ type: 'entry.open' });
    for (const tk of tokens) s.act(tk, { type: 'join', roundNo: s.round<DoorRound>().no });
    s.cmd({ type: 'entry.close' });
    s.cmd({ type: 'door.ask' });
    s.act(tokens[0], { type: 'door', roundNo: s.round<DoorRound>().no, q: 0, choice: 'A' });
    s.store.close();
    let t = s.now() + 60_000;
    const again = new Engine(new Store(file), { now: () => t });
    again.tick();
    const r = again.current() as DoorRound;
    assert.equal(r.stage, 'closed');
    assert.equal(r.asked[0].result!.survivors.length, 1); // 고른 1명만 생존(나머지는 시간 초과)
    again.store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('백업 내보내기 → 빈 서버에 복원하면 같은 토큰으로 복귀', () => {
  const s = setup();
  const tokens = seedPlayers(s, 8);
  runMarathon(s, tokens);
  const backup = JSON.parse(JSON.stringify(s.engine.backup()));
  const t = setup();
  // 재시작으로 텅 빈 새 서버: 관리자에게 복원 안내, 휴대폰은 토큰을 들고 기다림
  assert.equal(adminView(t.engine, 'admin').empty, true);
  assert.deepEqual(playerView(t.engine, tokens[2]), { kind: 'enter', fresh: true, brand: '송년회 추첨', edition: 'yearend' });
  assert.ok(t.engine.restore(backup).ok);
  assert.equal(t.engine.data.epoch, s.engine.data.epoch);
  assert.equal(playerView(t.engine, tokens[2]).kind, 'lobby');
  assert.equal(t.engine.data.wins.filter((w) => !w.voided).length, 6);
  assert.ok(t.engine.recentLogs.some((l) => l.kind === 'restore'));
  assert.equal(t.engine.restore({ kind: 'nope' } as never).ok, false);
});

test('소수의 문: 참가자가 상품 수보다 적어도 진행자가 문항을 낼 수 있고, 끝나면 남은 후보 전원 당첨', () => {
  const s = setup();
  const tokens = seedPlayers(s, 3);
  s.cmd({ type: 'round.create', prizeId: 'p2' });
  s.cmd({ type: 'entry.open' });
  const no = s.round<DoorRound>().no;
  for (const tk of tokens) s.act(tk, { type: 'join', roundNo: no });
  s.cmd({ type: 'entry.close' });
  // 후보 3명 ≤ 상품 6개: 규칙상 바로 최종 결과지만 문항도 낼 수 있음
  const actions = adminView(s.engine, 'admin').actions;
  assert.equal(actions.find((a) => a.primary)?.cmd.type, 'door.final');
  assert.ok(actions.some((a) => a.cmd.type === 'door.ask'));
  s.cmd({ type: 'door.ask' });
  s.act(tokens[0], { type: 'door', roundNo: no, q: 0, choice: 'A' });
  s.act(tokens[1], { type: 'door', roundNo: no, q: 0, choice: 'B' });
  s.act(tokens[2], { type: 'door', roundNo: no, q: 0, choice: 'B' });
  s.advance(s.round<DoorRound>().timeLimitSec * 1000 + DOOR.graceMs + 1);
  s.cmd({ type: 'door.counts' });
  s.advance(DOOR.countsMs);
  s.cmd({ type: 'door.survivors' });
  s.advance(DOOR.oneByOneMs + 600);
  s.cmd({ type: 'door.final' });
  // 생존 1명 + 직전 문항 탈락 2명(부족한 자리보다 적어서 모두 당첨) = 3명 당첨, 3개는 남음
  assert.equal(s.round<DoorRound>().stage, 'final');
  assert.equal(s.engine.data.wins.filter((w) => !w.voided).length, 3);
  assert.equal(s.engine.remaining('p2'), 3);
});

test('휴대폰 입력을 바뀐 문서만 저장해도, 다섯 게임 입력 뒤 다시 읽은 상태가 메모리와 같다', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'lucky-'));
  try {
    const file = path.join(dir, 'event.db');
    const s = setup(file);
    const tokens = seedPlayers(s, 12);
    s.act(tokens[0], { type: 'rename', name: '이름바꿈' });
    s.cmd({ type: 'round.create', prizeId: 'p2' });
    s.cmd({ type: 'entry.open' });
    for (const tk of tokens) s.act(tk, { type: 'join', roundNo: s.round<DoorRound>().no });
    s.cmd({ type: 'entry.close' });
    s.cmd({ type: 'door.ask' });
    tokens.forEach((tk, i) => s.act(tk, { type: 'door', roundNo: s.round<DoorRound>().no, q: 0, choice: i % 3 ? 'A' : 'B' }));
    s.cmd({ type: 'round.create', prizeId: 'p3', force: true });
    s.cmd({ type: 'entry.open' });
    const nsecNo = s.round<NsecRound>().no;
    for (const tk of tokens) s.act(tk, { type: 'join', roundNo: nsecNo });
    s.cmd({ type: 'entry.close' });
    s.cmd({ type: 'nsec.start' });
    s.advance(NSEC.countdownMs + 6000);
    tokens.forEach((tk, i) => s.act(tk, { type: 'nsec', roundNo: nsecNo, ms: 4900 + i * 10, status: 'ok' })); // 모두 누르면 자동 마감
    s.cmd({ type: 'round.create', prizeId: 'p4', force: true });
    s.cmd({ type: 'entry.open' });
    tokens.forEach((tk, i) => s.act(tk, { type: 'lupi', roundNo: s.round<LupiRound>().no, sub: 1, value: String(i + 1) }));
    s.cmd({ type: 'round.create', prizeId: 'p5', force: true });
    s.cmd({ type: 'entry.open' });
    tokens.forEach((tk, i) => s.act(tk, { type: 'plane', roundNo: s.round<PlaneRound>().no, text: `메시지 ${i}` }));
    const memory = JSON.stringify(s.engine.data);
    s.store.close();
    const again = new Engine(new Store(file), { now: s.now });
    assert.deepEqual(again.data, JSON.parse(memory)); // 문서 순서와 상관없이 값이 모두 같아야 함
    again.store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('마라톤: 참가 마감 뒤 미리 계산한 경기를 출발에 쓰고, 그 사이 수량이 바뀌면 출발 때 다시 계산', () => {
  const s = setup();
  const tokens = seedPlayers(s, 10);
  const preparedSeed = () => (s.engine as unknown as { preparedRace: { race: { seed: number } } | null }).preparedRace?.race.seed ?? null;
  const enterRace = () => {
    s.cmd({ type: 'entry.open' });
    for (const tk of tokens) s.act(tk, { type: 'join', roundNo: s.round<MarathonRound>().no });
    assert.equal(s.engine.prepare(), false); // 참가 마감 전에는 계산하지 않음
    s.cmd({ type: 'entry.close' });
  };
  s.cmd({ type: 'round.create', prizeId: 'p1' });
  enterRace();
  assert.equal(s.engine.prepare(), true);
  assert.equal(s.engine.prepare(), false); // 이미 계산해 둠
  const seed = preparedSeed();
  assert.ok(seed !== null);
  assert.ok(!s.round<MarathonRound>().race); // 출발 전에는 회차에 없어 저장 · 화면으로 나가지 않음
  s.cmd({ type: 'marathon.start' });
  assert.equal(s.round<MarathonRound>().race!.seed, seed);
  assert.equal(preparedSeed(), null);

  // 다음 회차: 미리 계산한 뒤 남은 수량이 바뀌면 그 계산은 버리고 출발 때 새로 계산
  s.cmd({ type: 'round.create', prizeId: 'p1', force: true });
  enterRace();
  assert.equal(s.engine.prepare(), true);
  const stale = preparedSeed();
  s.cmd({ type: 'prize.update', id: 'p1', quantity: 5 });
  s.cmd({ type: 'marathon.start' });
  const race = s.round<MarathonRound>().race!;
  assert.notEqual(race.seed, stale);
  assert.ok(race.runners.length === 10);
});

// ───────── 파티 경품추첨 버전(2026-12-13): 수상 인원 설정 · 중복 당첨 없음 · 숫자 심리전 여러 명 + 랜덤 추첨

/** 파티 버전. 게임 규칙 테스트는 송년회 상품 목록(p1~p6, 다섯 게임 모두)을 그대로 씁니다 */
function partySetup(file = ':memory:') {
  const s = setup(file);
  s.cmd({ type: 'settings.update', patch: { edition: 'party' } });
  s.engine.data.prizes = defaultPrizes('yearend');
  return s;
}

test('파티 버전 처음 상품 목록은 겨울파티 순서 그대로(7개), 소수의 문 · 종이비행기도 추가해서 진행할 수 있다', () => {
  const s = setup();
  s.cmd({ type: 'settings.update', patch: { edition: 'party' } });
  const plan = (sec: number, winners: number) => [{ targetMs: sec * 1000, practice: false, winners }];
  assert.deepEqual(
    s.engine.data.prizes.map((p) => [p.id, p.game, p.quantity, p.plan]),
    [
      ['p1', 'marathon', 10, undefined], // 바티켓 10명 한 번에
      ['p3', 'nsec', 1, plan(5, 1)], // 정확히 5초 1명
      ['p5', 'nsec', 3, plan(32, 3)], // 정확히 32초 3명
      ['p4', 'lupi', 1, undefined],
      ['p6', 'lupi', 1, undefined], // 4번과 같은 상품을 한 번 더
      ['p7', 'marathon', 4, undefined],
      ['p8', 'marathon', 3, undefined],
    ],
  );
  assert.equal(s.engine.prize('p4')!.name, s.engine.prize('p6')!.name);
  // 송년회로 되돌리면 송년회 목록, 다시 파티로 가면 파티 목록
  s.cmd({ type: 'settings.update', patch: { edition: 'yearend' } });
  assert.deepEqual(s.engine.data.prizes, defaultPrizes('yearend'));
  s.cmd({ type: 'settings.update', patch: { edition: 'party' } });
  assert.deepEqual(s.engine.data.prizes, defaultPrizes('party'));
  // 소수의 문 · 종이비행기 상품도 추가 · 진행 가능(새 번호는 예전 번호와 겹치지 않음)
  const door = s.cmd({ type: 'prize.add', name: '문 경품', quantity: 2, game: 'door' }) as unknown as string;
  const plane = s.cmd({ type: 'prize.add', name: '비행기 경품', quantity: 1, game: 'plane' }) as unknown as string;
  assert.deepEqual(s.engine.data.prizes.map((p) => p.game).slice(-2), ['door', 'plane']);
  assert.equal(new Set(s.engine.data.prizes.map((p) => p.id)).size, 9);
  seedPlayers(s, 4);
  s.cmd({ type: 'round.create', prizeId: door });
  assert.equal(s.round<DoorRound>().game, 'door');
  s.cmd({ type: 'round.create', prizeId: plane, force: true });
  assert.equal(s.round<PlaneRound>().game, 'plane');
});

test('파티 버전: 상품을 고쳤거나 진행한 게임이 있으면 버전을 바꿔도 상품 목록은 그대로', () => {
  const s = setup();
  s.cmd({ type: 'prize.update', id: 'p1', quantity: 5 });
  const before = structuredClone(s.engine.data.prizes);
  s.cmd({ type: 'settings.update', patch: { edition: 'party' } });
  assert.deepEqual(s.engine.data.prizes, before);
  const t = setup();
  seedPlayers(t, 4);
  t.cmd({ type: 'round.create', prizeId: 'p1' });
  t.cmd({ type: 'settings.update', patch: { edition: 'party' } });
  assert.deepEqual(t.engine.data.prizes, defaultPrizes('yearend'));
});

test('행사 버전: 기본은 송년회, 바꾸면 제목 · 부제 · 날짜도 그 버전 기본값으로(직접 고친 문구는 그대로)', () => {
  const s = setup();
  assert.equal(s.engine.data.settings.edition, 'yearend');
  assert.equal(s.engine.data.settings.title, '2026 송년회');
  assert.equal(s.run({ type: 'settings.update', patch: { edition: 'xmas' as never } }).ok, false);
  s.cmd({ type: 'settings.update', patch: { edition: 'party' } });
  assert.equal(s.engine.data.settings.title, '2026 SSC 겨울파티');
  assert.equal(s.engine.data.settings.dateText, '2026. 12. 19. (토)');
  assert.equal(screenView(s.engine).brand, 'SSC 경품 추첨');
  s.cmd({ type: 'settings.update', patch: { title: '우리 파티' } });
  s.cmd({ type: 'settings.update', patch: { edition: 'yearend' } });
  assert.equal(s.engine.data.settings.title, '우리 파티');
  assert.equal(s.engine.data.settings.subtitle, '');
  assert.equal(screenView(s.engine).brand, '송년회 추첨');
});

test('행사 버전: 송년회 버전은 수상 인원 설정과 상관없이 원래 규칙(마라톤 남은 수량만큼 · N초 1명 · 숫자 심리전 1명)', () => {
  const s = setup();
  const tokens = seedPlayers(s, 12);
  s.cmd({ type: 'settings.update', patch: { marathonPlaces: 2, nsecPlan: [{ targetMs: 3000, practice: false, winners: 3 }], lupiWinners: 4 } });
  s.cmd({ type: 'prize.update', id: 'p1', quantity: 5 });
  s.cmd({ type: 'round.create', prizeId: 'p1', force: true });
  const m = s.round<MarathonRound>();
  assert.equal(m.edition, 'yearend');
  assert.equal(m.places, undefined);
  assert.equal(s.engine.marathonSlots(m), 5);
  const lupi = s.engine.data.prizes.find((p) => p.game === 'lupi')!;
  s.cmd({ type: 'round.create', prizeId: lupi.id, force: true });
  assert.equal(s.round<LupiRound>().winners, undefined);
  const nsec = s.engine.data.prizes.find((p) => p.game === 'nsec')!;
  s.cmd({ type: 'round.create', prizeId: nsec.id, force: true });
  // 정확히 N초: 라운드 계획을 쓰지 않고 원래 순서(연습 5초부터) · 1명
  assert.deepEqual([s.round<NsecRound>().winners, s.round<NsecRound>().plan, s.round<NsecRound>().targetMs, s.round<NsecRound>().practice], [undefined, undefined, 5000, true]);
  assert.equal(s.engine.nsecSlots(s.round<NsecRound>()), 1);
  assert.equal(adminView(s.engine, 'admin').actions.find((a) => a.primary)!.label, '참가 열기 (5초 연습)');
  void tokens;
});

test('파티 경품추첨 · 마라톤 두 번(3개씩): 2차에는 1차 당첨자도 달리지만 상위권이면 또?(제외), 상품은 다음 후보에게 · 최종 수상자는 한 줄', () => {
  const s = partySetup();
  const tokens = seedPlayers(s, 12);
  const prizes = s.engine.data.prizes;
  assert.deepEqual(prizes.filter((p) => p.game === 'marathon').map((p) => [p.id, p.quantity]), [['p1', 3], ['p6', 3]]);
  assert.deepEqual(prizes.map((p) => p.game), ['marathon', 'marathon', 'door', 'nsec', 'lupi', 'plane']);
  assert.equal(prizes.reduce((n, p) => n + p.quantity, 0), 17);
  const race = (prizeId: string) => {
    s.cmd({ type: 'show.prize', prizeId });
    s.cmd({ type: 'round.create', prizeId });
    s.cmd({ type: 'entry.open' });
    for (const tk of tokens) s.act(tk, { type: 'join', roundNo: s.round<MarathonRound>().no });
    s.cmd({ type: 'entry.close' });
    s.cmd({ type: 'marathon.start' });
    s.advance(MARATHON.countdownMs + s.round<MarathonRound>().race!.durationMs + 10);
    s.cmd({ type: 'marathon.result' });
    return s.round<MarathonRound>();
  };
  // 발표용 화면 상품 소개: 진행 순서 · 1차 / 2차
  s.cmd({ type: 'show.prize', prizeId: 'p6' });
  assert.deepEqual(
    (({ order, series, gameName }) => ({ order, series, gameName }))(screenView(s.engine).prize!),
    { order: 2, series: '2차', gameName: '매스 마라톤 2차' },
  );
  const r1 = race('p1');
  const first = s.engine.data.wins.filter((w) => !w.voided && w.prizeId === 'p1').map((w) => w.participantId);
  assert.equal(first.length, 3);
  assert.equal(r1.awards!.length, 3);
  // 1차가 끝나면 다음 동작은 2차 마라톤 상품 소개
  assert.deepEqual(adminView(s.engine, 'admin').actions.find((a) => a.primary)?.cmd, { type: 'show.prize', prizeId: 'p6' });
  const r2 = race('p6');
  const second = s.engine.data.wins.filter((w) => !w.voided && w.prizeId === 'p6').map((w) => w.participantId);
  assert.equal(second.length, 3);
  assert.ok(second.every((id) => !first.includes(id))); // 한 사람은 전체에서 한 번만
  // 2차에서 1차 당첨자가 수상 자리에 오면 또?(제외) — 중복 당첨이 없어 작은 선물도 없음
  const again = r2.awards!.filter((a) => a.kind === 'again').map((a) => a.participantId);
  assert.ok(again.every((id) => first.includes(id)));
  assert.equal(s.engine.data.gifts.length, 0);
  // 최종 수상자 화면: 같은 텀블러는 한 줄에 6명
  s.cmd({ type: 'show.finale' });
  const fin = screenView(s.engine).finale!;
  const tumbler = fin.prizes.filter((p) => p.name === '냉(COLD) 전용 591ML 스탠리텀블러');
  assert.equal(tumbler.length, 1);
  assert.equal(tumbler[0].winners.length, 6);
  assert.equal(fin.prizes.length, 5);
});

test('파티 경품추첨 · 정확히 N초: 연습은 당첨 없음, 실전은 가장 높은 상품 후보가 수상하고 위의 기당첨자는 제외', () => {
  const s = partySetup();
  const tokens = seedPlayers(s, 12);
  const prevIds = new Set(runMarathon(s, tokens));
  const prevToken = tokens.find((tk) => prevIds.has(s.idOf(tk)))!;
  const others = tokens.filter((tk) => !prevIds.has(s.idOf(tk)));

  const play = (targetMs: number, practice: boolean, records: [string, number][]) => {
    s.cmd({ type: 'round.create', prizeId: 'p3', force: true });
    s.cmd({ type: 'nsec.config', targetMs, practice });
    s.cmd({ type: 'entry.open' });
    const no = s.round<NsecRound>().no;
    for (const [tk] of records) assert.ok(s.act(tk, { type: 'join', roundNo: no }).ok);
    s.cmd({ type: 'entry.close' });
    s.cmd({ type: 'nsec.start' });
    assert.equal(playerView(s.engine, records[0][0]).kind, 'nsec');
    s.advance(NSEC.countdownMs + targetMs + 3000);
    for (const [tk, ms] of records) assert.ok(s.act(tk, { type: 'nsec', roundNo: no, ms, status: 'ok' }).ok);
    // 모두 누르면 바로 마감
    assert.equal(s.round<NsecRound>().stage, 'closed');
    s.cmd({ type: 'nsec.reveal' });
    return s.round<NsecRound>();
  };

  const practice = play(5000, true, [[others[0], 5001], [others[1], 4900]]);
  assert.deepEqual(practice.awards, []);
  assert.equal(s.engine.remaining('p3'), 3);

  // 기당첨자가 1위(오차 1ms), 상품 후보가 2위 → 1위 작은 선물, 2위 마우스
  const real = play(7700, false, [[prevToken, 7701], [others[0], 7710], [others[1], 7600]]);
  assert.deepEqual(real.awards!.map((a) => a.kind), ['again', 'win']);
  assert.equal(real.awards![1].participantId, s.idOf(others[0]));
  assert.equal(s.engine.remaining('p3'), 2);
  // 순위표: 하위부터 공개되고 1위는 마지막
  s.advance(0);
  let sv = screenView(s.engine).round as { reveal: { rows: { rank: number; again: boolean }[] } };
  assert.deepEqual(sv.reveal.rows.map((r) => r.rank), [3]);
  s.advance(NSEC.rowMs * 2 + NSEC.firstDelayMs);
  sv = screenView(s.engine).round as { reveal: { rows: { rank: number; again: boolean }[] } };
  assert.deepEqual(sv.reveal.rows.map((r) => r.rank), [3, 2, 1]);
  assert.equal(sv.reveal.rows.at(-1)!.again, true);
});

test('파티 경품추첨 · 숫자 심리전: 큰 숫자 · 앞의 0, 제출 후 변경 불가, 기당첨자 유일값은 또?(제외) 후 다음 유일값, 공개 전 집계 비공개', () => {
  const s = partySetup();
  const tokens = seedPlayers(s, 10);
  const prevIds = new Set(runMarathon(s, tokens));
  const prev = tokens.filter((tk) => prevIds.has(s.idOf(tk)));
  const fresh = tokens.filter((tk) => !prevIds.has(s.idOf(tk)));
  s.cmd({ type: 'round.create', prizeId: 'p4' });
  s.cmd({ type: 'entry.open' });
  const no = s.round<LupiRound>().no;
  const submit = (tk: string, value: string) => s.act(tk, { type: 'lupi', roundNo: no, sub: 1, value });
  assert.equal(submit(fresh[0], '0').ok, false);
  assert.equal(submit(fresh[0], '-1').ok, false);
  assert.equal(submit(fresh[0], '1.5').ok, false);
  assert.ok(submit(prev[0], '0001').ok); // 기당첨자의 1(유일)
  assert.equal(submit(prev[0], '2').ok, false); // 바꿀 수 없음
  assert.ok(submit(fresh[0], '2').ok);
  assert.ok(submit(fresh[1], '2').ok);
  assert.ok(submit(fresh[2], '123456789012345678901234567890').ok);
  assert.ok(submit(fresh[3], '123456789012345678901234567891').ok);
  assert.equal(playerView(s.engine, fresh[0]).kind, 'done');
  // 마감 전후로 발표용 화면에 숫자별 집계 없음
  assert.deepEqual((screenView(s.engine).round as { cells: unknown[] }).cells, []);
  s.cmd({ type: 'lupi.close' });
  assert.deepEqual((screenView(s.engine).round as { cells: unknown[] }).cells, []);
  assert.equal(s.run({ type: 'lupi.board', show: true }).ok, false); // 전체 숫자 공개는 끝난 뒤에만
  s.cmd({ type: 'lupi.reveal' }); // 자동 공개
  // 칸: 1(1명, 기당첨자) → 2(2명) → 3~…889(묶음) → …890(1명, 우승)
  const current = () => {
    const sub = s.round<LupiRound>().subs[0];
    const i = sub.shown - 1;
    return { cell: sub.cells![i], timing: lupiCellTiming(sub.cells![i].count, i === sub.winnerCell, sub.cells![i].again) };
  };
  const shownCell = () => (screenView(s.engine).round as { cells: { count: number; names: string[] | null }[] }).cells.at(-1)!;
  s.advance(current().timing.total);
  // 2명 칸: 두근두근이 끝나기 전에는 쓴 사람 목록이 없고, 끝나면 제출 순서대로 나옴
  const dup = current();
  assert.equal(dup.cell.count, 2);
  assert.equal(shownCell().names, null);
  s.advance(dup.timing.nameIn);
  assert.deepEqual(shownCell().names, [0, 1].map((i) => s.engine.nameOf(s.idOf(fresh[i]))));
  s.advance(dup.timing.total - dup.timing.nameIn);
  s.advance(current().timing.total); // 묶음 0명 칸
  const r = s.round<LupiRound>();
  assert.equal(r.stage, 'done');
  const win = s.engine.data.wins.find((w) => !w.voided && w.prizeId === 'p4')!;
  assert.equal(win.participantId, s.idOf(fresh[2]));
  assert.equal(s.engine.data.gifts.length, 0); // 기당첨자는 제외(작은 선물 없음)
  // 우승자 이름은 0 → 1, 두근두근 뒤에 공개
  const winnersOf = () => (screenView(s.engine).round as { winners: { name: string; value: string | null }[] }).winners;
  assert.deepEqual(winnersOf(), []);
  s.advance(LUPI.introMs + LUPI.riseMs + LUPI.heartMs);
  assert.deepEqual(winnersOf().map((w) => w.value), ['123456789012345678901234567890']);
  // 끝난 뒤 전체 숫자 공개: 진행자가 열기 전에는 없고, 열면 숫자마다 쓴 사람(작은 숫자부터, 제출 순)
  type Board = { total: number; winValue: string | null; rows: { value: string; count: number; names: string[]; win: boolean; again: boolean }[] };
  const boardOf = () => (screenView(s.engine).round as { board: Board | null }).board;
  assert.equal(boardOf(), null);
  s.advance(10_000); // 당첨 연출이 끝난 뒤
  assert.equal(adminView(s.engine, 'admin').actions.find((a) => a.primary)?.cmd.type, 'lupi.board');
  s.cmd({ type: 'lupi.board', show: true });
  const board = boardOf()!;
  assert.equal(board.total, 5);
  assert.equal(board.winValue, '123456789012345678901234567890');
  assert.deepEqual(
    board.rows.map((x) => [x.value, x.count, x.win, x.again]),
    [
      ['1', 1, false, true], // 기당첨자가 혼자 쓴 1(또?)
      ['2', 2, false, false],
      ['123456789012345678901234567890', 1, true, false],
      ['123456789012345678901234567891', 1, false, false], // 혼자 썼지만 더 작은 유일값에 진 “아까운 숫자”
    ],
  );
  assert.deepEqual(board.rows[1].names, [0, 1].map((i) => s.engine.nameOf(s.idOf(fresh[i]))));
  // 연 뒤에는 다음 상품이 다음 동작, 닫기도 가능
  const after = adminView(s.engine, 'admin').actions;
  assert.notEqual(after.find((a) => a.primary)?.cmd.type, 'lupi.board');
  assert.ok(after.some((a) => a.cmd.type === 'lupi.board' && !a.primary));
  s.cmd({ type: 'lupi.board', show: false });
  assert.equal(boardOf(), null);
});

test('파티 경품추첨 · 숫자 심리전: 유일한 숫자가 없으면 숫자를 낸 사람 중에서 랜덤 추첨(수동 공개는 진행자가 누름)', () => {
  const s = partySetup();
  const [a, b, c, d, e] = seedPlayers(s, 5);
  s.cmd({ type: 'settings.update', patch: { lupiRevealMode: 'manual' } });
  s.cmd({ type: 'round.create', prizeId: 'p4' });
  s.cmd({ type: 'entry.open' });
  const no = s.round<LupiRound>().no;
  for (const [tk, v] of [[a, '3'], [b, '3'], [c, '9'], [d, '9']] as const) s.act(tk, { type: 'lupi', roundNo: no, sub: 1, value: v });
  s.advance(s.round<LupiRound>().timeLimitSec * 1000 + LUPI.graceMs + 1); // 시간이 지나 자동 마감
  assert.equal(s.round<LupiRound>().stage, 'closed');
  s.cmd({ type: 'lupi.reveal' });
  while (s.round<LupiRound>().stage === 'reveal') {
    s.advance(10_000); // 한 칸 연출이 끝나야 다음 칸(2명 이상 칸은 쓴 사람 목록까지 보여 줌)
    s.cmd({ type: 'lupi.step' });
  }
  assert.equal(s.round<LupiRound>().stage, 'draw');
  type Draw = { need: number; pool: number; at: number; names: string[] | null };
  const drawOf = () => (screenView(s.engine).round as { draw: Draw | null }).draw!;
  assert.deepEqual([drawOf().need, drawOf().pool, drawOf().at, drawOf().names], [1, 4, 0, null]); // 숫자를 안 낸 e는 대상 아님
  s.advance(10_000);
  assert.equal(adminView(s.engine, 'admin').actions.find((x) => x.primary)?.cmd.type, 'lupi.draw');
  s.cmd({ type: 'lupi.draw' });
  assert.equal(s.round<LupiRound>().stage, 'done');
  const wins = s.engine.data.wins.filter((w) => !w.voided && w.prizeId === 'p4').map((w) => w.participantId);
  assert.equal(wins.length, 1);
  assert.ok([a, b, c, d].map((tk) => s.idOf(tk)).includes(wins[0]));
  assert.ok(!wins.includes(s.idOf(e)));
  // 뽑힌 사람은 이름이 돌아간 뒤에 공개
  assert.equal(drawOf().names, null);
  s.advance(LUPI.drawSpinMs);
  assert.deepEqual(drawOf().names, [s.engine.nameOf(wins[0])]);
  assert.deepEqual((screenView(s.engine).round as { winners: { name: string; value: string | null }[] }).winners, [{ name: s.engine.nameOf(wins[0]), value: null }]);
});

test('파티 경품추첨 · 숫자 심리전: 아무도 내지 않았으면 재제출', () => {
  const s = partySetup();
  const [a] = seedPlayers(s, 2);
  s.cmd({ type: 'round.create', prizeId: 'p4' });
  s.cmd({ type: 'entry.open' });
  const no = s.round<LupiRound>().no;
  s.cmd({ type: 'lupi.close' });
  s.cmd({ type: 'lupi.reveal' });
  assert.equal(s.round<LupiRound>().stage, 'nowinner');
  s.cmd({ type: 'lupi.resubmit' });
  assert.equal(s.round<LupiRound>().subs.length, 2);
  assert.ok(s.act(a, { type: 'lupi', roundNo: no, sub: 2, value: '1' }).ok);
});

test('파티 경품추첨 · 마라톤: 참가 마감 뒤 미리 계산한 경기를 출발에 쓰고, 그 사이 수상 자리 수가 바뀌면 출발 때 다시 계산', () => {
  const s = partySetup();
  const tokens = seedPlayers(s, 10);
  const preparedSeed = () => (s.engine as unknown as { preparedRace: { race: { seed: number } } | null }).preparedRace?.race.seed ?? null;
  const enterRace = () => {
    s.cmd({ type: 'entry.open' });
    for (const tk of tokens) s.act(tk, { type: 'join', roundNo: s.round<MarathonRound>().no });
    assert.equal(s.engine.prepare(), false); // 참가 마감 전에는 계산하지 않음
    s.cmd({ type: 'entry.close' });
  };
  s.cmd({ type: 'round.create', prizeId: 'p1' });
  enterRace();
  assert.equal(s.engine.prepare(), true);
  assert.equal(s.engine.prepare(), false); // 이미 계산해 둠
  const seed = preparedSeed();
  assert.ok(seed !== null);
  assert.ok(!s.round<MarathonRound>().race); // 출발 전에는 회차에 없어 저장 · 화면으로 나가지 않음
  s.cmd({ type: 'marathon.start' });
  assert.equal(s.round<MarathonRound>().race!.seed, seed);
  assert.equal(preparedSeed(), null);

  // 다음 회차: 미리 계산한 뒤 남은 수량이 바뀌면 그 계산은 버리고 출발 때 새로 계산
  s.cmd({ type: 'round.create', prizeId: 'p1', force: true });
  enterRace();
  assert.equal(s.engine.prepare(), true);
  const stale = preparedSeed();
  s.cmd({ type: 'prize.update', id: 'p1', quantity: 2 }); // 수상 자리 3 → 2
  s.cmd({ type: 'marathon.start' });
  const race = s.round<MarathonRound>().race!;
  assert.notEqual(race.seed, stale);
  assert.ok(race.runners.length === 10);
});

test('파티 경품추첨 · 설정: 수상 순위 · 인원은 범위를 벗어나면 거절하고, 예전 저장 파일에 없으면 기본값', () => {
  const s = partySetup();
  assert.equal(s.engine.data.settings.marathonPlaces, 10);
  assert.deepEqual(s.engine.data.settings.nsecPlan.map((r) => [r.targetMs, r.practice, r.winners]), [[5000, true, 0], [7000, false, 1], [7700, false, 1], [7770, false, 1]]);
  assert.equal(s.engine.data.settings.lupiWinners, 1);
  assert.equal(s.run({ type: 'settings.update', patch: { marathonPlaces: 0 } }).ok, false);
  const real = { targetMs: 7000, practice: false, winners: 1 };
  for (const bad of [
    [],
    'x',
    [{ ...real, winners: 51 }],
    [{ ...real, winners: 0 }],
    [{ ...real, winners: 1.5 }],
    [{ ...real, targetMs: 999 }],
    [{ ...real, targetMs: 7005 }],
    [{ ...real, targetMs: 60_010 }],
    [{ targetMs: 5000, practice: true, winners: 0 }], // 실전이 하나도 없음
    Array.from({ length: 21 }, () => real),
  ]) {
    assert.equal(s.run({ type: 'settings.update', patch: { nsecPlan: bad as never } }).ok, false, JSON.stringify(bad));
  }
  assert.equal(s.run({ type: 'settings.update', patch: { lupiWinners: 1.5 } }).ok, false);
  assert.equal(s.run({ type: 'settings.update', patch: { lupiWinners: 51 } }).ok, false);
  s.cmd({ type: 'settings.update', patch: { marathonPlaces: 5, nsecPlan: [{ ...real, winners: 4 }], lupiWinners: 6 } });
  assert.deepEqual([s.engine.data.settings.marathonPlaces, s.engine.data.settings.nsecPlan, s.engine.data.settings.lupiWinners], [5, [{ ...real, winners: 4 }], 6]);
  // 예전 백업(설정 세 값이 없음)을 복원하면 기본값으로 채움
  const backup = JSON.parse(JSON.stringify(s.engine.backup()));
  delete backup.data.settings.marathonPlaces;
  delete backup.data.settings.nsecPlan;
  delete backup.data.settings.lupiWinners;
  const t = partySetup();
  assert.ok(t.engine.restore(backup).ok);
  assert.deepEqual([t.engine.data.settings.marathonPlaces, t.engine.data.settings.nsecPlan.map((r) => r.winners), t.engine.data.settings.lupiWinners], [10, [0, 1, 1, 1], 1]);
  // 라운드 계획이 생기기 전 백업(모든 라운드가 nsecWinners명)은 기본 순서에 그 인원을 옮김
  backup.data.settings.nsecWinners = 3;
  assert.ok(t.engine.restore(backup).ok);
  assert.deepEqual(t.engine.data.settings.nsecPlan.map((r) => r.winners), [0, 3, 3, 3]);
  assert.equal('nsecWinners' in t.engine.data.settings, false);
});

test('파티 경품추첨 · 마라톤: 정한 순위까지만 수상하고, 남은 상품 수량이 더 적으면 수량만큼', () => {
  const s = partySetup();
  const tokens = seedPlayers(s, 20);
  s.cmd({ type: 'prize.update', id: 'p1', quantity: 10 });
  s.cmd({ type: 'settings.update', patch: { marathonPlaces: 5 } });
  const race = () => {
    s.cmd({ type: 'round.create', prizeId: 'p1', force: true });
    s.cmd({ type: 'entry.open' });
    for (const tk of tokens) s.act(tk, { type: 'join', roundNo: s.round<MarathonRound>().no });
    s.cmd({ type: 'entry.close' });
    s.cmd({ type: 'marathon.start' });
    s.advance(MARATHON.countdownMs + s.round<MarathonRound>().race!.durationMs + 10);
    s.cmd({ type: 'marathon.result' });
    return s.round<MarathonRound>().awards!;
  };
  const first = race();
  assert.equal(first.filter((a) => a.kind === 'win').length, 5);
  assert.deepEqual(first.map((a) => a.rank), [1, 2, 3, 4, 5]);
  assert.equal(s.engine.remaining('p1'), 5);
  // 수량이 3개 남으면 5위까지가 아니라 3명
  s.cmd({ type: 'prize.update', id: 'p1', quantity: 8 });
  const second = race();
  assert.equal(second.filter((a) => a.kind === 'win').length, 3);
  assert.equal(s.engine.remaining('p1'), 0);
});

test('파티 경품추첨 · 정확히 N초: 상위 N명이 수상하고, 그 사이 기당첨자는 제외 · 발표용 화면에 수상 인원', () => {
  const s = partySetup();
  const tokens = seedPlayers(s, 12);
  const prevIds = new Set(runMarathon(s, tokens));
  const prevToken = tokens.find((tk) => prevIds.has(s.idOf(tk)))!;
  const others = tokens.filter((tk) => !prevIds.has(s.idOf(tk)));
  s.cmd({ type: 'settings.update', patch: { nsecPlan: [{ targetMs: 7000, practice: false, winners: 3 }] } });
  s.cmd({ type: 'round.create', prizeId: 'p3', force: true });
  s.cmd({ type: 'entry.open' });
  const no = s.round<NsecRound>().no;
  assert.equal((screenView(s.engine).round as { winners: number }).winners, 3);
  const records: [string, number][] = [[others[0], 7010], [prevToken, 7001], [others[1], 7020], [others[2], 7030], [others[3], 7040]];
  for (const [tk] of records) assert.ok(s.act(tk, { type: 'join', roundNo: no }).ok);
  s.cmd({ type: 'entry.close' });
  s.cmd({ type: 'nsec.start' });
  s.advance(NSEC.countdownMs + 7000 + 3000);
  for (const [tk, ms] of records) assert.ok(s.act(tk, { type: 'nsec', roundNo: no, ms, status: 'ok' }).ok);
  s.cmd({ type: 'nsec.reveal' });
  const r = s.round<NsecRound>();
  assert.deepEqual(r.awards!.map((a) => a.kind), ['again', 'win', 'win', 'win']);
  assert.deepEqual(r.awards!.filter((a) => a.kind === 'win').map((a) => a.participantId), [others[0], others[1], others[2]].map((tk) => s.idOf(tk)));
  assert.equal(s.engine.remaining('p3'), 0);
});

test('파티 경품추첨 · 숫자 심리전: 혼자 쓴 숫자를 작은 것부터 N명, 기당첨자는 건너뜀, 모자란 인원은 자동으로 랜덤 추첨', () => {
  const s = partySetup();
  const tokens = seedPlayers(s, 16);
  const prevIds = new Set(runMarathon(s, tokens));
  const prev = tokens.filter((tk) => prevIds.has(s.idOf(tk)));
  const fresh = tokens.filter((tk) => !prevIds.has(s.idOf(tk)));
  s.cmd({ type: 'settings.update', patch: { lupiWinners: 4 } });
  s.cmd({ type: 'prize.update', id: 'p4', quantity: 4 });
  s.cmd({ type: 'round.create', prizeId: 'p4', force: true });
  assert.equal(s.round<LupiRound>().winners, 4);
  s.cmd({ type: 'entry.open' });
  const no = s.round<LupiRound>().no;
  assert.equal((playerView(s.engine, fresh[0]) as { winners: number }).winners, 4);
  const plan: [string, string][] = [
    [fresh[0], '1'], [fresh[1], '1'], // 1: 2명 → 탈락
    [prev[0], '2'], // 2: 혼자 썼지만 기당첨자 → 제외
    [fresh[2], '3'], // 3: 1번째 당첨
    [fresh[3], '4'], // 4: 2번째 당첨
    [fresh[4], '5'], [fresh[5], '5'], // 5: 2명 → 탈락
    [fresh[6], '7'], // 7: 3번째 당첨, 유일한 숫자는 여기까지 → 1명 랜덤
  ];
  for (const [tk, v] of plan) {
    s.advance(10);
    assert.ok(s.act(tk, { type: 'lupi', roundNo: no, sub: 1, value: v }).ok);
  }
  s.cmd({ type: 'lupi.close' });
  const sub = s.round<LupiRound>().subs[0];
  assert.equal(sub.target, 4);
  assert.deepEqual(sub.winnerCells!.map((i) => sub.cells![i].from), ['3', '4', '7']);
  assert.equal(sub.winnerCell, -1); // 4명을 못 채워 끝까지 공개
  s.cmd({ type: 'lupi.reveal' });
  for (let i = 0; i < 20 && s.round<LupiRound>().stage === 'reveal'; i++) s.advance(15_000);
  // 자동 공개: 마지막 칸 연출이 끝나면 알아서 랜덤 추첨
  for (let i = 0; i < 5 && s.round<LupiRound>().stage === 'draw'; i++) s.advance(5_000);
  assert.equal(s.round<LupiRound>().stage, 'done');
  const wins = s.engine.data.wins.filter((w) => !w.voided && w.prizeId === 'p4').map((w) => w.participantId);
  assert.deepEqual(wins.slice(0, 3), [fresh[2], fresh[3], fresh[6]].map((tk) => s.idOf(tk)));
  assert.equal(wins.length, 4);
  // 랜덤은 숫자를 낸 사람 중 아직 당첨되지 않은 사람에서만(기당첨자 prev[0] 제외)
  assert.ok([fresh[0], fresh[1], fresh[4], fresh[5]].map((tk) => s.idOf(tk)).includes(wins[3]));
  assert.equal(s.engine.data.gifts.length, 0);
  assert.equal(s.engine.remaining('p4'), 0);
  s.advance(LUPI.drawSpinMs);
  const sv = screenView(s.engine).round as { target: number; winners: { name: string; value: string | null }[]; cells: { winNo: number; again: boolean }[] };
  assert.equal(sv.target, 4);
  assert.deepEqual(sv.winners.map((w) => w.value), ['3', '4', '7', null]);
  assert.deepEqual(sv.cells.filter((c) => c.winNo > 0).map((c) => c.winNo), [1, 2, 3]);
  assert.equal(sv.cells.find((c) => c.again) !== undefined, true);
});

test('파티 경품추첨 · 숫자 심리전: 당첨 인원 1명(기본)은 예전처럼 가장 작은 유일한 숫자', () => {
  const s = partySetup();
  const tokens = seedPlayers(s, 4);
  s.cmd({ type: 'round.create', prizeId: 'p4' });
  assert.equal(s.round<LupiRound>().winners, 1);
  s.cmd({ type: 'entry.open' });
  const no = s.round<LupiRound>().no;
  for (const [tk, v] of [[tokens[0], '1'], [tokens[1], '1'], [tokens[2], '2'], [tokens[3], '3']] as const) s.act(tk, { type: 'lupi', roundNo: no, sub: 1, value: v });
  s.cmd({ type: 'lupi.close' });
  s.cmd({ type: 'lupi.reveal' });
  for (let i = 0; i < 20 && s.round<LupiRound>().stage === 'reveal'; i++) s.advance(15_000);
  const wins = s.engine.data.wins.filter((w) => !w.voided && w.prizeId === 'p4').map((w) => w.participantId);
  assert.deepEqual(wins, [s.idOf(tokens[2])]);
  // 당첨 인원을 상품 수량보다 크게 정해도 수량만큼만 뽑음
  s.cmd({ type: 'settings.update', patch: { lupiWinners: 5 } });
  s.cmd({ type: 'prize.update', id: 'p4', quantity: 3 });
  s.cmd({ type: 'round.create', prizeId: 'p4', force: true });
  s.cmd({ type: 'entry.open' });
  const no2 = s.round<LupiRound>().no;
  for (const [tk, v] of [[tokens[0], '5'], [tokens[1], '6']] as const) s.act(tk, { type: 'lupi', roundNo: no2, sub: 1, value: v });
  s.cmd({ type: 'lupi.close' });
  assert.equal(s.round<LupiRound>().subs[0].target, 2); // 남은 수량 2개
});

// ───────── 파티 버전: 정확히 N초 라운드 계획

/** 정확히 N초 한 라운드를 끝까지(모두 목표 시각 근처에서 누름). 결과 공개 연출이 끝난 시각까지 진행 */
function playNsec(s: ReturnType<typeof setup>, tokens: string[]): NsecRound {
  s.cmd({ type: 'entry.open' });
  const { no, targetMs } = s.round<NsecRound>();
  for (const tk of tokens) assert.ok(s.act(tk, { type: 'join', roundNo: no }).ok);
  s.cmd({ type: 'entry.close' });
  s.cmd({ type: 'nsec.start' });
  s.advance(NSEC.countdownMs + targetMs + 3000);
  tokens.forEach((tk, i) => assert.ok(s.act(tk, { type: 'nsec', roundNo: no, ms: targetMs + 10 * (i + 1), status: 'ok' }).ok));
  s.cmd({ type: 'nsec.reveal' });
  const r = s.round<NsecRound>();
  s.advance(r.busyUntil - s.now() + 10);
  return s.round<NsecRound>();
}
const primaryOf = (s: ReturnType<typeof setup>) => adminView(s.engine, 'admin').actions.find((a) => a.primary)!;
const actionsOf = (s: ReturnType<typeof setup>) => adminView(s.engine, 'admin').actions.map((a) => a.label);
const winsIn = (r: NsecRound) => (r.awards ?? []).filter((a) => a.kind === 'win').length;

test('파티 경품추첨 · 정확히 N초 라운드 계획: 정한 초로 정한 횟수만큼, 라운드마다 정한 개수를 주고 끝나면 다음 상품으로', () => {
  const s = setup();
  s.cmd({ type: 'settings.update', patch: { edition: 'party' } });
  const tokens = seedPlayers(s, 20);
  s.cmd({ type: 'prize.update', id: 'p3', quantity: 7 });
  s.cmd({
    type: 'prize.plan',
    id: 'p3',
    plan: [
      { targetMs: 3000, practice: true, winners: 9 }, // 연습은 선물 없음(값을 보내도 0)
      { targetMs: 4000, practice: false, winners: 4 },
      { targetMs: 9990, practice: false, winners: 3 },
    ],
  });
  assert.equal(s.engine.planOf('p3')[0].winners, 0);
  assert.ok(s.engine.recentLogs.some((l) => l.text === `정확히 N초 라운드 — ${s.engine.prize('p3')!.name}: 연습 3초 → 4초 4개 → 9.99초 3개`));
  s.cmd({ type: 'round.create', prizeId: 'p3' });
  assert.equal(primaryOf(s).label, '참가 열기 (연습 · 3초)');
  let r = playNsec(s, tokens);
  assert.deepEqual([r.plan, r.targetMs, r.practice, winsIn(r)], [0, 3000, true, 0]);

  assert.equal(primaryOf(s).label, '다음 라운드 준비: 실전 1/2 · 4초 · 선물 4개');
  s.cmd(primaryOf(s).cmd);
  let sv = screenView(s.engine).round as ScreenNsec;
  assert.deepEqual([sv.realNo, sv.realTotal, sv.winners, sv.targetMs], [1, 2, 4, 4000]);
  r = playNsec(s, tokens);
  assert.deepEqual([r.plan, winsIn(r), s.engine.remaining('p3')], [1, 4, 3]);

  s.cmd(primaryOf(s).cmd);
  sv = screenView(s.engine).round as ScreenNsec;
  assert.deepEqual([sv.realNo, sv.realTotal, sv.winners, sv.targetMs], [2, 2, 3, 9990]);
  r = playNsec(s, tokens);
  assert.deepEqual([winsIn(r), s.engine.remaining('p3')], [3, 0]);
  // 계획한 라운드를 다 했으니 다음 상품으로
  assert.equal(primaryOf(s).cmd.type, 'show.prize');
  assert.ok(!actionsOf(s).some((l) => l.includes('라운드')));
});

test('파티 경품추첨 · 정확히 N초 라운드 계획: 결과를 공개하는 동안에는 마지막 라운드라도 넘어가지 않는다', () => {
  const s = setup();
  s.cmd({ type: 'settings.update', patch: { edition: 'party' } });
  s.cmd({ type: 'prize.update', id: 'p3', quantity: 3 });
  s.cmd({ type: 'prize.plan', id: 'p3', plan: [{ targetMs: 2000, practice: false, winners: 3 }] });
  const tokens = seedPlayers(s, 12);
  s.cmd({ type: 'round.create', prizeId: 'p3' });
  s.cmd({ type: 'entry.open' });
  const { no } = s.round<NsecRound>();
  for (const tk of tokens) s.act(tk, { type: 'join', roundNo: no });
  s.cmd({ type: 'entry.close' });
  s.cmd({ type: 'nsec.start' });
  s.advance(NSEC.countdownMs + 5000);
  tokens.forEach((tk, i) => s.act(tk, { type: 'nsec', roundNo: no, ms: 2000 + i * 10, status: 'ok' }));
  s.cmd({ type: 'nsec.reveal' });
  assert.ok(primaryOf(s).disabled);
  s.advance(s.round<NsecRound>().busyUntil - s.now() + 10);
  assert.equal(primaryOf(s).disabled, undefined);
});

test('파티 경품추첨 · 정확히 N초 라운드 계획: 상품이 먼저 떨어지면 거기서 끝, 남으면 한 라운드 더 할 수 있다', () => {
  // 상품 3개인데 라운드마다 2개씩 3번: 두 번째 라운드는 남은 1개만 주고 끝
  const s = setup();
  s.cmd({ type: 'settings.update', patch: { edition: 'party' } });
  s.cmd({ type: 'prize.update', id: 'p3', quantity: 3 });
  s.cmd({ type: 'prize.plan', id: 'p3', plan: [7000, 7700, 7770].map((targetMs) => ({ targetMs, practice: false, winners: 2 })) });
  const tokens = seedPlayers(s, 15);
  s.cmd({ type: 'round.create', prizeId: 'p3' });
  assert.equal(winsIn(playNsec(s, tokens)), 2);
  assert.equal(primaryOf(s).label, '다음 라운드 준비: 실전 2/3 · 7.7초 · 선물 1개');
  s.cmd(primaryOf(s).cmd);
  assert.equal(winsIn(playNsec(s, tokens)), 1);
  assert.equal(primaryOf(s).cmd.type, 'show.prize');

  // 상품 5개인데 계획은 1번 2개: 계획이 끝나면 다음 상품이 먼저, 남은 3개는 원하면 더
  const t = setup();
  t.cmd({ type: 'settings.update', patch: { edition: 'party' } });
  t.cmd({ type: 'prize.plan', id: 'p3', plan: [{ targetMs: 6000, practice: false, winners: 2 }] });
  const people = seedPlayers(t, 15);
  t.cmd({ type: 'prize.update', id: 'p3', quantity: 5 });
  t.cmd({ type: 'round.create', prizeId: 'p3' });
  playNsec(t, people);
  assert.equal(primaryOf(t).cmd.type, 'show.prize');
  const more = adminView(t.engine, 'admin').actions.find((a) => a.label === '한 라운드 더 하기 (남은 상품 3개)')!;
  t.cmd(more.cmd);
  const extra = t.round<NsecRound>();
  assert.deepEqual([extra.plan, extra.targetMs, extra.winners, extra.practice], [1, 6000, 2, false]);
  const sv = screenView(t.engine).round as ScreenNsec;
  assert.deepEqual([sv.realNo, sv.realTotal], [2, 2]); // 계획에 한 줄이 늘어남
  assert.equal(winsIn(playNsec(t, people)), 2);
  assert.equal(t.engine.remaining('p3'), 1);
});

test('파티 경품추첨 · 정확히 N초 라운드 계획: 시작 전이면 지금 라운드에 바로 적용, 시작한 라운드는 잠기고 다음 라운드만 바꿀 수 있다', () => {
  const s = setup();
  s.cmd({ type: 'settings.update', patch: { edition: 'party' } });
  const tokens = seedPlayers(s, 12);
  const row = (targetMs: number, winners: number) => ({ targetMs, practice: false, winners });
  s.cmd({ type: 'prize.update', id: 'p3', quantity: 3 });
  s.cmd({ type: 'prize.plan', id: 'p3', plan: [row(7000, 1), row(8000, 1)] });
  s.cmd({ type: 'round.create', prizeId: 'p3' });
  s.cmd({ type: 'entry.open' });
  // 참가를 받는 중에 목표 · 선물 · 다음 라운드를 바꿈
  s.cmd({ type: 'prize.plan', id: 'p3', plan: [row(6500, 2), row(8800, 1), row(9000, 1)] });
  assert.deepEqual([s.round<NsecRound>().targetMs, s.round<NsecRound>().winners], [6500, 2]);
  // 준비 중인 라운드를 빼는 계획은 거절
  const { no } = s.round<NsecRound>();
  for (const tk of tokens) s.act(tk, { type: 'join', roundNo: no });
  s.cmd({ type: 'entry.close' });
  s.cmd({ type: 'nsec.start' });
  const tooLate = s.run({ type: 'prize.plan', id: 'p3', plan: [row(6500, 1), row(8800, 1)] });
  assert.equal(tooLate.ok, false);
  s.cmd({ type: 'prize.plan', id: 'p3', plan: [row(6500, 2), row(3000, 1)] }); // 다음 라운드는 바꿀 수 있음
  assert.deepEqual([s.round<NsecRound>().targetMs, s.round<NsecRound>().winners], [6500, 2]);
  s.advance(NSEC.countdownMs + 9000);
  tokens.forEach((tk, i) => s.act(tk, { type: 'nsec', roundNo: no, ms: 6500 + i, status: 'ok' }));
  s.cmd({ type: 'nsec.reveal' });
  s.advance(s.round<NsecRound>().busyUntil - s.now() + 10);
  assert.equal(winsIn(s.round<NsecRound>()), 2);
  assert.equal(primaryOf(s).label, '다음 라운드 준비: 실전 2/2 · 3초 · 선물 1개');

  // 다시 시작하면 같은 라운드를 다시(계획의 같은 줄)
  s.cmd({ type: 'round.restart' });
  assert.deepEqual([s.round<NsecRound>().plan, s.round<NsecRound>().targetMs, s.round<NsecRound>().winners, s.engine.remaining('p3')], [0, 6500, 2, 3]);
  // 진행 탭의 목표 초 명령으로 바꿔도 계획의 그 줄이 함께 바뀜
  s.cmd({ type: 'nsec.config', targetMs: 5000 });
  assert.deepEqual([s.round<NsecRound>().targetMs, s.engine.planOf('p3')[0]], [5000, row(5000, 2)]);
});

test('파티 경품추첨 · 정확히 N초: 다른 게임을 하고 돌아와도 하던 라운드부터 이어서', () => {
  const s = setup();
  s.cmd({ type: 'settings.update', patch: { edition: 'party' } });
  s.cmd({ type: 'prize.update', id: 'p3', quantity: 3 });
  s.cmd({ type: 'prize.plan', id: 'p3', plan: defaultNsecPlan() }); // 연습 5초 → 7초 → 7.7초 → 7.77초
  const tokens = seedPlayers(s, 12);
  s.cmd({ type: 'round.create', prizeId: 'p3' });
  playNsec(s, tokens); // 연습
  s.cmd(primaryOf(s).cmd);
  playNsec(s, tokens); // 실전 1
  s.cmd({ type: 'round.create', prizeId: 'p4' });
  s.cmd({ type: 'round.create', prizeId: 'p3', force: true });
  assert.deepEqual([s.round<NsecRound>().plan, s.round<NsecRound>().targetMs], [2, 7700]);
});

test('파티 경품추첨 · 정확히 N초 라운드 계획은 상품마다 따로: 한 상품을 바꾸거나 진행해도 다른 상품은 그대로, 따로 정하지 않은 상품은 기본 계획', () => {
  const s = setup();
  s.cmd({ type: 'settings.update', patch: { edition: 'party' } });
  const tokens = seedPlayers(s, 12);
  const row = (targetMs: number, winners: number) => ({ targetMs, practice: false, winners });
  // 처음 목록: p3 = 5초 1개, p5 = 32초 3개
  s.cmd({ type: 'prize.plan', id: 'p3', plan: [row(6000, 1)] });
  assert.deepEqual(s.engine.planOf('p5'), [row(32_000, 3)]);
  // 설정의 기본 계획은 따로 정한 계획이 있는 상품에 영향 없고, 새로 추가한 N초 상품이 따름
  s.cmd({ type: 'settings.update', patch: { nsecPlan: [row(9000, 2)] } });
  assert.deepEqual(s.engine.planOf('p3'), [row(6000, 1)]);
  const extra = s.cmd({ type: 'prize.add', name: '추가 N초 경품', quantity: 2, game: 'nsec' }) as unknown as string;
  assert.deepEqual(s.engine.planOf(extra), [row(9000, 2)]);
  // 다른 게임 상품 · 잘못된 계획은 거절
  assert.equal(s.run({ type: 'prize.plan', id: 'p1', plan: [row(5000, 1)] }).ok, false);
  assert.equal(s.run({ type: 'prize.plan', id: 'p3', plan: [row(5005, 1)] }).ok, false);
  assert.equal(s.run({ type: 'prize.plan', id: 'p3', plan: [] }).ok, false);

  s.cmd({ type: 'round.create', prizeId: 'p3' });
  assert.deepEqual([s.round<NsecRound>().targetMs, s.round<NsecRound>().winners], [6000, 1]);
  // 진행 탭에서 목표 초를 바꾸면 그 상품의 계획만 바뀜
  s.cmd({ type: 'nsec.config', targetMs: 6500 });
  assert.deepEqual([s.engine.planOf('p3'), s.engine.planOf('p5'), s.engine.data.settings.nsecPlan], [[row(6500, 1)], [row(32_000, 3)], [row(9000, 2)]]);
  playNsec(s, tokens);
  assert.equal(adminView(s.engine, 'admin').prizes.find((p) => p.id === 'p3')!.planDone, 1);

  // 다음 상품은 자기 계획의 처음부터
  s.cmd({ type: 'round.create', prizeId: 'p5' });
  assert.deepEqual([s.round<NsecRound>().plan, s.round<NsecRound>().targetMs, s.round<NsecRound>().winners], [0, 32_000, 3]);
  // 끝난 라운드는 다른 게임을 하는 중에도 잠기고, 뒤에 줄을 더하는 것은 됨
  assert.equal(s.run({ type: 'prize.plan', id: 'p3', plan: [row(7000, 1)] }).ok, false);
  s.cmd({ type: 'prize.plan', id: 'p3', plan: [row(6500, 1), row(7000, 1)] });
  // 기본 계획을 바꿔도 지금 라운드(따로 정한 계획)는 그대로, 그 상품의 계획을 바꾸면 바로 적용
  s.cmd({ type: 'settings.update', patch: { nsecPlan: [row(4000, 1)] } });
  assert.deepEqual([s.round<NsecRound>().targetMs, s.round<NsecRound>().winners], [32_000, 3]);
  s.cmd({ type: 'prize.plan', id: 'p5', plan: [row(30_000, 3)] });
  assert.equal(s.round<NsecRound>().targetMs, 30_000);
  const sv = screenView(s.engine).round as ScreenNsec;
  assert.deepEqual([sv.realNo, sv.realTotal, sv.winners], [1, 1, 3]);
  assert.equal(primaryOf(s).label, '참가 열기 (실전 1/1 · 30초 · 선물 3개)');
});

/** 서버 기본값(EVENT_EDITION 없음)으로 처음 켠 엔진 */
function defaultSetup() {
  const saved = process.env.EVENT_EDITION;
  delete process.env.EVENT_EDITION;
  try {
    return setup();
  } finally {
    process.env.EVENT_EDITION = saved;
  }
}

test('서버 기본값은 겨울파티: 파티 경품추첨 버전 · 정한 상품 7개 · 마라톤 10위까지 · 숫자 심리전 1명 · 제출 20초(EVENT_EDITION=yearend면 송년회)', () => {
  const d = defaultSetup().engine.data;
  assert.deepEqual([d.settings.edition, d.settings.title, d.settings.marathonPlaces, d.settings.lupiWinners, d.settings.lupiTimeLimitSec], ['party', '2026 SSC 겨울파티', 10, 1, 20]);
  assert.deepEqual(d.prizes, defaultPrizes('party'));
  const y = setup().engine.data.settings;
  assert.deepEqual([y.edition, y.lupiTimeLimitSec], ['yearend', 60]);
});

test('매스 마라톤 경기 길이: 파티 버전은 출발 버튼부터 약 30초, 송년회 버전은 약 1분 그대로', () => {
  const run = (s: ReturnType<typeof setup>) => {
    const tokens = seedPlayers(s, 30);
    s.cmd({ type: 'round.create', prizeId: 'p1', force: true });
    s.cmd({ type: 'entry.open' });
    for (const tk of tokens) s.act(tk, { type: 'join', roundNo: s.round<MarathonRound>().no });
    s.cmd({ type: 'entry.close' });
    s.cmd({ type: 'marathon.start' });
    return MARATHON.countdownMs + s.round<MarathonRound>().race!.durationMs;
  };
  const party = run(defaultSetup());
  assert.ok(party >= 27_000 && party <= 36_000, `파티 ${party}ms`);
  const yearend = run(setup());
  assert.ok(yearend >= 50_000 && yearend <= 72_000, `송년회 ${yearend}ms`);
});

test('겨울파티 사전 설정: 다음 동작만 눌러도 정한 순서 · 방식대로 상품 7개를 모두 주고 최종 발표로', () => {
  const s = defaultSetup();
  const tokens = seedPlayers(s, 40);
  const shown: string[] = [];
  for (let step = 0; step < 5000 && primaryOf(s).cmd.type !== 'show.finale'; step++) {
    const a = primaryOf(s);
    if (a.disabled) {
      s.advance(1000);
      continue;
    }
    s.cmd(a.cmd);
    if (a.cmd.type === 'show.prize') shown.push(a.cmd.prizeId);
    const r = s.engine.current();
    if (!r || a.cmd.type !== 'entry.open' && a.cmd.type !== 'nsec.start') continue;
    if (r.game === 'lupi') tokens.forEach((tk, i) => assert.ok(s.act(tk, { type: 'lupi', roundNo: r.no, sub: r.subs.length, value: String(i + 1) }).ok));
    else if (a.cmd.type === 'entry.open') tokens.forEach((tk) => assert.ok(s.act(tk, { type: 'join', roundNo: r.no }).ok));
    else if (r.game === 'nsec') {
      s.advance(NSEC.countdownMs + r.targetMs + 3000);
      tokens.forEach((tk, i) => assert.ok(s.act(tk, { type: 'nsec', roundNo: r.no, ms: r.targetMs + 10 * (i + 1), status: 'ok' }).ok));
    }
  }
  assert.equal(primaryOf(s).label, '최종 수상자 발표');
  const order = ['p1', 'p3', 'p5', 'p4', 'p6', 'p7', 'p8'];
  assert.deepEqual(shown, order);
  // 상품마다 한 판에: 마라톤 10 · 4 · 3명, 정확히 5초 1명 · 32초 3명, 숫자 심리전 1명씩
  const rounds = s.engine.data.rounds.filter((r) => !r.voided);
  assert.deepEqual(rounds.map((r) => r.prizeId), order);
  assert.deepEqual(rounds.filter((r): r is NsecRound => r.game === 'nsec').map((r) => [r.targetMs, r.practice, r.winners]), [[5000, false, 1], [32_000, false, 3]]);
  const wins = s.engine.data.wins.filter((w) => !w.voided);
  assert.deepEqual(order.map((id) => wins.filter((w) => w.prizeId === id).length), [10, 1, 3, 1, 1, 4, 3]);
  assert.equal(new Set(wins.map((w) => w.participantId)).size, 23); // 한 사람은 한 번만
  // 최종 발표: 같은 상품(숫자 심리전 두 판)은 한 줄, 32초는 1등부터(1등 1개월 · 2 · 3등 원데이)
  s.cmd(primaryOf(s).cmd);
  const finale = screenView(s.engine).finale!;
  assert.equal(finale.prizes.length, 6);
  const sec32 = rounds.find((r): r is NsecRound => r.game === 'nsec' && r.targetMs === 32_000)!;
  const byRank = sec32.awards!.filter((a) => a.kind === 'win').map((a) => s.engine.nameOf(a.participantId));
  assert.deepEqual(finale.prizes.find((p) => p.id === 'p5')!.winners, byRank);
});
