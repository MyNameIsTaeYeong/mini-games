// 캔버스 글꼴. 웹 글꼴(Pretendard)은 캔버스에서 저절로 내려받지 않으므로 쓸 글자를 미리 불러 둡니다.

export const FAMILY =
  '"Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", system-ui, sans-serif';

export function font(weight: number, px: number): string {
  return `${weight} ${px}px ${FAMILY}`;
}

const loaded = new Set<string>();

/** 글자들을 화면에 쓸 수 있게 불러옵니다. 이미 불러온 글자만 있으면 바로 끝납니다 */
export async function loadGlyphs(text: string, timeoutMs = 2500): Promise<boolean> {
  const fresh = [...new Set(text)].filter((ch) => !loaded.has(ch)).join('');
  if (!fresh || !('fonts' in document)) return false;
  const jobs = [600, 700, 800].map((w) => document.fonts.load(`${w} 20px "Pretendard Variable"`, fresh).catch(() => []));
  const done = await Promise.race([Promise.all(jobs).then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), timeoutMs))]);
  if (done) for (const ch of fresh) loaded.add(ch);
  return true;
}
