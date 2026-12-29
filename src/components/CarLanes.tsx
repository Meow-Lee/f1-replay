import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Driver, Race, RaceEvent } from '../../shared/types.ts';
import { carLine } from '../engine/carline.ts';
import type { Clock } from '../engine/clock.ts';
import { COMPOUND, lapTime } from '../format.ts';
import { seekToEvent } from './Timeline.tsx';

/** 가리킬 수 있는 것. at은 표시 자리, from~to는 띠의 범위 */
interface Item { at: number; from?: number; to?: number; text: ReactNode; go: () => void }

/** 선택한 차 한 대의 추월, 타이어, 사고, 랩타임 */
export function CarLanes({ race, d, clock, t, width, onOpen }: { race: Race; d: Driver; clock: Clock; t: number; width: number; onOpen: (e: RaceEvent) => void }) {
  const line = useMemo(() => carLine(race, d), [race, d]), x = (s: number) => (s / race.duration) * width;
  const event = (e: RaceEvent): Item => ({ at: e.t, text: <><b>{e.text}</b>{e.lap ? ` ${e.lap}랩` : ''}</>, go: () => { seekToEvent(clock, e); onOpen(e); } });
  const { best } = line, cars = race.drivers.length;

  const rank = useMemo(() => {
    const H = 22, y = (p: number) => 4 + ((p - 1) / Math.max(1, cars - 1)) * (H - 8);
    const path = line.places.map(([s, p], i) => (i ? `H${x(s).toFixed(1)}V${y(p).toFixed(1)}` : `M${x(s).toFixed(1)} ${y(p).toFixed(1)}`)).join('');
    const at = (s: number) => line.places.findLast(p => p[0] <= s + 1)?.[1] ?? line.places[0]?.[1] ?? cars / 2;
    return <><path d={path} className="rankline" style={{ stroke: d.color }} />
      {line.gained.map((e, i) => <path key={`g${i}`} className="gained" d={`M${x(e.t)} ${y(at(e.t)) - 4}l4 7h-8z`} />)}
      {line.lost.map((e, i) => <path key={`l${i}`} className="lost" d={`M${x(e.t)} ${y(at(e.t)) + 4}l4 -7h-8z`} />)}</>;
  }, [line, width]);
  const laps = useMemo(() => { const H = 18, low = best?.time ?? 0; return line.laps.map(l => { const h = l.time === null ? 3 : 4 + Math.min(1, (l.time - low) / (low * 0.05)) * (H - 5); return <rect key={l.n} x={x(l.from) + 0.5} width={Math.max(1, x(l.to) - x(l.from) - 1)} y={H - h} height={h} className={l === best ? 'lapbar best' : l.slow ? 'lapbar slow' : 'lapbar'} />; }); }, [line, width]);

  return <>
    <p className="carsum">
      <span>추월 <b className="up">{line.gained.length}</b></span><span>추월당함 <b className="down">{line.lost.length}</b></span>
      <span>피트 <b>{race.hasPits ? `${line.pits.length}회` : '기록 없음'}</b></span>
      <span>사고·페널티 <b>{line.trouble.length}</b></span>
      {best && <span>최고 랩 <b>{lapTime(best.time)}</b> ({best.n}랩)</span>}
    </p>
    <Strip label="순위·추월" height={22} {...{ width, t, x }} items={[...line.gained, ...line.lost].map(event)}>{rank}</Strip>
    <Strip label="타이어·피트" height={16} {...{ width, t, x }} none={line.tyres.length ? undefined : '타이어 기록이 없습니다'}
      items={[...line.pits.map(event), ...line.tyres.map((s): Item => ({ at: (s.from + s.to) / 2, from: s.from, to: s.to, text: <><b>{s.compound ? COMPOUND[s.compound]?.name ?? s.compound : '종류 기록 없음'}</b> {s.first}~{s.last}랩</>, go: () => clock.seek(s.from) }))]}>
      {line.tyres.map((s, i) => { const w = Math.max(2, x(s.to) - x(s.from) - 2), c = s.compound ? COMPOUND[s.compound] : undefined; return <g key={i}><rect x={x(s.from) + 1} y={1} width={w} height={14} rx={2} style={{ fill: c?.color ?? '#666' }} className="tyrebar" />{w > 46 && <text x={x(s.from) + 7} y={12} className="tyretext">{c?.letter ?? '?'} {s.last - s.first + 1}랩</text>}</g>; })}
    </Strip>
    {/* 없으면 위 요약에 0으로 나온다. 줄을 비워 두면 트랙 화면만 줄어든다. */}
    {line.trouble.length > 0 && <Strip label="사고·페널티" height={16} {...{ width, t, x }} items={line.trouble.map(event)}>
      {line.trouble.map((e, i) => (e.kind === 'retire' ? <path key={i} d={`M${x(e.t) - 4} 4l8 8m0-8l-8 8`} className="mark retire" /> : <rect key={i} x={x(e.t) - 2} y={3} width={4} height={10} rx={2} className="mark penalty" />))}
    </Strip>}
    <Strip label="랩타임" height={18} {...{ width, t, x }} none={line.laps.length ? undefined : '랩 기록이 없습니다'}
      items={line.laps.map((l): Item => ({ at: (l.from + l.to) / 2, from: l.from, to: l.to, go: () => clock.seek(l.from), text: <><b>{l.n}랩 {lapTime(l.time)}</b>{l === best ? ' 최고 랩' : l.time !== null && best ? ` 최고 랩보다 +${(l.time - best.time!).toFixed(1)}초` : ''}{l.slow && ` · ${l.slow}`}</> }))}>
      {laps}
    </Strip>
  </>;
}

function Strip({ label, height, width, t, x, items, none, children }: { label: string; height: number; width: number; t: number; x: (s: number) => number; items: Item[]; none?: string; children: ReactNode }) {
  const [hover, setHover] = useState<Item | null>(null);
  /** 가까운 표시가 먼저고, 없으면 그 자리를 덮는 띠 */
  const find = (e: React.PointerEvent | React.MouseEvent) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left, far = (i: Item) => Math.abs(x(i.at) - px);
    const mark = items.filter(i => i.from === undefined && far(i) < 10).sort((a, b) => far(a) - far(b))[0];
    return mark ?? items.find(i => i.from !== undefined && px >= x(i.from) && px < x(i.to!)) ?? null;
  };
  return (
    <div className="lane">
      <span className="muted">{label}</span>
      <div className="events" style={{ height: height + 2, cursor: hover ? 'pointer' : 'default' }} onPointerMove={e => setHover(find(e))} onPointerLeave={() => setHover(null)} onClick={e => find(e)?.go()}>
        <svg width={width} height={height} aria-hidden="true">{children}
          {hover && (hover.from === undefined ? <circle cx={x(hover.at)} cy={height / 2} r={7} className="ring" /> : <rect x={x(hover.from)} width={Math.max(2, x(hover.to!) - x(hover.from))} y={0.5} height={height - 1} rx={2} className="ring" />)}
          <line x1={x(t)} x2={x(t)} y1={0} y2={height} className="now" />
        </svg>
        {none && <span className="none muted">{none}</span>}
        {hover && <span className="tip" style={{ bottom: height + 4, left: Math.min(Math.max(x(hover.at), 90), Math.max(90, width - 90)) }}>{hover.text}</span>}
      </div>
    </div>
  );
}
