import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Geo } from '../shared/types.ts';

type P = [number, number];
const EARTH = 40_075_016.686;
const N = 240;

/** 경위도 → 웹 지도 좌표 (0~1, 아래로 갈수록 y가 커진다) */
export const toWorld = ([lon, lat]: P): P => {
  const s = Math.sin((lat * Math.PI) / 180);
  return [lon / 360 + 0.5, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
};

export interface Circuit { name: string; points: P[] }
let known: Circuit[] | null = null;
/** bacinger/f1-circuits (MIT)의 서킷 중심선 */
export function loadCircuits(): Circuit[] {
  return known ??= JSON.parse(readFileSync(join(import.meta.dirname, 'circuits.geojson'), 'utf8')).features
    .map((f: any) => ({ name: f.properties.Name, points: f.geometry.coordinates }));
}

const same = (a: P, b: P) => a[0] === b[0] && a[1] === b[1];
function closed(p: P[]): P[] { return same(p[0], p[p.length - 1]) ? p : [...p, p[0]]; }

function resample(line: P[], n: number): { pts: P[]; length: number } {
  const p = closed(line), d = [0];
  for (let i = 1; i < p.length; i++) d.push(d[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  const length = d[d.length - 1], pts: P[] = [];
  for (let k = 0, i = 0; k < n; k++) {
    const t = (length * k) / n;
    while (d[i + 1] < t) i++;
    const u = (t - d[i]) / (d[i + 1] - d[i] || 1);
    pts.push([p[i][0] + (p[i + 1][0] - p[i][0]) * u, p[i][1] + (p[i + 1][1] - p[i][1]) * u]);
  }
  return { pts, length };
}

interface Fit { a: number; b: number; cx: number; cy: number; error: number }
/** B ≈ (a+bi)·A + c 를 만족하는 크기·회전·이동 (최소제곱) */
function similarity(A: P[], B: P[]): Fit {
  const n = A.length, m = (p: P[], k: 0 | 1) => p.reduce((s, q) => s + q[k], 0) / n;
  const ax = m(A, 0), ay = m(A, 1), bx = m(B, 0), by = m(B, 1);
  let re = 0, im = 0, v = 0;
  for (let i = 0; i < n; i++) {
    const x = A[i][0] - ax, y = A[i][1] - ay, u = B[i][0] - bx, w = B[i][1] - by;
    re += u * x + w * y; im += w * x - u * y; v += x * x + y * y;
  }
  const a = re / v, b = im / v, cx = bx - (a * ax - b * ay), cy = by - (b * ax + a * ay);
  let e = 0;
  for (let i = 0; i < n; i++) e += (a * A[i][0] - b * A[i][1] + cx - B[i][0]) ** 2 + (b * A[i][0] + a * A[i][1] + cy - B[i][1]) ** 2;
  return { a, b, cx, cy, error: Math.sqrt(e / n) };
}

function nearest(line: P[], x: number, y: number): P {
  let best: P = line[0], d = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [px, py] = line[i - 1], vx = line[i][0] - px, vy = line[i][1] - py;
    const u = Math.max(0, Math.min(1, ((x - px) * vx + (y - py) * vy) / (vx * vx + vy * vy || 1)));
    const qx = px + vx * u, qy = py + vy * u, e = (qx - x) ** 2 + (qy - y) ** 2;
    if (e < d) { d = e; best = [qx, qy]; }
  }
  return best;
}

const plausible = (f: Fit) => { const s = Math.hypot(f.a, f.b); return Math.abs(s - 1) <= 0.02 && Math.abs(Math.atan2(f.b, f.a)) <= (5 * Math.PI) / 180; };

/** 기록된 트랙(0.1m 단위)을 실제 지도에 맞춘다. 믿을 만큼 맞는 서킷이 없으면 null. */
export function georeference(outline: P[], circuits: Circuit[] = loadCircuits()): Geo | null {
  if (outline.length < 10) return null;
  const A = resample(outline.map(([x, y]) => [x / 10, y / 10]), N);
  let best: { fit: Fit; meters: number; name: string } | null = null;
  for (const c of circuits) {
    const lat = c.points.reduce((s, p) => s + p[1], 0) / c.points.length;
    const meters = EARTH * Math.cos((lat * Math.PI) / 180);
    const line = closed(c.points.map(p => { const w = toWorld(p); return [w[0] * meters, -w[1] * meters] as P; }));
    // 큰 수끼리 빼며 정밀도를 잃지 않게 원점 근처로 옮긴다.
    const [ox, oy] = line[0], local = line.map(([x, y]) => [x - ox, y - oy] as P);
    const B = resample(local, N);
    if (Math.abs(B.length / A.length - 1) > 0.04) continue;
    for (const pts of [B.pts, [...B.pts].reverse()]) {
      let found: Fit | null = null;
      for (let s = 0; s < N; s++) {
        const f = similarity(A.pts, pts.slice(s).concat(pts.slice(0, s)));
        if (plausible(f) && (!found || f.error < found.error)) found = f;
      }
      if (!found || found.error > 40) continue;
      // 가장 가까운 선 위의 점에 되풀이해 맞춰 다듬는다.
      for (let i = 0; i < 12; i++) {
        const f: Fit = found;
        found = similarity(A.pts, A.pts.map(([x, y]) => nearest(local, f.a * x - f.b * y + f.cx, f.b * x + f.a * y + f.cy)));
      }
      if (plausible(found) && (!best || found.error < best.fit.error)) best = { fit: { ...found, cx: found.cx + ox, cy: found.cy + oy }, meters, name: c.name };
    }
  }
  if (!best || best.fit.error > 15) return null;
  const { fit: f, meters: m } = best, k = 1 / (10 * m);
  return { circuit: best.name, error: Math.round(f.error * 10) / 10, m: [f.a * k, -f.b * k, -f.b * k, -f.a * k, f.cx / m, -f.cy / m] };
}
