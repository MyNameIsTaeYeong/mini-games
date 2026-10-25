const path = require('node:path');
const http = require('node:http');
const os = require('node:os');
const crypto = require('node:crypto');
const express = require('express');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const { createRoom } = require('./room');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const DIGIT_FONT_DIR = path.join(path.dirname(require.resolve('dseg/package.json')), 'fonts', 'DSEG7-Classic');
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

function createApp({ hostKey, publicUrl } = {}) {
  if (!hostKey) throw new Error('hostKey가 필요해요.');

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true); // Render 같은 곳에서 https 주소를 제대로 알아내기 위해
  app.use(express.static(PUBLIC_DIR));
  app.use('/fonts', express.static(DIGIT_FONT_DIR, { maxAge: '30d' }));
  app.get('/host', (req, res) => res.sendFile(path.join(PUBLIC_DIR, 'host.html')));
  // Render가 서버가 살아 있는지 확인하는 주소(render.yaml의 healthCheckPath)
  app.get('/healthz', (req, res) => res.send('ok'));

  // 진행자 화면에 띄울 참가 주소와 QR 코드
  app.get('/api/join-info', async (req, res) => {
    const url = publicUrl || guessJoinUrl(req);
    res.json({ url, qrSvg: await QRCode.toString(url, { type: 'svg', margin: 0 }) });
  });

  const httpServer = http.createServer(app);
  const io = new Server(httpServer);
  const room = createRoom(io, { hostKey });

  return {
    httpServer,
    close() {
      room.close();
      io.close();
    },
  };
}

// 진행자 화면을 연 주소를 그대로 씁니다(Render 같은 프록시 뒤에서는 프록시가 알려준 원래 https 주소).
// 진행자가 노트북에서 localhost로 열었다면, 휴대폰이 들어올 수 있게 같은 와이파이의 주소로 바꿉니다.
function guessJoinUrl(req) {
  const url = new URL(`${req.protocol}://${req.host}`);
  if (LOCAL_HOSTNAMES.has(url.hostname)) {
    const lan = lanAddress();
    if (lan) url.hostname = lan;
  }
  return url.origin;
}

function lanAddress() {
  const candidates = [];
  for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
    for (const a of addresses ?? []) {
      if ((a.family === 'IPv4' || a.family === 4) && !a.internal) candidates.push({ name, address: a.address });
    }
  }
  // 와이파이·유선(en0, eth0, wlan0 …)과 사설 주소를 먼저 고릅니다(VPN 등은 뒤로).
  const score = ({ name, address }) =>
    (/^(en|eth|wl)/.test(name) ? 0 : 1) + (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address) ? 0 : 2);
  candidates.sort((a, b) => score(a) - score(b));
  return candidates[0]?.address ?? null;
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const hostKey = process.env.HOST_KEY || crypto.randomBytes(4).toString('hex');
  const publicUrl = process.env.PUBLIC_URL?.replace(/\/+$/, '');
  const { httpServer } = createApp({ hostKey, publicUrl });

  httpServer.listen(port, () => {
    // Render에서는 서비스 주소(RENDER_EXTERNAL_URL)를, 내 컴퓨터에서는 같은 와이파이 주소를 보여줍니다.
    const deployedUrl = publicUrl || process.env.RENDER_EXTERNAL_URL;
    const joinUrl = deployedUrl || `http://${lanAddress() ?? 'localhost'}:${port}`;
    const hostUrl = `${deployedUrl || `http://localhost:${port}`}/host?key=${encodeURIComponent(hostKey)}`;
    console.log('미니게임 서버가 켜졌어요.');
    console.log(`  진행자 화면: ${hostUrl}`);
    console.log(`  참가 주소:   ${joinUrl}`);
  });
}

module.exports = { createApp };
