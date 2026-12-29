import type { Series } from '../../shared/series.ts';

/** 이보다 길게 비면 위치를 지어내지 않는다. */
export const MAX_GAP_MS = 5000;

/** a[i] <= v 인 마지막 i. 없으면 -1 */
export function lastAtOrBefore(a: ArrayLike<number>, v: number): number {
  let lo = 0, hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= v) lo = m + 1; else hi = m; }
  return lo - 1;
}

/** 시각 t(초)의 좌표. 앞뒤 표본의 속도를 이용한 3차 곡선으로 잇는다. */
export function positionAt(s: Series, seconds: number): [number, number] | null {
  const t = seconds * 1000, { t: T, cols: [X, Y] } = s;
  const i = lastAtOrBefore(T, t);
  if (i < 0) return null;
  if (T[i] === t) return [X[i], Y[i]];
  if (i === T.length - 1) return t - T[i] <= MAX_GAP_MS ? [X[i], Y[i]] : null;
  const j = i + 1, h = T[j] - T[i];
  if (h > MAX_GAP_MS) return null;
  const u = (t - T[i]) / h;
  const p = i > 0 && T[i] - T[i - 1] <= 2000 ? i - 1 : i;
  const n = j < T.length - 1 && T[j + 1] - T[j] <= 2000 ? j + 1 : j;
  const at = (V: Int32Array) => {
    const d = V[j] - V[i];
    // 멈춰 있는 차가 앞뒤로 출렁이지 않게 한다.
    if (Math.abs(d) < 5) return V[i] + d * u;
    const m0 = ((V[j] - V[p]) / (T[j] - T[p])) * h, m1 = ((V[n] - V[i]) / (T[n] - T[i])) * h;
    const u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * V[i] + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * V[j] + (u3 - u2) * m1;
  };
  return [at(X), at(Y)];
}
