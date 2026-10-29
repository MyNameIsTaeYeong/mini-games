// 처음 켰을 때의 기본값: 행사 설정, 초기 상품 목록, 소수의 문 예시 문항
import type { DoorQuestion, EventData, Prize, Settings } from '../shared/types.ts';
import { newEpoch } from './random.ts';

export function defaultSettings(): Settings {
  return {
    title: '2026 송년회',
    subtitle: '',
    dateText: '2026. 11. 24. (화)',
    sound: { volume: 0.8, muted: false },
    doorTimeLimitSec: 15,
    nsec: { targetMs: 5000, practice: true, visibleMs: 2000 },
    lupiTimeLimitSec: 60,
    lupiRevealMode: 'auto',
  };
}

const PRIZES: Omit<Prize, 'id'>[] = [
  { name: '냉(COLD) 전용 591ML 스탠리텀블러', quantity: 6, imageId: null, game: 'marathon' },
  { name: '냉/온겸용 473ML 스탠리텀블러', quantity: 6, imageId: null, game: 'door' },
  { name: '부착 무선 마우스', quantity: 3, imageId: null, game: 'nsec' },
  { name: '버추오업 머신', quantity: 1, imageId: null, game: 'lupi' },
  { name: '버추오머신', quantity: 1, imageId: null, game: 'plane' },
];

// 행사 전에 직접 쓴 문항으로 바꿔 주세요. 리허설에 쓸 수 있도록 넣어 둔 예시입니다.
const QUESTIONS: Omit<DoorQuestion, 'id'>[] = [
  { text: '폭주하는 기차 앞에 다섯 명, 레버를 당기면 옆 선로의 한 명이 다칩니다', a: '레버를 당긴다', b: '그대로 둔다' },
  { text: '회식 자리, 마지막 남은 고기 한 점', a: '내가 먹는다', b: '팀장님께 양보한다' },
  { text: '퇴근 5분 전, 급한 요청 메일이 도착했다', a: '못 본 척 퇴근한다', b: '남아서 처리한다' },
  { text: '엘리베이터 문이 닫히는 순간, 팀장님이 뛰어오신다', a: '열림 버튼', b: '닫힘 버튼' },
  { text: '내 코드에서 치명적인 버그 발견. 아직 아무도 모른다', a: '조용히 고친다', b: '자수한다' },
  { text: '새벽 3시 장애 알람이 울렸다. 당번은 아니다', a: '일단 일어나 본다', b: '당번이 받겠지' },
  { text: '탕비실의 마지막 커피 캡슐', a: '내가 마신다', b: '다음 사람을 위해 남긴다' },
  { text: '팀장님의 아재 개그', a: '크게 웃어 드린다', b: '정색한다' },
  { text: '길에서 5만 원을 주웠다', a: '경찰서에 맡긴다', b: '오늘 저녁은 내가 쏜다' },
  { text: '동료의 아이디어를 상사가 자기 것처럼 발표한다', a: '그 자리에서 바로잡는다', b: '조용히 넘어간다' },
  { text: '연봉 두 배, 대신 평생 야근', a: '받아들인다', b: '거절한다' },
  { text: '송년회 장기자랑에 지목당했다', a: '열정적으로 한다', b: '화장실로 도망간다' },
  { text: '단톡방에 팀장님 험담을 잘못 보냈다', a: '바로 사과한다', b: '해킹당했다고 한다' },
  { text: '로또 1등에 당첨됐다', a: '회사에 계속 다닌다', b: '내일 바로 사직서' },
  { text: '회의가 30분 넘게 길어지고 있다', a: '끝까지 버틴다', b: '급한 전화 온 척 나간다' },
  { text: '내가 고른 점심 맛집이 최악이었다', a: '솔직하게 사과한다', b: '맛있는 척한다' },
  { text: '친한 동료가 이직 제안을 같이 받자고 한다', a: '같이 떠난다', b: '의리로 남는다' },
  { text: '무인도에 동료 한 명만 데려갈 수 있다', a: '일 잘하는 동료', b: '웃긴 동료' },
  { text: '100억을 받고 10년 동안 무인도에서 혼자 살기', a: '간다', b: '안 간다' },
  { text: '오늘 이 상품을 위해서라면 인성을', a: '버린다', b: '지킨다' },
];

export function freshData(now: number, keep?: Pick<EventData, 'settings' | 'prizes' | 'questions' | 'seq'>): EventData {
  const prizes = keep?.prizes ?? PRIZES.map((p, i) => ({ ...p, id: `p${i + 1}` }));
  const questions = keep?.questions ?? QUESTIONS.map((q, i) => ({ ...q, id: `q${i + 1}` }));
  return {
    schema: 1,
    epoch: newEpoch(),
    createdAt: now,
    settings: keep?.settings ?? defaultSettings(),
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
      prize: keep?.seq.prize ?? prizes.length,
      question: keep?.seq.question ?? questions.length,
    },
  };
}
