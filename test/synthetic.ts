import type { Driver, Lap, Pit, Period, Race } from '../shared/types.ts';

export const pit = (enter: number, o: Partial<Pit> = {}): Pit => ({ lap: 10, enter, exit: enter + 22, lane: 22, stop: 2.5, stopped: true, reasons: [], ...o });
export function synthetic(o: { periods?: Period[]; wet?: boolean } = {}): Race {
  const N = 50, LOSS = 20, SPEED = { SOFT: -0.8, MEDIUM: 0 }, WEAR = { SOFT: 0.15, MEDIUM: 0.05 };
  let seed = 7; const noise = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 0.3; };
  const drivers = Array.from({ length: 10 }, (_, i) => {
    const stop = 15 + i * 2, order = i % 2 ? ['SOFT', 'MEDIUM'] as const : ['MEDIUM', 'SOFT'] as const, laps: Lap[] = [];
    let t = 100 + i * 0.3;
    for (let n = 1; n <= N; n++) {
      const c = n <= stop ? order[0] : order[1], age = n <= stop ? n - 1 : n - stop - 1;
      const time = 90 + i * 0.1 - 0.05 * n + SPEED[c] + WEAR[c] * age + noise() + (n === stop ? 5 : n === stop + 1 ? LOSS - 5 : 0);
      laps.push({ n, start: t, time, s1: null, s2: null, s3: null, pitOut: n === stop + 1 });
      t += time;
    }
    const inn = laps[stop - 1];
    return { number: i + 1, code: `D${i}`, laps, pits: [pit(inn.start + inn.time! - 8, { lap: stop })], result: { status: 'finished', position: i + 1, laps: N, points: 0, gap: null },
      stints: [{ from: 1, to: stop, compound: o.wet ? 'WET' : order[0], ageAtStart: 0 }, { from: stop + 1, to: N, compound: order[1], ageAtStart: 0 }] } as unknown as Driver;
  });
  return { sessionKey: 5, totalLaps: N, drivers, periods: o.periods ?? [] } as unknown as Race;
}

