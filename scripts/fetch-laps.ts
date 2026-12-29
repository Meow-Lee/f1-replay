/**
 * 예측 모델을 만들 전 경기의 랩, 타이어, 피트 기록을 data/laps/에 받는다: node scripts/fetch-laps.ts
 * 위치와 텔레메트리는 받지 않는다. 이미 받은 경기는 건너뛴다.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { buildRace, timeRange } from '../server/build-race.ts';
import type { RawRace } from '../server/build-race.ts';
import { createClient } from '../server/openf1.ts';
import type { Row } from '../server/openf1.ts';
import type { RaceListItem } from '../shared/types.ts';

const DATA = join(import.meta.dirname, '../data'), OUT = join(DATA, 'laps');
mkdirSync(OUT, { recursive: true });
const seasons = [2023, 2024, 2025, 2026].flatMap(y => {
  const file = join(DATA, `season-${y}.json`);
  if (!existsSync(file)) throw new Error(`${file}이 없습니다. 앱에서 ${y} 시즌을 한 번 열어 주세요.`);
  return Object.values(JSON.parse(readFileSync(file, 'utf8'))).find(Array.isArray) as RaceListItem[];
});
const todo = seasons.filter(r => Date.parse(r.date) < Date.now() - 6 * 3600_000 && !existsSync(join(OUT, `${r.sessionKey}.json.gz`)));
console.log(`받을 경기 ${todo.length}개 / 전체 ${seasons.length}개`);

const api = createClient(), SIZE = 12;
/** 좌표가 없으므로 트랙 자리는 비워 둔다. */
const circuit = { x: [0, 1, 1], y: [0, 0, 1], rotation: 0, corners: [] };
for (let i = 0; i < todo.length; i += SIZE) {
  const part = todo.slice(i, i + SIZE), q = part.map(r => `session_key=${r.sessionKey}`).join('&');
  const names = ['laps', 'stints', 'pit', 'drivers', 'race_control', 'session_result', 'weather', 'sessions'] as const;
  const rows = Object.fromEntries(await Promise.all(names.map(async n => [n, await api(`${n}?${q}`)] as const))) as Record<(typeof names)[number], Row[]>;
  for (const r of part) {
    const of = (n: (typeof names)[number]) => rows[n].filter(x => x.session_key === r.sessionKey);
    const raw: RawRace = { session: of('sessions')[0], meeting: { meeting_name: r.name }, circuit, drivers: of('drivers'), laps: of('laps'), stints: of('stints'), pit: of('pit'), position: [], intervals: [], race_control: of('race_control'), overtakes: [], session_result: of('session_result'), weather: of('weather') };
    try {
      const { from, to } = timeRange(raw), race = buildRace(raw, [], from, to), file = join(OUT, `${r.sessionKey}.json.gz`);
      writeFileSync(file + '.tmp', gzipSync(JSON.stringify({ ...race, track: null, positionGaps: [] })));
      renameSync(file + '.tmp', file);
    } catch (e) { console.log(`  건너뜀 ${r.year} ${r.name}: ${(e as Error).message}`); }
  }
  console.log(`  ${Math.min(i + SIZE, todo.length)}/${todo.length}`);
}
