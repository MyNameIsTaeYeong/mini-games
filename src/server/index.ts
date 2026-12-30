// 서버 시작: node src/server/index.ts (npm start / npm run dev)
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createApp, lanAddress } from './app.ts';

const port = Number(process.env.PORT) || 3000;
const dev = process.env.NODE_ENV !== 'production';
const dataDir = path.resolve(process.env.DATA_DIR || 'data');
const publicUrl = process.env.PUBLIC_URL?.replace(/\/+$/, '') || undefined;
const adminKey = process.env.ADMIN_KEY || process.env.HOST_KEY || localKey();

const { httpServer, joinCode } = await createApp({ adminKey, dbFile: path.join(dataDir, 'event.db'), publicUrl, dev });

httpServer.listen(port, () => {
  // Render에서는 서비스 주소(RENDER_EXTERNAL_URL)를, 내 컴퓨터에서는 같은 와이파이 주소를 보여 줍니다.
  const deployed = publicUrl || process.env.RENDER_EXTERNAL_URL;
  const base = deployed || `http://localhost:${port}`;
  const join = deployed || `http://${lanAddress() ?? 'localhost'}:${port}`;
  const key = encodeURIComponent(adminKey);
  console.log(`경품 추첨 서버가 켜졌어요${dev ? ' (개발 모드)' : ''}.`);
  console.log(`  관리자 화면: ${base}/admin?key=${key}`);
  console.log(`  발표용 화면: ${base}/screen?key=${key}`);
  console.log(`  참가 링크:   ${join}/${joinCode}`);
  console.log(`  저장 위치:   ${path.join(dataDir, 'event.db')}`);
});

/** 관리자 키를 정하지 않았으면 데이터 폴더에 하나 만들어 두고 계속 씁니다(내 컴퓨터에서 연습할 때) */
function localKey(): string {
  const file = path.join(dataDir, 'admin-key.txt');
  if (existsSync(file)) return readFileSync(file, 'utf8').trim();
  const key = randomBytes(9).toString('base64url');
  mkdirSync(dataDir, { recursive: true });
  writeFileSync(file, key + '\n');
  return key;
}
