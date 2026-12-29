import { describe, expect, it } from 'vitest';
import { georeference, loadCircuits, toWorld } from '../server/georef.ts';
import { apply, invert, multiply, tilesFor } from '../src/engine/tiles.ts';
import type { Matrix } from '../src/engine/tiles.ts';

type P = [number, number];
const EARTH = 40_075_016.686;
/** 실제 서킷을 F1 기록처럼 0.1m 단위의 임의 원점 좌표로 바꾼다. */
function record(name: string, degrees: number, start: number) {
  const c = loadCircuits().find(x => x.name.includes(name))!, [lon0, lat0] = c.points[0], w0 = toWorld([lon0, lat0]);
  const m = EARTH * Math.cos((lat0 * Math.PI) / 180) * 10, a = (degrees * Math.PI) / 180;
  const pts = c.points.slice(0, -1).map((p): P => {
    const w = toWorld(p), x = (w[0] - w0[0]) * m, y = -(w[1] - w0[1]) * m;
    return [x * Math.cos(a) - y * Math.sin(a) + 1234, x * Math.sin(a) + y * Math.cos(a) - 567];
  });
  return { c, line: [...pts.slice(start), ...pts.slice(0, start)] };
}

describe('지도 맞춤', () => {
  it('돌리고 옮긴 트랙을 제자리로 되돌린다', () => {
    const { c, line } = record('Spa', 2, 20), g = georeference(line)!;
    expect(g.circuit).toContain('Spa');
    expect(g.error).toBeLessThan(1);
    const meters = EARTH * Math.cos((50.44 * Math.PI) / 180);
    line.forEach((p, i) => {
      const got = apply(g.m as Matrix, ...p), want = toWorld(c.points[(i + 20) % (c.points.length - 1)]);
      expect(Math.hypot(got[0] - want[0], got[1] - want[1]) * meters).toBeLessThan(5);
    });
  });
  it('반대 방향으로 기록된 트랙도 맞춘다', () => { expect(georeference([...record('Monza', -1, 5).line].reverse())?.circuit).toContain('Monza'); });
  it('다른 모양이나 지나친 회전은 받아들이지 않는다', () => {
    const circle = Array.from({ length: 200 }, (_, i): P => [Math.cos(i / 31.83) * 8000, Math.sin(i / 31.83) * 8000]);
    expect(georeference(circle)).toBeNull();
    expect(georeference(record('Spa', 40, 0).line)).toBeNull();
    expect(georeference([])).toBeNull();
  });
});

describe('지도 조각', () => {
  const geo: Matrix = [1e-9, 0, 0, -1e-9, 0.52, 0.34];
  const turned = (deg: number): Matrix => { const a = (deg * Math.PI) / 180, k = 0.015; return [Math.cos(a) * k, -Math.sin(a) * k, -Math.sin(a) * k, -Math.cos(a) * k, 400, 300]; };
  it('역변환', () => { const m = turned(33), id = multiply(m, invert(m)); [1, 0, 0, 1, 0, 0].forEach((v, i) => expect(id[i]).toBeCloseTo(v, 9)); });
  it.each([0, 45, 137, 280])('%i도 돌아간 화면을 빈틈없이 덮는다', deg => {
    const tiles = tilesFor(turned(deg), geo, 800, 600, 1);
    expect(tiles.length).toBeLessThan(80);
    for (let x = 0; x <= 800; x += 40) for (let y = 0; y <= 600; y += 40)
      expect(tiles.some(t => { const [u, v] = apply(invert(t.matrix), x, y); return u >= -1e-3 && u <= 256.001 && v >= -1e-3 && v <= 256.001; })).toBe(true);
  });
  it('조각이 화면에서 흐려질 만큼 늘어나지 않는다', () => {
    for (const dpr of [1, 2]) { const m = tilesFor(turned(10), geo, 800, 600, dpr)[0].matrix; expect(Math.hypot(m[0], m[1]) * dpr).toBeLessThan(1.25); }
  });
});
