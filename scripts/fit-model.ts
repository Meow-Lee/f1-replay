/** 전 경기의 기록으로 예측 모델을 만든다: node scripts/fit-model.ts → src/model.json */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inLap } from '../shared/pits.ts';
import type { Driver, Race } from '../shared/types.ts';
import { VAGUE, combine, drivers, evidence, pool, poolLaps, predict, towards } from '../src/engine/pool.ts';
import type { Evidence, PoolLap, Prior } from '../src/engine/pool.ts';
import { chance, jointly, stopRow } from '../src/engine/simulate.ts';
import type { SimParams } from '../src/engine/simulate.ts';
import { ORDER, median, quantile, solve, tyreLaps, tyresKnown, wetRace } from '../src/engine/strategy.ts';
import { readLaps } from './laps.ts';

export interface Known { race: Race; e: Evidence; n: number }
export const study = (races: Race[]): Known[] => races.filter(r => !wetRace(r)).map(race => { const { laps } = poolLaps(race); return { race, n: laps.length, e: evidence(laps, VAGUE) }; }).filter(k => k.n >= 200);
export const priorFor = (known: Known[], key: number, circuit: string): Prior => { const o = known.filter(k => k.race.sessionKey !== key); return towards(pool(o.map(k => k.e), undefined, 12), o.filter(k => k.race.circuit === circuit).map(k => k.e)); };

/** 로지스틱 회귀. offset은 이미 정해진 값 */
function logistic(X: number[][], y: number[], ridge = 1): number[] {
  const p = X[0].length; let w = new Array<number>(p).fill(0);
  for (let it = 0; it < 12; it++) {
    const A = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => (i === j ? ridge * (i ? 1 : 0.01) : 0))), g = w.map((v, i) => -v * ridge * (i ? 1 : 0.01));
    X.forEach((x, k) => { const q = chance(w, x), v = Math.max(1e-6, q * (1 - q)); for (let i = 0; i < p; i++) { if (!x[i]) continue; g[i] += x[i] * (y[k] - q); for (let j = 0; j < p; j++) A[i][j] += v * x[i] * x[j]; } });
    const d = solve(A, g); w = w.map((v, i) => v + d[i]);
    if (Math.max(...d.map(Math.abs)) < 1e-6) break;
  }
  return w;
}

const ends = (d: Driver) => { const m = new Map<number, number>(); d.laps.forEach((l, i) => { const e = d.laps[i + 1]; if (e?.n === l.n + 1) m.set(l.n, e.start); else if (l.time !== null) m.set(l.n, l.start + l.time); }); return m; };
/** 표본이 적은 서킷은 전체 값 쪽으로 당긴다. */
const shrink = (list: number[], base: number, k: number) => (list.reduce((a, b) => a + b, 0) + k * base) / (list.length + k);

export function fitParams(races: Race[], known: Known[]): SimParams {
  const dry = races.filter(r => !wetRace(r)), lapsOf = new Map(known.map(k => [k.race, k]));
  // 피트에 들어간 시점
  const lifeBy: Record<string, number[]> = {}, all: number[] = [];
  const good = dry.filter(r => r.hasPits);
  for (const r of good) { const v = r.drivers.filter(tyresKnown).flatMap(d => { const s = tyreLaps(d); return s.slice(0, -1).map(x => (x.to - x.from + 1) / r.totalLaps); }); if (v.length) { (lifeBy[r.circuit] ??= []).push(median(v)); all.push(median(v)); } }
  const stintBase = median(all), stint = { base: stintBase, circuits: Object.fromEntries(Object.entries(lifeBy).map(([c, v]) => [c, shrink(v, stintBase, 1)])) };

  const gX: number[][] = [], gy: number[] = [], sX: number[][] = [], sy: number[] = [], sg: string[] = [], choice = Array.from({ length: 5 }, () => Array.from({ length: 3 }, () => [1, 1, 1]));
  const pX: number[][] = [], py: number[] = [], pc: string[] = [], loss: { c: string; v: number }[] = [], lossSc: number[] = [], noise: number[] = [], scLaps: number[] = [];
  let greenLaps = 0, starts = 0, dnf = 0, carLaps = 0;
  for (const r of races) {
    const at = new Map(r.drivers.map(d => [d, ends(d)])), lead: number[] = [];
    for (const d of r.drivers) for (const l of d.laps) lead[l.n] = Math.min(lead[l.n] ?? Infinity, l.start);
    const lapOf = (t: number) => lead.findLastIndex(s => s <= t);
    for (const p of r.periods) if (p.kind === 'sc') { const a = lapOf(p.from), n = Math.max(2, lapOf(p.to - 1) - a + 1); if (a >= 3 && n <= 9) { scLaps.push(n); starts++; } }
    greenLaps += r.totalLaps; dnf += r.drivers.filter(d => d.result?.status === 'dnf' && (d.laps.at(-1)?.n ?? 0) > 2).length; carLaps += r.drivers.reduce((s, d) => s + d.laps.length, 0);
    if (wetRace(r) || !r.hasPits) continue;
    const reds = r.periods.filter(p => p.kind === 'red'), k = lapsOf.get(r), life = stint.circuits[r.circuit] * r.totalLaps;
    const usable = r.drivers.filter(tyresKnown), plans = new Map(usable.map(d => [d, tyreLaps(d)]));
    const stopsAt = new Map(r.drivers.map(d => [d, d.pits.filter(p => p.stopped).map(p => inLap(d, p))]));
    for (const d of usable) plans.get(d)!.forEach((s, i, list) => {
      const used = list.slice(0, i + 1).reduce((m, x) => { const c = x.compound ? ORDER.indexOf(x.compound) : -1; return c < 0 ? m : m | (1 << c); }, 0);
      for (let n = Math.max(3, s.from); n <= Math.min(s.to, r.totalLaps - 1); n++) {
        const from = lead[n], to = lead[n + 1];
        if (from === undefined || to === undefined || reds.some(p => p.from < to && p.to > from)) continue;
        const sc = r.periods.find(p => p.kind === 'sc' && p.from < to && p.to > from), y = (n === s.to || (sc && n + 1 === s.to)) && i + 1 < list.length ? 1 : 0;
        // 세이프티카가 나오면 한 번만 정한다. 다음 랩에 들어간 것도 같은 결정으로 본다.
        if (sc && lapOf(sc.from) !== n) continue;
        const others = r.drivers.filter(x => at.get(x)!.has(n)), mine = i, ahead = others.filter(x => stopsAt.get(x)!.filter(q => q < n).length > mine).length / Math.max(1, others.length);
        const x = stopRow((s.age ?? 0) + n - s.from, life, n / r.totalLaps, used, ahead);
        if (sc) { sX.push(x); sy.push(y); sg.push(`${r.sessionKey}-${sc.from}`); } else { gX.push(x); gy.push(y); }
        const next = list[i + 1]?.compound, a = s.compound ? ORDER.indexOf(s.compound) : -1, b = next ? ORDER.indexOf(next) : -1;
        if (y && a >= 0 && b >= 0) choice[Math.min(4, Math.floor(((r.totalLaps - n) / r.totalLaps) * 5))][a][b]++;
      }
    });
    if (!k) continue;
    // 추월: 이 속도면 앞차를 지나칠 랩에 실제로 자리가 바뀌었는지
    const { laps, scale } = poolLaps(r), beta = combine(VAGUE, k.e).mu, pace = new Map<number, number>(), by = new Map<string, number>(), rest = new Map<number, number[]>();
    for (const l of laps) rest.set(l.d, [...rest.get(l.d) ?? [], l.time - predict(beta, l)]);
    for (const [d, v] of rest) pace.set(d, median(v));
    for (const l of laps) { by.set(`${l.d}-${l.n}`, pace.get(l.d)! + predict(beta, l)); noise.push(l.time - predict(beta, l) - pace.get(l.d)!); }
    for (let n = 4; n < r.totalLaps; n++) {
      const row = r.drivers.flatMap(d => { const a = at.get(d)!.get(n - 1), b = at.get(d)!.get(n), e = by.get(`${d.number}-${n}`); return a === undefined || b === undefined || e === undefined ? [] : [{ a: a * scale, b: b * scale, e }]; }).sort((x, y) => x.a - y.a);
      for (let i = 1; i < row.length; i++) { const f = row[i - 1], c = row[i], margin = f.a + f.e - (c.a + c.e); if (c.a - f.a > 2.5 || margin <= 0) continue; pX.push([1, Math.min(3, margin)]); py.push(+(c.b < f.b)); pc.push(r.circuit); }
    }
    // 피트 손실: 같은 두 랩을 달린 다른 차들과 비교
    if (!reds.length) for (const d of r.drivers) for (const q of d.pits) {
      const n = inLap(d, q), a = at.get(d)!.get(n - 1), b = at.get(d)!.get(n + 1);
      if (!q.stopped || n < 4 || a === undefined || b === undefined || q.reasons.some(x => x.kind === 'penalty' || x.kind === 'long')) continue;
      const o = r.drivers.filter(x => x !== d && !stopsAt.get(x)!.some(z => Math.abs(z - n) <= 1)).flatMap(x => { const v = at.get(x)!.get(n - 1), w = at.get(x)!.get(n + 1); return v === undefined || w === undefined ? [] : [w - v]; });
      if (o.length < 4) continue;
      const near = r.periods.filter(p => p.kind !== 'yellow' && p.from < q.exit + 60 && p.to > q.enter - 60);
      if (!near.length) loss.push({ c: r.circuit, v: (b - a - median(o)) * scale }); else if (near.some(p => p.kind === 'sc' && q.enter >= p.from && q.enter <= p.to)) lossSc.push((b - a - median(o)) * scale);
    }
  }
  const [base, margin] = logistic(pX, py), pitBase = median(loss.map(l => l.v)), names = [...new Set(races.map(r => r.circuit))];
  const circuits: Record<string, number> = {}, pits: Record<string, number> = {};
  for (const c of names) {
    // 서킷별 추월 난이도: 전체 식에 상수 하나만 더해 맞춘다.
    let b = 0;
    for (let it = 0; it < 20; it++) { let g = -b * 4, h = 4; pX.forEach((x, i) => { if (pc[i] !== c) return; const q = chance([base + b, margin], x); g += py[i] - q; h += q * (1 - q); }); b += g / h; }
    circuits[c] = b;
    const v = loss.filter(l => l.c === c).map(l => l.v);
    pits[c] = v.length ? shrink([median(v)], pitBase, 5 / v.length) : pitBase;
  }
  // 세이프티카마다 모두의 선택이 얼마나 비슷했는지
  const w = logistic(sX, sy), groups = [...new Set(sg)].map(g => sX.flatMap((x, i) => (sg[i] === g ? [{ x, y: sy[i] }] : [])));
  const grid = Array.from({ length: 41 }, (_, i) => (i - 20) / 5), like = (s: number) => groups.reduce((t, g) => t + Math.log(grid.reduce((a, z) => a + Math.exp(-z * z / 2 + g.reduce((l, r) => { const q = Math.min(1 - 1e-6, Math.max(1e-6, jointly(w, r.x, s, z))); return l + Math.log(r.y ? q : 1 - q); }, 0)), 0)), 0);
  const together = [0, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5].map(s => ({ s, l: like(s) })).sort((a, b) => b.l - a.l)[0].s;
  const fraction = (row: number[]) => { const s = row.reduce((a, b) => a + b, 0); return row.map(v => v / s); };
  return {
    pass: { base, margin, circuits }, noise: { lap: 1.48 * median(noise.map(Math.abs)), form: 0.12 }, reserve: 0.2,
    stop: { green: logistic(gX, gy), sc: w, together }, stint, choice: choice.map(b => b.map(fraction)),
    pit: { base: pitBase, sc: Math.max(5, median(lossSc)), circuits: pits }, dnf: dnf / carLaps, sc: { rate: starts / greenLaps, laps: scLaps.sort((a, b) => a - b) },
  };
}

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
/** 기록을 일부러 가리고 맞혀 본 랩당 오차. 추정값의 80% 범위와, 켤지 말지를 정하는 근거다. */
export function trial(known: Known[]) {
  const few: number[] = [], long: number[] = [], flat: number[] = [], hidden = ORDER.map(() => ({ guess: [] as number[], same: [] as number[], wins: 0, races: 0 }));
  for (const k of known) {
    const { laps } = poolLaps(k.race), prior = priorFor(known, k.race.sessionKey, k.race.circuit), groups = drivers(laps), ids = [...groups.keys()];
    const miss = (b: number[], inside: PoolLap[], rest: PoolLap[]) => Math.abs(mean(inside.map(l => l.time - predict(b, l))) - median(rest.map(l => l.time - predict(b, l))));
    const stints = (g: PoolLap[]) => [...new Set(g.map(l => l.stint))].map(s => g.filter(l => l.stint === s));
    // 네 대의 기록만으로 다른 여덟 대를 맞힌다.
    const some = laps.filter(l => ids.slice(8, 12).includes(l.d));
    if (some.length > 80) { const b = combine(prior, evidence(some, prior)).mu; for (const d of ids.slice(0, 8)) for (const s of stints(groups.get(d)!)) { const rest = groups.get(d)!.filter(l => l.stint !== s[0].stint); if (s.length >= 6 && rest.length >= 5) few.push(miss(b, s, rest)); } }
    for (let j = 0; j < 3; j++) {
      const mine = laps.filter(l => l.j === j), rest = laps.filter(l => l.j !== j);
      // 한 종류를 통째로 가린다. 비교 대상은 "가장 많이 쓴 타이어와 같다"고 보는 것이다.
      if (mine.length >= 25 && rest.length >= 100) {
        const b = combine(prior, evidence(rest, prior)).mu, n = [0, 1, 2].map(q => rest.filter(l => l.j === q).length), top = n.indexOf(Math.max(...n)), same = [...b], off = (q: number) => (q ? b[q] : 0);
        same[3 + j] = b[3 + top]; if (j) same[j] = off(top); else { same[1] -= off(top); same[2] -= off(top); }
        const pairs = [...groups.values()].flatMap(g => { const o = g.filter(l => l.j !== j); return o.length < 5 ? [] : stints(g.filter(l => l.j === j)).filter(s => s.length >= 6).map(s => [miss(b, s, o), miss(same, s, o)]); });
        if (pairs.length) { hidden[j].guess.push(...pairs.map(q => q[0])); hidden[j].same.push(...pairs.map(q => q[1])); hidden[j].races++; if (mean(pairs.map(q => q[0])) < mean(pairs.map(q => q[1]))) hidden[j].wins++; }
      }
      // 오래 쓴 구간을 가리고 늘려 본다. 비교 대상은 마모가 멈춘다고 보는 것이다.
      if (mine.length >= 60) {
        const cut = quantile(mine.map(l => l.age), 0.98) * 0.65, b = combine(prior, evidence(laps.filter(l => l.j !== j || l.age <= cut), prior)).mu;
        for (const g of drivers(mine).values()) for (const s of stints(g)) { const x = s.filter(l => l.age <= cut), y = s.filter(l => l.age > cut + 3); if (x.length < 5 || y.length < 4) continue; long.push(miss(b, y, x)); flat.push(Math.abs(mean(y.map(l => l.time - predict(b, { ...l, age: cut }))) - median(x.map(l => l.time - predict(b, l))))); }
      }
    }
  }
  return { few, long, flat, hidden };
}

const FOLDS = 4;
if (import.meta.main) {
  const races = readLaps(), known = study(races), digits = (v: number) => Number(v.toPrecision(4));
  const all = pool(known.map(k => k.e)), t = trial(known), q80 = (v: number[]) => quantile(v, 0.8), circuits = [...new Set(races.map(r => r.circuit))];
  const hardLife = quantile(known.flatMap(k => k.race.drivers.filter(tyresKnown).flatMap(d => tyreLaps(d).filter(s => s.compound === 'HARD').map(s => (s.to - s.from + 1) / k.race.totalLaps))), 0.95);
  const model = {
    made: new Date().toISOString().slice(0, 10), races: races.length, dry: known.length, cov: all.cov,
    /** 그 경기를 뺀 값. 여기에 없는 경기는 서킷별 값을 쓴다. */
    priors: Object.fromEntries(races.map(r => [r.sessionKey, priorFor(known, r.sessionKey, r.circuit).mu])),
    circuits: Object.fromEntries(circuits.map(c => [c, priorFor(known, 0, c).mu])), mu: all.mu,
    spread: { few: q80(t.few), hidden: q80(t.hidden[2].guess), long: q80(t.long) }, hardLife,
    /** 경기를 넷으로 나눠, 각 묶음을 빼고 맞춘 값. 보고 있는 경기가 든 묶음의 값을 쓴다. */
    folds: Array.from({ length: FOLDS }, (_, f) => { const train = races.filter((_, i) => i % FOLDS !== f); return fitParams(train, known.filter(k => train.includes(k.race))); }),
    fold: Object.fromEntries(races.map((r, i) => [r.sessionKey, i % FOLDS])), full: fitParams(races, known),
  };
  const file = join(import.meta.dirname, '../src/model.json');
  writeFileSync(file, JSON.stringify(model, (_, v) => (typeof v === 'number' && !Number.isInteger(v) ? digits(v) : v)) + '\n');
  console.log(`${races.length}경기(마른 노면 ${known.length}) → ${file}`);
  const line = (n: string, a: number[], b?: number[]) => console.log(`${n}: 평균 ${mean(a).toFixed(3)}, 80% ${q80(a).toFixed(3)}초/랩${b ? ` | 단순 가정 ${mean(b).toFixed(3)}, ${q80(b).toFixed(3)}` : ''} (${a.length}개)`);
  ORDER.forEach((c, j) => line(`가린 ${c} (경기별 ${t.hidden[j].wins}/${t.hidden[j].races}승)`, t.hidden[j].guess, t.hidden[j].same));
  line('긴 스틴트', t.long, t.flat); line('네 대의 기록만', t.few);
}
