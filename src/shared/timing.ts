// 연출 길이. 서버(관리자 다음 동작 잠금 · 공개 시각)와 발표용 화면(애니메이션)이 같은 값을 씁니다.

export const MARATHON = {
  countdownMs: 3600, // 출발 명령 → 3, 2, 1, 출발!
  finishers: 10, // 이만큼 결승선을 통과하면 경기 종료(수상 후보가 모자라면 더 이어 감)
  tailMs: 1500, // 경기가 멈춘 뒤(나머지 선수는 제자리) 결승 통과한 선수들이 달려 나가는 장면을 이어 가는 시간
  resultMs: 2600, // 시상대 등장
  captionMs: 2600, // 자막 하나가 떠 있는 시간
  maxCaptions: 5, // 동시에 떠 있는 자막 수(결승 자막은 하나 더 허용)
};

export const DOOR = {
  graceMs: 1500, // 마감 직후 도착한 선택까지 받아 주는 시간(휴대폰은 마감 시각에 막고, 서버가 바쁠 때 늦게 처리된 선택을 위해)
  countsMs: 2800, // A · B 막대가 차오르다 멈추는 시간
  oneByOneMax: 12, // 생존자가 이 수 이하면 한 명씩 등장
  oneByOneMs: 550,
  listMs: 1600, // 여러 열로 한꺼번에 보여 줄 때
  againMax: 20, // 생존자가 이 수 이하일 때만 “또?” 뱃지
  finalMs: 2400,
};

export const CARDS = {
  flipMs: 1300, // 처음 섞을 때: 이름이 보이던 카드를 한 장씩 뒤집어 엎음(그다음 섞기)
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
  graceMs: 3000, // 통신 지연 · 서버가 바쁠 때를 감안해 마감을 조금 늦춤
  rowMs: 1100, // 순위표 한 줄씩 공개하는 간격
  firstDelayMs: 2200, // 1위 공개 전 뜸
  topN: 10,
  againTop: 5, // 이 순위 이내의 기당첨자에게만 “또?” 뱃지
};

// 숫자 심리전 한 칸 공개 순서
// 숫자를 가운데 띄우고 0명 → (0명이면 바로 통과) → 0에서 1로 천천히 → ‘1명’이 커지며 두근두근
// → 1명이면 당첨자 공개, 2명 이상이면 1부터 제출 인원까지 올라가며 쓴 사람 목록
// 두근두근이 끝날 때까지는 1명 칸과 2명 이상 칸이 똑같이 보여 결과를 미리 알 수 없습니다.
export const LUPI = {
  graceMs: 2000, // 마감 직후 도착한 제출까지 받아 주는 시간(휴대폰은 마감 시각에 막음)
  introMs: 700, // 숫자를 띄우고 0명 표시
  zeroMs: 1100, // 0명 칸 전체(띄웠다가 바로 통과)
  riseMs: 1200, // 0 → 1 천천히
  heartMs: 2800, // ‘1명’이 점점 커지며 두근두근
  climbStepMs: 330, // 2명 이상: 1 → N으로 올라가는 간격
  climbMaxMs: 2600, // 인원이 많으면 간격을 줄여 이 시간 안에
  dupHoldMs: 2400, // 쓴 사람 목록을 보여 주는 시간
  againHoldMs: 2600, // 기당첨자 이름 공개 후 작은 선물 안내
  holdMs: 2800,
  groupWinExtraMs: 1200, // 여러 명이 함께 당첨되는 칸은 이름이 많아 조금 더 보여 줌
  maxDigits: 1000,
};

export const PLANE = {
  maxLength: 50, // 발표용 화면(도착 카드 · 벽 · 추첨 · 엔딩)에 한눈에 보이는 길이
  foldMs: 1400, // 벽의 카드가 비행기로 접힘
  circleMs: 3600, // 화면 위를 선회
  leaveMs: 3200, // 하나씩 화면 밖으로
  unfoldMs: 1400, // 마지막 하나가 앞으로 와서 펼쳐짐
  nameDelayMs: 2600, // 메시지 공개 → 이름 공개
  get revealDelayMs() {
    return this.foldMs + this.circleMs + this.leaveMs + this.unfoldMs;
  },
};

/**
 * 숫자 심리전 한 칸의 공개 길이.
 * nameIn: 두근두근이 끝나 결과(1명이면 이름, 2명 이상이면 쓴 사람 목록)가 나오기 시작하는 시각
 * climbStep: 2명 이상 칸에서 카운터가 1 → N으로 한 칸 오르는 간격
 */
export function lupiCellTiming(count: number, isWinner: boolean, again: boolean, group = 1): { total: number; nameIn: number; climbStep: number } {
  if (count === 0) return { total: LUPI.zeroMs, nameIn: 0, climbStep: 0 };
  const nameIn = LUPI.introMs + LUPI.riseMs + LUPI.heartMs;
  if (lupiListCell(count, group)) {
    const climbStep = count > 1 ? Math.min(LUPI.climbStepMs, LUPI.climbMaxMs / (count - 1)) : 0;
    const hold = isWinner ? LUPI.holdMs + LUPI.groupWinExtraMs : again ? LUPI.againHoldMs : LUPI.dupHoldMs;
    return { total: nameIn + (count - 1) * climbStep + hold, nameIn, climbStep };
  }
  return { total: nameIn + (isWinner ? LUPI.holdMs : again ? LUPI.againHoldMs : LUPI.holdMs), nameIn, climbStep: 0 };
}

/** 이 칸을 “쓴 사람 목록”으로 공개하는지(1명 칸 이름 카드가 아니라). 당첨 인원이 2명 이상이면 1명 칸도 목록 */
export function lupiListCell(count: number, group: number): boolean {
  return count >= 2 || (count === 1 && group > 1);
}

/** 정확히 N초 결과: 하위 순위부터 i번째(0부터) 줄이 공개되는 시각 */
export function nsecRowOffset(i: number, total: number): number {
  if (i < total - 1) return i * NSEC.rowMs;
  return Math.max(0, total - 1) * NSEC.rowMs + (total > 1 ? NSEC.firstDelayMs : 0);
}

/** 마라톤 하이라이트 색. 캐릭터 링과 자막 속 이름 배경에 같은 색을 씁니다 */
export const HIGHLIGHT_COLORS = ['#ff5a5f', '#ffb020', '#20c997', '#4dabf7', '#b197fc', '#f783ac', '#94d82d', '#ff922b'];
