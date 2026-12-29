import { useEffect, useMemo, useRef, useState } from 'react';
import type { Driver, EventKind, Race, RaceEvent } from '../../shared/types.ts';
import { involves } from '../engine/carline.ts';
import type { Clock } from '../engine/clock.ts';
import { clockTime } from '../format.ts';
import { useClock } from '../hooks.ts';
import { seekToEvent } from './Timeline.tsx';

const FILTERS: [string, EventKind[] | null][] = [
  ['전체', null], ['추월', ['overtake']], ['피트', ['pit']], ['사고·페널티', ['retire', 'penalty', 'sc', 'vsc', 'red']],
];

export function EventList({ race, clock, onOpen, car, code, onScope }: { race: Race; clock: Clock; onOpen: (e: RaceEvent) => void; car: Driver | null; code: string; onScope: (car: boolean) => void }) {
  const t = useClock(clock, 2);
  const [filter, setFilter] = useState(0);
  const list = useRef<HTMLOListElement>(null);
  const events = useMemo(() => { const k = FILTERS[filter][1]; return race.events.filter(e => (!k || k.includes(e.kind)) && (!car || !e.drivers.length || involves(e, car.number))); }, [race, filter, car]);
  const current = events.findLastIndex(e => e.t <= t);

  useEffect(() => {
    const box = list.current, el = box?.children[Math.max(0, current)] as HTMLElement | undefined;
    // 목록을 직접 살펴보는 중에는 스크롤을 빼앗지 않는다.
    if (box && el && !box.matches(':hover') && !box.contains(document.activeElement)) box.scrollTop = el.offsetTop - box.clientHeight / 2;
  }, [current, filter, car]);

  return (
    <div className="eventlist">
      <div className="seg" role="group" aria-label="이벤트 종류">
        {FILTERS.map(([label], i) => <button key={label} aria-pressed={i === filter} onClick={() => setFilter(i)}>{label}</button>)}
      </div>
      <label className="check"><input type="checkbox" checked={!!car} onChange={e => onScope(e.target.checked)} />{code}만 보기</label>
      {!events.length && <p className="muted">해당하는 이벤트가 없습니다.</p>}
      <ol ref={list}>
        {events.map((e, i) => (
          <li key={i}><button className={i === current ? 'cur' : i > current ? 'next' : ''} aria-current={i === current || undefined} onClick={() => { seekToEvent(clock, e); onOpen(e); }}>
            <span className="n muted">{clockTime(e.t - race.raceStart)}</span><span>{e.text}</span><span className="n muted">{e.lap ? `${e.lap}랩` : ''}</span>
          </button></li>
        ))}
      </ol>
    </div>
  );
}
