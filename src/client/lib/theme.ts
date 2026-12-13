// 행사 버전별 화면 디자인. 파티 경품추첨은 겨울파티 초대장(붉은 커튼 · 밤색 · 장미금 · 명조)을 따릅니다.
// <html data-edition="party"> 일 때만 styles/party.css · party-palette.css 가 적용돼요. 송년회 화면은 그대로입니다.
import { useEffect } from 'react';
import type { Edition } from '../../shared/editions.ts';

const SERIF_HREF = 'https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@300;400;500;600;700&display=swap';
let version = 0;

export function applyEdition(edition: Edition | undefined): void {
  const e = edition ?? 'yearend';
  const root = document.documentElement;
  if (root.dataset.edition === e) return;
  root.dataset.edition = e;
  version += 1;
  cache.clear();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', e === 'party' ? '#120304' : '#0b0f1a');
  // 명조는 파티 화면에서만 내려받습니다
  if (e === 'party' && !document.getElementById('party-serif')) {
    const link = document.createElement('link');
    link.id = 'party-serif';
    link.rel = 'stylesheet';
    link.href = SERIF_HREF;
    document.head.append(link);
  }
}

export function useEdition(edition: Edition | undefined): void {
  // 장면(자식)이 먼저 그려져도 파티 색을 읽을 수 있게 그리는 중에도 바로 적용합니다(같은 값이면 아무 일도 안 함).
  if (edition && typeof document !== 'undefined') applyEdition(edition);
  useEffect(() => applyEdition(edition), [edition]);
}

/** 캔버스가 다시 그려야 하는지 알 수 있게 버전이 바뀔 때마다 오르는 번호 */
export function themeVersion(): number {
  return version;
}

const cache = new Map<string, string>();

function partyVar(name: string, fallback: string): string {
  const hit = cache.get(name);
  if (hit !== undefined) return hit;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  cache.set(name, v);
  return v;
}

/** 캔버스용: 파티 화면이면 금색 · 남색을 파티 색으로(#rrggbb) */
export function tc(hex: string): string {
  if (document.documentElement.dataset.edition !== 'party') return hex;
  const key = hex.slice(1).toLowerCase();
  return partyVar(`--pc-${key}`, hex);
}

/** 캔버스용 rgba. tcA(232, 198, 111, 0.5) */
export function tcA(r: number, g: number, b: number, a: number | string): string {
  const rgb = document.documentElement.dataset.edition === 'party' ? partyVar(`--pc-${r}-${g}-${b}`, `${r}, ${g}, ${b}`) : `${r}, ${g}, ${b}`;
  return `rgba(${rgb}, ${a})`;
}
