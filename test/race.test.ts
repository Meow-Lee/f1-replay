import { describe, expect, it } from 'vitest';
import { buildPeriods, buildPositions, buildRace, didStop, findPositionGaps, timeRange } from '../server/build-race.ts';
import type { RawRace } from '../server/build-race.ts';
import { gapByLap, leaderLapStarts, periodAt, rowAt, standingsAt } from '../src/engine/state.ts';
import { fakeApi, tables } from './fixture.ts';

const raw = { ...tables, session: tables.sessions[0], meeting: tables.meetings[0], circuit: null } as unknown as RawRace;
const { from, to } = timeRange(raw);
const iso = (t: number) => new Date(t).toISOString().slice(0, 23);
const positions = buildPositions(fakeApi(`location?date%3E=${iso(from)}&date%3C${iso(to)}`), new Set([1, 2, 3]), from);
const race = buildRace(raw, positions, from, to);
const S = race.raceStart;
const car = (n: number) => race.drivers.find(d => d.number === n)!;

describe('경기 변환', () => {
  it('출발, 종료, 랩 수', () => {
    expect(race).toMatchObject({ raceStart: 20, raceEnd: 320, totalLaps: 5, name: 'Test Grand Prix' });
  });
  it('완주 뒤 복귀 랩은 빼서 완주로 남긴다', () => { expect(car(1).laps).toHaveLength(5); expect(rowAt(race, car(1), race.duration).status).toBe('finished'); });
  it('1랩 시작 시각이 잘못 적혀 있으면 출발 시각을 쓴다', () => {
    const laps = raw.laps.map(l => (l.driver_number === 3 && l.lap_number === 1 ? { ...l, date_start: '2026-01-01T13:04:40.000000+00:00' } : l));
    expect(buildRace({ ...raw, laps }, positions, from, to).drivers[2].laps[0].start).toBe(S);
  });
  it('피트 기록이 없는 경기는 0회가 아니라 기록 없음이다', () => {
    const r = buildRace({ ...raw, pit: [] }, positions, from, to);
    expect(rowAt(r, r.drivers[0], S + 200).stops).toBeNull();
  });
  it('빠진 랩 시작 시각은 앞 랩의 끝으로 채운다', () => { expect(car(1).laps[3].start).toBe(S + 180); });
  it('세이프티카는 그 랩이 끝날 때 해제된다', () => {
    expect(race.periods.find(p => p.kind === 'sc')).toEqual({ kind: 'sc', from: S + 70, to: S + 120 });
  });
  it('황기는 모든 섹터가 풀려야 끝난다', () => {
    expect(race.periods.find(p => p.kind === 'yellow')).toEqual({ kind: 'yellow', from: S + 150, to: S + 165 });
    expect(periodAt(race, S + 80)?.kind).toBe('sc');
    expect(periodAt(race, S + 130)).toBeNull();
  });
  it('피트 시각은 나간 시각에서 머문 시간을 뺀다', () => { expect(car(2).pits[0]).toMatchObject({ enter: S + 170, exit: S + 190 }); });
  it('서 있던 피트와 지나간 피트를 구분한다', () => {
    const mk = (x: number[]) => ({ number: 1, t: Int32Array.from(x, (_, i) => i * 250), cols: [Int32Array.from(x), Int32Array.from(x, () => 0)] });
    const drive = Array.from({ length: 80 }, (_, i) => i * 50), stop = drive.map((_, i) => (i < 40 ? i : i < 50 ? 40 : i - 10) * 50);
    expect(didStop(mk(drive), 0, 19)).toBe(false);
    expect(didStop(mk(stop), 0, 19)).toBe(true);
    expect(didStop(undefined, 0, 19)).toBe(true);
  });
  it('적기 메시지 없이 세션만 중단돼도 적기로 본다', () => {
    const c = (t: number, category: string, message: string) => ({ t, row: { flag: null, scope: null, sector: null, category, message } });
    expect(buildPeriods([c(-5, 'SessionStatus', 'SESSION ABORTED'), c(0, 'SessionStatus', 'SESSION STARTED'), c(10, 'SafetyCar', 'SAFETY CAR DEPLOYED'),
      c(50, 'SessionStatus', 'SESSION ABORTED'), c(300, 'SessionStatus', 'SESSION STARTED')], [0], 0, 2000)).toEqual([{ kind: 'sc', from: 10, to: 50 }, { kind: 'red', from: 50, to: 300 }]);
  });
  it('적기는 세이프티카를 끝내고, 재개되면 닫힌다', () => {
    const c = (t: number, row: object) => ({ t, row: { flag: null, scope: null, sector: null, ...row } });
    expect(buildPeriods([
      c(10, { category: 'SafetyCar', message: 'SAFETY CAR DEPLOYED' }), c(20, { category: 'Flag', flag: 'RED', scope: 'Track', message: 'RED FLAG' }),
      c(500, { category: 'Other', message: 'RACE WILL RESUME AT 15:30' }), c(900, { category: 'SessionStatus', message: 'SESSION RESUMED' }),
    ], [0], 0, 2000)).toEqual([{ kind: 'sc', from: 10, to: 20 }, { kind: 'red', from: 20, to: 900 }]);
  });
  it('위치가 비었거나 멈춘 구간을 찾고, 그런 랩으로 트랙을 그리지 않는다', () => {
    expect(race.positionGaps).toEqual([]);
    const edit = (f: (t: number) => 'drop' | 'freeze' | null) => positions.map(s => {
      const keep = [...s.t.keys()].filter(i => f(s.t[i] / 1000 - S) !== 'drop'), src = (i: number) => (f(s.t[i] / 1000 - S) === 'freeze' ? i - (i % 36) : i);
      return { number: s.number, t: Int32Array.from(keep, i => s.t[i]), cols: s.cols.map(c => Int32Array.from(keep, i => c[src(i)])) };
    });
    const F = race.track.outline[0];
    const three = race.drivers.map(d => ({ ...d, retiredAt: null, laps: race.drivers[0].laps }));
    expect(findPositionGaps(three, edit(t => (t >= 100 ? 'drop' : null)), F, S, S + 300, [])).toEqual([{ kind: 'missing', from: S + 100, to: S + 300 }]);
    expect(findPositionGaps(three, edit(t => (t >= 100 ? 'freeze' : null)), F, S, S + 300, [])[0].kind).toBe('poor');
    // 위치가 8초씩 늦게 기록되면 랩을 시작할 때 결승선에서 멀다.
    const late = positions.map(s => ({ ...s, t: s.t.map(t => (t / 1000 - S > 100 ? t + 8000 : t)) }));
    const [g] = findPositionGaps(race.drivers.map(d => ({ ...d, retiredAt: null })), late, F, S, S + 300, []);
    expect(g).toMatchObject({ kind: 'poor' });
    expect(g.from - S).toBeGreaterThanOrEqual(60);
    const r = buildRace(raw, edit(t => (t >= 60 && t < 180 ? 'freeze' : null)), from, to);
    expect(r.track.outline.length).toBeGreaterThan(200);
  });
  it('멈춘 시각을 찾는다', () => { expect(Math.abs(car(3).retiredAt! - (S + 150))).toBeLessThan(2); expect(car(1).retiredAt).toBeNull(); });
  it('피트에 들른 차를 지나친 것은 추월로 세지 않는다', () => {
    expect(race.events.filter(e => e.kind === 'overtake').map(e => e.text)).toEqual(['D01, D02 추월 (P1)']);
  });
  it('이행한 페널티를 다시 세지 않는다', () => { expect(race.events.filter(e => e.kind === 'penalty').map(e => e.text)).toEqual(['D02 5초 페널티']); });
  it('트랙은 한 바퀴를 닫는다', () => {
    const o = race.track.outline;
    expect(o.length).toBeGreaterThan(100);
    expect(Math.hypot(o[0][0] - o.at(-1)![0], o[0][1] - o.at(-1)![1])).toBeLessThan(1000);
  });
});

describe('시점별 상태', () => {
  const order = (t: number) => standingsAt(race, t).map(r => r.driver.number);
  it('그리드에서 시작해 추월을 반영한다', () => { expect(order(0)).toEqual([2, 1, 3]); expect(order(S + 11)).toEqual([1, 2, 3]); });
  it('순위 변화', () => { expect(rowAt(race, car(1), S + 11).gained).toBe(1); });
  it('타이어와 사용 랩 수', () => {
    expect(rowAt(race, car(1), S + 130)).toMatchObject({ lap: 3, compound: 'HARD', tyreAge: 5 });
    expect(rowAt(race, car(2), S + 130)).toMatchObject({ compound: 'SOFT', tyreAge: 2 });
    expect(rowAt(race, car(2), S + 200)).toMatchObject({ compound: null, stops: 1 });
    expect(rowAt(race, car(3), S + 30)).toMatchObject({ compound: null, tyreAge: null });
  });
  it('차량 상태', () => {
    expect(rowAt(race, car(1), 0).status).toBe('grid');
    expect(rowAt(race, car(2), S + 180).status).toBe('pit');
    expect(rowAt(race, car(3), S + 200).status).toBe('out');
    expect(rowAt(race, car(1), S + 299).status).toBe('running');
    expect(rowAt(race, car(1), S + 301).status).toBe('finished');
  });
  it('리타이어한 차가 빠진 자리를 메운다', () => {
    const r = structuredClone(race);
    r.drivers.find(d => d.number === 3)!.positions = [[0, 2]];
    r.drivers.find(d => d.number === 2)!.positions = [[0, 3]];
    const rows = standingsAt(r, S + 200);
    expect(rows.map(x => [x.driver.number, x.position])).toEqual([[1, 1], [2, 2], [3, 2]]);
    expect(rows[1].gained).toBe(1);
  });
  it('간격은 마지막 기록을 쓰고, 기록 전에는 비운다', () => {
    expect(rowAt(race, car(2), S + 5).gap).toBeNull();
    expect(rowAt(race, car(2), S + 100).gap).toBe(1);
    expect(rowAt(race, car(2), S + 250)).toMatchObject({ gap: '+1 LAP', ahead: null });
  });
  it('두 차의 랩별 간격', () => {
    expect(gapByLap(car(1), car(2))).toEqual([1, 2, 3, 4, 5].map(lap => ({ lap, gap: 1 })));
    expect(gapByLap(car(2), car(1))[0].gap).toBe(-1);
  });
  it('선두 랩 시작', () => { expect(leaderLapStarts(race).slice(1)).toEqual([0, 60, 120, 180, 240].map(s => S + s)); });
});
