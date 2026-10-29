// 브라우저 저장소. 막혀 있는 브라우저(사생활 보호 모드 등)에서도 죽지 않게 감쌉니다.

export const storage = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      // 저장하지 못하면 이번 접속 동안만 기억합니다.
    }
  },
  remove(key: string): void {
    try {
      localStorage.removeItem(key);
    } catch {
      // 무시
    }
  },
};

const ADMIN_KEY = 'lucky.adminKey';

/**
 * 관리자 키: 주소의 ?key=…를 한 번 읽어 이 브라우저에 저장하고 주소창에서는 지웁니다.
 * 발표용 화면을 프로젝터에 띄워도 주소창으로 키가 보이지 않게 하려는 것입니다.
 */
export function takeAdminKey(): string {
  const params = new URLSearchParams(location.search);
  const fromUrl = params.get('key');
  if (fromUrl === null) return storage.get(ADMIN_KEY) ?? '';
  const key = fromUrl.replaceAll(' ', '+'); // 붙여 넣을 때 +가 공백으로 바뀌는 경우
  storage.set(ADMIN_KEY, key);
  params.delete('key');
  const rest = params.toString();
  history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : ''));
  return key;
}

export function forgetAdminKey(): void {
  storage.remove(ADMIN_KEY);
}

export function adminKey(): string {
  return storage.get(ADMIN_KEY) ?? '';
}

/** 관리자 창마다 다른 ID(같은 창은 새로고침해도 유지) — 조작 잠금에 씁니다 */
export function windowId(): string {
  try {
    let id = sessionStorage.getItem('lucky.windowId');
    if (!id) {
      id = randomId();
      sessionStorage.setItem('lucky.windowId', id);
    }
    return id;
  } catch {
    return randomId();
  }
}

export function randomId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}
