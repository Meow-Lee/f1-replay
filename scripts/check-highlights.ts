/** src/highlights.json의 영상이 그 경기의 F1 공식 하이라이트인지 확인한다: node scripts/check-highlights.ts */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const ids: Record<string, string> = JSON.parse(await readFile(join(ROOT, 'src/highlights.json'), 'utf8'));
/** OpenF1과 유튜브의 표기가 다른 그랑프리 */
const ALIAS: Record<string, string> = { '2025 Emilia Romagna Grand Prix': '2025 Emilia-Romagna Grand Prix', '2026 Barcelona Grand Prix': '2026 Barcelona-Catalunya Grand Prix', '2026 Bahrain Grand Prix': '2026 Bahrain Grand Prix in Malaysia' };
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const races: { sessionKey: number; year: number; name: string }[] = [];
for (let y = 2023; y <= new Date().getUTCFullYear(); y++) races.push(...JSON.parse(await readFile(join(ROOT, `data/season-${y}.json`), 'utf8')).items);

let bad = 0;
const check = async (r: (typeof races)[number]) => {
  const label = `${r.year} ${r.name}`, id = ids[r.sessionKey];
  if (!id) { bad++; console.log(`✗ ${r.sessionKey} ${label}: 영상 없음`); return; }
  const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`, { signal: AbortSignal.timeout(20_000) });
  const v = res.ok ? await res.json() : { title: `응답 ${res.status}` };
  if (plain(v.title) !== plain(`Race Highlights | ${ALIAS[label] ?? label}`) || v.author_url !== 'https://www.youtube.com/@Formula1') { bad++; console.log(`✗ ${r.sessionKey} ${label}: "${v.title}" (${v.author_name ?? ''})`); }
};
for (let i = 0; i < races.length; i += 6) await Promise.all(races.slice(i, i + 6).map(check));
console.log(`${races.length - bad}/${races.length}경기 확인`);
process.exit(bad ? 1 : 0);
