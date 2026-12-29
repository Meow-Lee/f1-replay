import { describe, expect, it } from 'vitest';
import { addPitReasons } from '../server/pit-reason.ts';
import type { Driver, Lap, Period, Pit } from '../shared/types.ts';
import { PARTS, carOf, centre, facing, meshOf, projectCar, projector } from '../src/engine/car3d.ts';
import { findings, troubles } from '../src/engine/damage.ts';
import type { TimedCall } from '../src/engine/radio.ts';
import { fitTyres, ghostLine, lapChoices, paceDrop, simulate, tyresKnown } from '../src/engine/strategy.ts';
import type { TyreModel } from '../src/engine/strategy.ts';

import { pit, synthetic } from './synthetic.ts';

const car = (number: number, code: string, pits: Pit[], stints: Driver['stints'] = []) => ({ number, code, pits, stints, laps: [] as Lap[] }) as unknown as Driver;

describe('피트인 이유', () => {
  const run = (p: Pit[], messages: [number, string][] = [], periods: Period[] = [], stints: Driver['stints'] = []) => {
    const d = car(55, 'SAI', p, stints), rest = [1, 2, 3, 4, 5].map(n => car(n, `X0${n}`, [pit(5000)]));
    addPitReasons([d, ...rest], messages.map(([t, message]) => ({ t, row: { message } })), periods);
    return d.pits.map(q => q.reasons.map(r => r.kind));
  };
  it('단서가 없으면 비워 둔다', () => expect(run([pit(1000)])).toEqual([[]]));
  it('뒤늦게 알려진 페널티 이행은 그만큼 멈춘 스톱에 붙고, 긴 정차로 보지 않는다', () => {
    const served: [number, string][] = [[1400, 'FIA STEWARDS: PENALTY SERVED - 5 SECOND TIME PENALTY FOR CAR 55 (SAI) - CAUSING A COLLISION']];
    expect(run([pit(1000, { stop: 8.6 }), pit(1200, { stop: null })], served)).toEqual([['penalty'], []]);
  });
  it('다른 차의 기록과 섞지 않는다', () => expect(run([pit(1000)], [[900, 'TURN 2 INCIDENT INVOLVING CARS 5 (BOR) AND 81 (PIA) NOTED - CAUSING A COLLISION']])).toEqual([[]]));
  it('충돌 뒤 긴 정차', () => expect(run([pit(1000, { stop: 12 })], [[900, 'TURN 2 INCIDENT INVOLVING CARS 55 (SAI) AND 81 (PIA) NOTED - CAUSING A COLLISION']])).toEqual([['contact', 'long']]));
  it('한참 전의 충돌은 연결하지 않는다', () => expect(run([pit(1000)], [[300, 'TURN 2 INCIDENT INVOLVING CARS 55 (SAI) AND 81 (PIA) NOTED - CAUSING A COLLISION']])).toEqual([[]]));
  it('정차 시간이 없으면 긴 정차를 판단하지 않는다', () => expect(run([pit(1000, { stop: null, lane: 60 })])).toEqual([[]]));
  it('적기 중의 정차는 길어도 긴 정차가 아니다', () => expect(run([pit(1000, { stop: 900 })], [], [{ kind: 'red', from: 990, to: 2000 }])).toEqual([['red']]));
  it('세이프티카와 날씨', () => {
    const stints = [{ from: 1, to: 10, compound: 'MEDIUM', ageAtStart: 0 }, { from: 11, to: 20, compound: 'INTERMEDIATE', ageAtStart: 0 }];
    expect(run([pit(1000)], [], [{ kind: 'sc', from: 900, to: 1100 }], stints)).toEqual([['sc', 'weather']]);
  });
});

describe('차체 상태', () => {
  const reasons = (...kinds: Pit['reasons'][number]['kind'][]) => pit(0, { reasons: kinds.map(kind => ({ kind, note: kind })) });
  it('근거가 없으면 파손을 표시하지 않는다', () => {
    expect(findings(reasons(), [])).toEqual([]);
    expect(findings(reasons('contact', 'penalty', 'sc'), [])).toEqual([]);
  });
  it('피트스톱과 이어지지 않은 이상은 따로, 지금까지 나온 것만 모은다', () => {
    const c = (t: number, driver = 4) => ({ t, driver, part: 'engine', ko: '출력이 없어' }) as TimedCall, calls = [c(100), c(980), c(1500), c(300, 7)];
    expect(troubles([pit(1000)], 4, calls, 1200).map(x => x.t)).toEqual([100]);
    expect(troubles([pit(1000)], 4, calls, 2000).map(x => x.t)).toEqual([100, 1500]);
  });
  it('근거의 세기에 따라 확인, 추정, 부위 모름으로 나눈다', () => {
    expect(findings(reasons('contact', 'long'), [])).toMatchObject([{ part: 'frontWing', level: 'likely' }]);
    expect(findings(reasons('long'), [])).toMatchObject([{ part: null, level: 'unknown' }]);
    expect(findings(reasons('contact', 'long'), [{ part: 'floor', ko: '바닥이 부서졌어' } as TimedCall])).toMatchObject([{ part: 'floor', level: 'confirmed' }]);
  });
});

/** 규칙대로 달리는 가상 경기: 소프트가 0.8초 빠르지만 랩당 0.1초 더 닳는다. */
describe('타이어 가정 예측', () => {
  const race = synthetic(), fit = fitTyres(race), m = (fit as { model: TyreModel }).model;
  const d = race.drivers[4], stop = d.pits[0], n = stop.lap;
  const go = (compound: string, lap = n, r = race) => simulate(r, r.drivers[4], r.drivers[4].pits[0], m, { compound, lap });
  const outcome = (compound: string, lap = n) => { const r = go(compound, lap); if (!r.ok) throw new Error(r.why); return r.outcome; };

  it('타이어 속도와 마모, 피트 손실을 되찾는다', () => {
    expect(fit.ok).toBe(true);
    expect(m.compounds).toEqual(['SOFT', 'MEDIUM']);
    expect(m.beta[1]).toBeCloseTo(0.8, 0);
    expect(m.beta[2] - m.beta[3]).toBeCloseTo(0.1, 1);
    expect(m.pitLoss).toBeGreaterThan(18); expect(m.pitLoss).toBeLessThan(22);
    expect(m.coverage).toBeGreaterThanOrEqual(0.7);
  });
  it('가정이 실제와 같으면 차이가 없다', () => expect(outcome('SOFT')).toMatchObject({ diff: 0, low: 0, high: 0 }));
  it('다른 타이어의 차이를 맞힌다', () => {
    // 27랩: 미디엄은 매 랩 0.8초 느리지만 마모가 0.1초씩 적다.
    const laps = 50 - n, real = laps * 0.8 - 0.1 * (laps * (laps - 1)) / 2, o = outcome('MEDIUM');
    expect(o.diff).toBeGreaterThan(real - 4); expect(o.diff).toBeLessThan(real + 4);
    expect(o.low).toBeLessThan(real); expect(o.high).toBeGreaterThan(real);
    expect(o.illegal).toBe(true);
    expect(o.best!).toBeLessThanOrEqual(o.worst!);
  });
  it('피트 랩을 옮기면 그사이만 피트 손실만큼 벌어지고, 두 스톱이 지나면 사라진다', () => {
    const o = outcome('SOFT', n - 4), at = (x: number) => o.laps.find(l => l.n === x)!.diff;
    expect(at(n - 2)).toBeGreaterThan(15);
    expect(Math.abs(o.diff)).toBeLessThan(10);
    expect(lapChoices(race, d, stop)).toContain(n - 4);
  });
  it('그 타이어로 달려 본 적 없는 거리는 예측하지 않는다', () => expect(simulate(race, race.drivers[0], race.drivers[0].pits[0], { ...m, maxAge: { SOFT: 10, MEDIUM: 10 } }, { compound: 'MEDIUM', lap: 15 }).ok).toBe(false));
  it('비 오는 경기는 예측하지 않는다', () => expect(fitTyres(synthetic({ wet: true })).ok).toBe(false));
  it('이후 세이프티카가 나오면 그 앞까지만 보고 순위를 말하지 않는다', () => {
    const cut = d.laps[39].start + 10, r = go('MEDIUM', n, synthetic({ periods: [{ kind: 'sc', from: cut, to: cut + 300 }] }));
    expect(r.ok && r.outcome).toMatchObject({ until: { lap: 39, why: 'neutral' }, actual: null, best: null });
  });
  it('피트와 타이어 기록이 어긋난 드라이버는 쓰지 않는다', () => {
    const odd = { ...d, stints: [{ ...d.stints[0], to: 1 }, { ...d.stints[1], from: 2 }] };
    expect([tyresKnown(d), tyresKnown(odd)]).toEqual([true, false]);
  });
  it('일부러 늦춘 직전 랩을 알아낸다', () => {
    const slow = { ...d, laps: d.laps.map(l => (l.n >= n - 3 && l.n < n ? { ...l, time: l.time! + 2 } : l)) };
    expect(paceDrop(race, d, stop, m)!).toBeLessThan(0.3);
    expect(paceDrop(race, slow, stop, m)!).toBeGreaterThan(1.5);
  });
  it('가상 차량은 갈라지는 랩부터 차이만큼 떨어져 달린다', () => {
    const o = outcome('MEDIUM'), at = ghostLine(d, o, stop, { compound: 'MEDIUM', lap: n }), end = d.laps[48].start;
    expect(at(d.laps[n - 2].start)).toBeNull();
    expect(at(end + o.laps.find(l => l.n === 48)!.diff)).toBeCloseTo(end, 3);
    let last = 0; for (let t = d.laps[n].start + 1; t < d.laps[47].start; t += 7) { const v = at(t)!; expect(v).toBeGreaterThan(last); last = v; }
  });
});

describe.each([2024, 2026])('3D 차량 %i', year => {
  const car = carOf(year), points = car.faces.flatMap(f => f.points);
  it('규정의 치수를 지킨다', () => {
    const range = (i: number, q = points) => { let a = 9, b = -9; for (const p of q) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); } return [a, b]; };
    const [base, width] = year >= 2026 ? [3.4, 1.9] : [3.6, 2];
    expect(centre(car, 'wheelFL')[0] - centre(car, 'wheelRL')[0]).toBeCloseTo(base, 5);
    const [right, left] = range(1); expect(left - right).toBeCloseTo(width, 2);
    const [low, high] = range(2); expect(low).toBeGreaterThanOrEqual(-0.001); expect(high).toBeLessThan(1.02);
    expect(points.flat().every(Number.isFinite)).toBe(true);
  });
  it('어느 방향에서 봐도 화면 안에 들어온다', () => {
    for (let yaw = 0; yaw < 6.3; yaw += 0.3) for (const pitch of [0.05, 0.42, 0.9, 1.45]) for (const [w, h] of [[348, 200], [600, 200]]) {
      const { at } = projector({ yaw, pitch }, w, h);
      for (const p of points) { const [x, y] = at(p); if (x < 0 || y < 0 || x > w || y > h) throw new Error(`${yaw} ${pitch} ${p} ${x} ${y}`); }
    }
  });
  it('먼 면부터 그리고, 위에서 봐도 좌우가 뒤집히지 않는다', () => {
    const view = { yaw: 0, pitch: 1.4 }, faces = projectCar(view, 348, 200, car.faces), { at } = projector(view, 348, 200);
    expect(faces.every((f, i) => !i || f.depth >= faces[i - 1].depth)).toBe(true);
    // 앞이 왼쪽을 향하면 차의 왼쪽은 화면 아래쪽이다.
    expect(at(centre(car, 'frontWing'))[0]).toBeLessThan(at(centre(car, 'rearWing'))[0]);
    expect(at(centre(car, 'wheelFL'))[1]).toBeGreaterThan(at(centre(car, 'wheelFR'))[1]);
  });
  it('부위 쪽으로 돌면 그 부위가 앞에 온다', () => {
    for (const p of ['frontWing', 'rearWing', 'wheelFL', 'wheelFR', 'wheelRL', 'wheelRR'] as const) {
      const faces = projectCar(facing(car, p), 348, 200, car.faces), mean = (q: typeof faces) => q.reduce((s, f) => s + f.depth, 0) / q.length;
      expect(mean(faces.filter(f => f.part === p)), p).toBeGreaterThan(mean(faces));
    }
    expect(new Set(car.faces.map(f => f.part))).toEqual(new Set(PARTS));
  });
  it('바퀴와 차체의 면이 바깥을 향한다', () => {
    const { triangles: t, lines } = meshOf(car), hub = { wheelFL: 1, wheelFR: -1, wheelRL: 1, wheelRR: -1 };
    expect([...t, ...lines].every(Number.isFinite)).toBe(true);
    for (const [part, side] of Object.entries(hub)) {
      const [x, , z] = centre(car, part as 'wheelFL'), id = PARTS.indexOf(part as 'wheelFL'); let tread = 0, face = 0;
      for (let i = 0; i < t.length; i += 9) if (t[i + 6] === id) {
        const r = Math.hypot(t[i] - x, t[i + 2] - z);
        if (r > 0.35) tread += (t[i] - x) * t[i + 3] + (t[i + 2] - z) * t[i + 5];
        else if (Math.abs(t[i + 1]) > (year >= 2026 ? 0.9 : 0.95)) face += t[i + 4] * side;
      }
      expect(tread, part).toBeGreaterThan(0); expect(face, part).toBeGreaterThan(0);
    }
  });
});
