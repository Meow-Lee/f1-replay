/** 캔버스와 같은 순서의 변환: x' = a·x + c·y + e, y' = b·x + d·y + f */
export type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number];

export const apply = (m: Matrix, x: number, y: number): [number, number] => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
/** 먼저 n, 그다음 m */
export const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];
export function invert(m: Matrix): Matrix {
  const d = m[0] * m[3] - m[1] * m[2];
  return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d];
}

export const TILE = 256;
export interface Tile { z: number; x: number; y: number; /** 조각의 픽셀 → 화면 */ matrix: Matrix }

/** 화면을 덮는 데 필요한 지도 조각. screen은 트랙→화면, geo는 트랙→지도(0~1) 변환. */
export function tilesFor(screen: Matrix, geo: Matrix, width: number, height: number, dpr: number, maxZoom = 18): Tile[] {
  const toScreen = multiply(screen, invert(geo)), toWorld = invert(toScreen);
  const pixels = Math.sqrt(Math.abs(toScreen[0] * toScreen[3] - toScreen[1] * toScreen[2])) * dpr;
  const z = Math.max(0, Math.min(maxZoom, Math.ceil(Math.log2(pixels / TILE) - 0.25))), n = 2 ** z;
  const corners = [[0, 0], [width, 0], [0, height], [width, height]].map(([x, y]) => apply(toWorld, x, y));
  const range = (k: 0 | 1) => { const v = corners.map(c => c[k] * n); return [Math.max(0, Math.floor(Math.min(...v))), Math.min(n - 1, Math.floor(Math.max(...v)))]; };
  const [x0, x1] = range(0), [y0, y1] = range(1), out: Tile[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const matrix = multiply(toScreen, [1 / (n * TILE), 0, 0, 1 / (n * TILE), x / n, y / n]);
    // 지도가 돌아가 있으면 네모 범위의 모서리 조각은 화면 밖이다.
    const q = [[0, 0], [TILE, 0], [0, TILE], [TILE, TILE]].map(([u, v]) => apply(matrix, u, v)), xs = q.map(p => p[0]), ys = q.map(p => p[1]);
    if (Math.max(...xs) > 0 && Math.min(...xs) < width && Math.max(...ys) > 0 && Math.min(...ys) < height) out.push({ z, x, y, matrix });
  }
  return out;
}
