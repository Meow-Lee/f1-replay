import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { Race } from '../shared/types.ts';

const DIR = join(import.meta.dirname, '../data/laps');
/** fetch-laps.ts로 받아 둔 전 경기. 시간 순서 */
export function readLaps(): Race[] {
  if (!existsSync(DIR)) throw new Error('먼저 node scripts/fetch-laps.ts를 실행해 주세요.');
  return readdirSync(DIR).filter(f => f.endsWith('.json.gz')).map(f => JSON.parse(gunzipSync(readFileSync(join(DIR, f))).toString()) as Race).sort((a, b) => (a.t0 < b.t0 ? -1 : 1));
}
