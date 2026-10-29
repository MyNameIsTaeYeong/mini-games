// 연출 길이. 서버(관리자 다음 동작 잠금 · 공개 시각)와 발표용 화면(애니메이션)이 같은 값을 씁니다.

export const MARATHON = {
  countdownMs: 3600, // 출발 명령 → 3, 2, 1, 출발!
  tailMs: 3500, // 마지막 수상자가 들어온 뒤 재생을 더 이어 가는 시간
  resultMs: 2600, // 시상대 등장
  captionMs: 2600, // 자막 하나가 떠 있는 시간
  maxCaptions: 5, // 동시에 떠 있는 자막 수(결승 자막은 하나 더 허용)
};

export const DOOR = {
  graceMs: 400, // 마감 직후 도착한 선택까지 받아 주는 시간
  countsMs: 2800, // A · B 막대가 차오르다 멈추는 시간
  oneByOneMax: 12, // 생존자가 이 수 이하면 한 명씩 등장
  oneByOneMs: 550,
  listMs: 1600, // 여러 열로 한꺼번에 보여 줄 때
  againMax: 20, // 생존자가 이 수 이하일 때만 “또?” 뱃지
  finalMs: 2400,
};

export const CARDS = {
  shuffleMs: 3000,
  forwardMs: 700, // 고른 카드가 앞으로 나오는 시간
  peelSteps: [0.22, 0.45, 0.7, 1], // 위에서부터 벗겨지는 비율(마지막에 이름)
  peelMs: 520, // 한 번 벗겨지는 시간
  pauseMs: 700, // 벗겨진 뒤 멈추는 시간
  get revealMs() {
    return this.forwardMs + this.peelSteps.length * (this.peelMs + this.pauseMs) - this.pauseMs;
  },
  afterMs: 1200,
};

export const NSEC = {
  countdownMs: 3000,
  extraMs: 10_000, // 목표 초 + 10초에 자동 마감
  graceMs: 1500, // 통신 지연을 감안해 마감을 조금 늦춤
  rowMs: 1100, // 순위표 한 줄씩 공개하는 간격
  firstDelayMs: 2200, // 1위 공개 전 뜸
  topN: 10,
  againTop: 5, // 이 순위 이내의 기당첨자에게만 “또?” 뱃지
};

export const LUPI = {
  graceMs: 1000,
  zeroMs: 900, // 0명 칸
  countMs: 1800, // 카운터가 올라가다 멈추는 시간(모든 칸 같은 길이)
  dupMs: 1100, // 2명 이상: 붉게 지워짐
  heartMs: 2600, // 1명: 심장박동 + 정적 뒤 이름
  againHoldMs: 2600, // 기당첨자 이름 공개 후 작은 선물 안내
  holdMs: 2800,
  maxDigits: 1000,
};

export const PLANE = {
  maxLength: 1000,
  foldMs: 1400, // 벽의 카드가 비행기로 접힘
  circleMs: 3600, // 화면 위를 선회
  leaveMs: 3200, // 하나씩 화면 밖으로
  unfoldMs: 1400, // 마지막 하나가 앞으로 와서 펼쳐짐
  nameDelayMs: 2600, // 메시지 공개 → 이름 공개
  get revealDelayMs() {
    return this.foldMs + this.circleMs + this.leaveMs + this.unfoldMs;
  },
};

/** 숫자 심리전 한 칸의 공개 길이. 1명 칸은 이름이 나오는 시각(nameIn)도 돌려줍니다 */
export function lupiCellTiming(count: number, isWinner: boolean, again: boolean): { total: number; nameIn: number } {
  if (count === 0) return { total: LUPI.zeroMs, nameIn: 0 };
  if (count >= 2) return { total: LUPI.countMs + LUPI.dupMs, nameIn: 0 };
  const nameIn = LUPI.countMs + LUPI.heartMs;
  if (isWinner) return { total: nameIn + LUPI.holdMs, nameIn };
  return { total: nameIn + (again ? LUPI.againHoldMs : LUPI.holdMs), nameIn };
}

/** 정확히 N초 결과: 하위 순위부터 i번째(0부터) 줄이 공개되는 시각 */
export function nsecRowOffset(i: number, total: number): number {
  if (i < total - 1) return i * NSEC.rowMs;
  return Math.max(0, total - 1) * NSEC.rowMs + (total > 1 ? NSEC.firstDelayMs : 0);
}

/** 마라톤 하이라이트 색. 캐릭터 링과 자막 속 이름 배경에 같은 색을 씁니다 */
export const HIGHLIGHT_COLORS = ['#ff5a5f', '#ffb020', '#20c997', '#4dabf7', '#b197fc', '#f783ac', '#94d82d', '#ff922b'];
