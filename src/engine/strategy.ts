import { inLap, tyresAround } from '../../shared/pits.ts';
import type { Driver, Pit, Race } from '../../shared/types.ts';
import { VAGUE, combine, drivers, evidence, poolLaps, predict, without } from './pool.ts';
import type { Prior } from './pool.ts';

/**
 * 랩타임 = 드라이버 속도 + 연료 감소 × 랩 + 타이어 종류 + 마모 × 사용 랩 수.
 * 그 경기의 정상 랩만으로 맞추고, 가정한 결과는 실제 기록에 두 전략의 모델 차이를 더해 구한다.
 */
export interface TyreModel {
  compounds: string[];
  /** [연료, 종류별 속도(첫 종류 제외), 종류별 마모] */
  beta: number[];
  samples: number[][];
  maxAge: Record<string, number>;
  /** 스틴트 평균이 모델과 랩당 이만큼(초) 이내인 경우가 80% */
  spread: number;
  /** 다른 드라이버로 정한 80% 범위가 실제로 맞은 비율 */
  coverage: number | null;
  /** 피트스톱 한 번에 잃는 시간(초) */
  pitLoss: number;
  /** 드라이버별 기준 속도 */
  pace: Map<number, number>;
  /** 이 경기의 기록이 모자라 다른 경기로 추정한 타이어와 그 80% 범위 */
  guessed: string[]; guess: number;
  /** 이 경기의 기록 전체가 적다 */
  few: boolean;
  /** 써 본 것보다 오래 쓰는 가정을 어디까지, 얼마나 넓은 범위로 보는지 */
  longer: { factor: number; spread: number } | null;
}
export type ModelResult = { ok: true; model: TyreModel } | { ok: false; why: string };

export interface Clean { d: number; n: number; j: number; age: number; time: number; stint: number }
export const WET = new Set(['INTERMEDIATE', 'WET']);
const MIN_LAPS = 25, SAMPLES = 200;
export const EXTRA_AGE = 3;
export const median = (v: number[]) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const quantile = (v: number[], q: number) => { const s = [...v].sort((a, b) => a - b), i = (s.length - 1) * q, k = Math.floor(i); return s[k] + ((s[k + 1] ?? s[k]) - s[k]) * (i - k); };

export function solve(A: number[][], b: number[]): number[] {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}

/** 피트스톱과 타이어 기록이 하나씩 짝지어지는지. 원본에는 22랩에 피트하고 2랩에 바꿨다고 적힌 경우도 있다. */
export function tyresKnown(d: Driver): boolean {
  const after = d.pits.filter(p => p.stopped).map(p => tyresAround(d, p).after);
  return !after.includes(null) && new Set(after).size === after.length && after.length === d.stints.length - 1;
}

/** 사용 랩 수와 종류를 스틴트마다 매긴다. 새 타이어의 첫 랩은 피트에서 나온 랩이다. */
export function tyreLaps(d: Driver): { from: number; to: number; compound: string | null; age: number | null }[] {
  const out: { from: number; to: number; compound: string | null; age: number | null }[] = [], last = d.laps.at(-1)?.n ?? 0;
  let from = 1, tyre = d.stints[0] ?? null;
  for (const p of d.pits) {
    const { after } = tyresAround(d, p), n = inLap(d, p);
    if (!p.stopped || !after || n < from) continue;
    out.push({ from, to: n, compound: tyre?.compound ?? null, age: tyre?.ageAtStart ?? null });
    from = n + 1; tyre = after;
  }
  out.push({ from, to: last, compound: tyre?.compound ?? null, age: tyre?.ageAtStart ?? null });
  return out.filter(s => s.to >= s.from);
}

export const neutral = (race: Race) => race.periods.filter(p => p.kind !== 'yellow');

/** 피트, 세이프티카, 튀는 랩을 뺀 정상 랩과, 25랩 이상 쓰인 타이어 종류 */
export function cleanLaps(race: Race, least = MIN_LAPS): { laps: Clean[]; compounds: string[] } {
  const stops = neutral(race), rows: (Omit<Clean, 'j'> & { c: string })[] = [];
  for (const d of race.drivers) {
    if (!tyresKnown(d)) continue;
    const pitLaps = new Set(d.pits.flatMap(p => { const n = inLap(d, p); return [n, n + 1]; }));
    tyreLaps(d).forEach((s, k) => {
      if (!s.compound || s.age === null) return;
      for (const l of d.laps) {
        if (l.n < Math.max(3, s.from) || l.n > s.to || l.time === null || l.pitOut || pitLaps.has(l.n)) continue;
        if (stops.some(p => p.from < l.start + l.time! && p.to > l.start - 5)) continue;
        rows.push({ d: d.number, n: l.n, c: s.compound, age: s.age + l.n - s.from, time: l.time, stint: k });
      }
    });
  }
  if (!rows.length) return { laps: [], compounds: [] };
  const slow = median(rows.map(r => r.time)) * 1.05, normal = rows.filter(r => r.time < slow), compounds = ORDER.filter(c => normal.filter(r => r.c === c).length >= least);
  return { compounds, laps: normal.filter(r => compounds.includes(r.c)).map(({ c, ...r }) => ({ ...r, j: compounds.indexOf(c) })) };
}
export const ORDER = ['SOFT', 'MEDIUM', 'HARD'];

const row = (n: number, j: number, age: number, k: number): number[] => {
  const x = new Array<number>(2 * k).fill(0);
  x[0] = n; if (j) x[j] = 1; x[k + j] = age;
  return x;
};
export const dot = (a: number[], b: number[]) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
/** 공분산에서 표본을 뽑기 위한 아래 삼각 행렬 */
function cholesky(A: number[][]): number[][] {
  const L = A.map(r => r.map(() => 0));
  for (let i = 0; i < A.length; i++) for (let j = 0; j <= i; j++) { let v = A[i][j]; for (let q = 0; q < j; q++) v -= L[i][q] * L[j][q]; L[i][j] = i === j ? Math.sqrt(Math.max(1e-12, v)) : v / L[j][j]; }
  return L;
}
export const wetRace = (race: Race) => race.drivers.some(d => d.stints.some(s => s.compound && WET.has(s.compound)));

/** 재현 가능한 난수 */
export function random(seed: number) { let s = seed; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

/** 다른 경기들에서 배운 값. 보고 있는 경기는 빠져 있다. */
export interface Learned {
  prior: Prior;
  /** 랩당 오차의 80% 범위(90초 기준): 기록이 적은 경기, 안 쓴 하드, 써 본 것보다 오래 쓴 타이어 */
  spread: { few: number; hidden: number; long: number };
  /** 하드 한 벌로 달린 거리의 상한(전체 거리에 대한 비율) */
  hardLife: number;
}
/** 실제 최대 사용 랩의 이 배까지는 늘려 볼 수 있다. */
const LONGER = 1.5;

export function fitTyres(race: Race, learned: Learned | null = null): ModelResult {
  if (wetRace(race)) return { ok: false, why: '비가 온 경기는 예측하지 않습니다. 노면이 계속 변하고, 서로 다른 타이어가 함께 달린 랩이 거의 없어 속도를 비교할 수 없습니다.' };
  const { laps, scale } = poolLaps(race), prior = learned?.prior ?? VAGUE, seen = ORDER.map((_, j) => laps.filter(l => l.j === j).length >= MIN_LAPS);
  if (laps.length < (learned ? 80 : 200)) return { ok: false, why: '정상 주행 랩이 모자라 예측하지 않습니다.' };
  // 다른 경기의 기록으로 추정해 볼 만한 것은 하드뿐이다. 소프트와 미디엄은 시험에서 나아지지 않았다.
  const guessed = learned && !seen[2] ? ['HARD'] : [], compounds = ORDER.filter((c, j) => seen[j] || guessed.includes(c)), k = compounds.length, js = compounds.map(c => ORDER.indexOf(c));
  if (k < 2) return { ok: false, why: '이 경기에서 충분히 쓰인 타이어가 한 종류뿐이라 비교할 수 없습니다.' };

  const own = laps.filter(l => seen[l.j]), e = evidence(own, prior), fit = combine(prior, e), byDriver = drivers(own), ids = [...e.parts.keys()];
  /** 묶음 모델의 값을 이 경기의 타이어와 초로 바꾼다. 오래 쓸수록 빨라지는 타이어는 없다고 본다. */
  const local = (b: number[]) => [b[0], ...js.slice(1).map(j => (j ? b[j] : 0) - (js[0] ? b[js[0]] : 0)), ...js.map(j => Math.max(0, b[3 + j]))].map(v => v / scale);
  const beta = local(fit.mu), root = cholesky(fit.cov), rand = random(race.sessionKey || 1);
  const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
  const samples = Array.from({ length: SAMPLES }, () => { const z = fit.mu.map(normal); return local(fit.mu.map((m, i) => m + root[i].reduce((s, v, q) => s + v * z[q], 0))); });

  // 한 드라이버를 빼고 맞춘 모델로 그 드라이버의 스틴트를 예측해 본다.
  const checks = ids.flatMap(d => {
    const b = combine(prior, without(e, d)).mu, mine = byDriver.get(d)!.map(l => ({ stint: l.stint, v: l.time - predict(b, l) }));
    return [...new Set(mine.map(l => l.stint))].flatMap(s => {
      const inside = mine.filter(l => l.stint === s), rest = mine.filter(l => l.stint !== s);
      return inside.length < 6 || rest.length < 5 ? [] : [{ d, e: Math.abs(inside.reduce((t, l) => t + l.v, 0) / inside.length - median(rest.map(l => l.v))) / scale }];
    });
  });
  const few = checks.length < 8;
  if (few && !learned) return { ok: false, why: '예측을 검증할 스틴트가 모자라 예측하지 않습니다.' };
  const spread = few ? learned!.spread.few / scale : quantile(checks.map(c => c.e), 0.8);
  const coverage = few ? null : checks.filter(c => { const rest = checks.filter(x => x.d !== c.d); return rest.length && c.e <= quantile(rest.map(x => x.e), 0.8); }).length / checks.length;
  if (coverage !== null && coverage < 0.7) return { ok: false, why: '이 경기는 예측이 실제와 잘 맞지 않아 보여주지 않습니다.' };

  const base = (d: number, b: number[]) => median(byDriver.get(d)!.map(l => l.time / scale - dot(row(l.n, compounds.indexOf(ORDER[l.j]), l.age, k), b)));
  const pace = new Map(ids.map(d => [d, base(d, beta)])), stops = neutral(race), losses: number[] = [];
  for (const d of race.drivers) for (const q of d.pits) {
    const n = inLap(d, q), a = d.laps.find(l => l.n === n), b = d.laps.find(l => l.n === n + 1), tyres = tyreLaps(d);
    if (!q.stopped || q.reasons.some(r => r.kind === 'penalty' || r.kind === 'long') || !pace.has(d.number) || !a?.time || !b?.time || stops.some(s => s.from < b.start + b.time! && s.to > a.start)) continue;
    const at = (lap: number) => { const s = tyres.find(x => lap >= x.from && lap <= x.to), j = s ? compounds.indexOf(s.compound ?? '') : -1; return j < 0 || s!.age === null ? null : pace.get(d.number)! + dot(row(lap, j, s!.age + lap - s!.from, k), beta); };
    const x = at(n), y = at(n + 1);
    if (x !== null && y !== null) losses.push(a.time + b.time - x - y);
  }
  const maxAge = Object.fromEntries(compounds.map((c, j) => [c, guessed.includes(c) ? Math.round(learned!.hardLife * race.totalLaps) : Math.max(...own.filter(l => l.j === js[j]).map(l => l.age))]));
  return { ok: true, model: { compounds, beta, samples, maxAge, spread, coverage, pitLoss: losses.length ? median(losses) : 22, pace, guessed, few, longer: learned ? { factor: LONGER, spread: Math.max(spread, learned.spread.long / scale) } : null, guess: Math.max(spread, (learned?.spread.hidden ?? 0) / scale) } };
}

/** 마모 때문에 새 타이어보다 랩당 느려진 시간 */
export const wearLoss = (m: TyreModel, compound: string, age: number): number | null => { const j = m.compounds.indexOf(compound); return j < 0 ? null : m.beta[m.compounds.length + j] * age; };

export interface Scenario { compound: string; lap: number }
export interface Outcome {
  /** 랩을 마칠 때의 누적 차이. 양수면 실제보다 늦다. */
  laps: { n: number; diff: number }[];
  diff: number; low: number; high: number;
  /** 결승선 통과 기준 순위. 세이프티카로 끊겼으면 null */
  actual: number | null; best: number | null; worst: number | null;
  /** 순위를 말할 수 없는 이유와, 비교한 마지막 랩 */
  until: { lap: number; why: 'neutral' | 'retired' } | null;
  /** 이 경기의 기록만으로 구하지 못한 이유 */
  estimate: string[];
  /** 두 종류 이상을 써야 하는 규정에 어긋난다 */
  illegal: boolean;
}
export type WhatIf = { ok: true; outcome: Outcome } | { ok: false; why: string };

const stopAt = (d: Driver, pit: Pit) => tyreLaps(d).findIndex(s => s.from === inLap(d, pit) + 1);

/** 바꿔 볼 수 있는 피트 랩. 세이프티카 중에 들어갔다면 손실이 달라 그 랩만 고를 수 있다. */
export function lapChoices(race: Race, d: Driver, pit: Pit): number[] {
  const n = inLap(d, pit), tyres = tyreLaps(d), i = stopAt(d, pit), stops = neutral(race);
  if (i < 1 || !tyresKnown(d) || pit.reasons.some(r => r.kind === 'sc' || r.kind === 'red')) return [n];
  const free = (lap: number) => { const l = d.laps.find(x => x.n === lap), e = d.laps.find(x => x.n === lap + 1); return l && e && !stops.some(s => s.from < e.start + (e.time ?? 90) && s.to > l.start); };
  const out = [n];
  for (let x = n - 1; x >= Math.max(tyres[i - 1].from + 3, n - 12) && free(x); x--) out.unshift(x);
  for (let x = n + 1; x <= Math.min(tyres[i].to - 3, n + 12) && free(x); x++) out.push(x);
  return out;
}

/** 마지막 랩까지의 도착 순서를 견주는 값. 덜 돈 차는 한 랩 시간을 더해 뒤에 둔다. */
function finishScore(race: Race, d: Driver, typical: number): number | null {
  const l = d.laps.at(-1);
  return l?.time != null && d.result && d.result.status !== 'dnf' && d.result.status !== 'dns' ? l.start + l.time + (race.totalLaps - l.n) * typical : null;
}

export function simulate(race: Race, d: Driver, pit: Pit, m: TyreModel, s: Scenario): WhatIf {
  const tyres = tyreLaps(d), i = stopAt(d, pit), n0 = inLap(d, pit), k = m.compounds.length;
  if (i < 1 || !tyresKnown(d)) return { ok: false, why: '원본의 피트 기록과 타이어 기록이 서로 맞지 않아 예측할 수 없습니다.' };
  if (!m.pace.has(d.number)) return { ok: false, why: '이 드라이버는 정상 주행 랩이 모자라 예측할 수 없습니다.' };
  const prev = tyres[i - 1], next = tyres[i], j = m.compounds.indexOf(s.compound);
  const jPrev = m.compounds.indexOf(prev.compound ?? ''), jNext = m.compounds.indexOf(next.compound ?? '');
  if (j < 0 || jNext < 0 || next.age === null || (s.lap !== n0 && (jPrev < 0 || prev.age === null))) return { ok: false, why: '이 경기에서 거의 쓰이지 않은 타이어라 예측할 수 없습니다.' };

  // 세이프티카나 적기가 나오면 간격이 다시 좁혀지므로 그 앞 랩까지만 본다.
  const cut = race.periods.filter(p => (p.kind === 'sc' || p.kind === 'red') && p.from > pit.exit).map(p => p.from).sort((a, b) => a - b)[0];
  const lastLap = cut === undefined ? d.laps.at(-1)!.n : (d.laps.findLast(l => l.time !== null && l.start + l.time <= cut)?.n ?? 0);
  const startAge = s.compound === next.compound ? next.age : 0;
  const end = Math.min(next.to, lastLap), first = Math.min(n0, s.lap) + 1;
  if (end < Math.max(n0, s.lap) + 3) return { ok: false, why: cut !== undefined ? '피트 직후 세이프티카나 적기가 나와 비교할 구간이 없습니다.' : '남은 랩이 너무 적어 비교할 수 없습니다.' };
  const limit = (c: string) => Math.max(m.maxAge[c] + EXTRA_AGE, m.longer && !m.guessed.includes(c) ? Math.floor(m.maxAge[c] * m.longer.factor) : 0);
  if (startAge + end - s.lap - 1 > limit(s.compound)) return { ok: false, why: m.guessed.includes(s.compound) ? `이 타이어로 ${limit(s.compound)}랩 넘게 달린 경기가 드물어 예측할 수 없습니다.` : `이 경기에서는 이 타이어로 ${m.maxAge[s.compound]}랩까지만 달려, ${limit(s.compound)}랩 넘게는 예측할 수 없습니다.` };
  if (s.lap > n0 && prev.age! + s.lap - prev.from > limit(prev.compound!)) return { ok: false, why: '앞 타이어를 그만큼 오래 쓴 기록이 없어 예측할 수 없습니다.' };

  const slowed = neutral(race), changed: { n: number; x: number[]; toll: number; spread: number }[] = []; let beyond = 0;
  for (let n = first; n <= end; n++) {
    const l = d.laps.find(q => q.n === n);
    if (!l) continue;
    const real = n <= n0 ? row(n, jPrev, prev.age! + n - prev.from, k) : row(n, jNext, next.age + n - next.from, k);
    const alt = n <= s.lap ? row(n, jPrev, prev.age! + n - prev.from, k) : row(n, j, startAge + n - s.lap - 1, k);
    // 세이프티카 구간의 랩은 모두 같은 속도로 달려 타이어 차이가 나지 않는다.
    const slow = slowed.some(p => p.from < l.start + (l.time ?? 90) && p.to > l.start);
    const c = n <= s.lap ? prev.compound! : s.compound, age = n <= s.lap ? prev.age! + n - prev.from : startAge + n - s.lap - 1, x = slow ? alt.map(() => 0) : alt.map((v, q) => v - real[q]);
    const over = !m.guessed.includes(c) && age > m.maxAge[c] + EXTRA_AGE, touched = x.some(v => v !== 0);
    if (over && touched) beyond++;
    changed.push({ n, x, toll: 0, spread: !touched ? 0 : m.guessed.includes(c) ? m.guess : over && m.longer ? m.longer.spread : m.spread });
  }
  if (s.lap !== n0) {
    // 피트에서 잃는 시간은 들어온 랩과 나온 랩에 나눠 든다. 합은 같으므로 두 스톱이 모두 지나면 상쇄된다.
    const pay = (n: number, v: number) => { const c = changed.find(x => x.n === n); if (c) c.toll += v; };
    const early = Math.min(n0, s.lap), late = Math.max(n0, s.lap), sign = s.lap < n0 ? 1 : -1;
    pay(early + 1, sign * m.pitLoss); pay(late + 1, -sign * m.pitLoss);
  }
  const total = (b: number[]) => changed.reduce((t, c) => t + dot(c.x, b), 0);
  const laps: Outcome['laps'] = []; let sum = 0;
  for (let n = first; n <= lastLap; n++) { const c = changed.find(x => x.n === n); if (c) sum += dot(c.x, m.beta) + c.toll; laps.push({ n, diff: sum }); }
  const diff = total(m.beta);
  const draws = m.samples.map(total), own = changed.reduce((t, c) => t + c.spread, 0);
  const low = diff - Math.hypot(diff - Math.min(diff, quantile(draws, 0.1)), own), high = diff + Math.hypot(Math.max(diff, quantile(draws, 0.9)) - diff, own);

  let actual: number | null = null, best: number | null = null, worst: number | null = null;
  const typical = median(d.laps.flatMap(l => (l.time === null ? [] : [l.time]))), mine = finishScore(race, d, typical);
  if (cut === undefined && mine !== null) {
    const others = race.drivers.filter(o => o !== d).flatMap(o => { const v = finishScore(race, o, typical); return v === null ? [] : [v]; });
    const rank = (t: number) => 1 + others.filter(o => o < t).length;
    actual = rank(mine); best = rank(mine + low); worst = rank(mine + high);
  }
  const estimate = [...(m.few ? ['이 경기의 정상 주행 랩이 적어 다른 경기의 기록을 많이 섞었습니다.'] : []), ...(m.guessed.includes(s.compound) ? ['이 경기에서 하드를 쓴 기록이 모자라, 다른 경기의 기록으로 추정했습니다.'] : []), ...(beyond ? [`이 경기에서 가장 오래 쓴 것보다 더 쓰는 ${beyond}랩은 마모가 그대로 이어진다고 본 추정입니다.`] : [])];
  const kinds = new Set(tyres.map((x, q) => (q === i ? s.compound : x.compound)));
  return { ok: true, outcome: { laps, diff, low, high, actual, best, worst, until: cut !== undefined ? { lap: lastLap, why: 'neutral' } : actual === null ? { lap: lastLap, why: 'retired' } : null, illegal: kinds.size < 2, estimate } };
}

/**
 * 가상 차량이 시각 t에 있을 곳을, 실제 차가 그곳을 지나간 시각으로 돌려준다. 보이지 않을 때는 null.
 * 두 전략이 갈라지는 랩부터 비교가 끝나는 랩까지만 달린다.
 */
export function ghostLine(d: Driver, o: Outcome, pit: Pit, s: Scenario): (t: number) => number | null {
  const n0 = inLap(d, pit), begin = Math.min(n0, s.lap), diff = new Map(o.laps.map(l => [l.n, l.diff]));
  const stops = new Set(d.pits.flatMap(p => { const n = inLap(d, p); return [n, n + 1]; }));
  const plain = d.laps.filter(l => l.time !== null && l.n > 1 && !stops.has(l.n));
  const parts: { from: number; to: number; source: number; length: number }[] = [];
  d.laps.forEach((l, i) => {
    const end = d.laps[i + 1]?.start ?? (l.time === null ? null : l.start + l.time);
    if (l.n <= begin || !diff.has(l.n) || end === null) return;
    // 실제로는 피트에 들른 랩을 가상 차량이 그냥 달릴 때는, 가까운 정상 랩의 주행선을 빌린다.
    const near = s.lap !== n0 && (l.n === n0 || l.n === n0 + 1) ? [...plain].sort((a, b) => Math.abs(a.n - l.n) - Math.abs(b.n - l.n))[0] : undefined;
    parts.push({ from: l.start + (diff.get(l.n - 1) ?? 0), to: end + diff.get(l.n)!, source: near?.start ?? l.start, length: near?.time ?? end - l.start });
  });
  return t => {
    const p = parts.find(q => t >= q.from && t < q.to);
    return p ? p.source + ((t - p.from) / (p.to - p.from)) * p.length : null;
  };
}

/** 피트 직전 랩들이 모델의 예상보다 랩당 몇 초 느렸는지. 견줄 랩이 둘보다 적으면 null */
export function paceDrop(race: Race, d: Driver, pit: Pit, m: TyreModel): number | null {
  const pace = m.pace.get(d.number), n0 = inLap(d, pit), tyres = tyresKnown(d) ? tyreLaps(d).find(s => n0 >= s.from && n0 <= s.to) : undefined;
  const j = m.compounds.indexOf(tyres?.compound ?? '');
  if (pace === undefined || !tyres || tyres.age === null || j < 0) return null;
  const over = d.laps.filter(l => l.time !== null && !l.pitOut && l.n > Math.max(2, tyres.from) && l.n >= n0 - 3 && l.n < n0 && !neutral(race).some(p => p.from < l.start + l.time! && p.to > l.start - 5))
    .map(l => l.time! - pace - dot(row(l.n, j, tyres.age! + l.n - tyres.from, m.compounds.length), m.beta));
  return over.length >= 2 ? median(over) : null;
}
