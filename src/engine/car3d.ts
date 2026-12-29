import type { CarPart } from '../../shared/types.ts';

/**
 * 특정 팀이 아닌 일반적인 F1 차. 단위는 m, x는 앞쪽, y는 왼쪽, z는 위쪽이다.
 * 축거, 폭, 날개와 바닥의 자리는 FIA 기술 규정의 참조 부피를 따르고, 그 안의 곡면은 직접 정했다.
 */
export type Vec = [number, number, number];
export type PartId = CarPart | 'body';
export type Material = 'paint' | 'carbon' | 'tyre' | 'band' | 'rim' | 'hub' | 'metal' | 'dark' | 'helmet' | 'visor' | 'light';
export const PARTS: PartId[] = ['body', 'frontWing', 'nose', 'wheelFL', 'wheelFR', 'wheelRL', 'wheelRR', 'floor', 'sidepod', 'engine', 'halo', 'rearWing'];
export const MATERIALS: Material[] = ['paint', 'carbon', 'tyre', 'band', 'rim', 'hub', 'metal', 'dark', 'helmet', 'visor', 'light'];

/** 격자 모양의 곡면. rows[i][j]를 이웃끼리 이어 면을 만든다. */
export interface Patch {
  part: PartId; mat: Material | ((i: number, j: number) => Material); rows: Vec[][];
  /** 각 줄의 끝과 처음이 이어진 닫힌 고리 */
  loop: boolean;
  /** 두께가 없는 판. 양쪽에서 보인다. */
  sheet: boolean;
  /** 설계도에 그을 선: 줄 간격과 칸 간격 */
  ribs: [number, number];
  /** 바깥쪽을 미리 아는 면. 없으면 고리 가운데에서 먼 쪽을 바깥으로 본다. */
  outward?: 1 | -1;
}
export interface Face { part: PartId; mat: Material; points: Vec[] }
export interface Projected { part: PartId; mat: Material; points: [number, number][]; depth: number; /** 보는 쪽을 향한 정도 0~1 */ light: number }
export interface Car { name: string; patches: Patch[]; faces: Face[] }

/** 줄마다 같은 뜻을 가진 숫자들을 부드럽게 잇는다(Catmull-Rom). */
function smooth(rows: number[][], sub: number): number[][] {
  const out: number[][] = [];
  for (let i = 0; i + 1 < rows.length; i++) for (let k = 0; k < sub; k++) {
    const u = k / sub, a = rows[Math.max(0, i - 1)], b = rows[i], c = rows[i + 1], d = rows[Math.min(rows.length - 1, i + 2)];
    out.push(b.map((_, n) => 0.5 * (2 * b[n] + (c[n] - a[n]) * u + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * u * u + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * u ** 3)));
  }
  return [...out, rows.at(-1)!];
}
const mirror = (p: Patch, part = p.part): Patch => ({ ...p, part, rows: p.rows.map(r => r.map(([x, y, z]): Vec => [x, -y, z])) });
const both = (ps: Patch[]) => ps.flatMap(p => [p, mirror(p)]);
const sheet = (part: PartId, mat: Material, rows: Vec[][], ribs: [number, number] = [99, 99]): Patch => ({ part, mat, rows, loop: false, sheet: true, ribs });
/** 고리를 가운데 점으로 막는다. */
function cap(part: PartId, mat: Material, ring: Vec[]): Patch {
  const mid = ring.reduce<Vec>((s, p) => [s[0] + p[0] / ring.length, s[1] + p[1] / ring.length, s[2] + p[2] / ring.length], [0, 0, 0]);
  return { part, mat, rows: [ring, ring.map(() => mid)], loop: true, sheet: true, ribs: [99, 99] };
}

const AROUND = 32;
/** 단면 [x, 가운데 y, 반폭, 바닥 z, 꼭대기 z, 위쪽 폭 비율, 모난 정도, 조종석처럼 위가 파인 깊이] */
type Section = [x: number, y: number, half: number, z0: number, z1: number, top: number, square: number, dip: number];
const rings = (sections: Section[], sub = 5): Vec[][] => smooth(sections, sub).map(([x, cy, half, z0, z1, top, square, dip]) => Array.from({ length: AROUND }, (_, j) => {
  const a = (j / AROUND) * 2 * Math.PI, bend = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / square), u = (bend(Math.sin(a)) + 1) / 2;
  const across = bend(Math.cos(a)), sunk = u > 0.5 ? dip * Math.min(1, Math.max(0, (0.8 - Math.abs(across)) / 0.12)) : 0;
  return [x, cy + across * half * (1 + (top - 1) * u * u * (3 - 2 * u)), z0 + (z1 - z0) * u - sunk];
}));
const skin = (part: PartId, mat: Patch['mat'], rows: Vec[][], ribs: [number, number] = [5, 8]): Patch => ({ part, mat, rows, loop: true, sheet: false, ribs });

/** 두 점 이상을 잇는 관. wide는 앞뒤, tall은 위아래 반지름 */
function pipe(part: PartId, mat: Material, path: Vec[], wide: number, tall = wide, sub = 1, around = 10): Patch {
  const line = sub > 1 ? (smooth(path, sub) as Vec[]) : path;
  const rows = line.map((p, i): Vec[] => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], t = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    const s = unit(Math.abs(t[2]) > 0.95 ? [1, 0, 0] : cross(t, [0, 0, 1])), up = cross(s, t);
    return Array.from({ length: around }, (_, j) => { const q = (j / around) * 2 * Math.PI, c = Math.cos(q) * wide, d = Math.sin(q) * tall; return [p[0] + s[0] * c + up[0] * d, p[1] + s[1] * c + up[1] * d, p[2] + s[2] * c + up[2] * d]; });
  });
  return { part, mat, rows, loop: true, sheet: false, ribs: [99, around / 2] };
}
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: Vec): Vec => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/** 뒤집힌 날개꼴. [y, 앞전 x, 앞전 z, 시위, 받음각(도)] */
type Station = [y: number, x: number, z: number, chord: number, angle: number];
const FOIL = [1, 0.8, 0.55, 0.3, 0.12, 0.03, 0, 0.03, 0.12, 0.3, 0.55, 0.8];
function wing(part: PartId, mat: Material, stations: Station[], sub = 4): Patch[] {
  const rows = smooth(stations, sub).map(([y, x, z, chord, angle]) => FOIL.map((s, k): Vec => {
    const q = (angle * Math.PI) / 180, thick = (k < 6 ? 1 : -1) * 0.3 * (0.2969 * Math.sqrt(s) - 0.126 * s - 0.3516 * s * s + 0.2843 * s ** 3 - 0.1036 * s ** 4), h = (thick - 0.28 * s * (1 - s)) * chord;
    return [x - s * chord * Math.cos(q) + h * Math.sin(q), y, z + s * chord * Math.sin(q) + h * Math.cos(q)];
  }));
  return [{ part, mat, rows, loop: true, sheet: false, ribs: [99, 6] }, cap(part, mat, rows[0]), cap(part, mat, rows.at(-1)!)];
}

/** 축을 중심으로 돌린 바퀴. 옆면의 띠에 타이어 색이 들어간다. side는 바깥쪽(왼쪽 1, 오른쪽 -1) */
function wheel(part: PartId, x: number, outer: number, r: number, tread: number, side: number): Patch[] {
  const N = 40, w = tread + 0.05, turn = (profile: [r: number, inward: number][]): Vec[][] => profile.map(([q, d]) => Array.from({ length: N }, (_, j) => { const a = (j / N) * 2 * Math.PI; return [x + Math.cos(a) * q, side * (outer - d), r + Math.sin(a) * q]; }));
  const body = (mat: Patch['mat'], profile: [number, number][], ribs: [number, number] = [99, 99]): Patch => ({ part, mat, rows: turn(profile), loop: true, sheet: false, ribs, outward: side > 0 ? -1 : 1 });
  return [
    body('tyre', [[0.236, 0.012], [0.262, 0.001], [0.28, 0]]), body('band', [[0.28, 0], [0.306, 0.002]], [1, 99]),
    body('tyre', [[0.306, 0.002], [r - 0.022, 0.012], [r - 0.006, 0.03], [r, 0.06], [r, w / 2], [r, w - 0.06], [r - 0.006, w - 0.03], [r - 0.03, w - 0.008], [0.28, w], [0.236, w - 0.012]], [3, 99]),
    body('rim', [[0.222, 0.022], [0.228, 0.01], [0.236, 0.012]], [1, 99]),
    // 안쪽에서 바깥쪽 순서로 두어야 면의 앞뒤가 타이어와 같다. 바퀴살처럼 보이도록 칸마다 밝기를 다르게 한다.
    body((_, j) => (j % 4 === 0 ? 'rim' : 'hub'), [[0.05, 0.03], [0.13, 0.038], [0.222, 0.022]], [99, 4]),
    body('metal', [[0, 0.002], [0.042, 0.004], [0.05, 0.03]], [1, 99]),
    body('dark', [[0.236, w - 0.012], [0.2, w - 0.04], [0, w - 0.04]]),
  ];
}
function ball(part: PartId, mat: Patch['mat'], c: Vec, r: Vec): Patch {
  const rows = Array.from({ length: 13 }, (_, i) => { const p = (i / 12) * Math.PI; return Array.from({ length: 24 }, (_, j): Vec => { const a = (j / 24) * 2 * Math.PI; return [c[0] + r[0] * Math.sin(p) * Math.cos(a), c[1] + r[1] * Math.sin(p) * Math.sin(a), c[2] + r[2] * Math.cos(p)]; }); });
  return { part, mat, rows, loop: true, sheet: false, ribs: [6, 6] };
}

/** 2023~2025년 규격과 2026년 규격 */
function build(modern: boolean): Car {
  // 축거와 차체 끝(XF -1350 또는 -1250, XR 약 700)이 가운데에 오도록 앞축, 뒤축, 조종석 뒷면을 놓는다.
  const base = modern ? 3.4 : 3.6, F = modern ? 1.435 : 1.465, R = F - base, C = F - (modern ? 1.8 : 1.9);
  const width = modern ? 0.95 : 1, P: Patch[] = [];

  // 노즈와 차체. 한 번에 이어 만들고 앞 격벽에서 나눈다.
  const tip = modern ? 1.2 : 1.27;
  const tub = rings([
    [F + tip, 0, 0.05, 0.155, 0.215, 0.9, 2.2, 0], [F + tip - 0.06, 0, 0.085, 0.14, 0.25, 0.85, 2.3, 0], [F + 0.75, 0, modern ? 0.115 : 0.13, 0.17, modern ? 0.37 : 0.4, 0.8, 2.6, 0],
    [F + 0.1, 0, 0.16, 0.21, 0.54, 0.8, 3, 0], [C + 0.95, 0, 0.225, 0.17, 0.635, 0.82, 3.4, 0], [C + 0.78, 0, 0.27, 0.13, 0.65, 0.88, 3.6, 0.02],
    [C + 0.66, 0, 0.3, 0.1, 0.655, 0.92, 3.8, 0.2], [C + 0.35, 0, 0.36, 0.08, 0.66, 0.92, 4, 0.24], [C + 0.08, 0, 0.375, 0.08, 0.7, 0.86, 4, 0.2], [C, 0, 0.37, 0.08, 0.72, 0.8, 4, 0.02],
  ], 5);
  const inside = (i: number, j: number): Material => (i > 11 && j > AROUND * 0.14 && j < AROUND * 0.36 ? 'dark' : 'paint');
  P.push(skin('nose', 'paint', tub.slice(0, 16)), cap('nose', 'paint', tub[0]), skin('body', inside, tub.slice(15), [10, 8]));

  // 엔진 덮개, 흡기구, 지느러미
  const cover = rings([
    [C + 0.02, 0, 0.3, 0.1, 0.955, 0.34, 2.6, 0], [C - 0.12, 0, 0.35, 0.1, 0.965, 0.3, 2.6, 0], [C - 0.55, 0, 0.35, 0.09, 0.9, 0.18, 2.4, 0], [C - 1, 0, 0.27, 0.09, 0.75, 0.16, 2.3, 0],
    [R + 0.22, 0, 0.16, 0.12, 0.54, 0.26, 2.2, 0], [R, 0, 0.11, 0.16, 0.44, 0.45, 2.2, 0], [R - 0.42, 0, 0.05, 0.25, 0.36, 0.8, 2.4, 0],
  ], 6);
  const oval = (x: number, y: number, z: number, a: number, b: number): Vec[] => Array.from({ length: 24 }, (_, j) => { const q = (j / 24) * 2 * Math.PI; return [x, y + Math.cos(q) * a, z + Math.sin(q) * b]; });
  const lip = [oval(C + 0.02, 0, 0.865, 0.1, 0.082), oval(C + 0.07, 0, 0.865, 0.092, 0.075), oval(C + 0.065, 0, 0.865, 0.078, 0.06)];
  P.push(skin('engine', 'paint', cover, [6, 8]), cap('engine', 'paint', cover[0]), cap('engine', 'light', cover.at(-1)!), skin('engine', 'paint', lip, [1, 99]), cap('engine', 'dark', lip[2]));
  const fin: [number, number, number][] = [[C - 0.45, 0.86, 0.93], [C - 0.75, 0.78, 0.92], [C - 1.05, 0.68, 0.87], [R + 0.22, 0.48, modern ? 0.83 : 0.77], [R + 0.12, 0.45, modern ? 0.68 : 0.62]];
  P.push(sheet('engine', 'paint', smooth(fin, 4).map(([x, a, b]): Vec[] => [[x, 0, a], [x, 0, b]]), [99, 1]));
  P.push(pipe('engine', 'metal', [[R - 0.2, 0, 0.42], [R - 0.5, 0, 0.44]], 0.055, 0.055, 1, 16), cap('engine', 'dark', oval(R - 0.5, 0, 0.44, 0.055, 0.055)));
  P.push(pipe('engine', 'dark', [[C + 0.03, -0.09, 0.985], [C + 0.03, 0.09, 0.985]], 0.05, 0.016));

  // 사이드포드: 앞은 아래가 파이고 뒤로 갈수록 좁아진다.
  const pod = rings(modern
    ? [[F - 1.22, 0.46, 0.19, 0.33, 0.6, 0.95, 3.2, 0], [F - 1.45, 0.47, 0.21, 0.24, 0.6, 0.9, 3, 0], [F - 1.95, 0.45, 0.22, 0.09, 0.54, 0.75, 2.8, 0], [F - 2.45, 0.35, 0.19, 0.06, 0.42, 0.65, 2.6, 0], [R + 0.3, 0.19, 0.13, 0.06, 0.3, 0.6, 2.4, 0], [R + 0.02, 0.12, 0.07, 0.1, 0.22, 0.7, 2.2, 0]]
    : [[F - 1.28, 0.49, 0.22, 0.37, 0.61, 0.95, 3.4, 0], [F - 1.5, 0.5, 0.235, 0.25, 0.61, 0.92, 3, 0], [F - 2.05, 0.48, 0.24, 0.08, 0.53, 0.78, 2.8, 0], [F - 2.65, 0.38, 0.22, 0.06, 0.38, 0.7, 2.6, 0], [R + 0.35, 0.21, 0.15, 0.06, 0.26, 0.7, 2.4, 0], [R + 0.02, 0.13, 0.08, 0.09, 0.2, 0.7, 2.2, 0]], 6);
  const mouth = pod[0].map(([x, y, z]): Vec => { const cy = modern ? 0.46 : 0.49, cz = modern ? 0.465 : 0.49; return [x + 0.004, cy + (y - cy) * 0.86, cz + (z - cz) * 0.76]; });
  P.push(...both([skin('sidepod', 'paint', pod, [6, 8]), cap('sidepod', 'paint', pod[0]), { ...cap('sidepod', 'dark', mouth), ribs: [1, 99] }, cap('sidepod', 'paint', pod.at(-1)!)]));

  // 바닥과 디퓨저. [x, 반폭, z, 가장자리 높이]
  const plan: number[][] = modern
    ? [[F - 0.6, 0.12, 0.05, 0.05], [F - 0.85, 0.24, 0.05, 0.05], [F - 1.06, 0.56, 0.06, 0.1], [F - 1.25, 0.75, 0.055, 0.09], [F - 2, 0.735, 0.05, 0.075], [R + 0.45, 0.7, 0.05, 0.07], [R + 0.3, 0.55, 0.06, 0.06], [R + 0.05, 0.4, 0.12, 0.12], [R - 0.32, 0.38, 0.24, 0.24]]
    : [[F - 0.62, 0.1, 0.06, 0.06], [F - 0.75, 0.42, 0.12, 0.15], [F - 0.96, 0.685, 0.14, 0.18], [F - 1.29, 0.8, 0.08, 0.11], [F - 2, 0.79, 0.05, 0.09], [R + 0.5, 0.69, 0.05, 0.08], [R + 0.3, 0.52, 0.07, 0.07], [R, 0.48, 0.17, 0.17], [R - 0.42, 0.45, 0.3, 0.3]];
  const deck = smooth(plan, 4).map(([x, half, z, edge]) => [-1, -0.94, -0.8, -0.4, 0, 0.4, 0.8, 0.94, 1].map((u): Vec => [x, u * half, Math.abs(u) === 1 ? edge : z]));
  const belly = deck.map(r => r.map(([x, y, z]): Vec => [x, y * 0.97, z - 0.03]));
  P.push(sheet('floor', 'carbon', deck, [5, 8]), sheet('floor', 'dark', belly), ...both([sheet('floor', 'carbon', deck.map((r, i) => [r[8], belly[i][8]]), [99, 1])]));
  const back = R - (modern ? 0.32 : 0.42), wall = modern ? 0.38 : 0.45, high = modern ? 0.24 : 0.3;
  P.push(...both([sheet('floor', 'carbon', [[[R + 0.28, wall + 0.03, 0.04], [R + 0.28, wall + 0.03, 0.07]], [[R, wall + 0.02, 0.04], [R, wall + 0.02, high * 0.6]], [[back, wall, 0.07], [back, wall, high]]], [1, 1]), ...[0.12, 0.26].map(y => sheet('floor', 'carbon', [[[R + 0.1, y * 0.8, 0.05], [R + 0.1, y * 0.8, 0.1]], [[back, y, 0.1], [back, y, high]]]))]));
  // 2026년 차는 사이드포드 앞에 세운 판이 있다.
  if (modern) P.push(...both([sheet('floor', 'carbon', [[[F - 0.8, 0.84, 0.07], [F - 0.93, 0.83, 0.3]], [[F - 1.1, 0.79, 0.07], [F - 1.15, 0.78, 0.24]], [[F - 1.34, 0.73, 0.07], [F - 1.34, 0.73, 0.16]]], [1, 1]), sheet('floor', 'carbon', [[[F - 0.8, 0.84, 0.07], [F - 0.8, 0.7, 0.06]], [[F - 1.34, 0.73, 0.07], [F - 1.34, 0.6, 0.06]]])]));

  // 앞날개
  const span = modern ? 0.665 : 0.905, joints = modern ? 3 : 4, part = modern ? [[0, 0.4], [0.36, 0.34], [0.66, 0.36]] : [[0, 0.34], [0.3, 0.26], [0.52, 0.26], [0.74, 0.28]];
  const nib = (y: number) => F + (modern ? 1.2 - 0.24 * (y / span) : 1.3 - 0.32 * (y / span)), depth = (y: number) => (modern ? 0.47 + 0.04 * (y / span) : 0.48 - 0.03 * (y / span));
  for (let k = 0; k < joints; k++) {
    const u = k / (joints - 1), [from, long] = part[k];
    const at = (y: number, lift: number, tilt: number): Station => [y, nib(y) - from * depth(y), 0.085 + (modern ? 0.02 : 0.03) + u * (modern ? 0.095 : 0.125) * lift, long * depth(y), 4 + u * 24 * tilt];
    const outer = [0.32, 0.55, 0.78, 1].map((v, i) => at(span * v, [1, 1.05, 0.95, 0.72][i], [1, 1.05, 0.85, 0.5][i]));
    P.push(...(k ? both(wing('frontWing', k === joints - 1 ? 'paint' : 'carbon', [at(0.11, 0.8, 0.9), ...outer])) : wing('frontWing', 'carbon', [...outer.map((s): Station => [-s[0], s[1], s[2], s[3], s[4]]).reverse(), at(0, 1, 1), ...outer])));
  }
  if (modern) P.push(...both([
    sheet('frontWing', 'paint', smooth([[F + 0.98, 0.08, 0.13], [F + 0.85, 0.08, 0.29], [F + 0.66, 0.08, 0.345], [F + 0.475, 0.085, 0.35]], 4).map(([x, a, b]): Vec[] => [[x, span + 0.004, a], [x, span + 0.008, (a + b) / 2], [x, span, b]]), [99, 2]),
    sheet('frontWing', 'carbon', smooth([[F + 0.98, 0.7], [F + 0.85, 0.82], [F + 0.65, 0.89], [F + 0.475, 0.9]], 4).map(([x, y]): Vec[] => [[x, span, 0.08], [x, (span + y) / 2, 0.085], [x, y, 0.11]]), [99, 2]),
    sheet('frontWing', 'carbon', [[[F + 0.85, span, 0.17], [F + 0.85, 0.72, 0.17]], [[F + 0.52, span, 0.24], [F + 0.52, 0.86, 0.25]]], [1, 1]),
  ])); else P.push(...both([
    sheet('frontWing', 'paint', smooth([[F + 1, 0.1, 0.17], [F + 0.88, 0.1, 0.32], [F + 0.72, 0.1, 0.42], [F + 0.5, 0.11, 0.45]], 4).map(([x, a, b]): Vec[] => [[x, 0.9, a], [x, 0.935, a + (b - a) * 0.3], [x, 0.955, a + (b - a) * 0.7], [x, 0.962, b]]), [99, 3]),
    sheet('frontWing', 'carbon', [[[F + 0.9, 0.93, 0.21], [F + 0.9, 0.95, 0.2]], [[F + 0.55, 0.95, 0.28], [F + 0.55, 0.995, 0.28]]], [1, 1]),
  ]));

  // 뒷날개
  if (modern) {
    P.push(...wing('rearWing', 'carbon', [[-0.555, R - 0.18, 0.79, 0.2, 5], [0, R - 0.17, 0.75, 0.22, 7], [0.555, R - 0.18, 0.79, 0.2, 5]], 6));
    P.push(...wing('rearWing', 'paint', [[-0.555, R - 0.37, 0.815, 0.15, 18], [0, R - 0.37, 0.785, 0.16, 20], [0.555, R - 0.37, 0.815, 0.15, 18]], 6), ...wing('rearWing', 'paint', [[-0.555, R - 0.5, 0.855, 0.14, 18], [0, R - 0.505, 0.835, 0.145, 20], [0.555, R - 0.5, 0.855, 0.14, 18]], 6));
    P.push(...both([sheet('rearWing', 'paint', smooth([[0.27, 0.45, 0.62, 0.36], [0.42, 0.4, 0.66, 0.4], [0.68, 0.18, 0.7, 0.55], [0.885, 0.165, 0.7, 0.562]], 4).map(([z, a, b, y]): Vec[] => [0, 0.33, 0.67, 1].map(u => [R - a - (b - a) * u, y, z])), [99, 3])]));
  } else {
    P.push(...wing('rearWing', 'carbon', [[-0.53, R - 0.16, 0.77, 0.25, 6], [-0.35, R - 0.15, 0.72, 0.28, 10], [0, R - 0.15, 0.69, 0.3, 12], [0.35, R - 0.15, 0.72, 0.28, 10], [0.53, R - 0.16, 0.77, 0.25, 6]], 4));
    P.push(...wing('rearWing', 'paint', [[-0.52, R - 0.4, 0.83, 0.17, 22], [0, R - 0.42, 0.79, 0.19, 32], [0.52, R - 0.4, 0.83, 0.17, 22]], 5));
    // 끝판은 위에서 날개 쪽으로 둥글게 말린다.
    P.push(...both([sheet('rearWing', 'paint', smooth([[0.33, 0.29, 0.48, 0.435], [0.5, 0.23, 0.62, 0.46], [0.66, 0.16, 0.66, 0.525], [0.8, 0.15, 0.66, 0.56], [0.875, 0.2, 0.62, 0.545], [0.905, 0.4, 0.6, 0.49]], 4).map(([z, a, b, y]): Vec[] => [0, 0.33, 0.67, 1].map(u => [R - a - (b - a) * u, y, z])), [99, 3])]));
    for (const [x, z, tilt] of [[0.29, 0.37, 12], [0.4, 0.43, 26]]) P.push(...wing('rearWing', 'carbon', [[-0.445, R - x, z, 0.14, tilt], [0, R - x, z + 0.01, 0.15, tilt], [0.445, R - x, z, 0.14, tilt]], 3));
  }
  P.push(...both([sheet('rearWing', 'carbon', smooth([[0.36, 0.02, 0.18], [0.55, 0.03, 0.2], [0.72, 0.12, 0.3], [modern ? 0.78 : 0.74, 0.2, 0.36]], 3).map(([z, a, b]): Vec[] => [[R - a, 0.05, z], [R - b, 0.05, z]]), [99, 1])]));

  // 헤일로, 헬멧, 거울
  P.push(pipe('halo', 'carbon', [[C + 0.97, 0, 0.625], [C + 0.88, 0, 0.75], [C + 0.78, 0, 0.835]], 0.016, 0.035, 4));
  P.push(pipe('halo', 'carbon', [[C + 0.02, 0.25, 0.7], [C + 0.14, 0.285, 0.79], [C + 0.4, 0.29, 0.835], [C + 0.66, 0.19, 0.845], [C + 0.79, 0, 0.845], [C + 0.66, -0.19, 0.845], [C + 0.4, -0.29, 0.835], [C + 0.14, -0.285, 0.79], [C + 0.02, -0.25, 0.7]], 0.028, 0.026, 5, 12));
  P.push(ball('body', (i, j) => (i >= 5 && i <= 7 && (j < 6 || j > 17) ? 'visor' : 'helmet'), [C + 0.24, 0, 0.7], [0.145, 0.118, 0.13]));
  P.push(...both([...wing('body', 'paint', [[0.47, C + 0.78, 0.68, 0.07, 0], [0.55, C + 0.77, 0.68, 0.1, 0], [0.665, C + 0.72, 0.68, 0.08, 0]], 3), pipe('body', 'carbon', [[C + 0.7, 0.26, 0.6], [C + 0.72, 0.5, 0.67]], 0.014, 0.006),
    sheet('body', 'metal', [[[C + 0.665, 0.49, 0.65], [C + 0.665, 0.49, 0.71]], [[C + 0.64, 0.655, 0.65], [C + 0.64, 0.655, 0.71]]], [1, 1])]));

  // 서스펜션: 위아래 팔, 조향 막대, 밀대, 구동축
  const front = width - (modern ? 0.3 : 0.33), rear = width - (modern ? 0.4 : 0.43);
  // 안쪽 끝은 차체 속에 묻어 틈이 보이지 않게 한다.
  const arm = ([x, y, z]: Vec, b: Vec, wide = 0.03, tall = 0.009) => pipe('body', 'carbon', [[x, y * 0.45, z], b], wide, tall);
  P.push(...both([
    arm([F + 0.3, 0.13, 0.47], [F + 0.02, front, 0.5]), arm([F - 0.22, 0.19, 0.5], [F - 0.02, front, 0.5]), arm([F + 0.26, 0.14, 0.25], [F + 0.02, front, 0.2]), arm([F - 0.3, 0.2, 0.22], [F - 0.02, front, 0.2]),
    arm([F + 0.13, 0.15, 0.36], [F + 0.12, front, 0.34], 0.02, 0.01), arm([F - 0.02, 0.17, 0.5], [F - 0.01, front - 0.03, 0.22], 0.014, 0.014),
    arm([R + 0.42, 0.13, 0.42], [R + 0.03, rear, 0.5]), arm([R - 0.12, 0.09, 0.4], [R - 0.03, rear, 0.5]), arm([R + 0.45, 0.16, 0.18], [R + 0.03, rear, 0.19]), arm([R - 0.16, 0.08, 0.22], [R - 0.03, rear, 0.19]),
    arm([R, 0.1, 0.3], [R, rear, 0.35], 0.032, 0.03), arm([R + 0.25, 0.14, 0.24], [R + 0.05, rear - 0.03, 0.46], 0.014, 0.014),
  ]));
  // 2025년까지는 앞바퀴 위에 작은 날개가 있었다.
  if (!modern) P.push(...both([sheet('body', 'carbon', smooth([[F + 0.12, 0.6], [F - 0.08, 0.68], [F - 0.27, 0.7]], 4).map(([x, y], i): Vec[] => [[x, y, 0.745 - i * 0.004], [x, y + 0.13, 0.755 - i * 0.004]]), [99, 1]), sheet('body', 'carbon', [[[F - 0.02, 0.655, 0.55], [F, 0.65, 0.75]], [[F - 0.2, 0.655, 0.55], [F - 0.22, 0.7, 0.73]]], [1, 1])]));

  const rf = modern ? 0.3525 : 0.36, rr = modern ? 0.355 : 0.36, tf = modern ? 0.28 : 0.305, tr = modern ? 0.375 : 0.405;
  P.push(...wheel('wheelFL', F, width, rf, tf, 1), ...wheel('wheelFR', F, width, rf, tf, -1), ...wheel('wheelRL', R, width, rr, tr, 1), ...wheel('wheelRR', R, width, rr, tr, -1));
  return { name: modern ? '2026년 규격' : '2023~2025년 규격', patches: P, faces: P.flatMap(quads) };
}
function quads(p: Patch): Face[] {
  const out: Face[] = [], cols = p.rows[0].length;
  for (let i = 0; i + 1 < p.rows.length; i++) for (let j = 0; j < (p.loop ? cols : cols - 1); j++) {
    const a = p.rows[i], b = p.rows[i + 1], n = (j + 1) % cols;
    out.push({ part: p.part, mat: typeof p.mat === 'function' ? p.mat(i, j) : p.mat, points: [a[j], a[n], b[n], b[j]] });
  }
  return out;
}
const made = new Map<boolean, Car>();
/** 그해 규정에 맞는 모양 */
export function carOf(year: number): Car {
  const modern = year >= 2026;
  if (!made.has(modern)) made.set(modern, build(modern));
  return made.get(modern)!;
}

export interface View { yaw: number; pitch: number }
export const DEFAULT_VIEW: View = { yaw: 0.62, pitch: 0.42 };
export const PITCH: [number, number] = [0.05, 1.45];
/** 보는 사람까지의 거리와 돌아가는 중심의 높이 */
export const EYE = 13, MIDDLE = 0.42;
export function scaleFor(view: View, width: number, height: number): number {
  const reach = 3.12, cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
  return Math.min(width / (2 * reach), height / (2 * (reach * Math.abs(sp) + 0.7 * cp)));
}

/** 차를 돌려 화면 좌표로 옮긴다. 어느 방향에서도 화면 안에 들어온다. */
export function projector(view: View, width: number, height: number) {
  const cy = Math.cos(view.yaw), sy = Math.sin(view.yaw), cp = Math.cos(view.pitch), sp = Math.sin(view.pitch), scale = scaleFor(view, width, height);
  // yaw 0이면 차의 왼쪽 옆면을 본다. depth가 클수록 보는 사람에게 가깝다.
  const turn = ([x, y, z]: Vec): Vec => { const a = x * cy - y * sy, b = x * sy + y * cy, h = z - MIDDLE; return [-a, b * cp + h * sp, h * cp - b * sp]; };
  const flat = ([a, d, h]: Vec): [number, number] => { const k = (scale * EYE) / (EYE - d); return [width / 2 + a * k, height / 2 - h * k]; };
  return { turn, flat, at: (p: Vec) => flat(turn(p)) };
}
/** WebGL을 쓸 수 없을 때 그릴 면. 먼 면부터 돌려준다. */
export function projectCar(view: View, width: number, height: number, faces: Face[]): Projected[] {
  const { turn, flat } = projector(view, width, height);
  return faces.map(f => {
    const v = f.points.map(turn), n = cross([v[2][0] - v[0][0], v[2][1] - v[0][1], v[2][2] - v[0][2]], [v[3][0] - v[1][0], v[3][1] - v[1][1], v[3][2] - v[1][2]]);
    return { part: f.part, mat: f.mat, points: v.map(flat), depth: v.reduce((s, c) => s + c[1], 0) / v.length, light: Math.abs(n[1]) / (Math.hypot(...n) || 1) };
  }).sort((a, b) => a.depth - b.depth);
}

export function centre(car: Car, part: CarPart): Vec {
  const lo: Vec = [9, 9, 9], hi: Vec = [-9, -9, -9];
  for (const f of car.faces) if (f.part === part) for (const p of f.points) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
  return [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
}
/** 그 부위가 앞에 오는 방향 */
export function facing(car: Car, part: CarPart): View {
  const [x, y] = centre(car, part);
  return { yaw: x > 1 ? (y < -0.3 ? 2.2 : 0.95) : x < -1 ? (y < -0.3 ? 3.7 : -0.75) : y < -0.3 ? 2.9 : 0.3, pitch: 0.45 };
}

/** 그래픽 카드에 넘길 삼각형과 설계도 선. 점마다 위치 3, 법선 3, 부위, 재질, 판 여부 */
export function meshOf(car: Car): { triangles: Float32Array; lines: Float32Array } {
  const tri: number[] = [], line: number[] = [];
  for (const p of car.patches) {
    const R = p.rows.length, N = p.rows[0].length, part = PARTS.indexOf(p.part), at = (i: number, j: number) => p.rows[Math.min(R - 1, Math.max(0, i))][p.loop ? (j + N) % N : Math.min(N - 1, Math.max(0, j))];
    const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const normals = p.rows.map((r, i) => r.map((_, j) => cross(sub(at(i + 1, j), at(i - 1, j)), sub(at(i, j + 1), at(i, j - 1)))));
    // 한 점으로 모인 줄은 옆줄의 방향을 쓴다.
    normals.forEach((r, i) => r.forEach((n, j) => { if (Math.hypot(...n) < 1e-9) r[j] = normals[i ? i - 1 : 1][j]; }));
    let sign: number = p.outward ?? 1;
    if (!p.sheet && !p.outward) {
      let out = 0;
      p.rows.forEach((r, i) => { const m = r.reduce<Vec>((s, q) => [s[0] + q[0] / N, s[1] + q[1] / N, s[2] + q[2] / N], [0, 0, 0]); r.forEach((q, j) => { const d = sub(q, m), n = normals[i][j]; out += d[0] * n[0] + d[1] * n[1] + d[2] * n[2]; }); });
      sign = out < 0 ? -1 : 1;
    }
    const put = (i: number, j: number, mat: number) => { const q = at(i, j), n = unit(normals[i][p.loop ? j % N : j]); tri.push(...q, n[0] * sign, n[1] * sign, n[2] * sign, part, mat, p.sheet ? 1 : 0); };
    for (let i = 0; i + 1 < R; i++) for (let j = 0; j < (p.loop ? N : N - 1); j++) {
      const mat = MATERIALS.indexOf(typeof p.mat === 'function' ? p.mat(i, j) : p.mat);
      for (const [a, b] of [[i, j], [i, j + 1], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i + 1, j]]) put(a, b, mat);
    }
    const seg = (a: Vec, b: Vec) => { if (Math.hypot(...sub(a, b)) > 1e-6) line.push(...a, part, ...b, part); };
    for (let i = 0; i < R; i++) if (i === 0 || i === R - 1 || i % p.ribs[0] === 0) for (let j = 0; j < (p.loop ? N : N - 1); j++) seg(at(i, j), at(i, j + 1));
    for (let j = 0; j < N; j++) if ((!p.loop && (j === 0 || j === N - 1)) || (p.ribs[1] < 99 && j % p.ribs[1] === 0)) for (let i = 0; i + 1 < R; i++) seg(at(i, j), at(i + 1, j));
  }
  return { triangles: new Float32Array(tri), lines: new Float32Array(line) };
}
