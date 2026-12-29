import { useMemo, useState } from 'react';
import type { RadioCall } from '../../shared/radio.ts';
import { inLap, tyresAround } from '../../shared/pits.ts';
import type { Driver, Pit, Race } from '../../shared/types.ts';
import type { Clock } from '../engine/clock.ts';
import { LEVEL, PART, callsAround, findings, fromCalls, troubles } from '../engine/damage.ts';
import { timeCalls } from '../engine/radio.ts';
import type { TimedCall } from '../engine/radio.ts';
import { fitTyres, lapChoices, paceDrop, simulate, wearLoss } from '../engine/strategy.ts';
import type { ModelResult, Outcome, Scenario, WhatIf } from '../engine/strategy.ts';
import { COMPOUND, DASH, ticks } from '../format.ts';
import { useClock } from '../hooks.ts';
import { learnedFor } from '../model.ts';
import { CarModel } from './CarModel.tsx';
import { DriverSelect } from './DriverSelect.tsx';
import { Tyre } from './Leaderboard.tsx';
import { LineChart } from './LineChart.tsx';

/** 사용자가 세운 가정과 그 결과 */
export interface Plan { driver: number; enter: number; scenario: Scenario; result: WhatIf; ghost: boolean }

const models = new WeakMap<Race, ModelResult>();
const modelOf = (race: Race) => { let m = models.get(race); if (!m) models.set(race, m = fitTyres(race, learnedFor(race))); return m; };
const name = (c: string | null | undefined) => (c ? COMPOUND[c]?.name ?? c : '기록 없음');
const later = (v: number) => (Math.abs(v) < 0.05 ? '차이 없음' : `${Math.abs(v).toFixed(1)}초 ${v > 0 ? '늦음' : '빠름'}`);
const place = (o: Outcome) => (o.best === o.worst ? `P${o.best}` : `P${o.best}~P${o.worst}`);

/** 피트스톱 대신 차량 이상을 고른 상태 */
const ISSUE = -1;

interface Props { race: Race; clock: Clock; number: number; onSelect: (n: number) => void; radio: RadioCall[] | null | undefined; focus: number | null; onFocus: (enter: number | null) => void; plan: Plan | null; onPlan: (p: Plan | null) => void }

export function PitPanel({ race, clock, number, onSelect, radio, focus, onFocus, plan, onPlan }: Props) {
  const t = useClock(clock, 2);
  const d = race.drivers.find(x => x.number === number)!;
  // 아직 하지 않은 피트스톱은 보여주지 않는다. 이벤트로 건너올 때는 몇 초 앞에서 시작한다.
  const stops = d.pits.filter(p => (p.stopped || p.reasons.some(r => r.kind === 'penalty')) && p.enter <= t + 5);
  const calls = useMemo(() => timeCalls(race, radio ?? []), [race, radio]);
  const issues = troubles(d.pits, number, calls, t), onIssue = issues.length > 0 && (focus === ISSUE || !stops.length);
  const pit = onIssue ? undefined : stops.find(p => p.enter === focus) ?? stops.at(-1);
  return (
    <div className="pitpanel">
      <DriverSelect label="드라이버" race={race} value={number} onChange={onSelect} />
      {(stops.length > 0 || onIssue) && <div className="seg stops" role="group" aria-label="피트스톱">
        {stops.map((p, i) => <button key={p.enter} aria-pressed={p === pit} onClick={() => onFocus(p.enter)}>{i + 1}차 {inLap(d, p)}랩</button>)}
        {issues.length > 0 && <button aria-pressed={onIssue} onClick={() => onFocus(ISSUE)}>차량 이상</button>}
      </div>}
      {pit ? <Stop key={`${number}-${pit.enter}`} race={race} d={d} pit={pit} calls={calls} plan={plan} onPlan={onPlan} />
        : onIssue ? <Trouble year={race.year} d={d} issues={issues} out={d.retiredAt !== null && t >= d.retiredAt} />
        : <p className="muted">{race.hasPits ? `${d.code}는 아직 피트에 들어오지 않았습니다.` : '이 경기는 원본에 피트 기록이 없습니다.'}</p>}
    </div>
  );
}

/** 피트스톱 기록 없이 무전에서만 드러난 이상 */
function Trouble({ year, d, issues, out }: { year: number; d: Driver; issues: TimedCall[]; out: boolean }) {
  const last = issues.at(-1)!, tyre = d.stints.findLast(s => s.from <= Math.max(1, last.lap))?.compound ?? null;
  // 같은 부위를 여러 번 말했으면 도면에는 한 번만 표시한다.
  const found = fromCalls(issues), marks = found.filter((f, i) => found.findIndex(g => g.part === f.part) === i);
  return <>
    <CarModel year={year} color={d.color} tyre={tyre} findings={marks} />
    <dl className="facts">
      <div><dt>차체</dt><dd>{found.map((f, i) => <span key={i} className={f.level}><b>{issues[i].lap}랩 {PART[f.part!]} · {LEVEL[f.level]}</b> {f.note}</span>)}</dd></div>
      {out && <div><dt>결과</dt><dd><span>{d.laps.at(-1)?.n}랩에 리타이어</span></dd></div>}
    </dl>
  </>;
}

function Stop({ race, d, pit, calls: all, plan, onPlan }: { race: Race; d: Driver; pit: Pit; calls: TimedCall[]; plan: Plan | null; onPlan: (p: Plan | null) => void }) {
  const fit = modelOf(race), model = fit.ok ? fit.model : null;
  const calls = useMemo(() => callsAround(pit, d.number, all), [all, pit, d]);
  const found = useMemo(() => findings(pit, calls), [pit, calls]);
  const { before, after } = tyresAround(d, pit), n = inLap(d, pit);
  const used = before && before.ageAtStart !== null ? before.ageAtStart + n - Math.min(before.from, n) + 1 : null;
  const worn = model && before?.compound && used !== null ? wearLoss(model, before.compound, used) : null;
  const drop = model && !pit.reasons.some(r => r.kind === 'sc' || r.kind === 'red') ? paceDrop(race, d, pit, model) : null;
  const why = pit.reasons.filter(r => r.kind !== 'long' && r.kind !== 'damage');
  const talk = calls.filter(c => c.ko && !c.part);
  return <>
    <CarModel year={race.year} color={d.color} tyre={before?.compound ?? null} findings={found} />
    <dl className="facts">
      <div><dt>이유</dt><dd>{why.length ? why.map(r => <span key={r.kind}>{r.note}</span>) : <span>{pit.stopped ? '타이어 교체' : '피트레인 통과'}</span>}{talk.map(c => <span key={c.url} className="muted">무전 “{c.ko}”</span>)}</dd></div>
      {pit.stopped && <div><dt>타이어</dt><dd>
        <span className="swap"><Tyre compound={before?.compound ?? null} />{used === null ? name(before?.compound) : `${used}랩 사용`}<span aria-hidden="true">→</span><Tyre compound={after?.compound ?? null} />{!after ? '기록 없음' : after.ageAtStart ? `${after.ageAtStart}랩 쓴 것` : '새것'}</span>
        {worn !== null && worn >= 0.05 && <span className="muted">마모로 새 타이어보다 랩당 약 {worn.toFixed(1)}초 느려짐</span>}
      </dd></div>}
      <div><dt>차체</dt><dd>
        {found.length ? found.map((f, i) => <span key={i} className={f.level}><b>{f.part ? `${PART[f.part]} · ` : ''}{LEVEL[f.level]}</b> {f.note}</span>) : <span>파손 단서 없음</span>}
        {drop !== null && drop >= 0.3 && <span className="muted">직전 랩들이 예상보다 랩당 {drop.toFixed(1)}초 느렸음</span>}
      </dd></div>
      <div><dt>정차</dt><dd><span>{pit.stop === null || pit.stop === 0 ? '기록 없음' : pit.stop > 300 ? '경기 중단' : `${pit.stop.toFixed(1)}초`}</span></dd></div>
    </dl>
    {pit.stopped && <section className="whatif">
      <h3>타이어를 다르게 바꿨다면</h3>
      {!fit.ok ? <p className="muted">{fit.why}</p> : <Simulator race={race} d={d} pit={pit} model={fit.model} current={after?.compound ?? null} plan={plan?.driver === d.number && plan.enter === pit.enter ? plan : null} onPlan={onPlan} />}
    </section>}
  </>;
}

function Simulator({ race, d, pit, model, current, plan, onPlan }: { race: Race; d: Driver; pit: Pit; model: Extract<ModelResult, { ok: true }>['model']; current: string | null; plan: Plan | null; onPlan: (p: Plan | null) => void }) {
  const n = inLap(d, pit), laps = useMemo(() => lapChoices(race, d, pit), [race, d, pit]);
  const [compound, setCompound] = useState(plan?.scenario.compound ?? model.compounds.find(c => c !== current) ?? model.compounds[0]);
  const [lap, setLap] = useState(plan?.scenario.lap ?? n);
  const change = (c: string, l: number) => { setCompound(c); setLap(l); onPlan(null); };
  const run = () => { const scenario = { compound, lap }; onPlan({ driver: d.number, enter: pit.enter, scenario, result: simulate(race, d, pit, model, scenario), ghost: true }); };
  const o = plan?.result.ok ? plan.result.outcome : null, missing = ['SOFT', 'MEDIUM', 'HARD'].filter(c => !model.compounds.includes(c));
  return <>
    <div className="row">
      <select aria-label="타이어" value={compound} onChange={e => change(e.target.value, lap)}>{model.compounds.map(c => <option key={c} value={c}>{name(c)}{c === current ? ' (실제)' : model.guessed.includes(c) ? ' (추정)' : ''}</option>)}</select>
      <select aria-label="피트 랩" value={lap} disabled={laps.length < 2} onChange={e => change(compound, Number(e.target.value))}>{laps.map(l => <option key={l} value={l}>{l}랩{l === n ? ' (실제)' : ''}</option>)}</select>
      <button className="primary" onClick={run} disabled={compound === current && lap === n}>결과 예측하기</button>
    </div>
    {missing.length > 0 && <p className="muted">이 경기에서 거의 쓰지 않은 타이어({missing.map(name).join(', ')})는 고를 수 없습니다. 다른 경기의 기록으로는 믿을 만한 추정이 되지 않습니다.</p>}
    {plan && !plan.result.ok && <p role="status">{plan.result.why}</p>}
    {o && <div role="status">
      <p className="verdict">{o.actual !== null ? <>실제 P{o.actual} → 예상 <b>{place(o)}</b></> : <><b>{o.until!.lap}랩</b>까지만 비교</>} {o.estimate.length > 0 && <span className="badge">추정</span>}<span>{later(o.diff)}</span></p>
      <p className="muted">80% 범위: {later(o.low)} ~ {later(o.high)}{o.actual !== null && '. 결승선을 통과한 순서 기준'}</p>
      {o.estimate.map(e => <p key={e} className="muted">{e}</p>)}
      {o.until && <p className="muted">{o.until.why === 'neutral' ? '이후 세이프티카나 적기로 간격이 다시 좁혀져 최종 순위는 예측하지 않습니다.' : '완주하지 못해 최종 순위는 예측하지 않습니다.'}</p>}
      {o.illegal && <p>마른 경기에서는 타이어를 두 종류 이상 써야 해서, 실제로는 규정 위반입니다.</p>}
      <Diff o={o} color={d.color} />
      <label className="check"><input type="checkbox" checked={plan!.ghost} onChange={e => onPlan({ ...plan!, ghost: e.target.checked })} />트랙에 가상 차량 표시</label>
      <p className="muted">앞차에 막히는 시간과 다른 팀의 대응은 계산하지 않습니다.</p>
    </div>}
  </>;
}

function Diff({ o, color }: { o: Outcome; color: string }) {
  const v = o.laps.map(l => l.diff), lo = Math.min(-1, ...v), hi = Math.max(1, ...v), pad = (hi - lo) * 0.08;
  const x: [number, number] = [o.laps[0].n, Math.max(o.laps[0].n + 1, o.laps.at(-1)!.n)];
  return <>
    <h3>실제와의 차이 <span className="muted">위로 갈수록 늦음</span></h3>
    <LineChart title="랩별 누적 시간 차이" height={104} x={x} y={[lo - pad, hi + pad]} yTicks={ticks(lo, hi, 3)} xTicks={ticks(x[0], x[1], 5).filter(Number.isInteger)} zero
      lines={[{ name: '가정 − 실제', color, points: o.laps.map(l => [l.n, l.diff]) }]} formatX={l => `${l}랩`} formatY={s => (s === null ? DASH : `${s > 0 ? '+' : ''}${Number(s.toFixed(1))}`)} />
  </>;
}
