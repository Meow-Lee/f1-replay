import { describe, expect, it } from 'vitest';
import type { Race, RaceEvent } from '../shared/types.ts';
import { carLine } from '../src/engine/carline.ts';
import { synthetic } from './synthetic.ts';

const base = synthetic(), ev = (t: number, kind: RaceEvent['kind'], drivers: number[]): RaceEvent => ({ t, kind, drivers, text: kind, lap: 1 });
const race: Race = { ...base, duration: 5000, hasPits: true, drivers: base.drivers.map((d, i) => ({ ...d, retiredAt: null, positions: [[0, i + 1], [900, i ? i : 2]] as [number, number][] })),
  events: [ev(50, 'start', []), ev(900, 'overtake', [2, 1]), ev(1500, 'overtake', [1, 3]), ev(1600, 'overtake', [1, 4]), ev(1700, 'pit', [1]), ev(1800, 'penalty', [1]), ev(1900, 'penalty', [5])] };

describe('차량별 타임라인', () => {
  const one = carLine(race, race.drivers[0]);
  it('추월한 것과 추월당한 것을 나누고 다른 차의 일은 빼놓는다', () => {
    expect(one.gained.map(e => e.t)).toEqual([1500, 1600]); expect(one.lost.map(e => e.t)).toEqual([900]);
    expect([one.pits.length, one.trouble.length]).toEqual([1, 1]);
  });
  it('타이어 띠는 피트에서 끊기고 레이스 전체를 덮는다', () => {
    expect(one.tyres.map(s => [s.first, s.last, s.compound])).toEqual([[1, 15, 'MEDIUM'], [16, 50, 'SOFT']]);
    expect(one.tyres[0].to).toBe(one.tyres[1].from); expect(one.tyres[1].to).toBe(one.laps.at(-1)!.to);
  });
  it('최고 랩을 찾고 피트와 세이프티카 랩을 따로 표시한다', () => {
    expect(one.best!.time).toBe(Math.min(...race.drivers[0].laps.map(l => l.time!)));
    expect(one.laps.filter(l => l.slow === '피트에 들른 랩').map(l => l.n)).toEqual([15, 16]);
    const at = race.drivers[0].laps[29].start + 5, sc = carLine({ ...race, periods: [{ kind: 'sc', from: at, to: at + 100 }] }, race.drivers[0]);
    expect(sc.laps.filter(l => l.slow === '세이프티카').map(l => l.n)).toEqual([30, 31]);
  });
  it('1랩을 마치지 못했거나 기록이 없는 차도 그린다', () => {
    const d = { ...race.drivers[1], laps: [{ ...race.drivers[1].laps[0], time: null }], pits: [], stints: [{ from: 1, to: 1, compound: 'SOFT', ageAtStart: 0 }], retiredAt: 130, result: null }, out = carLine(race, d);
    expect(out.best).toBeNull(); expect(out.laps).toMatchObject([{ n: 1, to: 130 }]); expect(out.tyres).toHaveLength(1);
    expect(carLine(race, { ...d, laps: [], stints: [], positions: [] })).toMatchObject({ laps: [], tyres: [], places: [], best: null });
  });
});
