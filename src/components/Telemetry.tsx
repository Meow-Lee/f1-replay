import { useMemo } from 'react';
import { MISSING } from '../../shared/series.ts';
import type { Series } from '../../shared/series.ts';
import type { Driver, Lap, PrepareStatus, Race } from '../../shared/types.ts';
import type { Clock } from '../engine/clock.ts';
import { lastAtOrBefore } from '../engine/interpolate.ts';
import { lapAt } from '../engine/state.ts';
import { DASH, lapTime, ticks } from '../format.ts';
import { useClock } from '../hooks.ts';
import { CarPhoto } from './CarPhoto.tsx';
import { DriverSelect } from './DriverSelect.tsx';
import { LineChart } from './LineChart.tsx';
import { Profile } from './Profile.tsx';

const CHANNELS = [
  { name: '속도', unit: 'km/h', max: 360, ticks: [0, 100, 200, 300], height: 78 },
  { name: '기어', unit: '단', max: 8, ticks: [0, 4, 8], height: 40, step: true },
  { name: '스로틀', unit: '%', max: 100, ticks: [0, 100], height: 36 },
  { name: '브레이크', unit: '%', max: 100, ticks: [0, 100], height: 36 },
];

function trace(s: Series, col: number, lap: Lap, until: number): [number, number | null][] {
  const out: [number, number | null][] = [];
  const c = s.cols[col];
  for (let i = lastAtOrBefore(s.t, lap.start * 1000 - 1) + 1; i < s.t.length && s.t[i] <= until * 1000; i++) out.push([s.t[i] / 1000 - lap.start, c[i] === MISSING ? null : c[i]]);
  return out;
}

interface Props { race: Race; clock: Clock; telemetry: Map<number, Series> | null; progress: PrepareStatus | null; error: string | null; onRetry: () => void; number: number; onSelect: (n: number) => void }

export function Telemetry({ race, clock, telemetry, progress, error, onRetry, number, onSelect }: Props) {
  const d = race.drivers.find(x => x.number === number)!;
  const s = telemetry?.get(number);
  const failed = error ?? (progress?.phase === 'error' ? progress.error : null);
  return (
    <div className="telemetry">
      <DriverSelect label="드라이버" race={race} value={number} onChange={onSelect} />
      <Profile race={race} driver={d} />
      <CarPhoto year={race.year} team={d.team} color={d.color} />
      {s ? <Traces d={d} s={s} clock={clock} />
        : telemetry ? <p className="muted">이 드라이버의 텔레메트리 기록이 없습니다.</p>
        : failed ? <p role="alert">텔레메트리를 받지 못했습니다. {failed} <button onClick={onRetry}>다시 시도</button></p>
        : <><p className="muted">텔레메트리를 내려받고 있습니다. 레이스는 지금 재생할 수 있습니다.</p><progress max={progress?.total || 1} value={progress?.done ?? 0} aria-label="텔레메트리 다운로드" /></>}
    </div>
  );
}

function Traces({ d, s, clock }: { d: Driver; s: Series; clock: Clock }) {
  const t = useClock(clock, 10);
  const lap = lapAt(d, t);
  const prev = lap && d.laps.find(l => l.n === lap.n - 1);
  const before = useMemo(() => (prev ? CHANNELS.map((_, c) => trace(s, c, prev, lap!.start)) : null), [s, prev, lap]);
  const i = lastAtOrBefore(s.t, t * 1000);
  const fresh = i >= 0 && t * 1000 - s.t[i] < 3000;
  const value = (c: number) => (fresh && s.cols[c][i] !== MISSING ? s.cols[c][i] : null);
  const end = lap ? Math.max(30, lap.time ?? 0, prev?.time ?? 0, Math.min(t - lap.start, 400)) : 90;

  return <>
    <div className="readout">
      {CHANNELS.map((c, k) => <div key={c.name}><span className="muted">{c.name} {c.unit}</span><b>{c.name === '기어' && value(k) === 0 ? 'N' : value(k) ?? DASH}</b></div>)}
    </div>
    {lap ? <>
      <p className="legend"><span><i className="line" style={{ background: '#338ced' }} />{lap.n}랩</span>{prev && <span><i className="line" style={{ background: '#6b6b6b' }} />{prev.n}랩 {lapTime(prev.time)}</span>}</p>
      {CHANNELS.map((c, k) => <div key={c.name}>
        <h3>{c.name} <span className="muted">{c.unit}</span></h3>
        <LineChart title={`${d.code} ${lap.n}랩 ${c.name}`} height={c.height + (k === CHANNELS.length - 1 ? 14 : 0)} step={c.step} x={[0, end]} y={[0, c.max]} yTicks={c.ticks}
          xTicks={k === CHANNELS.length - 1 ? end <= 150 ? [0, 30, 60, 90, 120, 150].filter(v => v <= end) : ticks(0, end) : undefined}
          formatX={v => `${Math.round(v)}초`} formatY={v => String(Math.round(v))} now={t - lap.start}
          lines={[...(before ? [{ name: `${prev!.n}랩`, color: '#6b6b6b', points: before[k], faint: true }] : []), { name: `${lap.n}랩`, color: '#338ced', points: trace(s, k, lap, t) }]} />
      </div>)}
    </> : <p className="muted">출발하면 랩별 그래프가 나타납니다.</p>}
  </>;
}
