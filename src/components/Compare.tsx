import { useMemo } from 'react';
import type { Race } from '../../shared/types.ts';
import type { Clock } from '../engine/clock.ts';
import { gapByLap, lapAt } from '../engine/state.ts';
import { DASH, lapTime, ticks } from '../format.ts';
import { useClock } from '../hooks.ts';
import { CarPhoto } from './CarPhoto.tsx';
import { DriverSelect } from './DriverSelect.tsx';
import { LineChart } from './LineChart.tsx';

const COLORS = ['#338ced', '#e76624'];

const signed = (v: number, digits = 3) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}`;

export function Compare({ race, clock, a, b, onA, onB }: { race: Race; clock: Clock; a: number; b: number; onA: (n: number) => void; onB: (n: number) => void }) {
  const t = useClock(clock, 2);
  const A = race.drivers.find(d => d.number === a)!, B = race.drivers.find(d => d.number === b)!;
  const gaps = useMemo(() => gapByLap(A, B), [A, B]);
  const times = useMemo(() => {
    const all = [...A.laps, ...B.laps].flatMap(l => (l.time ? [l.time] : [])).sort((p, q) => p - q);
    if (!all.length) return null;
    // 피트나 세이프티카 랩 때문에 나머지 차이가 눌리지 않게 위쪽을 자른다.
    const lo = Math.floor(all[0] - 0.5), median = all[all.length >> 1], hi = Math.ceil(Math.max(lo + 4, Math.min(all.at(-1)! + 0.5, median * 1.08)));
    return { lo, hi };
  }, [A, B]);
  const last = Math.max(2, race.totalLaps), xTicks = [1, ...ticks(1, last).filter(v => v > 1)];
  const lap = lapAt(A, t), now = lap ? Math.min(last, lap.n - 1 + (lap.time ? Math.min(1, (t - lap.start) / lap.time) : 0)) : undefined;
  const seek = (n: number) => { const l = A.laps.find(x => x.n === n) ?? B.laps.find(x => x.n === n); if (l) clock.seek(l.start); };
  const vals = gaps.map(g => g.gap), lo = Math.min(-1, ...vals), hi = Math.max(1, ...vals), pad = (hi - lo) * 0.06;
  const current = lap && gaps.findLast(g => g.lap < lap.n);
  const lapB = new Map(B.laps.map(l => [l.n, l])), lapA = new Map(A.laps.map(l => [l.n, l])), gapAt = new Map(gaps.map(g => [g.lap, g.gap]));
  const rows = [...new Set([...lapA.keys(), ...lapB.keys()])].sort((p, q) => p - q);

  return (
    <div className="compare">
      <div className="pair"><DriverSelect label="드라이버 A" race={race} value={a} onChange={onA} color={COLORS[0]} /><DriverSelect label="드라이버 B" race={race} value={b} onChange={onB} color={COLORS[1]} /></div>
      <div className={A.team === B.team ? undefined : 'pair'}>{(A.team === B.team ? [A] : [A, B]).map(d => <CarPhoto key={d.number} year={race.year} team={d.team} color={d.color} />)}</div>
      <p className="lead">{current ? current.gap === 0 ? `${current.lap}랩까지 두 차의 차이가 없습니다.` : <><b>{current.gap > 0 ? A.code : B.code}</b>가 <b>{Math.abs(current.gap).toFixed(3)}초</b> 앞서 {current.lap}랩을 마쳤습니다.</> : '첫 랩을 마치면 간격이 나옵니다.'}</p>

      <h3>랩을 마친 시각의 차이 <span className="muted">초, 0보다 위면 {A.code}가 앞섬</span></h3>
      {gaps.length ? <LineChart title={`${A.code}와 ${B.code}의 간격`} height={170} x={[1, last]} y={[lo - pad, hi + pad]} yTicks={ticks(lo, hi)} xTicks={xTicks} zero now={now} onPick={seek}
        formatX={v => `${v}랩`} formatY={v => signed(v, Number.isInteger(v) ? 0 : 3)} lines={[{ name: '간격', color: '#9887ef', points: gaps.map(g => [g.lap, g.gap]) }]} />
        : <p className="muted">두 드라이버가 함께 마친 랩이 없습니다.</p>}

      <h3>랩타임</h3>
      {times ? <>
        <LineChart title={`${A.code}와 ${B.code}의 랩타임`} height={190} x={[1, last]} y={[times.lo, times.hi]} yTicks={ticks(times.lo, times.hi)} xTicks={xTicks} now={now} onPick={seek}
          formatX={v => `${v}랩`} formatY={v => (Number.isInteger(v) ? lapTime(v).slice(0, -4) : lapTime(v))}
          lines={[A, B].map((d, i) => ({ name: d.code, color: COLORS[i], points: d.laps.map(l => [l.n, l.time] as [number, number | null]) }))} />
        <p className="legend">{[A, B].map((d, i) => <span key={d.number}><i className="line" style={{ background: COLORS[i] }} />{d.code}</span>)}<span className="muted">▲ 그래프 범위보다 느린 랩</span></p>
      </> : <p className="muted">랩타임 기록이 없습니다.</p>}

      <details><summary>표로 보기</summary>
        <table className="data"><thead><tr><th>랩</th><th>{A.code}</th><th>{B.code}</th><th>간격</th></tr></thead>
          <tbody>{rows.map(n => <tr key={n}><td>{n}</td><td>{lapTime(lapA.get(n)?.time)}</td><td>{lapTime(lapB.get(n)?.time)}</td><td>{gapAt.has(n) ? signed(gapAt.get(n)!) : DASH}</td></tr>)}</tbody></table>
      </details>
    </div>
  );
}
