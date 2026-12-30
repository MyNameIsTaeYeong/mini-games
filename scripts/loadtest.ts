// 부하 시험: 가짜 참가자 여러 명이 동시에 다섯 게임에 참여하고, 응답 속도 · 화면 갱신 지연 · 누락을 잽니다.
// 행사 때처럼 발표용 화면도 한 대 연결하고, 중간에 모든 휴대폰이 한꺼번에 끊겼다 다시 붙는 경우(와이파이 순간 끊김)도 시험합니다.
//   npm run loadtest                                   → localhost에 100명
//   npm run loadtest -- 100 https://내-주소.onrender.com  → 그 서버에 100명(ADMIN_KEY 필요)
// 끝나면 기록 전체 초기화로 시험 기록을 지웁니다. 남기려면 --keep. 행사 중에는 절대 실행하지 마세요.
import { io, type Socket } from 'socket.io-client';
import { RESET_PHRASE } from '../src/shared/games.ts';
import type { Ack, AdminCommand, AdminView, Envelope, PlayerView, ScreenView } from '../src/shared/types.ts';
import { adminKey, joinTarget } from './_connect.ts';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const keep = process.argv.includes('--keep');
const count = Number(args[0]) || 100;
const { url, code } = joinTarget(args[1]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

// ── 측정값
const acks = new Map<string, number[]>(); // 동작별 응답 시간(ms)
const fails = new Map<string, string[]>();
const views = new Map<string, number[]>(); // 관리자 명령 → 휴대폰 화면이 바뀌기까지(ms)
const probe: number[] = []; // 서버 왕복 시간(이벤트 루프가 밀리면 커짐)
const screenLag = new Map<string, number[]>(); // 관리자 명령 → 발표용 화면이 바뀌기까지(ms)
const rejoin: number[] = []; // 다시 접속을 시작해서 화면을 다시 받기까지(ms)
const note = (map: Map<string, number[]>, key: string, v: number) => map.set(key, [...(map.get(key) ?? []), v]);

function pct(list: number[], p: number): number {
  if (!list.length) return NaN;
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
}

// ── 참가자
interface Player {
  i: number;
  socket: Socket;
  token: string | null;
  view: PlayerView | null;
  done: Set<string>;
  since: number | null; // 다시 접속을 시작한 시각
}

const players: Player[] = [];
let waitingFor: { kind: PlayerView['kind']; label: string; at: number; seen: Set<number> } | null = null;

function act(p: Player, type: string, action: unknown): void {
  const t0 = Date.now();
  p.socket.timeout(20_000).emit('act', action, (err: unknown, ack: Ack) => {
    const ms = Date.now() - t0;
    if (err) {
      fails.set(type, [...(fails.get(type) ?? []), '응답 없음']);
      return;
    }
    note(acks, type, ms);
    if (!ack.ok) fails.set(type, [...(fails.get(type) ?? []), ack.error]);
  });
}

function spawn(i: number): Promise<void> {
  return new Promise((resolve) => {
    const p: Player = { i, socket: null as never, token: null, view: null, done: new Set(), since: null };
    p.socket = io(url, { auth: (cb) => cb({ role: 'player', token: p.token, code }), transports: ['websocket'], forceNew: true, reconnectionDelay: 1000 });
    players.push(p);
    p.socket.on('view', (raw: string) => {
      const view = (JSON.parse(raw) as Envelope<PlayerView>).view;
      p.view = view;
      if (p.since !== null) {
        rejoin.push(Date.now() - p.since);
        p.since = null;
      }
      if (waitingFor && view.kind === waitingFor.kind && !waitingFor.seen.has(i)) {
        waitingFor.seen.add(i);
        note(views, waitingFor.label, Date.now() - waitingFor.at);
      }
      react(p, view);
      if (view.kind !== 'enter') resolve();
    });
  });
}

function once(p: Player, key: string, delay: number, fn: () => void) {
  if (p.done.has(key)) return;
  p.done.add(key);
  setTimeout(fn, Math.max(0, delay));
}

function react(p: Player, view: PlayerView) {
  switch (view.kind) {
    case 'enter':
      if (p.token) return; // 재시작 복구 대기 등
      once(p, 'enter', rand(0, 3000), () => {
        const t0 = Date.now();
        p.socket.emit('act', { type: 'enter', name: `부하${String(p.i + 1).padStart(3, '0')}` }, (ack: Ack<{ token: string }>) => {
          note(acks, 'enter', Date.now() - t0);
          if (ack.ok && ack.data) p.token = ack.data.token;
          else fails.set('enter', [...(fails.get('enter') ?? []), ack.ok ? '토큰 없음' : ack.error]);
        });
      });
      return;
    case 'join':
      return once(p, `join-${view.roundNo}`, rand(200, 5000), () => act(p, 'join', { type: 'join', roundNo: view.roundNo }));
    case 'door': {
      // 대부분은 여유 있게, 열 명 중 한 명은 마감 직전에 고름(지연이 있으면 여기서 실패가 드러남)
      const left = view.deadline - Date.now();
      const delay = Math.random() < 0.1 ? left - rand(200, 1200) : rand(800, Math.max(1000, left - 2500));
      return once(p, `door-${view.roundNo}-${view.q}`, delay, () => act(p, 'door', { type: 'door', roundNo: view.roundNo, q: view.q, choice: Math.random() < 0.5 ? 'A' : 'B' }));
    }
    case 'nsec': {
      // 모두 목표 시각 근처 1~2초 안에 몰려서 누름
      const ms = Math.max(500, Math.round(view.targetMs + gauss() * 350));
      return once(p, `nsec-${view.roundNo}`, view.countdownMs + ms, () => act(p, 'nsec', { type: 'nsec', roundNo: view.roundNo, ms, status: 'ok' }));
    }
    case 'lupi':
      return once(p, `lupi-${view.roundNo}-${view.sub}`, rand(500, 6000), () =>
        act(p, 'lupi', { type: 'lupi', roundNo: view.roundNo, sub: view.sub, value: String(1 + Math.floor(Math.random() ** 2 * 60)) }),
      );
    case 'plane':
      return once(p, `plane-${view.roundNo}`, rand(500, 8000), () =>
        act(p, 'plane', { type: 'plane', roundNo: view.roundNo, text: `부하 시험 메시지 ${p.i + 1}번 — 올해도 수고 많으셨습니다! `.repeat(1 + (p.i % 4)) }),
      );
    default:
      return;
  }
}

// ── 관리자
let admin: AdminView | null = null;
const adminSocket = io(url, { auth: { role: 'admin', key: adminKey(), clientId: 'loadtest' }, transports: ['websocket'] });
adminSocket.on('view', (raw: string) => (admin = (JSON.parse(raw) as Envelope<AdminView>).view));
adminSocket.on('connect_error', (err) => {
  console.error(`관리자 접속 실패: ${err.message}`);
  process.exit(1);
});

// ── 발표용 화면(행사 때처럼 한 대)
let screen: ScreenView | null = null;
let screenViews = 0;
let screenBytes = 0;
let screenWait: { label: string; at: number; before: string } | null = null;
const screenStage = (v: ScreenView | null) => `${v?.view}|${v?.round?.stage ?? ''}`;
const screenSocket = io(url, { auth: { role: 'screen', key: adminKey(), clientId: 'loadtest-screen' }, transports: ['websocket'] });
screenSocket.on('view', (raw: string) => {
  screenViews++;
  screenBytes += Buffer.byteLength(raw);
  screen = (JSON.parse(raw) as Envelope<ScreenView>).view;
  if (screenWait && screenStage(screen) !== screenWait.before) {
    note(screenLag, screenWait.label, Date.now() - screenWait.at);
    screenWait = null;
  }
});

async function cmd(c: AdminCommand, label?: string, expect?: PlayerView['kind']): Promise<void> {
  while (!admin) await sleep(50);
  if (!admin.control.mine) {
    await adminSocket.emitWithAck('cmd', { id: `lt-${Math.random()}`, rev: admin.flowRev, cmd: { type: 'lock.take' } });
    await sleep(300);
  }
  if (label && expect) waitingFor = { kind: expect, label, at: Date.now(), seen: new Set() };
  if (label) screenWait = { label: label.split(' → ')[0], at: Date.now(), before: screenStage(screen) };
  const t0 = Date.now();
  const ack: Ack = await adminSocket.emitWithAck('cmd', { id: `lt-${Math.random()}`, rev: admin!.flowRev, cmd: c });
  note(acks, `관리자:${c.type}`, Date.now() - t0);
  if (!ack.ok) throw new Error(`${c.type}: ${ack.error}`);
}

async function until(pred: (v: AdminView) => boolean, ms: number, what: string): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (admin && pred(admin)) return;
    await sleep(200);
  }
  console.log(`  (기다리다 넘어감: ${what})`);
}

// ── 진행
const results: string[] = [];
const probeTimer = setInterval(() => {
  const t0 = Date.now();
  adminSocket.timeout(10_000).emit('time', null, (err: unknown) => {
    if (!err) probe.push(Date.now() - t0);
  });
}, 500);

const tStart = Date.now();
console.log(`${url}에 가짜 참가자 ${count}명 접속 중…`);
await Promise.all(Array.from({ length: count }, (_, i) => spawn(i)));
console.log(`  ${count}명 입장 완료 (${((Date.now() - tStart) / 1000).toFixed(1)}초)`);
await until((v) => v.stats.connected >= count, 10_000, '접속 인원 집계');

try {
  console.log('1) 매스 마라톤');
  await cmd({ type: 'round.create', prizeId: 'p1', force: true });
  await cmd({ type: 'entry.open' }, '참가 열기 → 참가 버튼', 'join');
  await until((v) => (v.round?.entrants.length ?? 0) >= count, 9000, '마라톤 참가');
  results.push(`마라톤 참가: ${admin!.round!.entrants.length}/${count}`);
  await cmd({ type: 'entry.close' });
  await sleep(3000); // 진행자가 출전 인원을 소개하는 동안 서버는 경기를 미리 계산해 둡니다
  await cmd({ type: 'marathon.start' }, '출발 → 진행 중 화면', 'playing');
  await until((v) => v.round?.stage === 'finished', 90_000, '마라톤 결승');
  await cmd({ type: 'marathon.result' });

  console.log('2) 소수의 문');
  await cmd({ type: 'round.create', prizeId: 'p2', force: true });
  await cmd({ type: 'entry.open' }, '참가 열기 → 참가 버튼', 'join');
  await until((v) => (v.round?.entrants.length ?? 0) >= count, 9000, '소수의 문 참가');
  await cmd({ type: 'entry.close' });
  for (let q = 1; q <= 2; q++) {
    await cmd({ type: 'door.ask' }, '문항 → A/B 버튼', 'door');
    await until((v) => v.round?.stage === 'closed', 30_000, '문항 마감');
    const r = admin!.round;
    if (r?.game === 'door') {
      const asked = r.asked[r.asked.length - 1];
      results.push(`소수의 문 Q${q}: 응답 ${Object.keys(asked.choices).length}/${asked.participants.length}명 (미응답은 시간 초과)`);
    }
    await cmd({ type: 'door.counts' });
    await sleep(3200);
    await cmd({ type: 'door.survivors' });
    await sleep(2500);
  }

  console.log('3) 정확히 N초');
  await cmd({ type: 'round.create', prizeId: 'p3', force: true });
  await cmd({ type: 'nsec.config', targetMs: 5000, practice: true });
  await cmd({ type: 'entry.open' }, '참가 열기 → 참가 버튼', 'join');
  await until((v) => (v.round?.entrants.length ?? 0) >= count, 9000, 'N초 참가');
  await cmd({ type: 'entry.close' });
  await cmd({ type: 'nsec.start' }, '시작 → 측정 화면', 'nsec');
  await until((v) => v.round?.stage === 'closed', 25_000, 'N초 마감');
  const nr = admin!.round;
  if (nr?.game === 'nsec') {
    const recs = Object.values(nr.records);
    results.push(`정확히 N초 기록: ${recs.filter((x) => x.status === 'ok').length}/${nr.entrants.length}명 정상 (무효 ${recs.filter((x) => x.status !== 'ok').length})`);
  }
  await cmd({ type: 'nsec.reveal' });

  console.log('   와이파이 순간 끊김: 모든 휴대폰이 한꺼번에 끊겼다가 다시 접속');
  for (const p of players) p.socket.disconnect();
  await until((v) => v.stats.connected === 0, 15_000, '모두 끊김 집계');
  await sleep(1500);
  const tRejoin = Date.now();
  for (const p of players) {
    p.since = Date.now();
    p.socket.connect();
  }
  await until((v) => v.stats.connected >= count && players.every((p) => p.since === null), 30_000, '모두 다시 접속');
  results.push(`한꺼번에 다시 접속: ${players.filter((p) => p.socket.connected && p.since === null).length}/${count}명, 모두 붙기까지 ${((Date.now() - tRejoin) / 1000).toFixed(1)}초`);

  console.log('4) 숫자 심리전');
  await cmd({ type: 'round.create', prizeId: 'p4', force: true });
  await cmd({ type: 'entry.open' }, '제출 열기 → 숫자 입력', 'lupi');
  await sleep(8000);
  await cmd({ type: 'lupi.close' });
  const lr = admin!.round;
  if (lr?.game === 'lupi') results.push(`숫자 심리전 제출: ${Object.keys(lr.subs[lr.subs.length - 1].entries).length}/${count}명`);
  await cmd({ type: 'lupi.reveal' });
  await sleep(4000);

  console.log('5) 종이비행기');
  await cmd({ type: 'round.create', prizeId: 'p5', force: true });
  await cmd({ type: 'entry.open' }, '메시지 열기 → 작성 화면', 'plane');
  await sleep(10_000);
  await cmd({ type: 'plane.close' });
  const pr = admin!.round;
  if (pr?.game === 'plane') results.push(`종이비행기 메시지: ${pr.messages.length}/${count}개`);
  await cmd({ type: 'plane.draw' });
  await sleep(1000);
} catch (err) {
  console.log(`진행 중 오류: ${(err as Error).message}`);
}

clearInterval(probeTimer);
await sleep(1500);

// ── 결과
const fmt = (n: number) => (Number.isNaN(n) ? '-' : `${Math.round(n)}ms`);
console.log('\n=== 결과 ===');
for (const line of results) console.log(`  ${line}`);
console.log('\n휴대폰 입력 응답 시간 (중간 / 95% / 최대, 실패)');
for (const [type, list] of acks) {
  if (type.startsWith('관리자:')) continue;
  console.log(`  ${type.padEnd(6)} ${list.length}건  ${fmt(pct(list, 50))} / ${fmt(pct(list, 95))} / ${fmt(Math.max(...list))}  실패 ${(fails.get(type) ?? []).length}`);
}
for (const [type, list] of fails) if (list.length) console.log(`    ${type} 실패 사유: ${[...new Set(list)].slice(0, 3).join(' | ')}`);
console.log('\n관리자 명령 → 모든 휴대폰 화면이 바뀌기까지 (중간 / 95% / 최대, 받은 휴대폰 수)');
for (const [label, list] of views) console.log(`  ${label.padEnd(16)} ${fmt(pct(list, 50))} / ${fmt(pct(list, 95))} / ${fmt(Math.max(...list))}  (${list.length}대)`);
console.log('\n관리자 명령 → 발표용 화면이 바뀌기까지 (중간 / 최대)');
for (const [label, list] of screenLag) console.log(`  ${label.padEnd(8)} ${fmt(pct(list, 50))} / ${fmt(Math.max(...list))}`);
console.log(`발표용 화면이 받은 데이터: ${screenViews}번 · ${(screenBytes / 1024 / 1024).toFixed(1)}MB`);
if (rejoin.length) console.log(`다시 접속 → 화면 다시 받기까지: 중간 ${fmt(pct(rejoin, 50))} · 95% ${fmt(pct(rejoin, 95))} · 최대 ${fmt(Math.max(...rejoin))}`);
const adminAcks = [...acks].filter(([k]) => k.startsWith('관리자:')).flatMap(([, v]) => v);
console.log(`\n관리자 명령 응답: 중간 ${fmt(pct(adminAcks, 50))} · 95% ${fmt(pct(adminAcks, 95))} · 최대 ${fmt(Math.max(...adminAcks))}`);
console.log(`서버 왕복(0.5초마다): 중간 ${fmt(pct(probe, 50))} · 95% ${fmt(pct(probe, 95))} · 최대 ${fmt(Math.max(...probe))}`);
const dropped = players.filter((p) => !p.socket.connected).length;
console.log(`연결 유지: ${count - dropped}/${count}명`);

if (!keep) {
  const ack: Ack = await adminSocket.emitWithAck('cmd', { id: `lt-reset-${Date.now()}`, rev: admin!.flowRev, cmd: { type: 'reset', confirm: RESET_PHRASE } });
  console.log(ack.ok ? '\n시험 기록을 지웠어요(기록 전체 초기화).' : `\n초기화 실패: ${ack.error}`);
}
for (const p of players) p.socket.close();
adminSocket.close();
screenSocket.close();
process.exit(0);
