// 참가 링크: 서버 주소 뒤에 입장 코드를 붙인 주소(…/입장코드). 발표용 화면의 QR에 들어갑니다.
// 서버 주소는 공개돼 있어도, 코드가 없으면 입장도 중계 보기도 할 수 없습니다. 코드를 만드는 곳은 src/server/joinCode.ts.

export const JOIN_PATH = /^\/([a-z0-9]{6})\/?$/i;

/** 주소의 경로에서 입장 코드를 꺼냅니다. 참가 링크가 아니면 null */
export function codeFromPath(pathname: string): string | null {
  return JOIN_PATH.exec(pathname)?.[1].toLowerCase() ?? null;
}
