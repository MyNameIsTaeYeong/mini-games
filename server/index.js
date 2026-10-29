// Render 서비스가 처음 만들 때의 설정(빌드 npm ci --omit=dev, 시작 node server/index.js)으로 남아 있어도
// 새 서버가 켜지게 하는 진입점. Blueprint를 다시 동기화해 시작 명령이 npm start로 바뀌면 지워도 됩니다.
process.env.NODE_ENV ??= 'production';
await import('../src/server/index.ts');
