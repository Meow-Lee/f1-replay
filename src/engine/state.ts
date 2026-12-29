import type { Driver, Gap, Lap, Period, Race, Stint, Weather } from '../../shared/types.ts';
import { lastAtOrBefore } from './interpolate.ts';

export type CarStatus = 'grid' | 'running' | 'pit' | 'out' | 'finished' | 'dns';

export interface Row {
  driver: Driver;
  position: number | null;
  /** 그리드 대비 오른(+) 칸 수 */
  gained: number | null;
  gap: Gap;
  ahead: Gap;
  lap: number;
  compound: string | null;
  tyreAge: number | null;
  /** 피트 기록이 없는 경기면 null */
  stops: number | null;
  status: CarStatus;
}

function lastBefore<T>(list: T[], t: number, at: (v: T) => number): T | undefined {
  let lo = 0, hi = list.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (at(list[m]) <= t) lo = m + 1; else hi = m; }
  return list[lo - 1];
}

export const lapAt = (d: Driver, t: number): Lap | undefined => lastBefore(d.laps, t, l => l.start);

export function stintAt(d: Driver, lap: number): Stint | undefined {
  return d.stints.findLast(s => s.from <= Math.max(1, lap));
}

/** 결승선을 마지막으로 지난 시각. 완주한 차만 있다. */
export function finishTime(d: Driver): number | null {
  const last = d.laps.at(-1);
  return d.result && (d.result.status === 'finished' || d.result.status === 'dsq') && last?.time != null ? last.start + last.time : null;
}

export function rowAt(race: Race, d: Driver, t: number): Row {
  const lap = lapAt(d, t)?.n ?? 0;
  const position = lastBefore(d.positions, t, p => p[0])?.[1] ?? null;
  const grid = d.positions[0]?.[0] <= race.raceStart ? d.positions[0][1] : null;
  const g = lastAtOrBefore(d.gaps.t, t);
  const stint = stintAt(d, lap);
  const end = finishTime(d);
  const status: CarStatus = d.result?.status === 'dns' ? 'dns'
    : d.retiredAt !== null && t >= d.retiredAt ? 'out'
    : t < race.raceStart ? 'grid'
    : end !== null && t >= end ? 'finished'
    : d.pits.some(p => t >= p.enter && t <= p.exit) ? 'pit' : 'running';
  return {
    driver: d, position, gained: grid !== null && position !== null && status !== 'out' && status !== 'dns' ? grid - position : null,
    gap: g < 0 ? null : d.gaps.leader[g], ahead: g < 0 ? null : d.gaps.ahead[g],
    lap, compound: stint?.compound ?? null,
    tyreAge: stint && stint.ageAtStart !== null ? stint.ageAtStart + Math.max(0, lap - stint.from) : null,
    stops: race.hasPits ? d.pits.filter(p => p.stopped && p.exit <= t).length : null, status,
  };
}

export function standingsAt(race: Race, t: number): Row[] {
  const rank = (r: Row) => (r.status === 'dns' ? 2 : r.status === 'out' ? 1 : 0);
  return race.drivers.map(d => rowAt(race, d, t)).sort((a, b) =>
    rank(a) - rank(b)
    || (rank(a) === 1 ? b.driver.retiredAt! - a.driver.retiredAt! : 0)
    || (a.position ?? 99) - (b.position ?? 99)
    || a.driver.number - b.driver.number)
    // 리타이어한 차가 빠진 자리를 메워 순위를 이어 붙인다.
    .map((r, i) => (rank(r) || r.position === null ? r : { ...r, position: i + 1, gained: r.gained === null ? null : r.gained + r.position - (i + 1) }));
}

const PRIORITY = { red: 0, sc: 1, vsc: 2, yellow: 3 };
/** 지금 적용 중인 가장 심각한 트랙 상태 */
export function periodAt(race: Race, t: number): Period | null {
  return race.periods.filter(p => t >= p.from && t < p.to).sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind])[0] ?? null;
}

/** 랩 n을 선두가 시작한 시각 */
export function leaderLapStarts(race: Race): number[] {
  const out: number[] = [];
  for (const d of race.drivers) for (const l of d.laps) if (l.n <= race.totalLaps) out[l.n] = Math.min(out[l.n] ?? Infinity, l.start);
  return out;
}

export function leaderLapAt(starts: number[], t: number): number {
  let lap = 0;
  for (let n = 1; n < starts.length; n++) if (starts[n] <= t) lap = n;
  return lap;
}

export const weatherAt = (race: Race, t: number): Weather | undefined => lastBefore(race.weather, t, w => w.t) ?? race.weather[0];

/** 같은 랩을 끝낸 시각의 차이(초). 양수면 a가 앞선다. */
export function gapByLap(a: Driver, b: Driver): { lap: number; gap: number }[] {
  const ends = (d: Driver) => {
    const m = new Map<number, number>();
    d.laps.forEach((l, i) => {
      const next = d.laps[i + 1];
      if (next?.n === l.n + 1) m.set(l.n, next.start);
      else if (l.time !== null) m.set(l.n, l.start + l.time);
    });
    return m;
  };
  const ea = ends(a), eb = ends(b);
  return [...ea].filter(([n]) => eb.has(n)).map(([lap, t]) => ({ lap, gap: Math.round((eb.get(lap)! - t) * 1000) / 1000 }));
}
