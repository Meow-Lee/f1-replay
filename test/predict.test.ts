import { describe, expect, it } from 'vitest';
import { priorFor } from '../scripts/fit-model.ts';
import type { Known } from '../scripts/fit-model.ts';
import { VAGUE, combine, evidence, poolLaps, without } from '../src/engine/pool.ts';
import { gridAt, jointly, simulateRace, startError } from '../src/engine/simulate.ts';
import type { SimParams } from '../src/engine/simulate.ts';
import { fitTyres, simulate, tyreLaps } from '../src/engine/strategy.ts';
import type { TyreModel } from '../src/engine/strategy.ts';
import { MODEL, learnedFor, paramsFor } from '../src/model.ts';
import past from '../src/forecast.json' with { type: 'json' };
import { synthetic } from './synthetic.ts';

const race = { ...synthetic(), hasPits: true, circuit: 'Test' };
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);

describe('여러 경기를 묶은 모델', () => {
  const known = (key: number, circuit: string, shift = 0): Known => { const { laps } = poolLaps(race); return { race: { ...race, sessionKey: key, circuit }, n: laps.length, e: evidence(laps.map(l => ({ ...l, time: l.time + (l.j === 1 ? shift : 0) })), VAGUE) }; };
  it('보고 있는 경기는 빼고 배운다', () => {
    // 100번 경기만 미디엄이 5초 느리다. 100번을 볼 때는 그 사실을 몰라야 한다.
    const list = [known(1, 'A'), known(2, 'B'), known(3, 'C'), known(100, 'D', 5)];
    expect(priorFor(list, 100, 'D').mu[1]).toBeCloseTo(priorFor(list.slice(0, 3), 100, 'D').mu[1], 6);
    expect(priorFor(list, 1, 'A').mu[1]).toBeGreaterThan(priorFor(list, 100, 'D').mu[1] + 0.5);
  });
  it('저장된 모델에도 경기마다 자기를 뺀 값이 있다', () => {
    const keys = Object.keys(MODEL.priors);
    expect(keys).toHaveLength(MODEL.races);
    for (const k of keys) expect(MODEL.fold[k]).toBeLessThan(MODEL.folds.length);
    const known = { ...race, sessionKey: Number(keys[0]) };
    expect(learnedFor(known).prior.mu).toBe(MODEL.priors[keys[0]]);
    expect(paramsFor(known)).toBe(MODEL.folds[MODEL.fold[keys[0]]]);
    expect(paramsFor(race)).toBe(MODEL.full);
  });
  it('드라이버 하나를 뺀 증거는 처음부터 빼고 센 것과 같다', () => {
    const e = evidence(poolLaps(race).laps, VAGUE), d = [...e.parts.keys()][0], rest = without(e, d);
    expect(rest.parts.has(d)).toBe(false);
    expect(rest.G[3][3]).toBeCloseTo(e.G[3][3] - e.parts.get(d)!.G[3][3], 6);
    expect(combine(VAGUE, rest).cov[1][1]).toBeGreaterThan(combine(VAGUE, e).cov[1][1]);
  });
  it('안 쓴 하드만 추정하고, 추정이라고 알린다', () => {
    const fit = fitTyres(race, learnedFor(race)), m = (fit as { model: TyreModel }).model, d = race.drivers[4], stop = d.pits[0];
    expect(m.compounds).toEqual(['SOFT', 'MEDIUM', 'HARD']); expect(m.guessed).toEqual(['HARD']);
    const hard = simulate(race, d, stop, m, { compound: 'HARD', lap: stop.lap }), medium = simulate(race, d, stop, m, { compound: 'MEDIUM', lap: stop.lap });
    if (!hard.ok || !medium.ok) throw new Error('계산되지 않음');
    expect(hard.outcome.estimate).toHaveLength(1); expect(medium.outcome.estimate).toHaveLength(0);
    expect(hard.outcome.high - hard.outcome.low).toBeGreaterThan(medium.outcome.high - medium.outcome.low);
  });
  it('써 본 것보다 오래 쓰면 추정으로 알리고, 1.5배를 넘으면 계산하지 않는다', () => {
    const m = (fitTyres(race, learnedFor(race)) as { model: TyreModel }).model, d = race.drivers[4], stop = d.pits[0], need = tyreLaps(d)[1].to - stop.lap - 1;
    const go = (max: number) => simulate(race, d, stop, { ...m, maxAge: { ...m.maxAge, MEDIUM: max } }, { compound: 'MEDIUM', lap: stop.lap });
    const near = go(Math.ceil(need / 1.4)), far = go(Math.floor(need / 1.7));
    expect(near.ok && near.outcome.estimate.join()).toMatch('추정'); expect(far.ok).toBe(false);
  });
});

describe('남은 레이스 예측', () => {
  const prior = learnedFor(race).prior, grid = gridAt(race, 20, prior)!;
  const calm: SimParams = { ...MODEL.full, dnf: 0, sc: { ...MODEL.full.sc, rate: 0 } };
  it('확률의 합은 1이고, 같은 입력이면 결과가 같다', () => {
    const a = simulateRace(grid, MODEL.full, { kind: 'none' }, 300, 5), b = simulateRace(grid, MODEL.full, { kind: 'none' }, 300, 5);
    for (const c of grid.cars) expect(sum(a.places.get(c.number)!) + a.out.get(c.number)!).toBeCloseTo(1, 6);
    for (let q = 0; q < grid.cars.length; q++) expect(sum(grid.cars.map(c => a.places.get(c.number)![q]))).toBeLessThanOrEqual(1 + 1e-9);
    expect([...a.places]).toEqual([...b.places]);
  });
  it('고른 랩 뒤에 실제로 일어난 일은 보지 않는다', () => {
    const later = { ...race, drivers: race.drivers.map((d, i) => ({ ...d, laps: d.laps.map(l => (l.n > 21 ? { ...l, time: l.time! + (i ? 0 : 9), start: l.start + 500 } : l)), result: d.result && { ...d.result, position: 20 - i } })) };
    expect(gridAt(later, 20, prior)).toEqual(grid);
  });
  it('빠른 차일수록 우승 확률이 높고, 추월이 어려우면 앞자리가 유리하다', () => {
    const cars = grid.cars.map((c, i) => ({ ...c, time: 1000 + i * 1.2, pace: i === 1 ? -0.8 : 0, tyre: 1, age: 5, stops: 1, used: 3 })), g = { ...grid, lap: 30, cars };
    const win = (p: number) => simulateRace(g, { ...calm, reserve: 0, stop: { ...calm.stop, green: [-20, 0, 0, 0, 0, 0, 0, 0] }, pass: { base: p, margin: 2, circuits: {} } }, { kind: 'none' }, 400, 3).places.get(cars[1].number)![0];
    expect(win(2)).toBeGreaterThan(0.95); expect(win(-9)).toBeLessThan(0.3);
  });
  it('세이프티카가 나오면 벌어 둔 간격이 사라진다', () => {
    const cars = grid.cars.map((c, i) => ({ ...c, time: 1000 + (i ? 25 + i : 0), pace: i === 1 ? -0.5 : 0, tyre: 1, age: 5, stops: 1, used: 3 })), g = { ...grid, lap: 30, cars }, still = [-20, 0, 0, 0, 0, 0, 0, 0], p = { ...calm, reserve: 0, stop: { green: still, sc: still, together: 0 } };
    const win = (kind: 'none' | 'sc') => simulateRace(g, p, kind === 'sc' ? { kind, lap: 32 } : { kind }, 400, 3).places.get(cars[0].number)![0];
    expect(win('none')).toBeGreaterThan(0.95); expect(win('sc')).toBeLessThan(win('none') - 0.2);
  });
  it('함께 움직이는 정도를 더해도 평균 확률은 거의 그대로다', () => {
    let s = 0, w = 0; for (let z = -5; z <= 5; z += 0.05) { const q = Math.exp(-z * z / 2); s += q * jointly([0.8], [1], 2, z); w += q; }
    expect(s / w).toBeCloseTo(1 / (1 + Math.exp(-0.8)), 1);
  });
  it('예측할 수 없는 때를 알려 준다', () => {
    expect(startError(race, 20)).toBeNull();
    expect(startError(race, 3)).toMatch('8랩'); expect(startError(race, 49)).toMatch('적습니다');
    expect(startError({ ...race, hasPits: false }, 20)).toMatch('피트 기록'); expect(startError(synthetic({ wet: true }), 20)).toMatch('비가 온');
  });
  it('화면에 적는 과거 성적은 단순한 예측보다 낫다', () => {
    expect(past.error).toBeLessThan(past.stay); expect(past.sc.error).toBeLessThan(past.sc.stay);
    for (const [said, was, n] of past.bins) if (n > 200) expect(Math.abs(said - was)).toBeLessThan(0.1);
  });
});
