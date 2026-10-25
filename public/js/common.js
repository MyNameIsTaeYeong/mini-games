// 진행자 화면과 참가자 화면이 함께 쓰는 도구

export const GAME_INFO = {
  ten: {
    name: '10초 맞추기',
    steps: (c) => [
      `시작하면 처음 ${c.visibleMs / 1000}초 동안만 시간이 보여요.`,
      '그다음부터는 머릿속으로 세요.',
      `정확히 ${c.targetMs / 1000}초라고 생각될 때 STOP을 누르세요.`,
    ],
    goal: (c) => `${c.targetMs / 1000}초에 가장 가까운 사람이 이겨요.`,
  },
  lupi: {
    name: '가장 작은 고유 숫자',
    steps: (c) => [
      `${c.min}부터 ${c.max} 사이 숫자 하나를 내세요.`,
      '다른 사람과 겹친 숫자는 탈락이에요.',
      '살아남은 숫자 중 가장 작은 숫자를 낸 사람이 이겨요.',
    ],
    goal: (c) => `${c.durationMs / 1000}초 안에 내야 하고, 마감 전까지는 바꿀 수 있어요.`,
  },
};

export function el(tag, props = {}, ...children) {
  return build(document.createElement(tag), props, children);
}

export function svg(tag, props = {}, ...children) {
  return build(document.createElementNS('http://www.w3.org/2000/svg', tag), props, children);
}

function build(node, props, children) {
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  // 문자열은 텍스트로만 들어가므로 닉네임에 태그가 섞여 있어도 안전합니다.
  node.append(...children.flat(Infinity).filter((child) => child != null && child !== false));
  return node;
}

export function setText(node, text) {
  if (node.textContent !== text) node.textContent = text;
}

// 스톱워치 같은 숫자 창. 꺼진 칸(8)을 옅게 깔아 진짜 액정처럼 보이게 합니다.
export function lcd(text = '', ghost = String(text).replace(/[0-9-]/g, '8')) {
  const value = el('span', { class: 'lcd-value' }, String(text));
  const node = el('div', { class: 'lcd' }, el('span', { class: 'lcd-ghost', 'aria-hidden': 'true' }, ghost), value);
  return { node, set: (next) => setText(value, String(next)) };
}

export const storage = {
  get(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null; // 저장소를 막아 둔 브라우저
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // 저장하지 못하면 이번 접속 동안만 기억합니다.
    }
  },
  remove(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      // 저장소를 막아 둔 브라우저
    }
  },
};

// 로그인 대신 쓰는 기기 ID. 처음 한 번 만들어 브라우저에 저장해 두고 계속 씁니다.
export function playerToken() {
  let token = storage.get('mg.token');
  if (!token) {
    token = randomId();
    storage.set('mg.token', token);
  }
  return token;
}

// crypto.randomUUID는 https에서만 되므로, 같은 와이파이의 http 주소에서도 되게 직접 만듭니다.
function randomId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function formatSeconds(ms) {
  return (ms / 1000).toFixed(3);
}

export function formatDiff(diff) {
  const sign = diff === 0 ? '±' : diff > 0 ? '+' : '−';
  return `${sign}${formatSeconds(Math.abs(diff))}`;
}

// 숫자 뒤 조사(을/를, 이/가, 은/는). 마지막 자리를 읽을 때 받침이 있는지로 고릅니다.
// 0으로 끝나면 십·백으로 읽혀서 받침이 있습니다.
const HAS_BATCHIM = [true, true, false, true, false, false, true, true, true, false];
export function josa(n, withBatchim, withoutBatchim) {
  return HAS_BATCHIM[Math.abs(n) % 10] ? withBatchim : withoutBatchim;
}

// iOS 사파리는 터치 리스너가 하나라도 있어야 버튼의 :active(눌림) 모습을 보여줍니다.
document.addEventListener('touchstart', () => {}, { passive: true });
