// 입장 코드 만들기. 관리자 키에서 만들어 내므로 따로 저장하거나 설정할 것이 없고, 서버가 다시 시작돼도 QR이 그대로입니다.
// 관리자 키를 바꾸면 코드도 바뀌어 예전 참가 링크는 무효가 됩니다. 저장소가 공개라서 실제 코드는 소스 · 문서에 적지 않습니다.
import { scryptSync } from 'node:crypto';

const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'; // 손으로 옮겨 적을 때 헷갈리는 i · l · o · 0 · 1은 뺌

/** 코드는 참가자 모두가 알게 되므로, 코드로 관리자 키를 짐작해 맞혀 보기 어렵게 일부러 느린 scrypt를 씁니다 */
export function joinCodeFor(adminKey: string): string {
  return Array.from(scryptSync(adminKey, 'lucky-draw:join', 6), (b) => LETTERS[b % LETTERS.length]).join('');
}
