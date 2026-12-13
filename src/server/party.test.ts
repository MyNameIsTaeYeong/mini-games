// 파티 경품추첨 버전의 두 가지 약속을 무작위 행사로 확인합니다(사람 수 · 수량 · 수상 인원 · 기록 · 숫자를 매번 다르게).
//   1) 한 사람은 행사 전체에서 한 번만 당첨: 이미 받은 사람이 당첨 자리에 오면 빼고 바로 다음 순위로(건너뛰는 사람 없이)
//   2) 숫자 심리전: 혼자 쓴 숫자가 모자라면 나머지는 숫자를 낸 사람 중 아직 안 받은 사람에서 랜덤으로
// 많이 돌려 보려면: PARTY_RUNS=5000 node --test src/server/party.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';
import { compareDecimal } from '../shared/lupi.ts';
import { LUPI, MARATHON, NSEC } from '../shared/timing.ts';
import type { AdminCommand, Id, LupiRound, MarathonRound, NsecRound, PlayerAction, ScreenLupi } from '../shared/types.ts';
import { Store } from './db.ts';
import { Engine } from './engine.ts';
import { finishOrder } from './games/marathon.ts';
import { seededRandom } from './random.ts';
import { playerView, screenView } from './views.ts';

const RUNS = Number(process.env.PARTY_RUNS) || 40;

function party(people: number) {
  let t = Date.UTC(2026, 11, 19, 10, 0, 0);
  const engine = new Engine(new Store(':memory:'), { now: () => t });
  engine.adminConnected('a');
  let n = 0;
  const cmd = (c: AdminCommand) => {
    const ack = engine.admin('a', { id: `c${++n}`, rev: engine.data.flowRev, cmd: c });
    if (!ack.ok) throw new Error(`${c.type}: ${ack.error}`);
  };
  cmd({ type: 'settings.update', patch: { edition: 'party' } });
  const tokens = Array.from({ length: people }, (_, i) => {
    const ack = engine.player(null, { type: 'enter', name: `참가자${i + 1}` });
    assert.ok(ack.ok);
    return ack.data!.token!;
  });
  return {
    engine,
    cmd,
    tokens,
    act: (token: string, a: PlayerAction) => {
      const ack = engine.player(token, a);
      assert.ok(ack.ok, ack.ok ? '' : ack.error);
    },
    advance: (ms: number) => {
      t += ms;
      engine.tick();
    },
    now: () => t,
    idOf: (token: string) => engine.participantByToken(token)!.id,
    round: <R>() => engine.current() as R,
    winsOf: (roundId: Id) => engine.data.wins.filter((w) => !w.voided && w.roundId === roundId).map((w) => w.participantId),
  };
}

type Party = ReturnType<typeof party>;

/** 순위대로 채운 결과가 맞는지: 앞에서부터 이미 받은 사람만 빠지고, 안 받은 사람은 한 명도 건너뛰지 않음 */
function checkRanked(s: Party, order: Id[], before: Set<Id>, slots: number, roundId: Id, what: string): number {
  const expected = order.filter((id) => !before.has(id)).slice(0, slots);
  assert.deepEqual(s.winsOf(roundId), expected, what);
  const r = s.round<MarathonRound | NsecRound>();
  const last = expected.length ? order.indexOf(expected[expected.length - 1]) : order.length - 1;
  // 앞 화면에 보이는 자리: 마지막 당첨자까지의 순위 그대로(받은 사람은 again)
  const shown = expected.length < slots ? order : order.slice(0, last + 1);
  assert.deepEqual(r.awards!.map((a) => [a.participantId, a.kind, a.rank]), slots > 0 ? shown.map((id, i) => [id, before.has(id) ? 'again' : 'win', i + 1]) : []);
  return r.awards!.filter((a) => a.kind === 'again').length;
}

test(`무작위 행사 ${RUNS}번: 중복 당첨 없이 다음 순위로, 숫자 심리전은 모자란 만큼 랜덤으로`, () => {
  const seen = { again: 0, draws: 0, drawn: 0, short: 0, allRandom: 0, excluded: 0 };
  for (let run = 0; run < RUNS; run++) {
    const rnd = seededRandom(run * 7919 + 13);
    const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
    const s = party(int(4, 30));
    const { engine } = s;
    const won = () => engine.prevSet();
    const some = (p: number) => {
      const list = s.tokens.filter(() => rnd() < p);
      return list.length ? list : [s.tokens[0]];
    };
    s.cmd({ type: 'prize.update', id: 'p1', quantity: int(1, 9) });
    s.cmd({ type: 'prize.update', id: 'p3', quantity: int(1, 9) });
    s.cmd({ type: 'prize.update', id: 'p4', quantity: int(1, 9) });
    s.cmd({
      type: 'settings.update',
      patch: {
        marathonPlaces: int(1, 5),
        lupiWinners: int(1, 8),
        nsecPlan: Array.from({ length: int(1, 4) }, () => ({ targetMs: int(3, 9) * 1000, practice: false, winners: int(1, 4) })),
      },
    });

    // 게임 순서도 매번 다르게(마라톤은 두 번까지, 정확히 N초는 정한 라운드만큼)
    const games = ['p1', 'p3', 'p4', 'p1', 'p3'].sort(() => rnd() - 0.5);
    for (const prizeId of games) {
      do {
        if (engine.remaining(prizeId) === 0) break;
        if (prizeId === 'p3' && !engine.nsecNextRow('p3')) break;
        s.cmd({ type: 'round.create', prizeId, force: true });
        s.cmd({ type: 'entry.open' });
        const before = won();
        const left = engine.remaining(prizeId);
        const { no, id, game } = s.round<MarathonRound | NsecRound | LupiRound>();
        if (game === 'marathon') {
          for (const tk of some(0.8)) s.act(tk, { type: 'join', roundNo: no });
          s.cmd({ type: 'entry.close' });
          s.cmd({ type: 'marathon.start' });
          s.advance(MARATHON.countdownMs + s.round<MarathonRound>().race!.durationMs + 10);
          s.cmd({ type: 'marathon.result' });
          const order = finishOrder(s.round<MarathonRound>().race!);
          seen.again += checkRanked(s, order, before, Math.min(engine.data.settings.marathonPlaces, left), id, `마라톤 ${run}`);
          s.advance(MARATHON.resultMs + 10);
        } else if (game === 'nsec') {
          const joined = some(0.8);
          for (const tk of joined) s.act(tk, { type: 'join', roundNo: no });
          s.cmd({ type: 'entry.close' });
          s.cmd({ type: 'nsec.start' });
          const { targetMs, winners } = s.round<NsecRound>();
          s.advance(NSEC.countdownMs + targetMs + 5000);
          for (const tk of joined) s.act(tk, { type: 'nsec', roundNo: no, ms: targetMs + int(-900, 900), status: 'ok' });
          s.cmd({ type: 'nsec.reveal' });
          const r = s.round<NsecRound>();
          // 순위는 오차가 작은 순서
          r.ranking!.forEach((x, i) => i > 0 && assert.ok(r.ranking![i - 1].error <= x.error));
          seen.again += checkRanked(s, r.ranking!.map((x) => x.participantId), before, Math.min(winners!, left), id, `N초 ${run}`);
          s.advance(r.busyUntil - s.now() + 10);
        } else {
          // 작은 숫자에 몰려 겹치게: 혼자 쓴 숫자가 하나도 없는 경우부터 넉넉한 경우까지 골고루
          const span = int(1, 14);
          const sent = new Map<Id, string>();
          for (const tk of some(0.85)) {
            const value = String(int(1, span));
            s.act(tk, { type: 'lupi', roundNo: no, sub: 1, value });
            sent.set(s.idOf(tk), value);
          }
          s.cmd({ type: 'lupi.close' });
          s.cmd({ type: 'lupi.reveal' });
          let notice: ScreenLupi['draw'] = null; // 추첨 직전 안내: “나머지 N명은 랜덤 추첨! 이미 당첨된 N명을 뺀 N명 중에서”
          for (let i = 0; i < 80 && s.round<LupiRound>().stage !== 'done'; i++) {
            if (s.round<LupiRound>().stage === 'draw') notice = (screenView(engine).round as ScreenLupi).draw;
            s.advance(12_000);
          }
          const r = s.round<LupiRound>();
          assert.equal(r.stage, 'done');
          const target = Math.min(engine.data.settings.lupiWinners, left);
          const counts = new Map<string, Id[]>();
          for (const [who, v] of sent) counts.set(v, [...(counts.get(v) ?? []), who]);
          const unique = [...counts].filter(([, who]) => who.length === 1).sort(([a], [b]) => compareDecimal(a, b)).map(([, who]) => who[0]);
          const byNumber = unique.filter((x) => !before.has(x)).slice(0, target);
          seen.excluded += unique.filter((x) => before.has(x)).length;
          const pool = [...sent.keys()].filter((x) => !before.has(x) && !byNumber.includes(x));
          const wins = s.winsOf(id);
          assert.deepEqual(wins.slice(0, byNumber.length), byNumber, `혼자 쓴 작은 숫자부터 ${run}`);
          const random = wins.slice(byNumber.length);
          assert.equal(random.length, Math.min(target - byNumber.length, pool.length), `모자란 인원 ${run}`);
          assert.ok(random.every((x) => pool.includes(x)), `랜덤은 숫자를 낸, 아직 안 받은 사람에서만 ${run}`);
          if (notice) assert.deepEqual([notice.need, notice.pool, notice.excluded], [random.length, pool.length, sent.size - pool.length], `안내와 실제 추첨 ${run}`);
          if (random.length) {
            seen.draws++;
            seen.drawn += random.length;
            if (byNumber.length === 0) seen.allRandom++;
            if (pool.length < target - byNumber.length) seen.short++;
          }
          // 화면의 당첨자 목록도 같은 사람 · 같은 순서(랜덤은 이름이 멈춘 뒤)
          s.advance(LUPI.drawSpinMs + LUPI.drawHoldMs + 10);
          const shown = (screenView(engine).round as ScreenLupi).winners;
          assert.deepEqual(shown.map((w) => w.name), wins.map((x) => engine.nameOf(x)));
          assert.deepEqual(shown.map((w) => w.value === null), wins.map((_, i) => i >= byNumber.length));
          // 휴대폰에는 본인 결과만: 이번에 받은 사람은 win, 이미 받았는데 혼자 쓴 사람은 again
          for (const tk of s.tokens) {
            const my = playerView(engine, tk).mine!.round!;
            const who = s.idOf(tk);
            if (wins.includes(who)) assert.equal(my.award, 'win');
            else if (before.has(who)) assert.notEqual(my.award, 'win');
            else assert.equal(my.award, null);
          }
        }
        // 어느 순간에도 한 사람이 두 번 받지 않고, 상품 수량을 넘지 않음
        const ids = engine.data.wins.filter((w) => !w.voided).map((w) => w.participantId);
        assert.equal(new Set(ids).size, ids.length, `중복 당첨 ${run}`);
        for (const p of engine.data.prizes) assert.ok(engine.data.wins.filter((w) => !w.voided && w.prizeId === p.id).length <= p.quantity);
        assert.equal(engine.data.gifts.length, 0);
      } while (prizeId === 'p3');
    }
  }
  if (process.env.PARTY_RUNS) console.log(`# 기당첨자 제외 ${seen.again}번(순위 게임) · ${seen.excluded}번(혼자 쓴 숫자) / 랜덤 추첨 ${seen.draws}번에 ${seen.drawn}명, 그중 전원 랜덤 ${seen.allRandom}번 · 뽑을 사람이 모자람 ${seen.short}번`);
  // 확인하려던 상황이 실제로 일어났는지
  for (const [what, times] of Object.entries(seen)) assert.ok(times > 0, `${what} 상황이 한 번도 나오지 않음`);
});

test('숫자 심리전 랜덤 추첨은 누구나 같은 확률로, 이미 받은 사람은 한 번도 뽑히지 않는다', () => {
  const s = party(12);
  // 먼저 마라톤으로 두 명이 받음
  s.cmd({ type: 'prize.update', id: 'p1', quantity: 2 });
  s.cmd({ type: 'prize.update', id: 'p4', quantity: 3 });
  s.cmd({ type: 'settings.update', patch: { marathonPlaces: 2, lupiWinners: 3 } });
  s.cmd({ type: 'round.create', prizeId: 'p1' });
  s.cmd({ type: 'entry.open' });
  for (const tk of s.tokens) s.act(tk, { type: 'join', roundNo: s.round<MarathonRound>().no });
  s.cmd({ type: 'entry.close' });
  s.cmd({ type: 'marathon.start' });
  s.advance(MARATHON.countdownMs + s.round<MarathonRound>().race!.durationMs + 10);
  s.cmd({ type: 'marathon.result' });
  s.advance(MARATHON.resultMs + 10);
  const prev = s.engine.prevSet();
  assert.equal(prev.size, 2);

  const times = 300;
  const picked = new Map<Id, number>(s.tokens.map((tk) => [s.idOf(tk), 0]));
  for (let i = 0; i < times; i++) {
    // 모두 같은 숫자 → 혼자 쓴 숫자가 없어 3명 모두 랜덤. 끝나면 다시 시작해서 무효로 만들고 또 뽑음
    s.cmd(i === 0 ? { type: 'round.create', prizeId: 'p4' } : { type: 'round.restart' });
    s.cmd({ type: 'entry.open' });
    const { no } = s.round<LupiRound>();
    for (const tk of s.tokens) s.act(tk, { type: 'lupi', roundNo: no, sub: 1, value: '7' });
    s.cmd({ type: 'lupi.close' });
    s.cmd({ type: 'lupi.reveal' });
    for (let k = 0; k < 10 && s.round<LupiRound>().stage !== 'done'; k++) s.advance(12_000);
    for (const id of s.winsOf(s.round<LupiRound>().id)) picked.set(id, picked.get(id)! + 1);
  }
  for (const id of prev) assert.equal(picked.get(id), 0, '이미 받은 사람이 뽑힘');
  const counts = [...picked].filter(([id]) => !prev.has(id)).map(([, n]) => n);
  assert.equal(counts.reduce((a, b) => a + b, 0), times * 3);
  // 카이제곱(자유도 9): 고르게 뽑히면 33.7을 넘을 확률이 만에 하나
  const expected = (times * 3) / counts.length;
  const chi = counts.reduce((sum, n) => sum + (n - expected) ** 2 / expected, 0);
  assert.ok(chi < 33.7, `한쪽으로 치우침: ${counts.join(' ')} (χ²=${chi.toFixed(1)})`);
});
