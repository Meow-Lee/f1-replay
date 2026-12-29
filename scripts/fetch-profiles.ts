/** 드라이버 경력을 Jolpica(Ergast 후속 API)에서 받는다: node scripts/fetch-profiles.ts */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const CACHE = join(ROOT, 'data/jolpica');
const BASE = 'https://api.jolpi.ca/ergast/f1/';
const FIRST_YEAR = 2023, THIS_YEAR = new Date().getUTCFullYear();
const PAGE = 100;

let last = 0;
/** 한도(초당 4회, 시간당 500회)를 지키고, 받은 응답은 저장해 이어받는다. 새로 받으려면 data/jolpica를 지운다. */
async function get(path: string): Promise<any> {
  const file = join(CACHE, path.replace(/[^\w.]+/g, '_') + '.json');
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { /* 처음 */ }
  for (let i = 0; ; i++) {
    await new Promise(r => setTimeout(r, Math.max(0, last + 350 - Date.now())));
    last = Date.now();
    const res = await fetch(BASE + path, { headers: { 'user-agent': 'f1-replay-profiles/1.0 (non-commercial personal project)' }, signal: AbortSignal.timeout(30_000) });
    if (res.ok) { const d = (await res.json()).MRData; await writeFile(file, JSON.stringify(d)); return d; }
    if (i >= 4 || (res.status !== 429 && res.status < 500)) throw new Error(`${res.status} ${path}`);
    await new Promise(r => setTimeout(r, (Number(res.headers.get('retry-after')) || 5 * (i + 1)) * 1000));
  }
}
async function allRaces(path: string): Promise<any[]> {
  const out: any[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const d = await get(`${path}?limit=${PAGE}&offset=${offset}`);
    out.push(...d.RaceTable.Races);
    if (offset + PAGE >= Number(d.total)) return out;
  }
}

await mkdir(CACHE, { recursive: true });
const people = new Map<string, any>();
for (let y = FIRST_YEAR; y <= THIS_YEAR; y++) for (const d of (await get(`${y}/drivers.json?limit=100`)).DriverTable.Drivers) people.set(d.driverId, d);

const drivers = [];
for (const p of people.values()) {
  // 출전하지 못한 경기(예선 탈락, 기권)는 세지 않는다.
  const races = (await allRaces(`drivers/${p.driverId}/results.json`)).filter(r => !['W', 'F', 'E'].includes(r.Results[0].positionText));
  if (!races.length) continue;
  const brief = (r: any) => (r ? { date: r.date as string, name: `${r.season} ${r.raceName}` } : null);
  const upTo = (n: number) => races.filter(r => Number(r.Results[0].position) <= n);
  drivers.push({
    id: p.driverId as string, code: p.code as string, name: `${p.givenName} ${p.familyName}`, nationality: p.nationality as string, born: p.dateOfBirth as string,
    titles: [] as number[], debut: brief(races[0]), firstWin: brief(upTo(1)[0]),
    starts: races.map(r => r.date as string), wins: upTo(1).map(r => r.date as string), podiums: upTo(3).map(r => r.date as string),
    // 이 주소는 Q1이나 Q2에서만 1위였던 경기도 돌려주므로 최종 순위를 다시 본다.
    topQualifying: (await allRaces(`drivers/${p.driverId}/qualifying/1.json`)).filter(r => r.QualifyingResults[0].position === '1').map(r => r.date as string),
  });
}

// 끝나지 않은 시즌의 1위는 챔피언이 아니므로 지난 시즌까지만 본다.
const since = Math.min(...drivers.map(d => Number(d.starts[0].slice(0, 4))));
for (let y = since; y < THIS_YEAR; y++) {
  const top = (await get(`${y}/driverstandings/1.json`)).StandingsTable.StandingsLists[0].DriverStandings[0];
  drivers.find(d => d.id === top.Driver.driverId)?.titles.push(y);
}

drivers.sort((a, b) => a.id.localeCompare(b.id));
const updated = drivers.flatMap(d => d.starts).reduce((a, b) => (a > b ? a : b));
await writeFile(join(ROOT, 'src/profiles.json'), `{"updated":"${updated}","drivers":[\n${drivers.map(d => JSON.stringify(d)).join(',\n')}\n]}\n`);
console.log(`${drivers.length}명, ${updated}까지`);
for (const d of drivers) console.log(d.code, d.name, `출전 ${d.starts.length} 우승 ${d.wins.length} 포디움 ${d.podiums.length} 예선1위 ${d.topQualifying.length} 챔피언 ${d.titles.join(',')}`);
