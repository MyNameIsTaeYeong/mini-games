// 리허설용 가짜 참가자. 서버를 켠 상태에서 실행하세요(끝내려면 Ctrl+C).
//   npm run bots                                   → localhost에 90명
//   npm run bots -- 100 https://내-주소.onrender.com/입장코드 → 그 서버에 100명(발표용 화면 QR 아래에 보이는 참가 링크 그대로)
//   npm run bots -- 180 참가링크 --scenario        → 평소에는 드문 두 상황이 꼭 일어나게(파티 버전, 아래 “시나리오”)
// QR을 찍고 들어오듯 20초에 걸쳐 입장하고, 진행자가 참가를 열면 사람처럼 시간을 두고 참가하고, 고르고, 누르고, 숫자와 메시지를 냅니다.
// 이름은 실제 같은 세 글자 한글 이름(서로 겹치지 않음)이고, 종이비행기 메시지도 사람마다 다릅니다.
import { io } from 'socket.io-client';
import { GAME_NAMES } from '../src/shared/games.ts';
import type { Ack, Envelope, LiveView, PlayerView } from '../src/shared/types.ts';
import { joinTarget } from './_connect.ts';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const scenario = process.argv.includes('--scenario');
const count = Number(args[0]) || 90;
const { url, code } = joinTarget(args[1]);
const ARRIVE_MS = 20_000; // 모두 들어오기까지

// 성은 실제 비율처럼 김 · 이 · 박이 많게(100명 기준), 이름은 직장인 또래에 흔한 이름으로
const FAMILY = [...'김김김김김김김김김김김김김김김김김김김김이이이이이이이이이이이이이이박박박박박박박박최최최최최정정정정정강강강강조조조조윤윤윤윤장장장장임임임한한한오오오신신신서서권권황황안안송송전전류홍고문양손배백'];
const GIVEN = [
  '지훈', '현우', '성민', '민수', '정훈', '상훈', '동현', '준영', '재원', '성훈', '태현', '승우', '진우', '상민', '영수', '준호', '민석', '재현', '용준', '우현',
  '종민', '경훈', '대호', '한결', '석진', '도현', '세훈', '기현', '병철', '창민', '형준', '주원', '영민', '인호', '정민', '원석', '성진', '재훈', '승철', '규민',
  '태윤', '민혁', '건우', '시훈', '지성', '현석', '재민', '상우', '영훈', '명수', '수진', '지은', '혜진', '은영', '민정', '유진', '지현', '예진', '소영', '현정',
  '지영', '수연', '미영', '주희', '은지', '다혜', '서영', '보람', '하나', '은비', '지혜', '수정', '윤희', '세라', '가영', '선영', '혜원', '나연', '민경', '소연',
  '아름', '은주', '정은', '유나', '지원', '다은', '채영', '슬기', '예지', '효진', '미진', '은정', '수빈', '하늘', '지수', '현주', '연희', '세은', '진아', '보영',
];
const MESSAGES = [
  '올 한 해 정말 고생 많으셨습니다! 내년에도 잘 부탁드려요',
  '장애 없는 2027년 되게 해 주세요…',
  '내년엔 야근 조금만 줄여 봐요 우리 ㅎㅎ',
  '다들 건강 챙기세요! 커피는 하루 세 잔까지만',
  '우리 팀 최고! 내년에도 같이 달려요',
  '배포 무사히 끝낸 우리 모두 칭찬해',
  '송년회 준비해 주신 분들 정말 감사합니다 👏',
  '새해 복 많이 받으세요!',
  '올해 입사한 신입입니다. 따뜻하게 맞아 주셔서 감사했어요',
  '버추오 머신 저 주세요 제발 🙏',
  '새벽 장애 대응 같이 해 주신 분들, 그 밤 잊지 않겠습니다',
  '패킷은 유실돼도 우리 팀워크는 유실되지 않기를!',
  '내년에는 모든 회선이 이중화되길 바랍니다',
  '방화벽 정책 신청서 이제 그만 보고 싶어요 ㅋㅋ',
  '2027년에도 레이턴시는 낮게, 연봉은 높게!',
  '올해 제일 잘한 일: 이 팀에 있었던 것',
  '다들 연말엔 알람 끄고 푹 쉬세요',
  '옆자리 동료분께 늘 고맙다고 말하고 싶었어요',
  '우리 그룹 사람들 진짜 좋은 사람들이에요',
  '회의는 짧게, 퇴근은 빠르게! 내년 목표입니다',
  '스탠리 텀블러 받으면 매일 들고 다닐게요',
  '무선 마우스 꼭 받고 싶어요. 지금 마우스 휠이 고장났거든요',
  '한 해 동안 제 질문 다 받아 주신 선배님들 감사합니다',
  '클라우드는 흐려도 우리 앞날은 맑음 ☀️',
  '모두 행복한 연말 보내세요 🎄',
  '내년엔 같이 점심 더 자주 먹어요',
  '이중화 테스트처럼 우리도 서로 백업해 줘요',
  '올해 고생한 나에게도 박수 👏',
  'BGP처럼 늘 최적의 경로로 가시길!',
  '2026년 마무리 잘 하시고, 2027년엔 대박 나세요',
  '팀장님, 올 한 해 이끌어 주셔서 감사합니다',
  '장애 알람 없는 주말을 꿈꿉니다',
  '우리 모두 승진 기원! 🙌',
  '커피 사 주신 분들 감사했습니다. 내년엔 제가 살게요',
  '다들 감기 조심하세요. 요즘 독감 유행이래요',
  '오늘만큼은 일 얘기 금지!',
  '내년 프로젝트도 무사히 오픈합시다',
  '이 팀이라서 버틸 수 있었던 한 해였습니다',
  '가족들과 따뜻한 연말 보내세요',
  '모니터링 대시보드가 내년엔 초록색만 보이길',
  '올해 배운 게 정말 많았습니다. 감사합니다',
  '저 오늘 경품 하나는 꼭 받아 갑니다 💪',
  '막내라 부족했는데 챙겨 주셔서 감사해요',
  '내년에도 웃으면서 일해요 우리',
  '네트워크는 연결, 사람은 인연! 내년에도 잘 부탁드립니다',
  '연차 다 쓰고 가세요 여러분',
  '서로 칭찬 많이 하는 2027년 되길',
  '올해 함께한 모든 순간이 즐거웠습니다',
  '장비 교체 작업 같이 하신 분들 고생 많으셨어요',
  '내년엔 운동 꼭 합시다… 진짜로',
  '송년회 사회자님 화이팅!',
  '이번 추첨은 공정하게! 근데 저 뽑아 주세요 ㅎㅎ',
  '다들 내년 목표 꼭 이루세요',
  '한 해 동안 수고한 우리 그룹, 사랑합니다 ❤️',
  '퇴근길에 이 팀 생각하면 든든했어요',
  '2027년엔 장애 대신 칭찬만 들어요',
  '늘 친절하게 알려 주셔서 감사합니다',
  '출장 다녀오신 분들 고생 많으셨어요',
  '내년에도 맛집 탐방 계속합시다',
  '다 같이 건강하게 또 만나요',
  '올해의 MVP는 우리 모두!',
  '트래픽은 늘어도 걱정은 줄어드는 한 해 되길',
  '같이 일해서 행복했습니다',
  '신규 리전 오픈 고생 많으셨습니다',
  '내년에도 지금처럼만 함께해요',
  '오늘 상품 다 휩쓸어 갑니다 ㅋㅋ',
  '다사다난했던 2026년, 다들 정말 수고하셨어요',
  '따뜻한 말 한마디가 큰 힘이 됐어요. 감사합니다',
  '새해에는 원하는 일 모두 이루시길 바랍니다',
  '우리 그룹 파이팅! 💙',
  '점심시간 수다가 올해 최고의 힐링이었어요',
  '2027년에도 무중단 운영 가즈아',
  '바쁜 와중에도 웃어 주셔서 감사했어요',
  '오늘은 마음껏 즐기세요!',
  '모두의 노고에 박수를 보냅니다',
  '내년엔 저도 선배 노릇 잘 해 볼게요',
  '텀블러 받으면 회의 때마다 자랑할게요',
  '고생 많으셨습니다. 푹 쉬고 새해에 봬요',
  '이번 겨울 따뜻하게 보내세요 ⛄',
  '올해도 무사히! 우리 다 잘했다',
  '새해에는 좋은 일만 가득하길',
  '팀 덕분에 성장한 한 해였습니다',
  '감사한 분들이 너무 많아 다 못 적겠네요',
  '내년엔 장애 보고서 대신 성과 보고서 많이 써요',
  '연말정산 환급 많이 받으세요 💰',
  '다 함께 웃는 송년회 최고!',
  '일도 사람도 좋은 팀, 자랑스럽습니다',
  '2027년에도 잘 부탁드립니다 꾸벅',
  '오늘 저녁 맛있게 드세요!',
  '첫 송년회인데 너무 재밌어요',
  '모두 꽃길만 걸으세요 🌸',
  '내년에는 회식 메뉴 투표 꼭 해요 ㅎㅎ',
  '한 해 동안 든든한 동료가 되어 주셔서 고마워요',
  '같이 밤새운 날들도 이제는 추억이네요',
  '언제나 응원합니다!',
  '2026년 고마웠어요, 2027년 반가워요',
  '우리 팀 최고, 우리 그룹 최고',
  '집에 갈 때 상품 하나씩 들고 가요 우리',
  '늘 묵묵히 일하시는 분들 덕분에 굴러갑니다. 감사해요',
  '행복한 연말 보내시고 새해 복 많이 받으세요!',
];

const names = makeNames(count);

// ── 진행 상황(몇 명이 참가 · 선택 · 제출했는지, 거절 사유)
const tally = new Map<string, { ok: number; fails: Map<string, number> }>();
const dirty = new Set<string>();
let online = 0;
let onlineShown = -1;
function record(label: string, ack: Ack) {
  const t = tally.get(label) ?? { ok: 0, fails: new Map<string, number>() };
  if (ack.ok) t.ok++;
  else t.fails.set(ack.error, (t.fails.get(ack.error) ?? 0) + 1);
  tally.set(label, t);
  dirty.add(label);
}
const stamp = () => new Date().toLocaleTimeString('ko-KR', { hour12: false });
setInterval(() => {
  if (online !== onlineShown) {
    onlineShown = online;
    console.log(`[${stamp()}] 접속 ${online}/${count}명`);
  }
  for (const label of dirty) {
    const t = tally.get(label)!;
    const fails = [...t.fails].map(([why, n]) => `${why} ${n}건`).join(', ');
    console.log(`[${stamp()}] ${label}: ${t.ok}명${fails ? ` · 거절 ${fails}` : ''}`);
  }
  dirty.clear();
}, 3000);

// ── 시나리오(--scenario, 파티 버전): 두 상황이 꼭 일어나게 서로 짜고 움직입니다.
//   1) 이미 상품을 받은 사람이 또 당첨 자리에 옴 → 빼고 다음 순위로
//      정확히 N초: 받은 사람이 1위 · 3위, 안 받은 사람이 2위 · 4위 / 숫자 심리전: 받은 사람이 혼자 쓴 가장 작은 숫자(3)
//      매스 마라톤: 경기는 서버가 정하므로, 받은 사람과 새 사람 4명만 달려 받은 사람이 앞 순위에 올 가능성을 높임
//   2) 숫자 심리전에서 혼자 쓴 숫자가 당첨 인원의 절반 이하 → 끝까지 공개한 뒤 나머지는 랜덤 추첨
const prized = new Set<number>(); // 이미 상품을 받은 참가자(자기 휴대폰에 공개된 것)
const joined = new Map<number, Set<number>>(); // 회차 번호 → 참가한 사람
const roles = new Map<string, Map<number, number>>(); // 회차 → 사람 → 맡은 역할(누를 오차 · 낼 숫자 등)
let remaining = Infinity; // 지금 상품의 남은 수량
const say = (text: string) => console.log(`[${stamp()}] [시나리오] ${text}`);
const called = (list: number[]) => list.map((x) => names[x]).join(' · ');

/** 그 회차의 역할을 처음 한 번만 나눕니다(모두가 같은 표를 봄) */
function roleOf(key: string, i: number, assign: (set: (who: number, role: number) => void) => void): number | undefined {
  let table = roles.get(key);
  if (!table) {
    const made = new Map<number, number>();
    assign((who, role) => made.set(who, role));
    roles.set(key, (table = made));
  }
  return table.get(i);
}

const everyone = () => Array.from({ length: count }, (_, i) => i);
const mixed = (list: number[]) => shuffle([...list], Math.random);

/** 마라톤: 받은 사람이 있으면 그 사람들(10명까지)과 새 사람 4명만 참가. 없으면 모두 */
function runs(roundNo: number, i: number): boolean {
  if (prized.size === 0 && !roles.has(`run-${roundNo}`)) return true;
  return (
    roleOf(`run-${roundNo}`, i, (set) => {
      const again = mixed([...prized]).slice(0, 10);
      const fresh = mixed(everyone().filter((x) => !prized.has(x))).slice(0, 4);
      for (const x of [...again, ...fresh]) set(x, 1);
      say(`마라톤 #${roundNo}: 이미 받은 ${again.length}명 + 새 사람 ${fresh.length}명(${called(fresh)})만 참가`);
    }) === 1
  );
}

/** 정확히 N초: 앞 순위를 맡은 사람의 오차(ms). 맡지 않았으면 undefined */
function aim(roundNo: number, i: number): number | undefined {
  return roleOf(`nsec-${roundNo}`, i, (set) => {
    const here = mixed([...(joined.get(roundNo) ?? [])]);
    const again = here.filter((x) => prized.has(x)).slice(0, 2);
    if (again.length === 0) return say(`정확히 N초 #${roundNo}: 아직 상품을 받은 참가자가 없어 평소처럼 누름`);
    const fresh = here.filter((x) => !prized.has(x)).slice(0, 2);
    [again[0], fresh[0], again[1], fresh[1]].forEach((x, k) => x !== undefined && set(x, [2, 6, 11, 17][k]));
    say(`정확히 N초 #${roundNo}: 이미 받은 ${called(again)} → 앞 순위, 상품은 그다음 ${called(fresh)}부터`);
  });
}

/** 숫자 심리전: 낼 숫자. 혼자 쓴 숫자는 받은 사람의 3과 새 사람 몇 명(5 · 7 · 9…)뿐이고 나머지는 모두 겹침 */
function secretNumber(key: string, winners: number, i: number): number {
  return roleOf(`lupi-${key}`, i, (set) => {
    const target = Math.max(1, Math.min(winners, remaining));
    const unique = Math.min(6, Math.floor(target / 2));
    const [again] = mixed([...prized]);
    const others = mixed(everyone().filter((x) => x !== again && !prized.has(x)));
    const fresh = others.splice(0, unique);
    const numbers = [1, 2, 4, ...Array.from({ length: unique }, (_, k) => 6 + k * 2)]; // 겹치게 낼 숫자
    if (again !== undefined) set(again, 3);
    fresh.forEach((x, k) => set(x, 5 + k * 2));
    // 나머지(이미 받은 다른 사람 포함): 숫자마다 적어도 몇 명씩 겹치고, 작은 숫자에 더 몰리게
    [...others, ...[...prized].filter((x) => x !== again)].forEach((x, k) => set(x, numbers[k < numbers.length * 4 ? k % numbers.length : Math.floor(Math.random() ** 1.6 * numbers.length)]));
    say(
      `숫자 심리전 ${key}: 당첨 ${target}명인데 혼자 쓴 숫자는 ${fresh.length ? `${fresh.map((x, k) => `${5 + k * 2}(${names[x]})`).join(' · ')} ${fresh.length}개뿐` : '없음'} → 나머지 ${target - fresh.length}명 랜덤` +
        (again !== undefined ? `. 이미 받은 ${names[again]}도 혼자 3을 내지만 제외` : ''),
    );
  })!;
}

/** 시나리오에서 중요한 사람은 먼저 움직임(진행자가 일찍 마감해도 상황이 그대로 일어나게) */
const firstMovers = (key: string) => [...(roles.get(key) ?? [])].slice(0, 30).map(([x]) => x);

console.log(`가짜 참가자 ${count}명을 ${url}에 들여보내는 중… (끝내려면 Ctrl+C)`);
if (scenario) say('이미 받은 사람이 또 당첨 자리에 오는 상황, 숫자 심리전 당첨자가 모자라 랜덤으로 뽑는 상황을 만듭니다');
// QR을 찍고 들어오듯 조금씩 들어갑니다.
for (let i = 0; i < count; i++) setTimeout(() => spawn(i), Math.random() * ARRIVE_MS);

function spawn(i: number) {
  const name = names[i];
  let token: string | null = null;
  let entering = false; // 입장 요청을 보냈거나 보낼 예정(입장 화면이 다시 와도 두 번 보내지 않게)
  const lean = Math.random(); // 소수의 문에서 A 쪽으로 기우는 성향
  const socket = io(url, { auth: (cb) => cb({ role: 'player', token, code }), transports: ['websocket'], forceNew: true });
  const handled = new Set<string>();
  const later = (key: string, min: number, max: number, fn: () => void) => {
    if (handled.has(key)) return;
    handled.add(key);
    setTimeout(fn, min + Math.random() * (max - min));
  };
  const act = (label: string, action: unknown, done?: () => void) =>
    socket.timeout(20_000).emit('act', action, (err: unknown, ack: Ack) => {
      record(label, err ? { ok: false, error: '응답 없음' } : ack);
      if (!err && ack.ok) done?.();
    });

  socket.on('connect', () => {
    online++;
  });
  socket.on('disconnect', () => {
    online--;
  });
  socket.on('connect_error', (err) => {
    if (err.message === 'join-code') {
      console.error('입장 코드가 맞지 않아요. 발표용 화면 QR 아래에 보이는 참가 링크(…/입장코드)를 통째로 넣어 주세요.');
      process.exit(1);
    }
    if (i === 0) console.log(`접속하지 못했어요: ${err.message} (서버가 켜져 있는지 확인하세요)`);
  });
  // 파티 버전 휴대폰 중계: 마라톤이 출발하면 실제 휴대폰처럼 경기 파일을 한 번 내려받습니다(서버 부하를 똑같이).
  let raceUrl = '';
  socket.on('live', (raw: string) => {
    const live = JSON.parse(raw) as LiveView | null;
    if (i === 0) remaining = live?.prize?.remaining ?? Infinity;
    const race = live?.round?.game === 'marathon' ? live.round.race : null;
    if (!race || race.url === raceUrl) return;
    raceUrl = race.url;
    fetch(url + race.url).then((res) => res.arrayBuffer(), () => undefined);
  });
  socket.on('view', (raw: string) => {
    const view = (JSON.parse(raw) as Envelope<PlayerView>).view;
    if (view.mine?.prizes.length) prized.add(i);
    else prized.delete(i);
    switch (view.kind) {
      case 'enter':
        // 서버가 텅 빈 새 상태면 진행자가 백업을 복원할 때까지 토큰을 들고 기다립니다(1분 뒤에도 그대로면 새로 입장).
        if (view.fresh && token) {
          later(`wait-${Date.now() >> 16}`, 60_000, 60_000, () => {
            token = null;
            socket.disconnect().connect();
          });
          break;
        }
        token = null;
        if (entering) break;
        entering = true;
        // 전체 초기화 뒤에는 회차 번호가 1부터 다시 시작하므로 지난 일은 잊습니다.
        handled.clear();
        joined.clear();
        roles.clear();
        setTimeout(
          () =>
            socket.timeout(20_000).emit('act', { type: 'enter', name }, (err: unknown, ack: Ack<{ token: string }>) => {
              entering = false;
              if (!err && ack.ok && ack.data) token = ack.data.token;
              record('입장', err ? { ok: false, error: '응답 없음' } : ack);
            }),
          800 + Math.random() * 3200,
        );
        break;
      case 'join': {
        const { roundNo } = view;
        if (scenario && view.game === 'marathon' && !runs(roundNo, i)) break;
        const early = scenario && prized.has(i);
        later(`join-${roundNo}`, 400, early ? 1500 : 7000, () =>
          act(`${GAME_NAMES[view.game]} #${roundNo} 참가`, { type: 'join', roundNo }, () => {
            if (!joined.has(roundNo)) joined.set(roundNo, new Set());
            joined.get(roundNo)!.add(i);
          }),
        );
        break;
      }
      case 'door': {
        const wait = Math.max(500, view.deadline - Date.now() - 1200);
        later(`door-${view.roundNo}-${view.q}`, 600, Math.min(9000, wait), () => {
          if (Math.random() < 0.03) return; // 가끔 시간 안에 못 고름
          // 문항마다 많이 고르는 쪽이 있고(모두에게 같은 값), 사람마다 성향이 조금씩 다릅니다.
          const pA = Math.min(0.95, Math.max(0.05, 0.25 + 0.5 * hash01(`${view.roundNo}/${view.q}/${view.text}`) + (lean - 0.5) * 0.5));
          act(`소수의 문 #${view.roundNo} Q${view.q + 1} 선택`, { type: 'door', roundNo: view.roundNo, q: view.q, choice: Math.random() < pA ? 'A' : 'B' });
        });
        break;
      }
      case 'nsec': {
        // 대부분 목표 근처, 스무 명 중 한 명은 크게 빗나갑니다.
        const miss = Math.random() < 0.05 ? (Math.random() < 0.5 ? -1 : 1) * (1200 + Math.random() * 1500) : 0;
        const role = scenario ? aim(view.roundNo, i) : undefined;
        const off = gaussian() * 450 + miss;
        // 시나리오에서는 앞 순위를 맡은 사람 말고는 60ms 넘게 빗나갑니다.
        const ms = Math.max(800, Math.round(view.targetMs + (role ?? (scenario ? off + Math.sign(off || 1) * 60 : off))));
        later(`nsec-${view.roundNo}`, view.countdownMs + ms, view.countdownMs + ms, () =>
          act(`정확히 ${view.targetMs / 1000}초 #${view.roundNo} 기록`, { type: 'nsec', roundNo: view.roundNo, ms, status: 'ok' }),
        );
        break;
      }
      case 'lupi': {
        const key = `${view.roundNo}-${view.sub}`;
        const value = scenario ? String(secretNumber(key, view.winners, i)) : humanNumber();
        const early = scenario && firstMovers(`lupi-${key}`).includes(i);
        later(`lupi-${key}`, early ? 500 : 1500, early ? 2500 : 15000, () =>
          act(`숫자 심리전 #${view.roundNo}${view.sub > 1 ? ` ${view.sub}차` : ''} 제출`, { type: 'lupi', roundNo: view.roundNo, sub: view.sub, value }),
        );
        break;
      }
      case 'plane':
        later(`plane-${view.roundNo}`, 1500, 25000, () =>
          act(`종이비행기 #${view.roundNo} 메시지`, { type: 'plane', roundNo: view.roundNo, text: MESSAGES[i % MESSAGES.length] }),
        );
        break;
      default:
        break;
    }
  });
}

/** 서로 겹치지 않는 세 글자 이름 n개(늘 같은 순서라 다시 돌려도 같은 사람들) */
function makeNames(n: number): string[] {
  const rnd = seeded(20261124);
  const family = shuffle([...FAMILY], rnd);
  const given = shuffle([...GIVEN], rnd);
  const out: string[] = [];
  const used = new Set<string>();
  for (let k = 0; out.length < n && k < 100_000; k++) {
    const name = family[k % family.length] + given[(k + Math.floor(k / given.length) * 7) % given.length];
    if (used.has(name)) continue;
    used.add(name);
    out.push(name);
  }
  while (out.length < n) out.push(`참가자${out.length + 1}`);
  return out;
}

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: T[], rnd: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/** 문자열 → 0 이상 1 미만(모든 참가자가 같은 문항에 같은 값을 얻도록) */
function hash01(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0) / 4294967296;
}

// 사람은 작은 숫자를 많이 고르는 편이라 앞쪽에 몰리게, 가끔은 아주 큰 수도 냅니다.
function humanNumber(): string {
  const roll = Math.random();
  if (roll < 0.04) return String(Math.floor(Math.random() * 1e6) + 1000);
  if (roll < 0.06) return '9'.repeat(20 + Math.floor(Math.random() * 30));
  return String(1 + Math.floor(Math.random() ** 2.4 * 45));
}

function gaussian(): number {
  return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
}
