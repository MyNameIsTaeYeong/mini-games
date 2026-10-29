// 관리자 명령을 터미널에서 보내는 도구(리허설 · 개발용).
//   npm run drive -- state                      지금 단계와 누를 수 있는 동작 보기
//   npm run drive -- next                       큰 “다음 동작” 버튼 누르기
//   npm run drive -- show.prize '{"prizeId":"p1"}'
//   npm run drive -- cards.pick '{"position":3}'
// 서버 주소는 SERVER_URL(기본 http://localhost:3000), 키는 ADMIN_KEY 또는 data/admin-key.txt
import { io } from 'socket.io-client';
import type { Ack, AdminView, Envelope } from '../src/shared/types.ts';
import { adminKey, serverUrl } from './_connect.ts';

const [type = 'state', json] = process.argv.slice(2);
const socket = io(serverUrl(), { auth: { role: 'admin', key: adminKey(), clientId: 'drive-script' }, transports: ['websocket'] });

socket.on('connect_error', (err) => {
  console.error(`접속 실패: ${err.message}`);
  process.exit(1);
});

socket.once('view', async (raw: string) => {
  let view = (JSON.parse(raw) as Envelope<AdminView>).view;
  latest = view;
  const send = (cmd: unknown) =>
    new Promise<Ack>((resolve) => socket.emit('cmd', { id: `drive-${Date.now()}-${Math.random()}`, rev: view.flowRev, cmd }, resolve));
  if (!view.control.mine) {
    await send({ type: 'lock.take' });
    view = await nextView();
  }
  if (type === 'state') {
    printState(view);
  } else {
    const cmd = type === 'next' ? view.actions.find((a) => a.primary)?.cmd : { type, ...(json ? JSON.parse(json) : {}) };
    if (!cmd) {
      console.log('누를 수 있는 다음 동작이 없어요.');
    } else {
      const ack = await send(cmd);
      console.log(ack.ok ? `✔ ${JSON.stringify(cmd)}` : `✘ ${ack.error}`);
      printState(await nextView());
    }
  }
  socket.close();
});

let latest: AdminView | null = null;
socket.on('view', (raw: string) => {
  latest = (JSON.parse(raw) as Envelope<AdminView>).view;
});

/** 명령 뒤 서버가 다시 보내는 화면(바뀐 게 없으면 잠시 뒤 마지막 화면) */
function nextView(): Promise<AdminView> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(latest!), 1500);
    socket.once('view', (raw: string) => {
      clearTimeout(timer);
      resolve((JSON.parse(raw) as Envelope<AdminView>).view);
    });
  });
}

function printState(v: AdminView) {
  const r = v.round;
  console.log(`화면: ${v.show.view}  상품: ${v.show.prizeId ?? '-'}  회차: ${r ? `${r.game} #${r.no} [${r.stage}] 참가 ${r.entrants.length}명` : '-'}  접속 ${v.stats.connected}/${v.stats.participants}명  단계번호 ${v.flowRev}`);
  for (const a of v.actions) console.log(`  ${a.primary ? '▶' : '·'} ${a.label}${a.disabled ? ` (막힘: ${a.disabled})` : ''}  ${JSON.stringify(a.cmd)}`);
}
