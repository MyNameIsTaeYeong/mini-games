import { el, svg, lcd, setText, storage, GAME_INFO, formatSeconds, formatDiff } from './common.js';

const titleEl = document.getElementById('title');
const sideEl = document.getElementById('side');
const countEl = document.getElementById('count');
const qrMini = document.getElementById('qr-mini');
const urlMini = document.getElementById('url-mini');
const stage = document.getElementById('stage');
const controls = document.getElementById('controls');
const banner = document.getElementById('banner');

const HOST_KEY_STORAGE = 'mg.hostKey';
const key = takeHostKey();
const socket = io({ auth: { role: 'host', key } });

let state = null;
let joinInfo = null;
let cleanup = null;
let live = {}; // 지금 화면에서 실시간으로 바뀌는 요소들
const chipEls = new Map();

socket.on('connect', () => {
  banner.hidden = true;
});
socket.on('disconnect', () => {
  banner.hidden = false;
});
socket.on('connect_error', (err) => {
  if (err.message === 'host-key') showKeyError();
  else banner.hidden = false;
});
socket.on('state', (next) => {
  state = next;
  render();
});
socket.on('stats', (stats) => {
  if (!state) return;
  state.stats = stats;
  state.players = stats.players;
  updateLive();
});

loadJoinInfo();

// 진행자 키는 주소에서 한 번 읽어 이 브라우저에 저장하고 주소창에서는 지웁니다.
// 진행자 화면을 프로젝터에 띄워도 주소창으로 키가 보이지 않게 하려는 것입니다.
function takeHostKey() {
  const fromUrl = new URLSearchParams(location.search).get('key');
  if (fromUrl === null) return storage.get(HOST_KEY_STORAGE) ?? '';
  // Render가 만든 키에는 +가 들어갈 수 있는데, 주소창에 그대로 붙여 넣으면 +가 공백으로 읽혀서 되돌립니다.
  const fresh = fromUrl.replaceAll(' ', '+');
  storage.set(HOST_KEY_STORAGE, fresh);
  history.replaceState(null, '', location.pathname);
  return fresh;
}

async function loadJoinInfo() {
  try {
    joinInfo = await (await fetch('/api/join-info')).json();
  } catch {
    return; // 주소를 못 가져와도 게임은 진행할 수 있습니다.
  }
  qrMini.innerHTML = joinInfo.qrSvg; // 우리 서버가 만든 SVG
  setText(urlMini, prettyUrl(joinInfo.url));
  fillJoinInfo();
}

function fillJoinInfo() {
  if (!joinInfo || !live.qr) return;
  live.qr.innerHTML = joinInfo.qrSvg;
  setText(live.url, prettyUrl(joinInfo.url));
}

function prettyUrl(url) {
  return url.replace(/^https?:\/\//, '');
}

function render() {
  cleanup?.();
  cleanup = null;
  live = {};
  chipEls.clear();
  const { phase, game } = state;
  setText(titleEl, phase === 'lobby' ? '참가자 모집 중' : phase === 'intro' ? '다음 게임' : GAME_INFO[game].name);
  sideEl.hidden = phase === 'lobby';
  stage.replaceChildren(screenFor(phase, game));
  controls.replaceChildren(...controlsFor(phase, game));
  fillJoinInfo();
  updateLive({ animateChips: false });
}

function screenFor(phase, game) {
  if (phase === 'lobby') return lobbyScreen();
  if (phase === 'intro') return introScreen();
  if (phase === 'playing') return game === 'ten' ? tenLiveScreen() : lupiLiveScreen();
  return game === 'ten' ? tenResultsScreen() : lupiResultsScreen();
}

function controlsFor(phase, game) {
  const button = (label, onClick, variant = '') =>
    el('button', { class: `btn ${variant}`, type: 'button', onclick: onClick }, label);
  const toLobby = () => button('다른 게임 고르기', () => socket.emit('host:lobby'), 'btn-quiet');

  if (phase === 'lobby') {
    return [
      el('span', { class: 'controls-label' }, '게임 고르기'),
      button(GAME_INFO.ten.name, () => socket.emit('host:select', { type: 'ten' })),
      button(GAME_INFO.lupi.name, () => socket.emit('host:select', { type: 'lupi' })),
    ];
  }
  if (phase === 'intro') {
    live.start = button('시작하기', () => socket.emit('host:start'), 'btn-signal');
    return [live.start, toLobby()];
  }
  if (phase === 'playing') {
    return [button(game === 'ten' ? '지금 결과 보기' : '지금 마감하기', () => socket.emit('host:end'))];
  }
  return [button('한 판 더', () => socket.emit('host:select', { type: game }), 'btn-signal'), toLobby()];
}

function updateLive({ animateChips = true } = {}) {
  const { stats } = state;
  setText(countEl, String(stats.connected));
  live.connected?.set(String(stats.connected));
  live.submitted?.set(String(stats.submitted));
  if (live.participants) setText(live.participants, String(stats.participants));
  if (live.progress) live.progress.style.width = `${stats.participants ? (stats.submitted / stats.participants) * 100 : 0}%`;
  if (live.start) live.start.disabled = stats.connected === 0;
  if (live.chips) syncChips(animateChips);
}

// 텍스트 하나를 lcd()와 같은 방식(set)으로 바꿀 수 있게 감쌉니다.
function slot() {
  const node = el('strong', {}, '0');
  return { node, set: (value) => setText(node, value) };
}

// ---------- 대기실 ----------

function lobbyScreen() {
  live.qr = el('div', { class: 'qr-big', role: 'img', 'aria-label': '참가 주소 QR 코드' });
  live.url = el('p', { class: 'join-url' });
  live.connected = lcd('0', '888');
  live.empty = el('p', { class: 'roster-empty' }, '아직 아무도 없어요. 참가자가 QR을 찍으면 여기에 이름이 나타나요.');
  live.chips = el('div', { class: 'chips' }, live.empty);
  return el(
    'section',
    { class: 'lobby' },
    el(
      'div',
      { class: 'join' },
      live.qr,
      el('p', { class: 'join-hint' }, '휴대폰 카메라로 QR을 찍으면 바로 참여할 수 있어요'),
      live.url,
    ),
    el(
      'div',
      { class: 'roster' },
      el('div', { class: 'roster-head' }, live.connected.node, el('span', {}, '명이 들어왔어요')),
      live.chips,
      el('p', { class: 'roster-tip' }, '이름을 누르면 그 참가자를 내보낼 수 있어요'),
    ),
  );
}

function syncChips(animate) {
  const players = state.players ?? [];
  const seen = new Set();
  for (const player of players) {
    seen.add(player.id);
    let chip = chipEls.get(player.id);
    if (!chip) {
      chip = el(
        'button',
        {
          class: animate ? 'chip is-new' : 'chip',
          type: 'button',
          title: `${player.nickname} 님 내보내기`,
          onclick: () => confirmKick(player),
        },
        player.nickname,
      );
      chipEls.set(player.id, chip);
      // 새로 들어온 사람이 맨 앞에 보이게(사람이 많아 목록이 넘쳐도 방금 들어온 이름은 화면에 나옵니다)
      live.chips.prepend(chip);
    }
    chip.classList.toggle('is-away', !player.connected);
  }
  for (const [id, chip] of chipEls) {
    if (seen.has(id)) continue;
    chip.remove();
    chipEls.delete(id);
  }
  live.empty.hidden = players.length > 0;
  live.chips.classList.toggle('is-crowded', players.length > 40);
}

function confirmKick(player) {
  if (confirm(`${player.nickname} 님을 내보낼까요? 이 기기로는 다시 들어올 수 없어요.`)) {
    socket.emit('host:kick', { playerId: player.id });
  }
}

// ---------- 규칙 안내 ----------

function introScreen() {
  const info = GAME_INFO[state.game];
  const rules = state.config[state.game];
  live.connected = slot();
  return el(
    'section',
    { class: 'intro' },
    el('h1', { class: 'intro-title' }, info.name),
    el('ol', { class: 'steps' }, info.steps(rules).map((step) => el('li', {}, step))),
    el('p', { class: 'intro-goal' }, info.goal(rules)),
    el('p', { class: 'intro-foot' }, live.connected.node, '명이 함께해요'),
  );
}

// ---------- 진행 중 ----------

function tenLiveScreen() {
  live.submitted = lcd('0', '888');
  live.participants = el('span', {}, '0');
  live.progress = el('div', { class: 'progress-bar' });
  return el(
    'section',
    { class: 'live' },
    el('p', { class: 'live-cue' }, '휴대폰을 보세요'),
    el('p', { class: 'live-sub' }, '큰 화면에는 시간이 나오지 않아요'),
    el('div', { class: 'meter' }, live.submitted.node, el('span', {}, '/ ', live.participants, '명 멈춤')),
    el('div', { class: 'progress' }, live.progress),
  );
}

function lupiLiveScreen() {
  const deadline = performance.now() + state.remainingMs;
  const clock = lcd(String(Math.ceil(state.remainingMs / 1000)), '88');
  const clockWrap = el('div', { class: 'clock' }, clock.node, el('span', { class: 'clock-unit' }, '초'));
  const timer = setInterval(() => {
    const left = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
    clock.set(String(left));
    clockWrap.classList.toggle('is-ending', left <= 5);
  }, 200);
  cleanup = () => clearInterval(timer);

  live.submitted = slot();
  live.participants = el('span', {}, '0');
  return el(
    'section',
    { class: 'live' },
    clockWrap,
    el('p', { class: 'meter-label' }, live.submitted.node, ' / ', live.participants, '명이 숫자를 냈어요'),
  );
}

// ---------- 결과 ----------

function tenResultsScreen() {
  const { ranking, missing, targetMs } = state.results;
  if (ranking.length === 0) {
    return el('section', { class: 'live' }, el('p', { class: 'live-cue' }, '기록을 낸 사람이 없어요'));
  }
  // 단상은 2등 · 1등 · 3등 순서로 놓습니다.
  const podium = [
    [ranking[1], 'second'],
    [ranking[0], 'first'],
    [ranking[2], 'third'],
  ];
  return el(
    'section',
    { class: 'results-ten' },
    el('div', { class: 'track' }, trackChart(ranking, targetMs)),
    el(
      'div',
      { class: 'results-bottom' },
      el('div', { class: 'podium' }, podium.map(([record, place]) => podiumStep(record, place))),
      el(
        'div',
        {},
        el('ol', { class: 'rank-list' }, ranking.slice(3, 10).map(rankRow)),
        missing.length ? el('p', { class: 'rank-missing' }, `기록 없음 ${missing.length}명`) : null,
      ),
    ),
  );
}

// 기록 분포: 10초를 가운데에 두고 ±3초. 100ms 단위로 점을 쌓습니다.
function trackChart(ranking, targetMs) {
  const W = 1000;
  const H = 250;
  const PAD = 40;
  const AXIS = 205;
  const R = 6.5;
  const STEP = 14;
  const min = targetMs - 3_000;
  const max = targetMs + 3_000;
  const clamp = (ms) => Math.min(max, Math.max(min, ms));
  const x = (ms) => PAD + ((clamp(ms) - min) / (max - min)) * (W - PAD * 2);

  const chart = svg('svg', {
    class: 'track-svg',
    viewBox: `0 0 ${W} ${H}`,
    role: 'img',
    'aria-label': `${ranking.length}명의 기록 분포`,
  });
  chart.append(svg('line', { class: 'axis', x1: PAD, x2: W - PAD, y1: AXIS, y2: AXIS }));
  for (let ms = min; ms <= max; ms += 1_000) {
    chart.append(
      svg('line', { class: 'tick', x1: x(ms), x2: x(ms), y1: AXIS, y2: AXIS + 8 }),
      svg('text', { class: 'tick-label', x: x(ms), y: AXIS + 32 }, `${ms / 1000}초`),
    );
  }
  chart.append(svg('line', { class: 'target', x1: x(targetMs), x2: x(targetMs), y1: 12, y2: AXIS }));

  // 10초에서 먼 기록부터 떨어뜨려서, 가장 가까운 기록이 마지막에 내려앉게 합니다.
  const stacks = new Map();
  const reveal = [...ranking].reverse();
  reveal.forEach((record, i) => {
    const bin = Math.round(clamp(record.ms) / 100);
    const level = stacks.get(bin) ?? 0;
    stacks.set(bin, level + 1);
    const dot = svg('circle', {
      class: record.rank <= 3 ? `dot dot-${record.rank}` : 'dot',
      cx: x(bin * 100),
      cy: AXIS - R - 3 - level * STEP,
      r: R,
    });
    dot.style.animationDelay = `${Math.round((i / reveal.length) * 1600)}ms`;
    chart.append(dot);
  });
  return chart;
}

function podiumStep(record, place) {
  if (!record) return el('div', { class: `podium-step ${place} is-empty` });
  return el(
    'div',
    { class: `podium-step ${place}` },
    el('span', { class: `medal medal-${Math.min(record.rank, 3)}` }, `${record.rank}등`),
    el('strong', { class: 'podium-name' }, record.nickname),
    el('span', { class: 'podium-time' }, `${formatSeconds(record.ms)}초`),
    el('span', { class: 'podium-diff' }, formatDiff(record.diff)),
  );
}

function rankRow(record) {
  return el(
    'li',
    {},
    el('span', { class: 'rank-no' }, String(record.rank)),
    el('span', { class: 'rank-name' }, record.nickname),
    el('span', { class: 'rank-time' }, formatSeconds(record.ms)),
    el('span', { class: 'rank-diff' }, formatDiff(record.diff)),
  );
}

function lupiResultsScreen() {
  const { histogram, winner, winningNumber, uniques, entries } = state.results;
  const maxCount = Math.max(1, ...histogram.map((h) => h.count));
  const labelEvery = histogram.length > 40 ? 5 : histogram.length > 20 ? 2 : 1;

  const cols = histogram.map((h, i) => {
    const kind = h.number === winningNumber ? 'is-winner' : h.count === 1 ? 'is-unique' : h.count > 1 ? 'is-dup' : '';
    const bar = el('div', { class: 'col-bar' });
    bar.style.height = `${(h.count / maxCount) * 100}%`;
    bar.style.animationDelay = `${Math.round((i / histogram.length) * 900)}ms`;
    const showNumber = h.number === 1 || h.number % labelEvery === 0 || kind === 'is-winner';
    return el(
      'div',
      { class: `col ${kind}` },
      el('span', { class: 'col-count' }, h.count ? String(h.count) : ''),
      el('div', { class: 'col-track' }, bar),
      el('span', { class: 'col-number' }, showNumber ? String(h.number) : ''),
    );
  });

  return el(
    'section',
    { class: 'results-lupi' },
    el(
      'div',
      { class: winner ? 'winner' : 'winner is-none' },
      el('p', { class: 'winner-label' }, '우승 숫자'),
      lcd(winner ? String(winningNumber) : '--', '888').node,
      el('p', { class: 'winner-name' }, winner ? winner.nickname : '우승자 없음'),
      el(
        'p',
        { class: 'winner-note' },
        winner ? `혼자 고른 숫자: ${uniques.slice(0, 8).join(', ')}` : '모든 숫자가 두 명 이상과 겹쳤어요',
      ),
    ),
    el(
      'div',
      { class: 'chart' },
      el('div', { class: 'cols', style: `--cols: ${histogram.length}` }, cols),
      el(
        'div',
        { class: 'legend' },
        el('span', { class: 'legend-item is-unique' }, '혼자 고른 숫자'),
        el('span', { class: 'legend-item is-dup' }, '겹쳐서 탈락한 숫자'),
        el('span', { class: 'legend-total' }, `${entries.length}명 참여`),
      ),
    ),
  );
}

function showKeyError() {
  storage.remove(HOST_KEY_STORAGE); // 틀린 키가 저장돼 남아 있지 않게
  banner.hidden = true;
  setText(titleEl, '진행자 주소를 확인해주세요');
  sideEl.hidden = true;
  stage.replaceChildren(
    el(
      'section',
      { class: 'live' },
      el('p', { class: 'live-cue' }, '진행자 키가 맞지 않아요'),
      el('p', { class: 'live-sub' }, '서버 로그의 "진행자 화면:" 줄에 있는 주소(…/host?key=…)로 다시 열어주세요.'),
    ),
  );
  controls.replaceChildren();
}
