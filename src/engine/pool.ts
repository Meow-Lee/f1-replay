import type { Race } from '../../shared/types.ts';
import { ORDER, cleanLaps, median, solve } from './strategy.ts';

/**
 * 여러 경기를 묶은 타이어 모델. 값은 모두 한 랩이 90초인 서킷 기준이다.
 * [연료, 미디엄−소프트, 하드−소프트, 소프트 마모, 미디엄 마모, 하드 마모]
 */
export const SIZE = 6;
export interface Prior { mu: number[]; cov: number[][] }
export interface PoolLap { d: number; stint: number; n: number; j: number; age: number; time: number }
export interface Evidence { G: number[][]; h: number[]; /** 드라이버마다의 몫 */ parts: Map<number, { G: number[][]; h: number[] }> }

const matrix = (n: number, f: (i: number, j: number) => number) => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => f(i, j)));
export const inverse = (A: number[][]): number[][] => { const cols = A.map((_, j) => solve(A, A.map((_, i) => (i === j ? 1 : 0)))); return matrix(A.length, (i, j) => (cols[j][i] + cols[i][j]) / 2); };
const times = (A: number[][], v: number[]) => A.map(r => r.reduce((s, x, i) => s + x * v[i], 0));

export function poolRow(n: number, j: number, age: number): number[] {
  const x = [n, 0, 0, 0, 0, 0];
  if (j) x[j] = 1;
  x[3 + j] = age;
  return x;
}
export const predict = (b: number[], l: { n: number; j: number; age: number }) => b[0] * l.n + (l.j ? b[l.j] : 0) + b[3 + l.j] * l.age;

/** 한 경기의 정상 랩을 90초 기준으로 바꾼다. scale을 곱하면 90초 기준이 된다. */
export function poolLaps(race: Race): { laps: PoolLap[]; scale: number } {
  const { laps, compounds } = cleanLaps(race, 1);
  if (!laps.length) return { laps: [], scale: 1 };
  const scale = 90 / median(laps.map(l => l.time));
  return { scale, laps: laps.map(l => ({ ...l, j: ORDER.indexOf(compounds[l.j]), time: l.time * scale })) };
}

export const drivers = (laps: PoolLap[]) => { const m = new Map<number, PoolLap[]>(); for (const l of laps) { const g = m.get(l.d); if (g) g.push(l); else m.set(l.d, [l]); } return m; };

/** 같은 스틴트의 랩은 서로 닮아 독립이 아니므로 증거를 이만큼 낮춰 잡는다. */
const DEPENDENCE = 12;

const sum = (list: { G: number[][]; h: number[] }[]) => ({ G: matrix(SIZE, (i, j) => list.reduce((s, x) => s + x.G[i][j], 0)), h: Array.from({ length: SIZE }, (_, i) => list.reduce((s, x) => s + x.h[i], 0)) });
/** 한 드라이버를 뺀 증거 */
export const without = (e: Evidence, d: number): Evidence => { const parts = new Map([...e.parts].filter(([k]) => k !== d)); return { ...sum([...parts.values()]), parts }; };

/** 드라이버 속도를 뺀 정규방정식. 튀는 랩은 가볍게 본다. */
export function evidence(laps: PoolLap[], start: Prior): Evidence {
  const entries = [...drivers(laps)].filter(([, g]) => g.length >= 8), groups = entries.map(e => e[1]), P = inverse(start.cov), Pm = times(P, start.mu);
  let b = start.mu, s2 = 0.1, out: Evidence = { G: matrix(SIZE, () => 0), h: new Array<number>(SIZE).fill(0), parts: new Map() };
  if (!groups.length) return out;
  for (let it = 0; it < 4; it++) {
    const residual = groups.map(g => { const r = g.map(l => l.time - predict(b, l)), m = median(r); return r.map(v => v - m); });
    const s = 1.48 * median(residual.flat().map(Math.abs)) + 1e-6;
    s2 = s * s;
    const parts = new Map<number, { G: number[][]; h: number[] }>();
    groups.forEach((g, q) => {
      const G = matrix(SIZE, () => 0), h = new Array<number>(SIZE).fill(0);
      const w = residual[q].map(e => 1 / Math.max(1, Math.abs(e) / (1.5 * s))), sw = w.reduce((a, c) => a + c, 0), X = g.map(l => poolRow(l.n, l.j, l.age));
      const mx = Array.from({ length: SIZE }, (_, c) => X.reduce((t, x, i) => t + w[i] * x[c], 0) / sw), my = g.reduce((t, l, i) => t + w[i] * l.time, 0) / sw;
      X.forEach((x, i) => { for (let a = 0; a < SIZE; a++) { const u = (w[i] * (x[a] - mx[a])) / (s2 * DEPENDENCE); h[a] += u * (g[i].time - my); for (let c = 0; c < SIZE; c++) G[a][c] += u * (x[c] - mx[c]); } });
      parts.set(entries[q][0], { G, h });
    });
    out = { ...sum([...parts.values()]), parts };
    b = solve(matrix(SIZE, (i, j) => out.G[i][j] + P[i][j]), out.h.map((v, i) => v + Pm[i]));
  }
  return out;
}

/** 미리 아는 값(prior)과 그 경기의 증거를 합친다. */
export function combine(p: Prior, e: Pick<Evidence, 'G' | 'h'>): Prior {
  const P = inverse(p.cov), cov = inverse(matrix(SIZE, (i, j) => P[i][j] + e.G[i][j]));
  return { mu: times(cov, times(P, p.mu).map((v, i) => v + e.h[i])), cov };
}

/** 대략 아는 값. 여러 경기를 맞추기 시작할 때만 쓴다. */
export const VAGUE: Prior = { mu: [-0.05, 0.3, 0.6, 0.08, 0.05, 0.03], cov: matrix(SIZE, (i, j) => (i === j ? [0.05, 0.6, 0.6, 0.08, 0.08, 0.08][i] ** 2 : 0)) };

/** 경기들의 평균과 경기 사이 편차(EM) */
export function pool(list: Evidence[], weights: number[] = list.map(() => 1), rounds = 25): Prior {
  let p: Prior = VAGUE;
  const total = weights.reduce((a, b) => a + b, 0);
  for (let it = 0; it < rounds; it++) {
    const each = list.map(e => combine(p, e));
    const mu = Array.from({ length: SIZE }, (_, i) => each.reduce((s, x, k) => s + weights[k] * x.mu[i], 0) / total);
    p = { mu, cov: matrix(SIZE, (i, j) => each.reduce((s, x, k) => s + weights[k] * (x.cov[i][j] + (x.mu[i] - mu[i]) * (x.mu[j] - mu[j])), 0) / total + (i === j ? 1e-8 : 0)) };
  }
  return p;
}

/** 같은 서킷에서 본 값 쪽으로 옮긴다. 경기가 많을수록 더 믿는다. */
export function towards(p: Prior, same: Evidence[], trust = 1): Prior {
  if (!same.length) return p;
  const each = same.map(e => combine(p, e).mu), share = same.length / (same.length + trust);
  return { mu: p.mu.map((m, i) => m + share * (each.reduce((s, x) => s + x[i], 0) / same.length - m)), cov: p.cov };
}
