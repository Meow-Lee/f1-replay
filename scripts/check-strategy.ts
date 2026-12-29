/** 타이어 예측이 실제와 얼마나 맞는지 저장된 경기로 잰다: node scripts/check-strategy.ts */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { inLap } from '../shared/pits.ts';
import type { Race } from '../shared/types.ts';
import { learnedFor } from '../src/model.ts';
import { fitTyres, lapChoices, simulate } from '../src/engine/strategy.ts';

const DIR = join(import.meta.dirname, '../data');
for (const key of readdirSync(DIR).filter(k => existsSync(join(DIR, k, 'race.json')))) {
  const race: Race = JSON.parse(readFileSync(join(DIR, key, 'race.json'), 'utf8')), began = performance.now(), fit = fitTyres(race, learnedFor(race)), took = performance.now() - began;
  console.log(`\n${key} ${race.year} ${race.name}`);
  if (!fit.ok) { console.log(`  ${fit.why}`); continue; }
  const m = fit.model, k = m.compounds.length;
  console.log(`  ${m.compounds.map((c, j) => `${c}${m.guessed.includes(c) ? '(추정)' : ''} ${j ? (m.beta[j] >= 0 ? '+' : '') + m.beta[j].toFixed(2) : '기준'}초, 마모 ${m.beta[k + j].toFixed(3)}초/랩, 최대 ${m.maxAge[c]}랩`).join(' | ')}`);
  console.log(`  연료 ${m.beta[0].toFixed(3)}초/랩, 피트 손실 ${m.pitLoss.toFixed(1)}초, 스틴트 오차(80%) 랩당 ${m.spread.toFixed(2)}초, 범위 적중률 ${m.coverage === null ? '—' : (m.coverage * 100).toFixed(0)}%, 계산 ${took.toFixed(0)}ms`);
  const why = new Map<string, number>(), widths: number[] = [], ranks: number[] = []; let done = 0, all = 0; const show: string[] = [];
  for (const d of race.drivers) for (const p of d.pits) {
    if (!p.stopped) continue;
    const n = inLap(d, p);
    for (const c of m.compounds) {
      all++;
      const r = simulate(race, d, p, m, { compound: c, lap: n });
      if (!r.ok) { const w = r.why.replace(/\d+/g, 'N'); why.set(w, (why.get(w) ?? 0) + 1); continue; }
      const o = r.outcome; done++;
      if (o.diff === 0 && o.high === 0) continue;
      widths.push(o.high - o.low); if (o.best) ranks.push(o.worst! - o.best);
      if (show.length < 5) show.push(`${d.code} ${n}랩 → ${c}: ${o.diff >= 0 ? '+' : ''}${o.diff.toFixed(1)}초 (${o.low.toFixed(1)}~${o.high.toFixed(1)}) ${o.actual ? `실제 P${o.actual} → P${o.best}~P${o.worst}` : `${o.until!.lap}랩까지(${o.until!.why})`}`);
    }
    lapChoices(race, d, p);
  }
  const med = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1];
  console.log(`  가정 ${done}/${all}개 계산, 범위 폭 중앙 ${med(widths)?.toFixed(1)}초, 순위 폭 중앙 ${med(ranks)}`);
  for (const [w, c] of why) console.log(`    제외 ${c}: ${w}`);
  for (const s of show) console.log(`    ${s}`);
}
