import { inLap } from '../../shared/pits.ts';
import type { Driver, Race, RaceEvent } from '../../shared/types.ts';
import { finishTime } from './state.ts';
import { tyreLaps, tyresKnown } from './strategy.ts';

export interface LapBar { n: number; from: number; to: number; time: number | null; /** 정상적인 랩이 아닌 이유 */ slow: string | null }
export interface TyreBar { from: number; to: number; first: number; last: number; compound: string | null }
/** 한 차의 레이스를 타임라인 한 묶음으로 */
export interface CarLine {
  gained: RaceEvent[]; lost: RaceEvent[]; pits: RaceEvent[]; trouble: RaceEvent[];
  tyres: TyreBar[]; laps: LapBar[]; best: LapBar | null;
  /** 순위가 바뀐 시각들. 마지막 점은 경기를 마친 시각이다. */
  places: [t: number, place: number][];
}

/** 추월 이벤트의 첫 드라이버가 추월한 차, 둘째가 추월당한 차다. */
export const involves = (e: RaceEvent, n: number) => e.drivers.includes(n);

export function carLine(race: Race, d: Driver): CarLine {
  const mine = race.events.filter(e => involves(e, d.number)), end = finishTime(d) ?? d.retiredAt ?? race.duration;
  const endOf = (i: number) => d.laps[i + 1]?.start ?? (d.laps[i].time !== null ? d.laps[i].start + d.laps[i].time! : Math.max(d.laps[i].start, end));
  const boxes = new Set(d.pits.flatMap(p => { const n = inLap(d, p); return [n, n + 1]; }));
  const label = { red: '적기 중단', sc: '세이프티카', vsc: '가상 세이프티카' } as const;
  const laps = d.laps.map((l, i): LapBar => {
    const to = endOf(i), calm = race.periods.find(p => p.kind !== 'yellow' && p.from < to - 1 && p.to > l.start + 1);
    return { n: l.n, from: l.start, to, time: l.time, slow: l.n === 1 ? '출발 랩' : calm ? label[calm.kind as keyof typeof label] : l.pitOut || boxes.has(l.n) ? '피트에 들른 랩' : null };
  });
  const timed = laps.filter(l => l.time !== null), start = (n: number) => laps.find(l => l.n >= n)?.from ?? end;
  const stints = tyresKnown(d) ? tyreLaps(d) : d.stints;
  return {
    gained: mine.filter(e => e.kind === 'overtake' && e.drivers[0] === d.number), lost: mine.filter(e => e.kind === 'overtake' && e.drivers[0] !== d.number),
    pits: mine.filter(e => e.kind === 'pit'), trouble: mine.filter(e => e.kind === 'penalty' || e.kind === 'retire'),
    tyres: laps.length ? stints.map((s, i) => ({ from: start(s.from), to: stints[i + 1] ? start(stints[i + 1].from) : laps.at(-1)!.to, first: s.from, last: s.to, compound: s.compound })).filter(s => s.to > s.from) : [],
    laps, best: timed.length ? timed.reduce((a, b) => (b.time! < a.time! ? b : a)) : null,
    places: d.positions.length ? [...d.positions.filter(p => p[0] <= end), [Math.max(end, d.positions[0][0]), d.positions.findLast(p => p[0] <= end)?.[1] ?? d.positions[0][1]]] : [],
  };
}
