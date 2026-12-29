const BASE = 'https://api.openf1.org/v1/';

export type Row = Record<string, any>;
export type Fetcher = (query: string) => Promise<Row[]>;

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

interface Options {
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  perSecond?: number;
  perMinute?: number;
  retries?: number;
}

/** 무료 한도(초당 3회, 분당 30회)를 지키는 OpenF1 클라이언트. */
export function createClient(o: Options = {}): Fetcher {
  const doFetch = o.fetch ?? fetch;
  const now = o.now ?? Date.now;
  const sleep = o.sleep ?? (ms => new Promise(r => setTimeout(r, ms)));
  const { perSecond = 3, perMinute = 30, retries = 5 } = o;
  let sent: number[] = [];
  let blockedUntil = 0;
  let queue: Promise<void> = Promise.resolve();

  // 차례를 한 줄로 세워, 동시에 호출해도 한도를 넘지 않게 한다.
  const slot = () => (queue = queue.then(async () => {
    for (;;) {
      const t = now();
      sent = sent.filter(s => t - s < 60_500);
      const lastSecond = sent.filter(s => t - s < 1_050);
      const wait = Math.max(
        blockedUntil - t,
        lastSecond.length >= perSecond ? lastSecond[0] + 1_050 - t : 0,
        sent.length >= perMinute ? sent[0] + 60_500 - t : 0,
      );
      if (wait <= 0) { sent.push(t); return; }
      await sleep(wait);
    }
  }));

  return async query => {
    for (let attempt = 0; ; attempt++) {
      await slot();
      let failure: ApiError;
      try {
        const res = await doFetch(BASE + query, { signal: AbortSignal.timeout(60_000) });
        if (res.ok) return await res.json() as Row[];
        // 결과가 없을 때도 404로 답한다.
        if (res.status === 404) return [];
        failure = new ApiError(res.status, `OpenF1 응답 오류 (${res.status})`);
        if (res.status === 429) {
          const after = Number(res.headers.get('retry-after'));
          blockedUntil = now() + (after > 0 ? after * 1000 : 5_000 * (attempt + 1));
        } else if (res.status < 500) throw failure;
      } catch (e) {
        if (e instanceof ApiError) throw e;
        failure = new ApiError(0, 'OpenF1에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.');
      }
      if (attempt >= retries) throw failure;
      if (failure.status !== 429) await sleep(1_000 * 2 ** attempt);
    }
  };
}
