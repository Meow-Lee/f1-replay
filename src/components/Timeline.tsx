import { useMemo, useState } from 'react';
import type { Driver, EventKind, Race, RaceEvent } from '../../shared/types.ts';
import type { Clock } from '../engine/clock.ts';
import { RATES } from '../engine/clock.ts';
import { leaderLapAt } from '../engine/state.ts';
import { PERIOD, clockTime } from '../format.ts';
import { useClock, useClockControls, useWidth } from '../hooks.ts';
import { CarLanes } from './CarLanes.tsx';

const LANES: { label: string; kinds: EventKind[] }[] = [
  { label: '추월', kinds: ['overtake'] },
  { label: '피트', kinds: ['pit'] },
  { label: '사고·페널티', kinds: ['retire', 'penalty'] },
];
/** 이벤트 직전부터 보여준다. */
export const seekToEvent = (clock: Clock, e: RaceEvent) => clock.seek(e.t - (e.kind === 'pit' || e.kind === 'finish' ? 3 : 5));

export function Timeline({ race, clock, lapStarts, onOpen, car, code, onScope }: { race: Race; clock: Clock; lapStarts: number[]; onOpen: (e: RaceEvent) => void; /** 한 대만 볼 때 그 차 */ car: Driver | null; code: string; onScope: (car: boolean) => void }) {
  const t = useClock(clock, 10);
  const { playing, rate } = useClockControls(clock);
  const lap = leaderLapAt(lapStarts, t);
  const [ref, width] = useWidth<HTMLDivElement>();
  const x = (s: number) => (s / race.duration) * width;
  const lapTicks = useMemo(() => {
    const every = width < 500 ? 20 : 10;
    return lapStarts.map((s, n) => ({ s, n })).filter(l => l.n === 1 || l.n % every === 0);
  }, [lapStarts, width]);
  const legend = [...new Set(race.periods.map(p => p.kind))];

  return (
    <section className="timeline" aria-label="재생">
      <div className="controls">
        <button className="primary play" onClick={() => clock.toggle()} title="스페이스바">{playing ? '정지' : '재생'}</button>
        <button onClick={() => clock.seek(lapStarts[t - lapStarts[lap] < 3 ? lap - 1 : lap] ?? 0)} title="Shift+←">이전 랩</button>
        <button onClick={() => clock.seek(lapStarts[lap + 1] ?? t)} disabled={!lapStarts[lap + 1]} title="Shift+→">다음 랩</button>
        <div className="seg" role="group" aria-label="배속">
          {RATES.map(r => <button key={r} aria-pressed={r === rate} onClick={() => clock.setRate(r)}>{r}×</button>)}
        </div>
        <label className="lapjump">랩
          <select value={Math.max(1, lap)} onChange={e => clock.seek(lapStarts[Number(e.target.value)])}>
            {lapStarts.map((_, n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <span className="time">{clockTime(t - race.raceStart)} <span className="muted">/ {clockTime(race.duration - race.raceStart)}</span></span>
        <div className="seg scope" role="group" aria-label="타임라인 범위">
          <button aria-pressed={!car} onClick={() => onScope(false)}>전체 경기</button>
          <button aria-pressed={!!car} onClick={() => onScope(true)}>{code}</button>
        </div>
        <span className="legend">{legend.map(k => <span key={k}><i style={{ background: PERIOD[k].color }} />{PERIOD[k].name}</span>)}</span>
      </div>
      <div className="lanes">
        <div className="lane">
          <span className="muted">구간</span>
          <div className="scrub" ref={ref}>
            {race.periods.map((p, i) => <i key={i} className={`band ${p.kind}`} style={{ left: x(p.from), width: Math.max(2, x(p.to) - x(p.from)), background: PERIOD[p.kind].color }} />)}
            <i className="played" style={{ width: x(t) }} />
            <input type="range" min={0} max={race.duration} step={0.1} value={t} onChange={e => clock.seek(Number(e.target.value))}
              aria-label="재생 위치" aria-valuetext={`${lap}랩, ${clockTime(t - race.raceStart)}`} />
          </div>
        </div>
        {car ? <CarLanes race={race} d={car} clock={clock} t={t} width={width} onOpen={onOpen} />
          : LANES.map(l => <Lane key={l.label} {...l} race={race} clock={clock} width={width} t={t} onOpen={onOpen} />)}
        <div className="lane ticks" aria-hidden="true"><span className="muted">랩</span><div>{lapTicks.map(l => <span key={l.n} style={{ left: x(l.s) }}>{l.n}</span>)}</div></div>
      </div>
    </section>
  );
}

function Lane({ label, kinds, race, clock, width, t, onOpen }: { label: string; kinds: EventKind[]; race: Race; clock: Clock; width: number; t: number; onOpen: (e: RaceEvent) => void }) {
  const [hover, setHover] = useState<RaceEvent | null>(null);
  const events = useMemo(() => race.events.filter(e => kinds.includes(e.kind)), [race, kinds]);
  const x = (s: number) => (s / race.duration) * width;
  const marks = useMemo(() => events.map((e, i) => (e.kind === 'retire'
    ? <path key={i} d={`M${x(e.t) - 4} 4l8 8m0-8l-8 8`} className="mark retire" />
    : <rect key={i} x={x(e.t) - (e.kind === 'overtake' ? 0.75 : 2)} y={3} width={e.kind === 'overtake' ? 1.5 : 4} height={10} rx={e.kind === 'overtake' ? 0 : 2} className={`mark ${e.kind}`} />)), [events, width]);
  const nearest = (ev: React.PointerEvent | React.MouseEvent) => {
    const px = ev.clientX - ev.currentTarget.getBoundingClientRect().left;
    let best: RaceEvent | null = null;
    for (const e of events) if (Math.abs(x(e.t) - px) < (best ? Math.abs(x(best.t) - px) : 12)) best = e;
    return best;
  };
  return (
    <div className="lane">
      <span className="muted">{label}</span>
      <div className="events" style={{ cursor: hover ? 'pointer' : 'default' }} onPointerMove={e => setHover(nearest(e))} onPointerLeave={() => setHover(null)}
        onClick={e => { const n = nearest(e); if (n) { seekToEvent(clock, n); onOpen(n); } }}>
        <svg width={width} height={16} aria-hidden="true">{marks}
          {hover && <circle cx={x(hover.t)} cy={8} r={7} className="ring" />}
          <line x1={x(t)} x2={x(t)} y1={0} y2={16} className="now" />
        </svg>
        {kinds.includes('pit') && !race.hasPits && <span className="none muted">이 경기는 피트 기록이 없습니다</span>}
        {hover && <span className="tip" style={{ left: Math.min(Math.max(x(hover.t), 80), Math.max(80, width - 80)) }}><b>{hover.text}</b>{hover.lap ? ` ${hover.lap}랩` : ''}</span>}
      </div>
    </div>
  );
}
