// 처음 켰을 때의 기본값: 행사 설정, 초기 상품 목록, 소수의 문 예시 문항
import type { DoorQuestion, EventData, Prize, Settings } from '../shared/types.ts';
import { EDITIONS, isEdition, type Edition } from '../shared/editions.ts';
import { defaultNsecPlan } from '../shared/games.ts';
import { newEpoch } from './random.ts';

/** 처음 켤 때의 행사 버전. 환경 변수 EVENT_EDITION=party면 파티 경품추첨, 아니면 송년회(원래 버전) */
export function defaultEdition(): Edition {
  const v = typeof process !== 'undefined' ? process.env.EVENT_EDITION : undefined;
  return isEdition(v) ? v : 'yearend';
}

export function defaultSettings(edition: Edition = defaultEdition()): Settings {
  const e = EDITIONS[edition];
  return {
    title: e.title,
    subtitle: e.subtitle,
    dateText: e.dateText,
    edition,
    sound: { volume: 0.8, muted: false },
    doorTimeLimitSec: 15,
    nsec: { targetMs: 5000, practice: true, visibleMs: 2000 },
    lupiTimeLimitSec: 60,
    lupiRevealMode: 'auto',
    marathonPlaces: 3,
    nsecPlan: defaultNsecPlan(),
    lupiWinners: 1,
  };
}

// 진행 순서대로. 591ML 텀블러 6개는 3개씩 마라톤 두 번(1차 · 2차)으로 나눠 진행합니다(2026-11-04).
// 상품 번호는 예전 것(p1~p5)을 그대로 두고 2차 마라톤 상품만 p6입니다.
const YEAREND_PRIZES: Prize[] = [
  { id: 'p1', name: '냉(COLD) 전용 591ML 스탠리텀블러', quantity: 3, imageId: null, game: 'marathon' },
  { id: 'p6', name: '냉(COLD) 전용 591ML 스탠리텀블러', quantity: 3, imageId: null, game: 'marathon' },
  { id: 'p2', name: '냉/온겸용 473ML 스탠리텀블러', quantity: 6, imageId: null, game: 'door' },
  { id: 'p3', name: '부착 무선 마우스', quantity: 3, imageId: null, game: 'nsec' },
  { id: 'p4', name: '버추오머신', quantity: 1, imageId: null, game: 'lupi' },
  { id: 'p5', name: '버추오업 머신', quantity: 1, imageId: null, game: 'plane' },
];

// 파티 경품추첨(2026-12-13): 처음 목록은 게임 1 · 3 · 4만(소수의 문 · 종이비행기도 상품 탭에서 추가하면 진행 가능). 경품과 수량이 아직 정해지지 않아 이름 · 수량은 임시값이에요(관리자 상품 탭에서 고침).
const PARTY_PRIZES: Prize[] = [
  { id: 'p1', name: '매스 마라톤 경품', quantity: 3, imageId: null, game: 'marathon' },
  { id: 'p3', name: '정확히 N초 경품', quantity: 3, imageId: null, game: 'nsec' },
  { id: 'p4', name: '숫자 심리전 경품', quantity: 1, imageId: null, game: 'lupi' },
];

/** 버전별 처음 상품 목록 */
export function defaultPrizes(edition: Edition): Prize[] {
  return (edition === 'party' ? PARTY_PRIZES : YEAREND_PRIZES).map((p) => ({ ...p }));
}

// 행사용 기본 문항(2026-11-03 확정). 무료 서버는 잠들거나 다시 켜지면 저장 파일이 지워져
// 관리자 화면에서 고친 내용이 사라지므로, 확정한 문항은 여기에 적어 배포합니다.
const QUESTIONS: Omit<DoorQuestion, 'id'>[] = [
  { text: '회식 자리, 마지막 남은 고기 한 점', a: '내가 먹는다', b: '팀장님께 양보한다' },
  { text: '퇴근 5분 전, 급한 업무 요청 메일이 도착했다', a: '못 본 척 퇴근한다', b: '남아서 처리한다' },
  { text: '엘리베이터 문이 닫히는 순간, 그룹장님이 뛰어오신다', a: '열림 버튼', b: '닫힘 버튼' },
  { text: '내 코드에서 치명적인 버그 발견. 아직 아무도 모른다', a: '조용히 고친다', b: '자수한다' },
  { text: '새벽 3시 장애 알람이 울렸다. 당번은 아니다', a: '일단 일어나 본다', b: '당번이 받겠지' },
  { text: '탕비실의 마지막 커피 캡슐', a: '내가 마신다', b: '다음 사람을 위해 남긴다' },
  { text: '팀장님의 아재 개그', a: '크게 웃어 드린다', b: '정색한다' },
  { text: '길에서 5만 원을 주웠다', a: '경찰서에 맡긴다', b: '오늘 저녁은 내가 쏜다' },
  { text: '연봉 두 배, 대신 평생 야근', a: '받아들인다', b: '거절한다' },
  { text: '송년회 장기자랑에 지목당했다', a: '열정적으로 한다', b: '화장실로 도망간다' },
  { text: '로또 1등에 당첨됐다', a: '회사에 계속 다닌다', b: '내일 바로 사직서' },
  { text: '회의가 30분 넘게 길어지고 있다', a: '끝까지 버틴다', b: '급한 전화 온 척 나간다' },
  { text: '내가 고른 점심 맛집이 최악이었다', a: '솔직하게 사과한다', b: '맛있는 척한다' },
  { text: '무인도에 동료 한 명만 데려갈 수 있다', a: '일 잘하는 동료', b: '웃긴 동료' },
  { text: '100억을 받고 10년 동안 무인도에서 혼자 살기', a: '간다', b: '안 간다' },
];

export function freshData(now: number, keep?: Pick<EventData, 'settings' | 'prizes' | 'questions' | 'seq'>): EventData {
  const settings = keep?.settings ?? defaultSettings();
  const prizes = keep?.prizes ?? defaultPrizes(settings.edition);
  const questions = keep?.questions ?? QUESTIONS.map((q, i) => ({ ...q, id: `q${i + 1}` }));
  return {
    schema: 1,
    epoch: newEpoch(),
    createdAt: now,
    settings,
    prizes,
    questions,
    participants: [],
    rounds: [],
    wins: [],
    gifts: [],
    show: { view: 'idle', prizeId: null, roundId: null },
    flowRev: 1,
    seq: {
      participant: 0,
      round: 0,
      win: 0,
      gift: 0,
      message: 0,
      log: 0,
      prize: keep?.seq.prize ?? Math.max(prizes.length, ...prizes.map((p) => Number(p.id.slice(1)) || 0)), // 새 상품 번호가 겹치지 않게
      question: keep?.seq.question ?? questions.length,
    },
  };
}
