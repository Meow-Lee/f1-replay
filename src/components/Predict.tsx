import { useEffect, useMemo, useRef, useState } from 'react';
import type { Race } from '../../shared/types.ts';
import type { Clock } from '../engine/clock.ts';
import { gridAt, mergeRuns, simulateRace, startError } from '../engine/simulate.ts';
import type { SimResult, Situation } from '../engine/simulate.ts';
import { leaderLapAt } from '../engine/state.ts';
import raw from '../forecast.json' with { type: 'json' };
import { useClock } from '../hooks.ts';
import { learnedFor, paramsFor } from '../model.ts';
import { DriverSelect } from './DriverSelect.tsx';

const PAST = raw as unknown as { races: number; error: number; stay: number; bins: [said: number, was: number, n: number][]; sc: { cases: number; error: number; stay: number } };
const RUNS = 2000, PARTS = 5;
interface Answer { from: number; sc: number | null; result: SimResult; plain: SimResult | null }

const upTo = (p: number[], k: number) => p.slice(0, k).reduce((a, b) => a + b, 0);
export const percent = (v: number) => (v > 0 && v < 0.01 ? '1% 미만' : v < 1 && v > 0.99 ? '99% 초과' : `${Math.round(v * 100)}%`);

export function Predict({ race, clock, lapStarts, number, onSelect }: { race: Race; clock: Clock; lapStarts: number[]; number: number; onSelect: (n: number) => void }) {
  const t = useClock(clock, 2), done = Math.max(0, leaderLapAt(lapStarts, t) - 1);
  const [sc, setSc] = useState(false), [ahead, setAhead] = useState(1), [answer, setAnswer] = useState<Answer | null>(null), [busy, setBusy] = useState<number | null>(null);
  const error = startError(race, done), d = race.drivers.find(x => x.number === number)!;
  const latest = race.totalLaps - 2 - done, wait = Math.min(ahead, Math.max(1, latest));
  const job = useRef(0);
  useEffect(() => () => { job.current++; }, []);
  const clear = () => { job.current++; setBusy(null); setAnswer(null); };
  /** 화면이 멈추지 않게 나눠서 돌린다. */
  const run = async () => {
    const id = ++job.current, grid = gridAt(race, done, learnedFor(race).prior), params = paramsFor(race);
    if (!grid) return;
    const kinds: Situation[] = sc ? [{ kind: 'none' }, { kind: 'sc', lap: done + wait }] : [{ kind: 'none' }], results: SimResult[] = [];
    for (const [k, situation] of kinds.entries()) {
      const parts: SimResult[] = [];
      for (let i = 0; i < PARTS; i++) {
        setBusy((k * PARTS + i) / (kinds.length * PARTS));
        await new Promise(r => setTimeout(r));
        if (job.current !== id) return;
        parts.push(simulateRace(grid, params, situation, RUNS / PARTS, race.sessionKey + i));
      }
      results.push(mergeRuns(parts));
    }
    setBusy(null);
    setAnswer({ from: done, sc: sc ? done + wait : null, plain: sc ? results[0] : null, result: results.at(-1)! });
  };
  return (
    <div className="predict">
      <DriverSelect label="드라이버" race={race} value={number} onChange={onSelect} />
      {error ? <p className="muted">{error}</p> : <>
        <p><b>{done}랩</b>까지의 기록만으로 남은 {race.totalLaps - done}랩을 예측합니다.</p>
        <div className="row">
          <select aria-label="상황" value={sc ? 'sc' : 'none'} onChange={e => { setSc(e.target.value === 'sc'); clear(); }}>
            <option value="none">그대로 진행</option>
            <option value="sc">세이프티카가 나온다면</option>
          </select>
          {sc && <select aria-label="세이프티카 시점" value={wait} onChange={e => { setAhead(Number(e.target.value)); clear(); }}>
            {Array.from({ length: Math.min(12, latest) }, (_, i) => <option key={i} value={i + 1}>{done + i + 1}랩에</option>)}
          </select>}
          <button className="primary" onClick={run} disabled={busy !== null}>{busy !== null ? '계산 중' : answer ? '다시 예측하기' : '예측하기'}</button>
        </div>
      </>}
      {busy !== null && <progress value={busy} aria-label="계산 진행" />}
      {answer && busy === null && <Result race={race} answer={answer} number={number} code={d.code} />}
      {!answer && !error && <p className="muted">남은 랩을 {RUNS.toLocaleString()}번 달려 보고 순위마다 확률을 냅니다. 타이어를 바꿨을 때의 차이는 피트 탭에서 볼 수 있습니다.</p>}
    </div>
  );
}

function Result({ race, answer, number, code }: { race: Race; answer: Answer; number: number; code: string }) {
  const { result, plain, from, sc } = answer, p = result.places.get(number), before = plain?.places.get(number), d = race.drivers.find(x => x.number === number)!;
  const real = d.result?.status === 'finished' ? d.result.position : null;
  const likely = useMemo(() => (p ? p.indexOf(Math.max(...p)) + 1 : 0), [p]);
  if (!p) return <p className="muted" role="status">{code}는 {from}랩 전에 경기를 마쳐 예측할 수 없습니다.</p>;
  const events: [string, number][] = [...(sc === null ? [['우승', 1] as [string, number]] : []), ['3위 이내', 3], ['점수권', 10]];
  const said = upTo(p, 3), bin = PAST.bins[Math.min(9, Math.floor(said * 10))], top = Math.max(...p, ...(before ?? []));
  return (
    <div role="status">
      <p className="verdict"><span className="badge">추정</span>{sc !== null && `${sc}랩에 세이프티카가 나오면 `}<b>P{likely}</b> 가능성이 가장 높음 <span>{real !== null ? `실제 P${real}` : '실제로는 완주하지 못함'}</span></p>
      <dl className="odds">{events.map(([name, k]) => <div key={name}><dt>{name}</dt><dd><b>{percent(upTo(p, k))}</b>{before && <span className="muted">그대로면 {percent(upTo(before, k))}</span>}</dd></div>)}
        <div><dt>리타이어</dt><dd><b>{percent(result.out.get(number)!)}</b></dd></div></dl>
      <h3>순위별 확률 <span className="muted">{from}랩 기준</span></h3>
      <ol className="places" aria-label={`${code}의 순위별 확률`}>
        {p.map((v, i) => (
          <li key={i} className={i + 1 === real ? 'real' : ''} title={`P${i + 1} ${percent(v)}${before ? `, 그대로면 ${percent(before[i])}` : ''}${i + 1 === real ? ', 실제 결과' : ''}`}>
            <span className="bar" aria-hidden="true">{before && <i className="was" style={{ height: `${(before[i] / top) * 100}%` }} />}<i style={{ height: `${(v / top) * 100}%`, background: d.color }} /></span>
            <span className="n">{i + 1}</span><span className="sr">{percent(v)}{i + 1 === real ? ' 실제 결과' : ''}</span>
          </li>
        ))}
      </ol>
      <p className="muted">{before && '점선은 세이프티카가 없을 때입니다. '}{real !== null && '밑줄 친 숫자가 실제 순위입니다.'}</p>
      {sc === null
        ? <p className="muted">과거 {PAST.races}경기로 시험했을 때, 이 정도({percent(bin[0])} 안팎)라고 한 일은 실제로 {percent(bin[1])} 일어났습니다. 평균 순위 오차는 {PAST.error}칸으로, 순위가 그대로 끝난다고 볼 때({PAST.stay}칸)보다 작습니다.</p>
        : <p className="muted">과거 세이프티카 {PAST.sc.cases}번으로 시험한 평균 순위 오차는 {PAST.sc.error}칸입니다(그대로 끝난다고 볼 때 {PAST.sc.stay}칸). 우승 확률은 시험에서 잘 맞지 않아 보여주지 않습니다.</p>}
    </div>
  );
}
