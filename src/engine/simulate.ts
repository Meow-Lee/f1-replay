import { inLap } from '../../shared/pits.ts';
import type { Driver, Race } from '../../shared/types.ts';
import { combine, evidence, poolLaps, predict } from './pool.ts';
import type { Prior } from './pool.ts';
import { ORDER, median, random, tyreLaps, tyresKnown, wetRace } from './strategy.ts';

/**
 * 고른 랩의 순위와 간격에서 시작해 남은 랩을 여러 번 달려 보는 시뮬레이터.
 * 그 랩까지의 기록만 쓴다. 그 뒤에 실제로 무슨 일이 있었는지는 보지 않는다.
 * 시간은 한 랩이 90초인 서킷 기준이다.
 */
export interface SimParams {
  /** 앞차를 따라잡은 랩에 추월할 로그 승산: base + margin × 앞서는 시간(초) + 서킷 */
  pass: { base: number; margin: number; circuits: Record<string, number> };
  /** 랩마다의 흔들림과, 스틴트 내내 이어지는 컨디션 차이(초) */
  noise: { lap: number; form: number };
  /** 선두가 아껴 두는 속도(랩당 초). 여유를 두고 달려 랩타임이 실력보다 느리다. */
  reserve: number;
  /** 피트에 들어갈 로그 승산. stopRow의 순서 */
  stop: { green: number[]; sc: number[]; /** 세이프티카 때 모두 같은 선택을 하는 정도 */ together: number };
  /** 서킷별 보통 스틴트 길이(전체 거리에 대한 비율) */
  stint: { base: number; circuits: Record<string, number> };
  /** 남은 거리(5칸)와 뗀 타이어별로 새로 끼운 타이어의 비율 */
  choice: number[][][];
  pit: { base: number; sc: number; circuits: Record<string, number> };
  /** 랩당 리타이어 확률 */
  dnf: number;
  sc: { rate: number; laps: number[] };
}

export interface Car {
  number: number; time: number; pace: number;
  tyre: number; age: number; stops: number; used: number;
}
export interface Grid {
  lap: number; total: number; circuit: string; beta: number[]; cars: Car[];
}

const endOf = (d: Driver, n: number): number | null => {
  const l = d.laps.find(x => x.n === n), e = d.laps.find(x => x.n === n + 1);
  return e ? e.start : l && l.time !== null ? l.start + l.time : null;
};

/** 그 랩까지의 기록만 남긴 경기 */
export function upTo(race: Race, lap: number): Race {
  const at = Math.max(...race.drivers.map(d => endOf(d, lap) ?? 0));
  return { ...race, periods: race.periods.filter(p => p.from < at), drivers: race.drivers.map(d => ({ ...d, laps: d.laps.filter(l => l.n <= lap) })) };
}

/** 시뮬레이션을 시작할 수 있는 랩인지, 안 되면 이유 */
export function startError(race: Race, lap: number): string | null {
  if (wetRace(race)) return '비가 온 경기는 예측하지 않습니다. 비슷한 과거 경기가 적어 맞는지 확인할 수 없습니다.';
  if (!race.hasPits) return '원본에 피트 기록이 없는 경기라 예측할 수 없습니다.';
  if (lap < 8) return '8랩은 지나야 드라이버들의 속도를 알 수 있습니다.';
  if (race.totalLaps - lap < 3) return '남은 랩이 너무 적습니다.';
  return null;
}

export function gridAt(race: Race, lap: number, prior: Prior): Grid | null {
  const past = upTo(race, lap), { laps, scale } = poolLaps(past);
  if (laps.length < 60) return null;
  const beta = combine(prior, evidence(laps, prior)).mu;
  const residual = new Map<number, number[]>();
  for (const l of laps) residual.set(l.d, [...residual.get(l.d) ?? [], l.time - predict(beta, l)]);
  const middle = median([...residual.values()].map(median)), cars: Car[] = [];
  const first = Math.min(...race.drivers.flatMap(d => endOf(d, lap) ?? []));
  for (const d of race.drivers) {
    if (d.result?.status === 'dns' || (d.retiredAt !== null && d.retiredAt <= first)) continue;
    // 한 바퀴 넘게 뒤진 차는 선두가 이 랩을 끝낸 순간까지의 기록만 쓰고, 나머지는 제 속도로 달린다고 본다.
    let n = lap, t = endOf(d, n);
    while (n > 0 && (t === null || t - first > 90 / scale)) { n--; t = endOf(d, n); if (t !== null && t <= first) break; }
    if (t === null || lap - n > 5) continue;
    const seen = residual.get(d.number) ?? [], rate = seen.length ? median(seen) : middle, share = seen.length / (seen.length + 4);
    const pace = middle + (rate - middle) * share + (seen.length ? 0 : 0.5);
    const tyres = tyresKnown(d) ? tyreLaps(d) : d.stints.map(s => ({ from: s.from, to: s.to, compound: s.compound, age: s.ageAtStart }));
    const now = tyres.findLast(s => s.from <= lap), j = now?.compound ? ORDER.indexOf(now.compound) : -1;
    const before = tyres.filter(s => s.from <= lap);
    cars.push({ number: d.number, time: t * scale + (lap - n) * (90 + rate), pace, tyre: j < 0 ? 1 : j, age: (now?.age ?? 0) + (now ? lap - now.from + 1 : lap), stops: d.pits.filter(p => p.stopped && inLap(d, p) <= lap).length,
      used: before.reduce((s, x) => { const k = x.compound ? ORDER.indexOf(x.compound) : -1; return k < 0 ? s : s | (1 << k); }, 0) || 1 << (j < 0 ? 1 : j) });
  }
  cars.sort((a, b) => a.time - b.time);
  return cars.length < 5 ? null : { lap, total: race.totalLaps, circuit: race.circuit, beta, cars };
}

export const two = (used: number) => (used & (used - 1)) !== 0;
/** 피트에 들어갈지를 가르는 값들. ahead는 나보다 스톱을 더 한 차의 비율 */
export function stopRow(age: number, life: number, progress: number, used: number, ahead: number): number[] {
  const a = Math.min(2.5, age / life), need = two(used) ? 0 : 1;
  return [1, a, a * a, progress, need, need * Math.max(0, progress - 0.6), ahead, (1 - need) * Math.max(0, progress - 0.7)];
}
export const chance = (w: number[], x: number[]) => { let s = 0; for (let i = 0; i < w.length; i++) s += w[i] * x[i]; return 1 / (1 + Math.exp(-s)); };

/** 모두에게 똑같이 드는 마음 z를 더한 확률. 평균은 그대로다. */
export const jointly = (w: number[], x: number[], together: number, z: number) => { let s = 0; for (let i = 0; i < w.length; i++) s += w[i] * x[i]; return 1 / (1 + Math.exp(-(s * Math.sqrt(1 + 0.346 * together ** 2) + together * z))); };

export type Situation = { kind: 'none' } | { kind: 'sc'; lap: number };
export interface SimResult {
  runs: number;
  /** 드라이버별로 1위부터 각 순위로 끝난 비율. 마지막 칸 뒤의 나머지는 리타이어 */
  places: Map<number, number[]>;
  out: Map<number, number>;
}

export function simulateRace(g: Grid, p: SimParams, situation: Situation, runs = 2000, seed = 1): SimResult {
  const N = g.cars.length, u = random(seed * 7919 + g.lap), { beta } = g;
  let spare: number | null = null;
  const normal = () => { if (spare !== null) { const v = spare; spare = null; return v; } const r = Math.sqrt(-2 * Math.log(1 - u())), a = 2 * Math.PI * u(); spare = r * Math.sin(a); return r * Math.cos(a); };
  const pass = p.pass.base + (p.pass.circuits[g.circuit] ?? 0), life = (p.stint.circuits[g.circuit] ?? p.stint.base) * g.total, pitLoss = p.pit.circuits[g.circuit] ?? p.pit.base;
  const count = g.cars.map(() => new Array<number>(N).fill(0)), out = new Array<number>(N).fill(0);
  const T = new Float64Array(N), form = new Float64Array(N), next = new Float64Array(N), fair = new Float64Array(N), age = new Int32Array(N), tyre = new Int32Array(N), stops = new Int32Array(N), used = new Int32Array(N), boxed = new Uint8Array(N), order = new Int32Array(N);
  const pace = Float64Array.from(g.cars, (c, i) => 90 + c.pace - (i ? 0 : p.reserve)), offset = Float64Array.of(0, beta[1], beta[2]), wear = Float64Array.of(beta[3], beta[4], beta[5]);
  const MAX = 9, ranks = new Int32Array(MAX + 1), steady = Math.sqrt(1 + 0.346 * p.stop.together ** 2);

  const choose = (i: number, left: number) => {
    const row = p.choice[Math.min(4, Math.floor((left / g.total) * 5))][tyre[i]];
    const ok = (k: number) => two(used[i] | (1 << k)) || left > g.total * 0.45;
    const sum = row.reduce((s, v, k) => s + (ok(k) ? v : 0), 0);
    let r = u() * sum;
    for (let k = 0; k < 3; k++) if (ok(k) && (r -= row[k]) <= 0) return k;
    return (tyre[i] + 1) % 3;
  };

  for (let run = 0; run < runs; run++) {
    let field = N, scFrom = Infinity, scTo = -1, mood = 0;
    g.cars.forEach((c, i) => { T[i] = c.time; form[i] = p.noise.form * normal(); age[i] = c.age; tyre[i] = c.tyre; stops[i] = c.stops; used[i] = c.used; order[i] = i; });
    const call = (lap: number) => { scFrom = lap; mood = normal(); scTo = lap + p.sc.laps[Math.floor(u() * p.sc.laps.length)] - 1; };
    for (let n = g.lap + 1; n <= g.total; n++) {
      if (situation.kind === 'sc' && situation.lap === n) call(n);
      else if (n > scTo + 1 && u() < p.sc.rate && !(situation.kind === 'sc' && n < situation.lap)) call(n);
      const sc = n >= scFrom && n <= scTo, progress = n / g.total;
      let size = 0;
      for (let q = 0; q < field; q++) { const i = order[q]; if (u() < p.dnf) out[i]++; else order[size++] = i; }
      field = size;
      ranks.fill(0);
      for (let q = 0; q < field; q++) ranks[Math.min(MAX, stops[order[q]])]++;
      for (let k = MAX - 1; k >= 0; k--) ranks[k] += ranks[k + 1];
      // stopRow와 같은 식을 배열을 만들지 않고 푼다. 수백만 번 도는 곳이다.
      const w = sc ? p.stop.sc : p.stop.green, fixed = w[0] + w[3] * progress, needs = w[4] + w[5] * Math.max(0, progress - 0.6), free = w[7] * Math.max(0, progress - 0.7), may = n < g.total && !(sc && n > scFrom);
      for (let q = 0; q < field; q++) {
        const i = order[q], stint = Math.min(2.5, age[i] / life);
        let odds = fixed + (w[1] + w[2] * stint) * stint + (two(used[i]) ? free : needs) + (w[6] * (stops[i] < MAX ? ranks[stops[i] + 1] : 0)) / size;
        if (sc) odds = odds * steady + p.stop.together * mood;
        boxed[i] = may && u() * (1 + Math.exp(-odds)) < 1 ? 1 : 0;
        // 추월은 그 랩의 운이 아니라 실력 차이로 정해지므로, 흔들림을 뺀 시간도 함께 둔다.
        fair[i] = T[i] + pace[i] + beta[0] * n + offset[tyre[i]] + wear[tyre[i]] * age[i] + form[i];
        next[i] = (sc ? T[i] + 126 : fair[i] + p.noise.lap * normal()) + (boxed[i] ? (sc ? p.pit.sc : pitLoss) + 1.2 * Math.abs(normal()) : 0);
        age[i]++;
      }
      if (sc) {
        // 세이프티카 뒤로 줄을 선다.
        for (let q = 1; q < field; q++) { const i = order[q]; let at = q; while (at > 0 && next[order[at - 1]] > next[i]) { order[at] = order[at - 1]; at--; } order[at] = i; }
        for (let q = 1; q < field; q++) next[order[q]] = Math.min(next[order[q]], next[order[q - 1]] + 0.4 + 0.5 * u());
      } else {
        for (let q = 1; q < field; q++) {
          const i = order[q];
          let at = q;
          while (at > 0) {
            const j = order[at - 1], margin = Math.min(3, fair[j] - fair[i]);
            if (next[j] <= next[i]) break;
            if (!boxed[i] && !boxed[j] && (margin <= 0 || u() * (1 + Math.exp(-(pass + p.pass.margin * margin))) >= 1)) { next[i] = next[j] + 0.25 + 0.5 * u(); break; }
            order[at] = j; at--;
          }
          order[at] = i;
        }
      }
      for (let q = 0; q < field; q++) {
        const i = order[q];
        T[i] = next[i];
        if (!boxed[i]) continue;
        tyre[i] = choose(i, g.total - n);
        used[i] |= 1 << tyre[i]; age[i] = 0; stops[i]++; form[i] = 0.5 * form[i] + 0.87 * p.noise.form * normal();
      }
    }
    for (let q = 0; q < field; q++) count[order[q]][q]++;
  }
  return { runs, places: new Map(g.cars.map((c, i) => [c.number, count[i].map(v => v / runs)])), out: new Map(g.cars.map((c, i) => [c.number, out[i] / runs])) };
}

/** 나눠 돌린 결과를 합친다. */
export function mergeRuns(list: SimResult[]): SimResult {
  const runs = list.reduce((s, r) => s + r.runs, 0), share = (f: (r: SimResult) => number) => list.reduce((s, r) => s + f(r) * r.runs, 0) / runs, [first] = list;
  return { runs, places: new Map([...first.places].map(([n, p]) => [n, p.map((_, i) => share(r => r.places.get(n)![i]))])), out: new Map([...first.out.keys()].map(n => [n, share(r => r.out.get(n)!)])) };
}
