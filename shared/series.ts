/**
 * 드라이버별 시계열을 담는 바이너리 형식.
 * [magic u32][드라이버 수 u32][열 수 u32] [번호 u32, 표본 수 u32]… 다음에
 * 드라이버마다 시각(ms) Int32 열, 값 Int32 열들이 이어진다.
 */
const MAGIC = 0x46315231;

export interface Series { number: number; t: Int32Array; cols: Int32Array[] }

export const MISSING = -1;

export function encodeSeries(list: Series[], cols: number): ArrayBuffer {
  const samples = list.reduce((n, s) => n + s.t.length, 0);
  const out = new Int32Array(3 + list.length * 2 + samples * (cols + 1));
  out.set([MAGIC, list.length, cols]);
  let p = 3;
  for (const s of list) { out[p++] = s.number; out[p++] = s.t.length; }
  for (const s of list) {
    if (s.cols.length !== cols || s.cols.some(c => c.length !== s.t.length)) throw new Error('열 길이가 맞지 않습니다');
    for (const c of [s.t, ...s.cols]) { out.set(c, p); p += c.length; }
  }
  return out.buffer;
}

export function decodeSeries(buf: ArrayBuffer): Map<number, Series> {
  if (buf.byteLength < 12 || buf.byteLength % 4) throw new Error('손상된 데이터 파일입니다');
  const a = new Int32Array(buf);
  if (a[0] !== MAGIC) throw new Error('알 수 없는 데이터 형식입니다');
  const count = a[1], cols = a[2];
  let p = 3 + count * 2;
  const out = new Map<number, Series>();
  for (let i = 0; i < count; i++) {
    const number = a[3 + i * 2], n = a[4 + i * 2];
    if (p + n * (cols + 1) > a.length) throw new Error('데이터 파일이 잘렸습니다');
    const take = () => { const c = a.subarray(p, p + n); p += n; return c; };
    out.set(number, { number, t: take(), cols: Array.from({ length: cols }, take) });
  }
  return out;
}
