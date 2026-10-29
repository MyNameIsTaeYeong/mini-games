// 행사 제목 나누기: "2026 송년회" → 연도 "2026"과 나머지. 연도로 시작하지 않으면 통째로 돌려줍니다.
export function splitTitle(title: string): { year: string | null; rest: string } {
  const m = /^\s*(\d{4})\s+(\S.*)$/.exec(title);
  return m ? { year: m[1], rest: m[2].trim() } : { year: null, rest: title.trim() };
}
