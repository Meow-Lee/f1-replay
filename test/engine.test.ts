import { describe, expect, it } from 'vitest';
import { decodeSeries, encodeSeries } from '../shared/series.ts';
import type { Series } from '../shared/series.ts';
import { Clock } from '../src/engine/clock.ts';
import { lastAtOrBefore, positionAt } from '../src/engine/interpolate.ts';
import { clockTime, gapText, lapTime, ticks } from '../src/format.ts';

const series = (t: number[], x: number[], y = x.map(() => 0)): Series => ({ number: 1, t: Int32Array.from(t), cols: [Int32Array.from(x), Int32Array.from(y)] });

describe('위치 보간', () => {
  it('표본 시각에서는 표본 그대로', () => { expect(positionAt(series([0, 250, 500], [0, 100, 300]), 0.25)).toEqual([100, 0]); });
  it('일정한 속도에서는 직선과 같다', () => { expect(positionAt(series([0, 250, 500, 750], [0, 100, 200, 300]), 0.375)![0]).toBeCloseTo(150); });
  it('코너를 직선보다 실제에 가깝게 잇는다', () => {
    const T = Array.from({ length: 13 }, (_, i) => i * 250), at = (ms: number) => [Math.cos(ms / 1000) * 1000, Math.sin(ms / 1000) * 1000];
    const s = series(T, T.map(t => at(t)[0]), T.map(t => at(t)[1])), p = positionAt(s, 1.375)!, e = at(1375), a = at(1250), b = at(1500);
    expect(Math.hypot(p[0] - e[0], p[1] - e[1])).toBeLessThan(Math.hypot((a[0] + b[0]) / 2 - e[0], (a[1] + b[1]) / 2 - e[1]) / 2);
  });
  it('멈춰 있는 차는 움직이지 않는다', () => { expect(positionAt(series([0, 250, 500, 750], [0, 500, 500, 500]), 0.375)).toEqual([500, 0]); });
  it('길게 비거나 기록 밖이면 위치가 없다', () => {
    const s = series([1000, 1250, 9000], [0, 10, 900]);
    expect(positionAt(s, 0.5)).toBeNull(); expect(positionAt(s, 5)).toBeNull(); expect(positionAt(s, 20)).toBeNull();
    expect(positionAt(s, 9.5)).toEqual([900, 0]);
  });
  it('이진 탐색 경계', () => { expect([0, 1, 2, 3, 9].map(v => lastAtOrBefore([1, 3, 5], v))).toEqual([-1, 0, 0, 1, 2]); });
});

describe('바이너리 형식', () => {
  const list = [series([1, 2], [3, 4]), { ...series([5], [-60000]), number: 44 }];
  it('쓰고 읽으면 같다', () => { const m = decodeSeries(encodeSeries(list, 2)); expect([...m.values()]).toEqual(list); });
  it('잘린 파일을 거부한다', () => { expect(() => decodeSeries(encodeSeries(list, 2).slice(0, -4))).toThrow(); expect(() => decodeSeries(new ArrayBuffer(0))).toThrow(); });
});

describe('재생 시계', () => {
  it('배속대로 흐르고 끝에서 멈춘다', () => {
    const c = new Clock(100); c.toggle(); c.setRate(10); c.tick(0.1); expect(c.t).toBeCloseTo(1);
    c.seek(99.5); c.tick(0.1); expect(c.t).toBe(100); expect(c.playing).toBe(false);
    c.toggle(); expect(c.t).toBe(0);
  });
  it('오래 멈췄다 돌아와도 건너뛰지 않는다', () => { const c = new Clock(1e4); c.toggle(); c.tick(600); expect(c.t).toBe(0.25); });
  it('범위 밖 이동을 막는다', () => { const c = new Clock(10); c.seek(-5); expect(c.t).toBe(0); c.seek(99); expect(c.t).toBe(10); c.seek(NaN); expect(c.t).toBe(0); });
});

it('표시 형식', () => {
  expect(lapTime(83.03)).toBe('1:23.030'); expect(lapTime(59.9996)).toBe('1:00.000'); expect(lapTime(null)).toBe('—');
  expect(clockTime(3725)).toBe('1:02:05'); expect(clockTime(-5)).toBe('−0:05');
  expect(gapText(1.5)).toBe('+1.500'); expect(gapText('+2 LAPS')).toBe('+2랩'); expect(gapText(null)).toBe('—');
});
it('눈금', () => { expect(ticks(0, 60)).toEqual([0, 20, 40, 60]); expect(ticks(-1.2, 3)).toEqual([0, 2]); });
