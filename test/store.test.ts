import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../server/openf1.ts';
import { createStore } from '../server/store.ts';
import { decodeSeries } from '../shared/series.ts';
import { KEY, fakeApi } from './fixture.ts';

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'f1-replay-')); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(async () => { vi.restoreAllMocks(); await rm(dir, { recursive: true, force: true }); });
const buffer = async (p: string) => { const b = await readFile(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

describe('경기 저장소', () => {
  it('받아서 저장하고, 다시 열 때는 요청하지 않는다', async () => {
    const api = vi.fn(async (q: string) => fakeApi(q));
    const s = createStore({ dir, api });
    expect((await s.status(KEY)).playable).toBe(false);
    await s.prepare(KEY); await s.wait(KEY);
    expect(await s.status(KEY)).toMatchObject({ phase: 'done', playable: true });
    expect([...decodeSeries(await buffer(s.path(KEY, 'positions.bin'))).keys()]).toEqual([1, 2, 3]);
    expect(decodeSeries(await buffer(s.path(KEY, 'telemetry.bin'))).get(2)!.cols[2][0]).toBe(-1);
    const again = vi.fn(async (q: string) => fakeApi(q));
    expect((await createStore({ dir, api: again }).prepare(KEY)).phase).toBe('done');
    expect(again).not.toHaveBeenCalled();
  });

  it('중간에 끊기면 미완성으로 두고, 다음에는 못 받은 것만 받는다', async () => {
    const first = createStore({ dir, api: async q => { if (q.startsWith('location')) throw new ApiError(0, '끊김'); return fakeApi(q); } });
    await first.prepare(KEY); await first.wait(KEY);
    expect(await first.status(KEY)).toMatchObject({ phase: 'error', playable: false, error: '끊김' });
    expect((await readdir(join(dir, String(KEY)))).filter(f => f !== 'raw')).toEqual([]);
    const asked: string[] = [];
    const second = createStore({ dir, api: async q => { asked.push(q.split('?')[0]); return fakeApi(q); } });
    await second.prepare(KEY); await second.wait(KEY);
    expect((await second.status(KEY)).phase).toBe('done');
    expect(new Set(asked)).toEqual(new Set(['location', 'car_data']));
  });

  it('텔레메트리만 실패하면 재생은 되고, 다시 시도할 수 있다', async () => {
    let broken = true;
    const s = createStore({ dir, api: async q => { if (broken && q.startsWith('car_data')) throw new ApiError(0, '끊김'); return fakeApi(q); } });
    await s.prepare(KEY); await s.wait(KEY);
    expect(await s.status(KEY)).toMatchObject({ phase: 'error', playable: true });
    broken = false;
    await s.prepare(KEY); await s.wait(KEY);
    expect((await s.status(KEY)).phase).toBe('done');
  });

  it('응답이 너무 크다고 하면 구간을 나눠 받는다', async () => {
    const span = (q: string) => { const m = [...decodeURIComponent(q).matchAll(/date[<>]=?([^&]+)/g)].map(x => Date.parse(x[1] + 'Z')); return m[1] - m[0]; };
    const s = createStore({ dir, api: async q => { if (q.startsWith('location') && span(q) > 200_000) throw new ApiError(422, '너무 큼'); return fakeApi(q); } });
    await s.prepare(KEY); await s.wait(KEY);
    const t = decodeSeries(await buffer(s.path(KEY, 'positions.bin'))).get(2)!.t;
    expect((await s.status(KEY)).phase).toBe('done');
    for (let i = 1; i < t.length; i++) expect(t[i] - t[i - 1]).toBe(250);
  });

  it('동시에 두 번 요청해도 한 번만 받는다', async () => {
    const api = vi.fn(async (q: string) => fakeApi(q));
    const s = createStore({ dir, api });
    await Promise.all([s.prepare(KEY), s.prepare(KEY)]); await s.wait(KEY);
    expect(api.mock.calls.filter(c => c[0].startsWith('drivers'))).toHaveLength(1);
  });
});
