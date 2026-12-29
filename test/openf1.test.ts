import { describe, expect, it } from 'vitest';
import { createClient } from '../server/openf1.ts';

function fake(respond: (n: number) => Response | Error) {
  let time = 0, n = 0;
  const calls: number[] = [];
  const api = createClient({
    now: () => time, sleep: async ms => { time += ms; },
    fetch: (async () => { calls.push(time); const r = respond(n++); if (r instanceof Error) throw r; return r; }) as typeof fetch,
  });
  return { api, calls };
}
const ok = () => new Response('[{"a":1}]');

describe('OpenF1 클라이언트', () => {
  it('동시에 불러도 초당 3회, 분당 30회를 넘지 않는다', async () => {
    const { api, calls } = fake(ok);
    await Promise.all(Array.from({ length: 70 }, () => api('x')));
    for (const [window, max] of [[1000, 3], [60_000, 30]])
      for (const t of calls) expect(calls.filter(c => c >= t && c < t + window).length).toBeLessThanOrEqual(max);
    expect(calls).toHaveLength(70);
  });
  it('429를 받으면 기다렸다가 다시 시도한다', async () => {
    const { api, calls } = fake(n => (n === 0 ? new Response('', { status: 429, headers: { 'retry-after': '7' } }) : ok()));
    expect(await api('x')).toEqual([{ a: 1 }]);
    expect(calls[1] - calls[0]).toBeGreaterThanOrEqual(7000);
  });
  it('결과 없음(404)은 빈 목록이다', async () => {
    expect(await fake(() => new Response('{"detail":"No results found."}', { status: 404 })).api('x')).toEqual([]);
  });
  it('잘못된 요청은 재시도하지 않는다', async () => {
    const { api, calls } = fake(() => new Response('', { status: 422 }));
    await expect(api('x')).rejects.toMatchObject({ status: 422 });
    expect(calls).toHaveLength(1);
  });
  it('연결이 계속 실패하면 정해진 횟수 뒤 멈춘다', async () => {
    const { api, calls } = fake(() => new TypeError('offline'));
    await expect(api('x')).rejects.toThrow('연결하지 못했습니다');
    expect(calls).toHaveLength(6);
  });
});
