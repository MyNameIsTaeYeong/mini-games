import { el, lcd, setText, storage, playerToken, GAME_INFO, formatSeconds, josa } from './common.js';

// 새로고침해서 10초 판 중간에 돌아오면 휴대폰이 시작 순간을 모르므로 그 판은 이어서 할 수 없습니다.
const TEN_REJOIN_LIMIT_MS = 1_500;

const app = document.getElementById('app');
const statusName = document.getElementById('status-name');
const statusCount = document.getElementById('status-count');
const banner = document.getElementById('banner');

const socket = io({ auth: { role: 'player', token: playerToken() } });

let state = null;
let kicked = false;
let joining = false;
let joinError = '';
let cleanup = null;
let liveCount = null;
let wakeLock = null;
let wakeLockPending = false;

// 판마다 휴대폰에만 있는 진행 상황. 재연결로 서버 상태가 다시 와도 이어집니다.
const ten = { round: 0, mode: 'idle', startAt: 0, message: '' };
const lupi = { round: 0, digits: '', sent: null, deadline: 0, pending: false, message: '' };

socket.on('connect', () => {
  banner.hidden = true;
});
socket.on('disconnect', () => {
  if (!kicked) banner.hidden = false;
});
socket.on('connect_error', (err) => {
  if (err.message === 'kicked') onKicked();
  else banner.hidden = false;
});
socket.on('kicked', onKicked);
socket.on('state', (next) => {
  state = next;
  render();
});
socket.on('stats', (stats) => {
  if (!state) return;
  state.stats = stats;
  updateStatus();
});

// 게임 중 화면이 꺼지지 않게: 화면을 누를 때마다, 다시 볼 때마다 요청합니다.
document.addEventListener('pointerdown', keepAwake, { passive: true });
document.addEventListener('visibilitychange', keepAwake);

render();

function render() {
  cleanup?.();
  cleanup = null;
  updateStatus();
  app.replaceChildren(currentScreen());
}

function currentScreen() {
  if (kicked) return messageScreen('게임에서 나가게 됐어요', '진행자가 이 기기를 게임에서 내보냈어요.');
  if (!state) return messageScreen('연결하는 중…');
  if (!state.me) {
    const saved = storage.get('mg.nickname');
    if (!saved || joinError) return joinScreen();
    // 전에 들어왔던 기기는 저장해 둔 닉네임으로 바로 다시 들어갑니다(서버가 다시 켜진 경우 등).
    if (!joining) join(saved);
    return messageScreen('입장하는 중…');
  }
  const { phase, game } = state;
  if (phase === 'lobby') return lobbyScreen();
  if (phase === 'intro') return introScreen();
  if (phase === 'playing') return game === 'ten' ? tenScreen() : lupiScreen();
  return game === 'ten' ? tenResultScreen() : lupiResultScreen();
}

function join(nickname) {
  joining = true;
  socket.emit('join', { nickname }, (res) => {
    joining = false;
    if (res?.ok) {
      joinError = '';
      storage.set('mg.nickname', res.nickname);
    } else {
      joinError = res?.error ?? '들어가지 못했어요. 다시 눌러주세요.';
      render();
    }
  });
}

function onKicked() {
  kicked = true;
  banner.hidden = true;
  render();
}

function updateStatus() {
  setText(statusName, state?.me?.nickname ?? '');
  setText(statusCount, state?.me ? `${state.stats.connected}명 접속` : '');
  liveCount?.set(String(state.stats.connected));
}

async function keepAwake() {
  if (wakeLock || wakeLockPending || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  wakeLockPending = true;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => {
      wakeLock = null;
    });
  } catch {
    // https가 아닌 주소이거나 브라우저가 거절한 경우: 화면 꺼짐 방지 없이 진행합니다.
  } finally {
    wakeLockPending = false;
  }
}

function messageScreen(title, body) {
  return el('section', { class: 'screen' }, el('h1', { class: 'title' }, title), body && el('p', { class: 'lead' }, body));
}

function joinScreen() {
  const input = el('input', {
    class: 'field',
    id: 'nickname',
    name: 'nickname',
    maxlength: 12,
    autocomplete: 'off',
    enterkeyhint: 'go',
    placeholder: '예: 반짝이는 수달',
    value: storage.get('mg.nickname') ?? '',
  });
  const error = el('p', { class: 'form-error', role: 'alert' }, joinError);
  const submit = el('button', { class: 'btn btn-signal btn-block', type: 'submit' }, '참여하기');

  const onSubmit = (event) => {
    event.preventDefault();
    if (!input.value.trim()) {
      error.textContent = '닉네임을 입력해주세요.';
      input.focus();
      return;
    }
    joinError = '';
    submit.disabled = true;
    submit.textContent = '들어가는 중…';
    join(input.value);
  };

  return el(
    'form',
    { class: 'screen', novalidate: true, onsubmit: onSubmit },
    el('h1', { class: 'title' }, '닉네임을 정해주세요'),
    el('p', { class: 'lead' }, '결과를 발표할 때 큰 화면에 이 이름이 나와요.'),
    el('label', { class: 'sr-only', for: 'nickname' }, '닉네임'),
    input,
    error,
    submit,
  );
}

function lobbyScreen() {
  const count = lcd(String(state.stats.connected), '888');
  liveCount = count;
  cleanup = () => {
    liveCount = null;
  };
  return el(
    'section',
    { class: 'screen' },
    el('h1', { class: 'title' }, `${state.me.nickname} 님, 입장했어요`),
    el('p', { class: 'lead' }, '진행자가 게임을 고르면 여기에 규칙이 나와요.'),
    el('div', { class: 'lobby-count' }, count.node, el('span', {}, '명이 함께하고 있어요')),
    el('p', { class: 'note' }, '게임하는 동안에는 화면을 켜 두세요.'),
  );
}

function introScreen() {
  const info = GAME_INFO[state.game];
  const rules = state.config[state.game];
  return el(
    'section',
    { class: 'screen intro' },
    el('h1', { class: 'title' }, info.name),
    el('ol', { class: 'steps' }, info.steps(rules).map((step) => el('li', {}, step))),
    el('p', { class: 'lead' }, info.goal(rules)),
    el('p', { class: 'note' }, '진행자가 시작하면 바로 시작돼요.'),
  );
}

// ---------- 10초 맞추기 ----------

function tenScreen() {
  const rules = state.config.ten;
  syncTenRound(rules);

  const label = el('p', { class: 'ten-label', 'aria-live': 'polite' });
  const display = lcd('00.00');
  const stop = el('button', { class: 'stop', type: 'button' }, 'STOP');
  const help = el('p', { class: 'ten-help' });

  // click은 손을 뗄 때라 늦습니다. 손가락이 닿는 순간(pointerdown)에 기록합니다.
  stop.addEventListener('pointerdown', (event) => press(event.timeStamp));
  stop.addEventListener('keydown', (event) => {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    press();
  });

  function press(timeStamp) {
    if (ten.mode !== 'run') return;
    const now = performance.now();
    // 이벤트가 실제로 일어난 시각(event.timeStamp)을 쓰고, 이상한 값이면 지금 시각을 씁니다.
    const at = typeof timeStamp === 'number' && Math.abs(now - timeStamp) < 1_000 ? timeStamp : now;
    const ms = Math.round(at - ten.startAt);
    if (ms < 0) return; // 카운트다운 중에는 무시
    ten.mode = 'sending';
    navigator.vibrate?.(30);
    socket.emit('ten:stop', { round: ten.round, ms }, (res) => {
      ten.mode = res?.ok ? 'done' : 'error';
      ten.message = res?.error ?? '';
    });
  }

  let frame = 0;
  const paint = () => {
    const elapsed = performance.now() - ten.startAt;
    if (ten.mode === 'run' && elapsed >= rules.maxMs) {
      ten.mode = 'timeout';
      socket.emit('ten:stop', { round: ten.round, ms: null, timeout: true });
    }
    const view = tenView(elapsed, rules);
    setText(label, view.label);
    setText(help, view.help);
    setText(stop, view.buttonText);
    display.set(view.display);
    display.node.classList.toggle('is-blind', view.blind);
    stop.dataset.state = view.button;
    stop.setAttribute('aria-disabled', String(view.button !== 'live'));
    frame = requestAnimationFrame(paint);
  };
  paint();
  cleanup = () => cancelAnimationFrame(frame);

  return el('section', { class: 'screen ten' }, label, display.node, el('div', { class: 'stop-bezel' }, stop), help);
}

function syncTenRound(rules) {
  if (ten.round === state.round) return; // 같은 판이면 그대로 이어서 진행(재연결 등)
  Object.assign(ten, { round: state.round, message: '' });
  if (state.mySubmission) {
    ten.mode = 'done';
  } else if (!state.isParticipant) {
    ten.mode = 'late';
  } else if (state.elapsedMs > TEN_REJOIN_LIMIT_MS) {
    ten.mode = 'missed';
    socket.emit('ten:stop', { round: state.round, ms: null, missed: true });
  } else {
    // 각자 휴대폰에 시작 신호가 뜬 순간부터 잽니다. 네트워크 지연은 기록에 들어가지 않습니다.
    ten.mode = 'run';
    ten.startAt = performance.now() + rules.countdownMs;
  }
}

function tenView(elapsed, rules) {
  const target = rules.targetMs / 1000;
  const hidden = { display: '--.--', blind: true, buttonText: 'STOP' };
  switch (ten.mode) {
    case 'run':
      if (elapsed < 0) {
        return {
          label: '곧 시작해요',
          help: `처음 ${rules.visibleMs / 1000}초만 시간이 보여요`,
          display: '00.00',
          blind: false,
          button: 'idle',
          buttonText: String(Math.ceil(-elapsed / 1000)),
        };
      }
      if (elapsed < rules.visibleMs) {
        return {
          label: '시작!',
          help: `정확히 ${target}초라고 생각될 때 누르세요`,
          display: formatClock(elapsed),
          blind: false,
          button: 'live',
          buttonText: 'STOP',
        };
      }
      return { ...hidden, label: '이제부터는 감으로!', help: `정확히 ${target}초라고 생각될 때 누르세요`, button: 'live' };
    case 'sending':
      return { ...hidden, label: '보내는 중…', help: '', button: 'pressed' };
    case 'done':
      return { ...hidden, label: '기록했어요', help: '결과는 큰 화면에서 함께 봐요', button: 'pressed', buttonText: '완료' };
    case 'timeout':
      return { ...hidden, label: `${rules.maxMs / 1000}초가 지나서 기록되지 않았어요`, help: '다음 판을 기다려주세요', button: 'off' };
    case 'late':
      return { ...hidden, label: '이번 판이 시작된 뒤에 들어오셨어요', help: '다음 판부터 함께할 수 있어요', button: 'off' };
    case 'missed':
      return { ...hidden, label: '화면을 다시 불러와서 이번 판은 기록이 없어요', help: '다음 판에 다시 도전하세요', button: 'off' };
    default:
      return { ...hidden, label: ten.message || '기록하지 못했어요', help: '다음 판을 기다려주세요', button: 'off' };
  }
}

// 00.00 (초.100분의 1초)
function formatClock(ms) {
  const centis = Math.floor(ms / 10);
  return `${String(Math.floor(centis / 100)).padStart(2, '0')}.${String(centis % 100).padStart(2, '0')}`;
}

// 결과용 00.000 (초.1000분의 1초)
function formatRecord(ms) {
  return `${String(Math.floor(ms / 1000)).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}

function tenResultScreen() {
  const { ranking, missing, targetMs } = state.results;
  const mine = ranking.find((r) => r.id === state.me.id);
  const parts = [];
  if (mine) {
    const sentence =
      mine.diff === 0
        ? `정확히 ${targetMs / 1000}초!`
        : `${formatSeconds(Math.abs(mine.diff))}초 ${mine.diff < 0 ? '빨랐어요' : '늦었어요'}`;
    parts.push(
      lcd(formatRecord(mine.ms)).node,
      el('p', { class: 'result-line' }, sentence),
      el('p', { class: 'result-sub' }, `${ranking.length}명 중 ${mine.rank}등`),
    );
  } else {
    const miss = missing.find((m) => m.id === state.me.id);
    parts.push(
      lcd('--.---').node,
      el(
        'p',
        { class: 'result-line' },
        miss?.reason === 'invalid' ? '기록을 확인할 수 없어서 순위에서 빠졌어요' : '이번 판에는 기록이 없어요',
      ),
    );
  }
  if (ranking.length) {
    parts.push(
      el(
        'ol',
        { class: 'top3', 'aria-label': '상위 3명' },
        ranking.slice(0, 3).map((r) =>
          el(
            'li',
            { class: r.id === state.me.id ? 'is-me' : null },
            el('span', { class: `medal medal-${Math.min(r.rank, 3)}` }, `${r.rank}등`),
            el('span', { class: 'top3-name' }, r.nickname),
            el('span', { class: 'top3-time' }, `${formatSeconds(r.ms)}초`),
          ),
        ),
      ),
    );
  }
  parts.push(el('p', { class: 'note' }, '진행자가 다음 판을 준비하고 있어요.'));
  return el('section', { class: 'screen result' }, parts);
}

// ---------- 가장 작은 고유 숫자 ----------

function lupiScreen() {
  const rules = state.config.lupi;
  if (lupi.round !== state.round) {
    Object.assign(lupi, {
      round: state.round,
      digits: '',
      sent: state.mySubmission?.number ?? null,
      pending: false,
      message: '',
    });
  }
  lupi.deadline = performance.now() + state.remainingMs;

  const clock = el('strong', { class: 'lupi-clock' });
  const display = lcd('', '888');
  const status = el('p', { class: 'lupi-status', 'aria-live': 'polite' });
  const digitKeys = [...'1234567890'].map((d) => el('button', { class: 'key', type: 'button', onclick: () => type(d) }, d));
  const erase = el('button', { class: 'key key-fn', type: 'button', onclick: erasePrev }, '지우기');
  const submit = el('button', { class: 'key key-submit', type: 'button', onclick: send }, '내기');
  const pad = el('div', { class: 'keypad' }, digitKeys.slice(0, 9), erase, digitKeys[9], submit);

  const closed = () => performance.now() >= lupi.deadline;
  const typed = () => (lupi.digits ? Number(lupi.digits) : null);
  const canSend = () => {
    const value = typed();
    return !closed() && !lupi.pending && value !== null && value >= rules.min && value <= rules.max && value !== lupi.sent;
  };

  function type(digit) {
    if (closed() || lupi.digits.length >= 3) return;
    lupi.digits = (lupi.digits + digit).replace(/^0+/, ''); // 0으로 시작하는 숫자는 없음
    lupi.message = '';
    update();
  }

  function erasePrev() {
    lupi.digits = lupi.digits.slice(0, -1);
    lupi.message = '';
    update();
  }

  function send() {
    if (!canSend()) return;
    const number = typed();
    lupi.pending = true;
    update();
    socket.emit('lupi:submit', { round: lupi.round, number }, (res) => {
      lupi.pending = false;
      if (res?.ok) {
        Object.assign(lupi, { sent: number, digits: '', message: '' });
        navigator.vibrate?.(20);
      } else {
        lupi.message = res?.error ?? '보내지 못했어요. 다시 눌러주세요.';
      }
      update();
    });
  }

  function update() {
    const left = Math.max(0, Math.ceil((lupi.deadline - performance.now()) / 1000));
    setText(clock, `${left}초`);
    display.set(lupi.digits || (lupi.sent ?? ''));
    setText(status, lupiStatus(typed(), rules, left === 0));
    setText(submit, lupi.sent === null ? '내기' : '바꾸기');
    submit.disabled = !canSend();
    for (const key of [...digitKeys, erase]) key.disabled = left === 0;
  }

  // 컴퓨터로 들어온 경우를 위해 키보드 숫자도 받습니다.
  const onKey = (event) => {
    if (event.target instanceof HTMLButtonElement && event.key === 'Enter') return;
    if (/^[0-9]$/.test(event.key)) type(event.key);
    else if (event.key === 'Backspace') erasePrev();
    else if (event.key === 'Enter') send();
  };
  document.addEventListener('keydown', onKey);
  const timer = setInterval(update, 200);
  update();
  cleanup = () => {
    clearInterval(timer);
    document.removeEventListener('keydown', onKey);
  };

  return el(
    'section',
    { class: 'screen lupi' },
    el('div', { class: 'lupi-top' }, el('span', {}, '남은 시간'), clock),
    display.node,
    status,
    pad,
  );
}

function lupiStatus(value, rules, closed) {
  const { sent } = lupi;
  if (closed) return sent === null ? '마감됐어요. 이번 판은 숫자를 내지 않았어요.' : `마감됐어요. ${sent}${josa(sent, '을', '를')} 냈어요.`;
  if (lupi.message) return lupi.message;
  if (lupi.pending) return '보내는 중…';
  if (value !== null && value > rules.max) return `${rules.min}부터 ${rules.max} 사이 숫자만 낼 수 있어요.`;
  if (sent === null) return value === null ? `${rules.min}부터 ${rules.max} 사이 숫자를 눌러주세요.` : '내기를 누르면 제출돼요.';
  if (value === null || value === sent) return `${sent}${josa(sent, '을', '를')} 냈어요. 마감 전까지 바꿀 수 있어요.`;
  return `바꾸기를 누르면 ${sent} 대신 ${value}${josa(value, '을', '를')} 내요.`;
}

function lupiResultScreen() {
  const { entries, histogram, winner, winningNumber } = state.results;
  const mine = entries.find((e) => e.id === state.me.id);
  const won = Boolean(mine) && winner?.id === state.me.id;

  let line;
  if (!mine) line = '이번 판에는 숫자를 내지 않았어요';
  else if (won) line = '우승! 아무와도 겹치지 않은 가장 작은 숫자예요';
  else {
    const count = histogram[mine.number - 1]?.count ?? 0;
    line =
      count > 1
        ? `${mine.number}${josa(mine.number, '은', '는')} ${count}명이 골라서 탈락했어요`
        : `혼자 골랐지만 더 작은 ${winningNumber}${josa(winningNumber, '이', '가')} 있었어요`;
  }
  const sub = winner
    ? `${winningNumber}${josa(winningNumber, '을', '를')} 낸 ${winner.nickname} 님이 우승했어요`
    : '모든 숫자가 겹쳐서 이번 판은 우승자가 없어요';

  return el(
    'section',
    { class: `screen result${won ? ' is-winner' : ''}` },
    lcd(mine ? String(mine.number) : '--', '888').node,
    el('p', { class: 'result-line' }, line),
    el('p', { class: 'result-sub' }, sub),
    el('p', { class: 'note' }, '진행자가 다음 판을 준비하고 있어요.'),
  );
}
