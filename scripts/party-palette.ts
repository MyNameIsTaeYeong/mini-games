// 파티 경품추첨 버전 색 바꾸기 도구(2026-12-13).
// 송년회 버전의 남색 바탕 · 금색을 겨울파티 초대장의 밤색(붉은 커튼) · 장미금으로 바꿉니다.
//
// 화면 CSS · 일부 TSX에 적힌 금색 · 남색은 `var(--pc-xxxxxx, #xxxxxx)`(rgba는 `rgba(var(--pc-r-g-b, r, g, b), 0.5)`)로
// 감싸 두었어요. 송년회에서는 --pc- 변수가 없어 괄호 안 원래 색 그대로 그려지고, 파티에서는 이 도구가 만든
// src/client/styles/party-palette.css 가 html[data-edition='party'] 에 바뀐 색을 채웁니다.
//
//   node scripts/party-palette.ts --wrap   새로 쓴 금색 · 남색을 감싼 뒤 팔레트를 다시 만듦
//   node scripts/party-palette.ts          팔레트만 다시 만듦
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', 'src', 'client');
const OUT = path.join(ROOT, 'styles', 'party-palette.css');
// 바탕 변수(--bg · --gold 등)는 party.css 에서 직접 정하므로 base.css 는 건드리지 않습니다.
const SKIP = new Set([path.join(ROOT, 'styles', 'base.css'), path.join(ROOT, 'styles', 'party.css'), OUT]);
// 휴대폰 중계는 파티 버전에서만 쓰여 처음부터 파티 색으로 적혀 있습니다.
const PARTY_ONLY = path.join(ROOT, 'player', 'live');

type Rgb = [number, number, number];

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (p === PARTY_ONLY) continue;
    if (statSync(p).isDirectory()) files(p, out);
    else if (p.endsWith('.css') && !SKIP.has(p)) out.push(p);
  }
  return out;
}

function hsl([r, g, b]: Rgb): [number, number, number] {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [h * 60, s, l];
}

function rgb(h: number, s: number, l: number): Rgb {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return [f(0), f(8), f(4)];
}

/** 파티 색. 바꿀 색이 아니면 null */
export function partyColor(c: Rgb): Rgb | null {
  const [h, s, l] = hsl(c);
  // 금색 · 금빛 크림 → 장미금(초대장 제목 글씨 #e9c4a4)
  if (h >= 28 && h <= 56 && s >= 0.3 && l >= 0.18 && l <= 0.975) return rgb(h - 17, s * 0.75, 1 - (1 - l) ** 1.15);
  // 남색 바탕 · 판 → 커튼 그늘 밤색(초대장 바탕 #120304)
  if (h >= 205 && h <= 255 && s >= 0.12 && l <= 0.42) return rgb(355, Math.min(0.7, 0.35 + s * 0.5), l * 0.85);
  return null;
}

const hex = (c: Rgb) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
const fromHex = (h: string): Rgb => {
  const x = h.length === 3 ? [...h].map((d) => d + d).join('') : h;
  return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16)) as Rgb;
};

function wrap(src: string): string {
  // url(...) 안은 건드리지 않음
  return src
    .split(/(url\([^)]*\))/)
    .map((part, i) => {
      if (i % 2) return part;
      return part
        .replace(/rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(,|\))/g, (m, r, g, b, end) => {
          const c: Rgb = [+r, +g, +b];
          if (!partyColor(c)) return m;
          return `${m.startsWith('rgba') ? 'rgba' : 'rgb'}(var(--pc-${r}-${g}-${b}, ${r}, ${g}, ${b})${end}`;
        })
        .replace(/(?<![\w-])(?<!--pc-[0-9a-f]{6}, )#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b(?![0-9a-fA-F])/g, (m, h: string) => {
          const c = fromHex(h);
          if (!partyColor(c)) return m;
          const key = hex(c).slice(1);
          return `var(--pc-${key}, #${key})`;
        });
    })
    .join('');
}

const list = files(ROOT);
if (process.argv.includes('--wrap')) {
  for (const f of list) {
    const before = readFileSync(f, 'utf8');
    const after = wrap(before);
    if (after !== before) writeFileSync(f, after);
  }
}

// 화면 코드 전체(CSS · TSX · TS)에서 쓰인 --pc- 이름을 모아 팔레트를 만듭니다.
const code: string[] = [];
(function walk(dir: string) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(css|tsx?|ts)$/.test(p) && p !== OUT) code.push(readFileSync(p, 'utf8'));
  }
})(ROOT);
const names = new Set<string>();
for (const text of code) for (const m of text.matchAll(/--pc-([0-9a-f]{6}|\d{1,3}-\d{1,3}-\d{1,3})\b/g)) names.add(m[1]);
// 캔버스: tc('#rrggbb') · tcA(r, g, b, a) (src/client/lib/theme.ts)
for (const text of code) {
  for (const m of text.matchAll(/\btc\('#([0-9a-fA-F]{6})'\)/g)) names.add(m[1].toLowerCase());
  for (const m of text.matchAll(/\btcA\((\d{1,3}), (\d{1,3}), (\d{1,3}),/g)) names.add(`${m[1]}-${m[2]}-${m[3]}`);
}

const lines: string[] = [];
for (const n of [...names].sort()) {
  const c: Rgb = n.includes('-') ? (n.split('-').map(Number) as Rgb) : fromHex(n);
  const p = partyColor(c);
  if (!p) continue;
  lines.push(n.includes('-') ? `  --pc-${n}: ${p.join(', ')};` : `  --pc-${n}: ${hex(p)};`);
}
writeFileSync(
  OUT,
  `/* scripts/party-palette.ts 가 만든 파일 — 직접 고치지 마세요.\n * 파티 경품추첨 버전에서 송년회 금색 · 남색을 겨울파티 초대장의 장미금 · 밤색으로 바꿉니다. */\n\nhtml[data-edition='party'] {\n${lines.join('\n')}\n}\n`,
);
console.log(`색 ${lines.length}개 → ${path.relative(process.cwd(), OUT)}`);
