import type { RadioCall } from '../../shared/radio.ts';
import type { Driver, Race } from '../../shared/types.ts';
import { finishTime, lapAt } from './state.ts';

export interface TimedCall extends RadioCall { t: number; lap: number; after: boolean; who: Driver }

/** 녹음 시각을 리플레이 시각으로 바꾼다. 리플레이가 끝난 뒤의 소감은 마지막 시점에 모은다. */
export function timeCalls(race: Race, calls: RadioCall[]): TimedCall[] {
  return calls.flatMap(c => {
    const who = race.drivers.find(d => d.number === c.driver), t = (Date.parse(c.at) - Date.parse(race.t0)) / 1000;
    if (!who || t < 0) return [];
    const end = finishTime(who);
    return [{ ...c, t, lap: lapAt(who, t)?.n ?? 0, after: end !== null && t >= end, who }];
  }).sort((a, b) => a.t - b.t).map(c => ({ ...c, t: Math.min(c.t, race.duration) }));
}

/** 지금까지 나온 콜 중 최근 것부터 n개. 같은 시점에 더 많이 몰려 있으면 모두 */
export function recentCalls(calls: TimedCall[], t: number, n = 3): TimedCall[] {
  const past = calls.filter(c => c.t <= t), last = past.at(-1)?.t;
  return past.slice(-Math.max(n, past.filter(c => c.t === last).length)).reverse();
}
/** 방금 이동해 온 콜은 건너뛰고 그 앞의 콜로 간다. */
export const prevCall = (calls: TimedCall[], t: number): TimedCall | undefined => calls.findLast(c => c.t < t - 2);
export const nextCall = (calls: TimedCall[], t: number): TimedCall | undefined => calls.find(c => c.t > t);
