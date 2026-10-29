import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 화면(휴대폰 · 관리자 · 발표용)은 하나의 앱이고 경로로 나뉩니다. 서버(src/server)는 Vite를 거치지 않고 Node가 바로 실행합니다.
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 900,
  },
});
