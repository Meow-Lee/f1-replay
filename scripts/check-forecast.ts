/**
 * 레이스 중간까지의 기록만으로 끝 순위를 맞혀 본다: node scripts/check-forecast.ts [반복 수] [--write]
 * --write를 붙이면 화면에 보여줄 성적을 src/forecast.json에 적는다.
 * 맞힐 경기는 모델에서 뺀다. "지금 순위 그대로 끝난다"와, 과거에 그 순위였던 차들의 결과와 비교한다.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Race } from '../shared/types.ts';
import { gridAt, simulateRace, startError } from '../src/engine/simulate.ts';
import type { Grid, SimResult, Situation } from '../src/engine/simulate.ts';
import { fitParams, priorFor, study } from './fit-model.ts';
import { readLaps } from './laps.ts';

const RUNS = Number(process.argv.slice(2).find(a => /^\d+$/.test(a)) ?? 300), FOLDS = 4, POINTS = [0.3, 0.5, 0.7];
interface Case { race: Race; at: number; grid: Grid; result: SimResult; place: Map<number, number> }
/** 완주한 차의 최종 순위. 리타이어는 맨 뒤 */
export const finals = (race: Race, grid: Grid) => new Map(grid.cars.map(c => { const d = race.drivers.find(x => x.number === c.number)!; return [c.number, d.result?.status === 'finished' && d.result.position ? d.result.position : grid.cars.length + 1]; }));
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

export function backtest(races: Race[], pick: (r: Race) => { at: number; lap: number; situation: Situation }[]): Case[] {
  const known = study(races), out: Case[] = [];
  for (let f = 0; f < FOLDS; f++) {
    const train = races.filter((_, i) => i % FOLDS !== f), params = fitParams(train, known.filter(k => train.includes(k.race)));
    for (const race of races.filter((_, i) => i % FOLDS === f)) {
      const cases = pick(race).filter(c => !startError(race, c.lap));
      if (!cases.length) continue;
      const prior = priorFor(known, race.sessionKey, race.circuit);
      for (const c of cases) { const grid = gridAt(race, c.lap, prior); if (grid) out.push({ race, at: c.at, grid, result: simulateRace(grid, params, c.situation, RUNS, race.sessionKey), place: finals(race, grid) }); }
    }
  }
  return out;
}

const EVENTS: [string, number][] = [['우승', 1], ['3위 이내', 3], ['점수권', 10]];
export interface Score { mae: number; stay: number; brier: Record<string, [sim: number, stay: number, history: number]>; bins: { said: number; was: number; n: number }[]; cases: number; better: string }
export function score(cases: Case[]): Score {
  const err: number[] = [], stay: number[] = [], per = new Map<number, [number, number]>(), bins = Array.from({ length: 10 }, () => ({ said: 0, was: 0, n: 0 })), brier: Score['brier'] = {};
  // 과거에 같은 순위였던 차들의 결과(그 경기는 뺀다)
  const history = (c: Case, q: number, k: number) => { const v = cases.filter(x => x.race !== c.race && x.at === c.at).flatMap(x => [q - 1, q, q, q + 1].flatMap(i => (x.grid.cars[i] ? [+(x.place.get(x.grid.cars[i].number)! <= k)] : []))); return v.length ? mean(v) : 0; };
  for (const c of cases) c.grid.cars.forEach((car, q) => {
    const real = c.place.get(car.number)!, p = c.result.places.get(car.number)!, alive = p.reduce((a, b) => a + b, 0);
    if (real <= c.grid.cars.length) {
      let s = 0; const guess = p.findIndex(v => (s += v) >= alive / 2) + 1, e: [number, number] = [Math.abs(guess - real), Math.abs(q + 1 - real)];
      err.push(e[0]); stay.push(e[1]); const x = per.get(c.race.sessionKey) ?? [0, 0]; per.set(c.race.sessionKey, [x[0] + e[0], x[1] + e[1]]);
    }
    for (const [name, k] of EVENTS) {
      const said = p.slice(0, k).reduce((a, b) => a + b, 0), was = +(real <= k), b = (brier[name] ??= [0, 0, 0]);
      b[0] += (said - was) ** 2; b[1] += (+(q < k) - was) ** 2; b[2] += (history(c, q, k) - was) ** 2;
      if (said > 0.02 && said < 0.98) { const z = bins[Math.min(9, Math.floor(said * 10))]; z.said += said; z.was += was; z.n++; }
    }
  });
  const total = cases.reduce((s, c) => s + c.grid.cars.length, 0);
  for (const b of Object.values(brier)) b.forEach((v, i) => { b[i] = v / total; });
  const wins = [...per.values()];
  return { mae: mean(err), stay: mean(stay), brier, bins: bins.map(b => ({ said: b.said / b.n, was: b.was / b.n, n: b.n })), cases: cases.length, better: `${wins.filter(w => w[0] < w[1]).length}승 ${wins.filter(w => w[0] > w[1]).length}패` };
}
export const report = (name: string, s: Score) => {
  console.log(`${name} (${s.cases}회): 순위 오차 ${s.mae.toFixed(2)} / 그대로 ${s.stay.toFixed(2)}, 경기별 ${s.better}`);
  for (const [k, b] of Object.entries(s.brier)) console.log(`   ${k} 확률 오차(작을수록 좋음): 예측 ${b[0].toFixed(4)} | 그대로 ${b[1].toFixed(4)} | 과거 비율 ${b[2].toFixed(4)}`);
};

if (import.meta.main) {
  const races = readLaps(), t = performance.now();
  const plain = backtest(races, r => POINTS.map(at => ({ at, lap: Math.round(r.totalLaps * at), situation: { kind: 'none' } })));
  for (const at of POINTS) report(`전체 거리의 ${at * 100}% 시점`, score(plain.filter(c => c.at === at)));
  const s = score(plain); report('합계', s);
  console.log('   말한 확률 → 실제:', s.bins.map(b => `${(b.said * 100).toFixed(0)}→${(b.was * 100).toFixed(0)}%(${b.n})`).join(' '));
  const scAt = (r: Race) => { const lead: number[] = []; for (const d of r.drivers) for (const l of d.laps) lead[l.n] = Math.min(lead[l.n] ?? Infinity, l.start); return r.periods.filter(p => p.kind === 'sc').map(p => lead.findLastIndex(x => x <= p.from)).filter(n => n > 8); };
  const withSc = backtest(races, r => scAt(r).map(n => ({ at: 0, lap: n - 1, situation: { kind: 'sc', lap: n } }))), without = backtest(races, r => scAt(r).map(n => ({ at: 0, lap: n - 1, situation: { kind: 'none' } })));
  const sSc = score(withSc);
  report('세이프티카를 알려 줌', sSc); report('세이프티카를 모름', score(without));
  if (process.argv.includes('--write')) {
    const r2 = (v: number) => Math.round(v * 100) / 100;
    writeFileSync(join(import.meta.dirname, '../src/forecast.json'), JSON.stringify({ races: new Set(plain.map(c => c.race)).size, error: r2(s.mae), stay: r2(s.stay), bins: s.bins.map(b => [r2(b.said), r2(b.was), b.n]), sc: { cases: sSc.cases, error: r2(sSc.mae), stay: r2(sSc.stay) } }) + '\n');
  }
  console.log(`${((performance.now() - t) / 1000).toFixed(1)}초`);
}
