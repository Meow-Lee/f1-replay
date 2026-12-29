import { decodeSeries } from '../../shared/series.ts';
import type { Series } from '../../shared/series.ts';
import type { PrepareStatus, Race, RaceListItem } from '../../shared/types.ts';

export interface LoadedRace { race: Race; positions: Map<number, Series> }

async function get(url: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try { res = await fetch(url, init); } catch (e) {
    if (init?.signal?.aborted) throw e;
    throw new Error('앱 서버에 연결하지 못했습니다. 서버가 켜져 있는지 확인해 주세요.');
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error ?? `불러오지 못했습니다 (${res.status})`);
  }
  return res;
}

export const loadIndex = async (): Promise<RaceListItem[]> => (await get('data/index.json')).json();

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((ok, fail) => {
  const id = setTimeout(ok, ms);
  signal.addEventListener('abort', () => { clearTimeout(id); fail(signal.reason); }, { once: true });
});

/** 준비가 안 된 경기는 서버에 요청하고, 재생할 수 있을 때와 텔레메트리가 끝났을 때 알려준다. */
export async function openRace(key: number, signal: AbortSignal, on: {
  progress: (s: PrepareStatus) => void; race: (r: LoadedRace) => void; telemetry: (m: Map<number, Series>) => void;
}): Promise<void> {
  let s: PrepareStatus = await (await get(`api/races/${key}`, { signal })).json();
  if (s.phase !== 'done') s = await (await get(`api/races/${key}`, { method: 'POST', signal })).json();
  let opened = false;
  for (;;) {
    signal.throwIfAborted();
    on.progress(s);
    if (s.playable && !opened) {
      const [race, buf] = await Promise.all([
        get(`data/${key}/race.json`, { signal }).then(r => r.json() as Promise<Race>),
        get(`data/${key}/positions.bin`, { signal }).then(r => r.arrayBuffer()),
      ]);
      signal.throwIfAborted();
      on.race({ race, positions: decodeSeries(buf) });
      opened = true;
    }
    if (s.phase === 'error') { if (!opened) throw new Error(s.error); return; }
    if (s.phase === 'done') break;
    await wait(500, signal);
    s = await (await get(`api/races/${key}`, { signal })).json();
  }
  const tele = decodeSeries(await (await get(`data/${key}/telemetry.bin`, { signal })).arrayBuffer());
  signal.throwIfAborted();
  on.telemetry(tele);
}
