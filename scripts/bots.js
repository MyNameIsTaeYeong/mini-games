// 리허설용 가짜 참가자. 서버를 켠 상태에서 실행하세요.
//   npm run bots                              → localhost에 100명
//   npm run bots -- 30 http://192.168.0.12:3000 → 그 주소에 30명
// 진행자 화면에서 게임을 시작하면 사람처럼 STOP을 누르고 숫자를 냅니다. 끝내려면 Ctrl+C.
const { io } = require('socket.io-client');

const count = Number(process.argv[2]) || 100;
const url = process.argv[3] || 'http://localhost:3000';

const FIRST = ['빠른', '느긋한', '용감한', '졸린', '배고픈', '신난', '조용한', '엉뚱한', '반짝이는', '수상한'];
const SECOND = ['다람쥐', '고양이', '펭귄', '수달', '부엉이', '판다', '고래', '여우', '토끼', '호랑이'];

let connected = 0;
console.log(`가짜 참가자 ${count}명을 ${url}에 들여보내는 중… (끝내려면 Ctrl+C)`);
// 한꺼번에가 아니라 사람들이 QR을 찍고 들어오듯 조금씩 들어갑니다.
for (let i = 0; i < count; i++) setTimeout(() => spawn(i), i * 30);

function spawn(i) {
  const nickname = `${FIRST[i % 10]} ${SECOND[Math.floor(i / 10) % 10]}`;
  const socket = io(url, { auth: { role: 'player', token: `bot-${process.pid}-${i}` }, transports: ['websocket'], forceNew: true });
  let handledRound = 0;

  socket.on('connect', () => {
    connected++;
    if (connected === count) console.log(`${count}명 모두 들어왔어요.`);
  });
  socket.on('disconnect', () => {
    connected--;
  });
  socket.on('connect_error', (err) => {
    if (i === 0) console.log(`접속하지 못했어요: ${err.message} (서버가 켜져 있는지 확인하세요)`);
  });

  socket.on('state', (s) => {
    if (!s.me) return socket.emit('join', { nickname });
    if (s.phase !== 'playing' || s.round === handledRound || s.mySubmission) return;
    handledRound = s.round;

    if (s.game === 'ten' && s.isParticipant) {
      // 사람은 보통 10초 앞뒤 0.6초 안팎으로 누릅니다.
      const ms = Math.max(1_000, Math.round(s.config.ten.targetMs + gaussian() * 600));
      setTimeout(() => socket.emit('ten:stop', { round: s.round, ms }), s.config.ten.countdownMs + ms);
    } else if (s.game === 'lupi') {
      const number = humanNumber(s.config.lupi);
      setTimeout(() => socket.emit('lupi:submit', { round: s.round, number }), 1_500 + Math.random() * 12_000);
    }
  });
}

// 사람은 작은 숫자를 많이 고르는 편이라 앞쪽에 몰리게 뽑습니다.
function humanNumber({ min, max }) {
  return Math.min(max, min + Math.floor(Math.random() ** 2.2 * 40));
}

function gaussian() {
  return Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
}
