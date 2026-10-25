// 게임 방 하나의 상태와 실시간 통신.
// 상태를 메모리에만 들고 있으므로 서버는 반드시 1대로 운영합니다.
const { CONFIG, checkTenRecord, rankTen, judgeLupi, normalizeNickname, uniqueNickname } = require('./games');

function createRoom(io, { hostKey }) {
  const playersById = new Map();
  const playersByToken = new Map();
  const bannedTokens = new Set();
  let nextPlayerId = 1;
  let statsTimer = null;

  const game = {
    phase: 'lobby', // lobby → intro → playing → results
    type: null, // 'ten' | 'lupi'
    round: 0,
    startedAt: 0,
    endsAt: 0,
    participants: new Set(),
    submissions: new Map(),
    results: null,
    timer: null,
  };

  // 접속할 때 한 번 확인: 진행자는 키, 참가자는 기기 토큰(브라우저에 저장된 랜덤 ID)
  io.use((socket, next) => {
    const { role, key, token } = socket.handshake.auth ?? {};
    if (role === 'host') {
      if (key !== hostKey) return next(new Error('host-key'));
      socket.data.role = 'host';
      return next();
    }
    if (typeof token !== 'string' || token.length === 0) return next(new Error('no-token'));
    socket.data.token = token.slice(0, 64);
    if (bannedTokens.has(socket.data.token)) return next(new Error('kicked'));
    socket.data.role = 'player';
    next();
  });

  io.on('connection', (socket) => {
    if (socket.data.role === 'host') onHost(socket);
    else onPlayer(socket);
  });

  function onHost(socket) {
    socket.join('hosts');
    socket.emit('state', hostSnapshot());

    socket.on('host:select', (data) => selectGame(data?.type));
    socket.on('host:start', () => startRound());
    socket.on('host:end', () => endRound());
    socket.on('host:lobby', () => backToLobby());
    socket.on('host:kick', (data) => kick(String(data?.playerId)));
  }

  function onPlayer(socket) {
    const { token } = socket.data;
    const existing = playersByToken.get(token);
    if (existing) attach(socket, existing);
    // 처음 온 기기는 me가 비어 있어서 닉네임 입력 화면을 띄웁니다.
    socket.emit('state', playerSnapshot(existing));

    socket.on('join', (data, ack) => {
      let player = playersByToken.get(token);
      if (!player) {
        const name = normalizeNickname(data?.nickname);
        if (!name) return reply(ack, { ok: false, error: '닉네임을 1~12자로 입력해주세요.' });
        const taken = new Set([...playersById.values()].map((p) => p.nickname));
        player = { id: String(nextPlayerId++), token, nickname: uniqueNickname(name, taken), sockets: new Set() };
        playersById.set(player.id, player);
        playersByToken.set(token, player);
      }
      attach(socket, player);
      reply(ack, { ok: true, nickname: player.nickname });
      socket.emit('state', playerSnapshot(player));
      scheduleStats();
    });

    socket.on('ten:stop', (data, ack) => {
      const player = playersByToken.get(token);
      if (!player || !isPlaying('ten') || data?.round !== game.round) {
        return reply(ack, { ok: false, error: '이번 판은 이미 끝났어요.' });
      }
      if (!game.participants.has(player.id)) {
        return reply(ack, { ok: false, error: '이번 판이 시작된 뒤에 들어와서 다음 판부터 참여할 수 있어요.' });
      }
      if (game.submissions.has(player.id)) return reply(ack, { ok: false, error: '이미 기록했어요.' });

      // ms가 없으면 휴대폰이 보낸 "시간 초과" 또는 "새로고침으로 놓침" 신호입니다.
      const status =
        data.ms == null ? (data.timeout ? 'timeout' : 'missed') : checkTenRecord(data.ms, Date.now() - game.startedAt);
      game.submissions.set(player.id, { status, ms: status === 'ok' ? Math.round(data.ms) : null });
      reply(ack, { ok: true });
      scheduleStats();
      maybeFinishTen();
    });

    socket.on('lupi:submit', (data, ack) => {
      const player = playersByToken.get(token);
      const { min, max, graceMs } = CONFIG.lupi;
      if (!player || !isPlaying('lupi') || data?.round !== game.round || Date.now() > game.endsAt + graceMs) {
        return reply(ack, { ok: false, error: '이미 마감됐어요.' });
      }
      const { number } = data;
      if (!Number.isInteger(number) || number < min || number > max) {
        return reply(ack, { ok: false, error: `${min}부터 ${max} 사이 숫자만 낼 수 있어요.` });
      }
      // 마감 전까지는 다시 내면 덮어씁니다. 다른 사람에게는 개수만 알려줍니다.
      game.participants.add(player.id);
      game.submissions.set(player.id, { number });
      reply(ack, { ok: true, number });
      scheduleStats();
    });

    socket.on('disconnect', () => {
      const player = playersByToken.get(token);
      if (!player) return;
      player.sockets.delete(socket.id);
      scheduleStats();
      maybeFinishTen();
    });
  }

  function selectGame(type) {
    if (!CONFIG[type] || game.phase === 'playing') return;
    Object.assign(game, { phase: 'intro', type, results: null });
    broadcastState();
  }

  function startRound() {
    if (game.phase !== 'intro') return;
    const rules = CONFIG[game.type];
    const now = Date.now();
    Object.assign(game, {
      phase: 'playing',
      round: game.round + 1,
      startedAt: now,
      endsAt: now + (game.type === 'ten' ? rules.countdownMs + rules.maxMs : rules.durationMs),
      // 10초 맞추기는 시작할 때 접속해 있던 사람만 참가자입니다.
      participants: new Set(connectedPlayerIds()),
      submissions: new Map(),
      results: null,
    });
    game.timer = setTimeout(endRound, game.endsAt - now + rules.graceMs);
    broadcastState();
  }

  function endRound() {
    if (game.phase !== 'playing') return;
    clearTimeout(game.timer);
    game.phase = 'results';
    game.results = game.type === 'ten' ? tenResults() : lupiResults();
    broadcastState();
  }

  function backToLobby() {
    clearTimeout(game.timer);
    Object.assign(game, { phase: 'lobby', type: null, results: null });
    broadcastState();
  }

  // 지금 연결된 참가자가 모두 기록을 냈으면 마감 시간을 기다리지 않고 바로 결과로 넘어갑니다.
  function maybeFinishTen() {
    if (!isPlaying('ten') || game.submissions.size === 0) return;
    for (const id of game.participants) {
      const player = playersById.get(id);
      if (player?.sockets.size && !game.submissions.has(id)) return;
    }
    endRound();
  }

  // 내보낸 기기의 토큰은 서버가 켜져 있는 동안 다시 들어올 수 없습니다.
  function kick(playerId) {
    const player = playersById.get(playerId);
    if (!player) return;
    bannedTokens.add(player.token);
    playersById.delete(player.id);
    playersByToken.delete(player.token);
    game.participants.delete(player.id);
    game.submissions.delete(player.id);
    for (const socketId of player.sockets) {
      const socket = io.of('/').sockets.get(socketId);
      socket?.emit('kicked');
      socket?.disconnect(true);
    }
    scheduleStats();
    maybeFinishTen();
  }

  function tenResults() {
    const records = [];
    const missing = [];
    for (const id of game.participants) {
      const player = playersById.get(id);
      if (!player) continue;
      const submission = game.submissions.get(id);
      if (submission?.status === 'ok') records.push({ id, nickname: player.nickname, ms: submission.ms });
      else missing.push({ id, nickname: player.nickname, reason: submission?.status ?? 'none' });
    }
    return { type: 'ten', targetMs: CONFIG.ten.targetMs, ranking: rankTen(records), missing };
  }

  function lupiResults() {
    const entries = [];
    for (const [id, { number }] of game.submissions) {
      const player = playersById.get(id);
      if (player) entries.push({ id, nickname: player.nickname, number });
    }
    return { type: 'lupi', entries, ...judgeLupi(entries) };
  }

  function snapshot() {
    const now = Date.now();
    const playing = game.phase === 'playing';
    return {
      phase: game.phase,
      game: game.type,
      round: game.round,
      elapsedMs: playing ? now - game.startedAt : 0,
      remainingMs: playing ? Math.max(0, game.endsAt - now) : 0,
      results: game.results,
      config: CONFIG,
      stats: stats(),
    };
  }

  function playerSnapshot(player) {
    const submission = player && game.phase === 'playing' ? game.submissions.get(player.id) : null;
    return {
      ...snapshot(),
      me: player ? { id: player.id, nickname: player.nickname } : null,
      isParticipant: Boolean(player && game.participants.has(player.id)),
      // 자기 제출만 돌려줍니다(새로고침해도 "이미 냈음"을 알 수 있게).
      mySubmission: submission ? { number: submission.number ?? null } : null,
    };
  }

  function hostSnapshot() {
    return { ...snapshot(), players: playerList() };
  }

  function stats() {
    let connected = 0;
    for (const player of playersById.values()) if (player.sockets.size) connected++;
    return { connected, participants: game.participants.size, submitted: game.submissions.size };
  }

  function playerList() {
    return [...playersById.values()].map((p) => ({ id: p.id, nickname: p.nickname, connected: p.sockets.size > 0 }));
  }

  function broadcastState() {
    const forHost = hostSnapshot();
    for (const socket of io.of('/').sockets.values()) {
      if (socket.data.role === 'host') socket.emit('state', forHost);
      else socket.emit('state', playerSnapshot(playersByToken.get(socket.data.token)));
    }
  }

  // 참가자가 몰려 들어올 때 매번 보내지 않고 0.2초에 한 번씩 모아서 보냅니다.
  function scheduleStats() {
    if (statsTimer) return;
    statsTimer = setTimeout(() => {
      statsTimer = null;
      const current = stats();
      io.to('players').emit('stats', current);
      io.to('hosts').emit('stats', { ...current, players: playerList() });
    }, 200);
  }

  function attach(socket, player) {
    player.sockets.add(socket.id);
    socket.join('players');
  }

  function connectedPlayerIds() {
    return [...playersById.values()].filter((p) => p.sockets.size).map((p) => p.id);
  }

  function isPlaying(type) {
    return game.phase === 'playing' && game.type === type;
  }

  return {
    close() {
      clearTimeout(game.timer);
      clearTimeout(statsTimer);
    },
  };
}

function reply(ack, payload) {
  if (typeof ack === 'function') ack(payload);
}

module.exports = { createRoom };
