// 하나의 앱을 경로로 나눕니다: /admin 관리자, /screen 발표용, 나머지(/입장코드)는 휴대폰. 휴대폰은 다른 화면 코드를 내려받지 않습니다.
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/base.css';
import './styles/party-palette.css';
import './styles/party.css';

const path = location.pathname.replace(/\/+$/, '') || '/';
const App =
  path === '/admin'
    ? lazy(() => import('./admin/AdminApp.tsx'))
    : path === '/screen'
      ? lazy(() => import('./screen/ScreenApp.tsx'))
      : lazy(() => import('./player/PlayerApp.tsx'));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={null}>
      <App />
    </Suspense>
  </StrictMode>,
);
