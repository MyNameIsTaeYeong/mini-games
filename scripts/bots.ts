// 리허설용 가짜 참가자. 서버를 켠 상태에서 실행하세요(끝내려면 Ctrl+C).
//   npm run bots                                  → localhost에 90명
//   npm run bots -- 30 https://내-주소.onrender.com → 그 주소에 30명
// 진행자가 참가를 열면 사람처럼 시간을 두고 참가하고, 고르고, 누르고, 숫자와 메시지를 냅니다.
import { io } from 'socket.io-client';
import type { Envelope, PlayerView } from '../src/shared/types.ts';
import { serverUrl } from './_connect.ts';

const count = Number(process.argv[2]) || 90;
const url = serverUrl(process.argv[3]);

const FAMILY = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권', '황', '안', '송', '류', '홍'];
const GIVEN = ['민준', '서연', '도윤', '지우', '하준', '서윤', '시우', '하은', '주원', '지민', '예준', '수아', '지호', '채원', '건우', '지유', '우진', '은서', '현우', '다은', '선우', '예린', '유준', '소율', '정우', '가은', '승현', '윤서', '태윤', '민서'];
const MESSAGES = [
  '올 한 해 정말 고생 많으셨습니다! 내년에도 잘 부탁드려요 🙌',
  '장애 없는 2027년 되게 해 주세요…',
  '팀장님 늘 감사합니다. 내년엔 야근 줄여 주세요 ㅎㅎ',
  '다들 건강 챙기세요! 커피는 하루 세 잔까지만',
  '우리 팀 최고! 내년에도 같이 달려요',
  '배포 무사히 끝낸 우리 모두 칭찬해',
  '송년회 준비해 주신 분들 감사합니다 👏',
  '새해 복 많이 받으세요!',
  '올해 들어온 신입입니다. 따뜻하게 맞아 주셔서 감사했어요',
  '버추오 머신 저 주세요 제발',
];

let online = 0;
console.log(`가짜 참가자 ${count}명을 ${url}에 들여보내는 중… (끝내려면 Ctrl+C)`);
// QR을 찍고 들어오듯 조금씩 들어갑니다.
for (let i = 0; i < count; i++) setTimeout(() => spawn(i), i * 40);

function spawn(i: number) {
  const name = `${FAMILY[i % FAMILY.length]}${GIVEN[Math.floor(i / FAMILY.length + i * 7) % GIVEN.length]}`;
  let token: string | null = null;
  const lean = Math.random(); // 소수의 문에서 A를 고르는 성향
  const socket = io(url, { auth: (cb) => cb({ role: 'player', token }), transports: ['websocket'], forceNew: true });
  const handled = new Set<string>();
  const later = (key: string, min: number, max: number, fn: () => void) => {
    if (handled.has(key)) return;
    handled.add(key);
    setTimeout(fn, min + Math.random() * (max - min));
  };
  const act = (action: unknown) => socket.emit('act', action, () => undefined);

  socket.on('connect', () => {
    online++;
    if (online === count) console.log(`${count}명 모두 접속했어요.`);
  });
  socket.on('disconnect', () => {
    online--;
  });
  socket.on('connect_error', (err) => {
    if (i === 0) console.log(`접속하지 못했어요: ${err.message} (서버가 켜져 있는지 확인하세요)`);
  });
  socket.on('view', (raw: string) => {
    const view = (JSON.parse(raw) as Envelope<PlayerView>).view;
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
        later(`enter-${Date.now() >> 12}`, 100, 1500, () =>
          socket.emit('act', { type: 'enter', name }, (ack: { ok: boolean; data?: { token: string } }) => {
            if (ack.ok && ack.data) token = ack.data.token;
          }),
        );
        break;
      case 'join':
        // 열 명 중 한 명쯤은 참가하지 않습니다.
        if (Math.random() < 0.1 && !handled.has(`skip-${view.roundNo}`)) {
          handled.add(`skip-${view.roundNo}`);
          handled.add(`join-${view.roundNo}`);
        }
        later(`join-${view.roundNo}`, 400, 7000, () => act({ type: 'join', roundNo: view.roundNo }));
        break;
      case 'door': {
        const wait = Math.max(500, view.deadline - Date.now() - 1200);
        later(`door-${view.roundNo}-${view.q}`, 600, Math.min(9000, wait), () => {
          if (Math.random() < 0.03) return; // 가끔 시간 안에 못 고름
          act({ type: 'door', roundNo: view.roundNo, q: view.q, choice: Math.random() < lean ? 'A' : 'B' });
        });
        break;
      }
      case 'nsec': {
        const ms = Math.max(800, Math.round(view.targetMs + gaussian() * 450));
        later(`nsec-${view.roundNo}`, view.countdownMs + ms, view.countdownMs + ms, () => act({ type: 'nsec', roundNo: view.roundNo, ms, status: 'ok' }));
        break;
      }
      case 'lupi':
        later(`lupi-${view.roundNo}-${view.sub}`, 1500, 15000, () => act({ type: 'lupi', roundNo: view.roundNo, sub: view.sub, value: humanNumber() }));
        break;
      case 'plane':
        later(`plane-${view.roundNo}`, 1500, 25000, () => act({ type: 'plane', roundNo: view.roundNo, text: MESSAGES[Math.floor(Math.random() * MESSAGES.length)] }));
        break;
      default:
        break;
    }
  });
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
