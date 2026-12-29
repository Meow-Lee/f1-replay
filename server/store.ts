import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { encodeSeries } from '../shared/series.ts';
import { FORMAT_VERSION } from '../shared/types.ts';
import type { PrepareStatus, RaceListItem } from '../shared/types.ts';
import { buildPositions, buildRace, buildTelemetry, timeRange } from './build-race.ts';
import type { RawRace } from './build-race.ts';
import { ApiError } from './openf1.ts';
import type { Fetcher, Row } from './openf1.ts';

const FIRST_YEAR = 2023;
const SLICE = 10 * 60_000;
const zip = promisify(gzip), unzip = promisify(gunzip);

const exists = (p: string) => stat(p).then(() => true, () => false);
/** 쓰는 도중 멈춰도 반쪽 파일이 남지 않게, 다 쓴 뒤 이름을 바꾼다. */
async function writeAtomic(path: string, data: string | Uint8Array) {
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, data);
  await rename(tmp, path);
}

export interface StoreOptions { dir: string; api: Fetcher; fetchCircuit?: (url: string) => Promise<Row | null>; now?: () => number }

export function createStore({ dir, api, fetchCircuit = defaultCircuit, now = Date.now }: StoreOptions) {
  const jobs = new Map<number, { status: PrepareStatus; promise: Promise<void> }>();
  const versions = new Map<number, number>();
  const path = (key: number, file: string) => join(dir, String(key), file);

  /** 원본 응답을 저장해 두고, 이미 받은 조각은 다시 받지 않는다. */
  async function cached(key: number, name: string, load: () => Promise<Row[]>): Promise<Row[]> {
    const file = path(key, `raw/${name}.json.gz`);
    try { return JSON.parse((await unzip(await readFile(file))).toString()); } catch { /* 없거나 손상되면 다시 받는다 */ }
    const rows = await load();
    await writeAtomic(file, await zip(JSON.stringify(rows)));
    return rows;
  }

  async function isReady(key: number, file: 'race.json' | 'telemetry.bin' = 'race.json'): Promise<boolean> {
    if (!await exists(path(key, file)) || !await exists(path(key, 'positions.bin'))) return false;
    if (!versions.has(key)) {
      try { versions.set(key, JSON.parse(await readFile(path(key, 'race.json'), 'utf8')).version); } catch { return false; }
    }
    return versions.get(key) === FORMAT_VERSION;
  }

  /** 한 구간의 전 차량 데이터. 응답이 너무 크면 구간을 반으로 나눈다. */
  async function loadSlice(endpoint: string, key: number, from: number, to: number): Promise<Row[]> {
    const iso = (t: number) => new Date(t).toISOString().slice(0, 23);
    try {
      return await api(`${endpoint}?session_key=${key}&date%3E=${iso(from)}&date%3C${iso(to)}`);
    } catch (e) {
      if (!(e instanceof ApiError) || (e.status !== 422 && e.status !== 413 && e.status < 500) || to - from < 60_000) throw e;
      const mid = Math.round((from + to) / 2);
      return (await Promise.all([loadSlice(endpoint, key, from, mid), loadSlice(endpoint, key, mid, to)])).flat();
    }
  }

  async function run(key: number, status: PrepareStatus) {
    await mkdir(path(key, 'raw'), { recursive: true });
    const step = async <T,>(p: Promise<T>) => { const v = await p; status.done++; return v; };
    const names = ['drivers', 'laps', 'stints', 'pit', 'position', 'intervals', 'race_control', 'overtakes', 'session_result', 'weather'] as const;
    status.total = names.length + 1 + 28;

    const base = (name: string) => step(cached(key, name, () => api(`${name}?session_key=${key}`)));
    const [[session], ...tables] = await Promise.all([
      step(cached(key, 'session', () => api(`sessions?session_key=${key}`))), ...names.map(base),
    ]);
    if (!session) throw new Error('경기 정보를 찾지 못했습니다');
    const [meeting] = await cached(key, 'meeting', () => api(`meetings?meeting_key=${session.meeting_key}`));
    const [circuit] = await cached(key, 'circuit', async () => {
      const c = meeting?.circuit_info_url ? await fetchCircuit(meeting.circuit_info_url) : null;
      return c ? [c] : [];
    });
    const raw = { session, meeting: meeting ?? null, circuit: circuit ?? null, ...Object.fromEntries(names.map((n, i) => [n, tables[i]])) } as unknown as RawRace;
    if (!raw.drivers.length || !raw.laps.length) throw new Error('OpenF1에 이 경기의 기록이 아직 없습니다');

    const { from, to } = timeRange(raw);
    const slices: [number, number][] = [];
    for (let t = from; t < to; t += SLICE) slices.push([t, Math.min(t + SLICE, to)]);
    status.total = names.length + 1 + slices.length * 2;
    const numbers = new Set(raw.drivers.map(d => d.driver_number as number));
    const load = async (endpoint: string) =>
      (await Promise.all(slices.map(([a, b]) => step(cached(key, `${endpoint}-${a}`, () => loadSlice(endpoint, key, a, b)))))).flat();

    const positions = buildPositions(await load('location'), numbers, from);
    if (!positions.length) throw new Error('OpenF1에 이 경기의 차량 위치 기록이 없습니다');
    const race = buildRace(raw, positions, from, to);
    await writeAtomic(path(key, 'positions.bin'), new Uint8Array(encodeSeries(positions, 2)));
    await writeAtomic(path(key, 'race.json'), JSON.stringify(race));
    versions.set(key, FORMAT_VERSION);
    status.playable = true;
    status.phase = 'telemetry';

    await writeAtomic(path(key, 'telemetry.bin'), new Uint8Array(encodeSeries(buildTelemetry(await load('car_data'), numbers, from), 4)));
    status.phase = 'done';
  }

  async function status(key: number): Promise<PrepareStatus> {
    const job = jobs.get(key);
    if (job) return job.status;
    const playable = await isReady(key);
    const done = playable && await isReady(key, 'telemetry.bin');
    return { phase: done ? 'done' : 'idle', done: 0, total: 0, playable };
  }

  /** 준비를 시작한다. 이미 진행 중이면 그 작업을 함께 쓴다. */
  async function prepare(key: number): Promise<PrepareStatus> {
    const current = await status(key);
    if (current.phase === 'done') return current;
    const running = jobs.get(key);
    if (running && running.status.phase !== 'error') return running.status;
    const s: PrepareStatus = { phase: 'race', done: 0, total: 0, playable: current.playable };
    const promise = run(key, s).catch(e => {
      s.phase = 'error';
      s.error = e instanceof Error ? e.message : String(e);
      console.error(`[${key}]`, e);
    });
    jobs.set(key, { status: s, promise });
    return s;
  }

  async function races(): Promise<RaceListItem[]> {
    const thisYear = new Date(now()).getUTCFullYear();
    const years = Array.from({ length: thisYear - FIRST_YEAR + 1 }, (_, i) => FIRST_YEAR + i);
    const lists = await Promise.all(years.map(async year => {
      const file = join(dir, `season-${year}.json`);
      let saved: { at: number; items: Omit<RaceListItem, 'ready'>[] } | null = null;
      try { saved = JSON.parse(await readFile(file, 'utf8')); } catch { /* 처음 */ }
      // 지난 시즌은 더 바뀌지 않는다. 올해 목록은 6시간마다 새로 받는다.
      if (saved && (year < thisYear || now() - saved.at < 6 * 3600_000)) return saved.items;
      try {
        const [sessions, meetings] = await Promise.all([api(`sessions?year=${year}&session_name=Race`), api(`meetings?year=${year}`)]);
        const names = new Map(meetings.map(m => [m.meeting_key, m.meeting_name]));
        const items = sessions.filter(s => !s.is_cancelled).map(s => ({
          sessionKey: s.session_key, year, name: names.get(s.meeting_key) ?? `${s.country_name} Grand Prix`,
          circuit: s.circuit_short_name, country: s.country_name, date: s.date_start,
        }));
        await mkdir(dir, { recursive: true });
        await writeAtomic(file, JSON.stringify({ at: now(), items }));
        return items;
      } catch (e) {
        if (saved) return saved.items;
        throw e;
      }
    }));
    // 끝난 지 얼마 안 된 경기는 기록이 다 올라오지 않았을 수 있어 3시간 뒤부터 보여준다.
    const past = lists.flat().filter(r => Date.parse(r.date) + 3 * 3600_000 < now());
    return Promise.all(past.map(async r => ({ ...r, ready: await isReady(r.sessionKey) })));
  }

  return { races, prepare, status, path, wait: (key: number) => jobs.get(key)?.promise ?? Promise.resolve() };
}

/** 코너 번호와 지도 방향. 없어도 재생은 되므로 실패하면 비워 둔다. */
async function defaultCircuit(url: string): Promise<Row | null> {
  if (!url.startsWith('https://api.multiviewer.app/')) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    return res.ok ? await res.json() as Row : null;
  } catch { return null; }
}
