import { useEffect, useMemo, useState } from 'react';
import type { Series } from '../../shared/series.ts';
import type { PrepareStatus, RaceEvent } from '../../shared/types.ts';
import type { Clock } from '../engine/clock.ts';
import type { LoadedRace } from '../engine/load.ts';
import { ghostLine } from '../engine/strategy.ts';
import { leaderLapAt, leaderLapStarts, periodAt, standingsAt, weatherAt } from '../engine/state.ts';
import { PERIOD } from '../format.ts';
import { highlightLink } from '../highlights.ts';
import { useClock } from '../hooks.ts';
import { RADIO, useRadio } from '../radio-files.ts';
import { Compare } from './Compare.tsx';
import { Credits } from './Credits.tsx';
import { EventList } from './EventList.tsx';
import { Leaderboard } from './Leaderboard.tsx';
import { PitPanel } from './PitPanel.tsx';
import type { Plan } from './PitPanel.tsx';
import { Predict } from './Predict.tsx';
import { Radio } from './Radio.tsx';
import { Telemetry } from './Telemetry.tsx';
import { Timeline } from './Timeline.tsx';
import { Stage } from './Stage.tsx';

const TABS = [['telemetry', '텔레메트리'], ['compare', '비교'], ['pit', '피트'], ['predict', '예측'], ['events', '이벤트']] as const;

interface Props {
  data: LoadedRace; clock: Clock; telemetry: Map<number, Series> | null; progress: PrepareStatus | null;
  telemetryError: string | null; onRetry: () => void; onClose: () => void;
}

export function Replay({ data, clock, telemetry, progress, telemetryError, onRetry, onClose }: Props) {
  const { race, positions } = data;
  const podium = useMemo(() => [...race.drivers].sort((a, b) => (a.result?.position ?? 99) - (b.result?.position ?? 99)), [race]);
  const [a, setA] = useState(podium[0].number);
  const [b, setB] = useState(podium[1].number);
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('telemetry');
  const [alone, setAlone] = useState(false);
  const [pit, setPit] = useState<number | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const radio = useRadio(race.sessionKey);
  const lapStarts = useMemo(() => leaderLapStarts(race), [race]);

  // A와 B가 같아지면 서로 자리를 바꾼다. 차를 고르면 타임라인도 그 차만 보여준다.
  const pickA = (n: number) => { if (n === b) setB(a); if (n !== a) { setPit(null); setPlan(null); } setA(n); };
  const choose = (n: number) => { pickA(n); setAlone(true); };
  // 피트 이벤트를 누르면 그 드라이버의 피트 화면을 연다.
  const openEvent = (e: RaceEvent) => {
    if (e.kind !== 'pit') return;
    const n = e.drivers[0], p = race.drivers.find(d => d.number === n)?.pits.find(q => Math.abs(q.enter - e.t) < 0.01);
    if (!p) return;
    pickA(n); setPit(p.enter); setTab('pit');
  };
  const ghost = useMemo(() => {
    const d = plan?.ghost && plan.result.ok ? race.drivers.find(x => x.number === plan.driver) : undefined, p = d?.pits.find(q => q.enter === plan!.enter);
    return d && p && plan!.result.ok ? { driver: d, at: ghostLine(d, plan!.result.outcome, p, plan!.scenario) } : null;
  }, [race, plan]);
  const chosen = race.drivers.find(d => d.number === a)!;
  const pickB = (n: number) => { if (n === a) setA(b); setB(n); };

  useEffect(() => {
    let frame = 0, last = performance.now();
    const loop = (now: number) => { clock.tick((now - last) / 1000); last = now; frame = requestAnimationFrame(loop); };
    frame = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(frame); clock.playing = false; };
  }, [clock]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || el.closest('select, input:not([type=range])')) return;
      const lap = leaderLapAt(lapStarts, clock.t);
      if (e.key === ' ') { if (el.closest('button, summary, a')) return; clock.toggle(); }
      else if (e.key === 'ArrowLeft') clock.seek(e.shiftKey ? lapStarts[clock.t - lapStarts[lap] < 3 ? lap - 1 : lap] ?? 0 : clock.t - 10);
      else if (e.key === 'ArrowRight') clock.seek(e.shiftKey ? lapStarts[lap + 1] ?? clock.t : clock.t + 10);
      else if (e.key === 'ArrowUp') clock.stepRate(1);
      else if (e.key === 'ArrowDown') clock.stepRate(-1);
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', on);
    return () => removeEventListener('keydown', on);
  }, [clock, lapStarts]);

  return (
    <div className="app">
      <Header race={race} clock={clock} lapStarts={lapStarts} onClose={onClose} />
      <Tower race={race} clock={clock} selected={a} other={tab === 'compare' ? b : null} onSelect={choose} />
      <Stage race={race} positions={positions} clock={clock} selected={a} other={tab === 'compare' ? b : null} onSelect={choose} ghost={ghost} />
      {RADIO && <Radio race={race} clock={clock} raw={radio} />}
      <aside className="side">
        <div className="tabs" role="tablist" aria-label="분석">
          {TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} aria-controls="side-panel" onClick={() => setTab(id)}>{label}</button>)}
        </div>
        <div className="panel" id="side-panel" role="tabpanel">
          {tab === 'telemetry' && <Telemetry race={race} clock={clock} telemetry={telemetry} progress={progress} error={telemetryError} onRetry={onRetry} number={a} onSelect={choose} />}
          {tab === 'compare' && <Compare race={race} clock={clock} a={a} b={b} onA={choose} onB={pickB} />}
          {tab === 'pit' && <PitPanel race={race} clock={clock} number={a} onSelect={choose} radio={radio} focus={pit} onFocus={setPit} plan={plan} onPlan={setPlan} />}
          {tab === 'predict' && <Predict key={race.sessionKey} race={race} clock={clock} lapStarts={lapStarts} number={a} onSelect={choose} />}
          {tab === 'events' && <EventList race={race} clock={clock} onOpen={openEvent} car={alone ? chosen : null} code={chosen.code} onScope={setAlone} />}
        </div>
      </aside>
      <Timeline race={race} clock={clock} lapStarts={lapStarts} onOpen={openEvent} car={alone ? chosen : null} code={chosen.code} onScope={setAlone} />
      <Credits />
    </div>
  );
}

function Header({ race, clock, lapStarts, onClose }: { race: LoadedRace['race']; clock: Clock; lapStarts: number[]; onClose: () => void }) {
  const t = useClock(clock, 4);
  const period = periodAt(race, t), weather = weatherAt(race, t);
  const finished = race.raceEnd !== null && t >= race.raceEnd;
  const video = highlightLink(race);
  return (
    <header className="top">
      <h1>{race.year} {race.name}</h1>
      <button onClick={onClose}>경기 변경</button>
      <a className="button" href={video.url} target="_blank" rel="noreferrer" onClick={() => { if (clock.playing) clock.toggle(); }} title="유튜브에서 엽니다. 경기 결과가 나옵니다.">{video.official ? '공식 하이라이트' : '유튜브에서 찾기'} ↗</a>
      <span className="lapcount"><b>{leaderLapAt(lapStarts, t)}</b> / {race.totalLaps}랩</span>
      <span className="status" role="status">
        {finished ? '체커기' : period && <><i style={{ background: PERIOD[period.kind].color }} />{PERIOD[period.kind].name}</>}
      </span>
      {period?.kind === 'red' && period.to - t > 5 && <button className="primary" onClick={() => clock.seek(period.to)}>중단 구간 건너뛰기</button>}
      {weather && <span className="weather muted">
        {weather.rain ? '비 · ' : ''}노면 {weather.track === null ? '—' : `${Math.round(weather.track)}°`} · 기온 {weather.air === null ? '—' : `${Math.round(weather.air)}°`}
      </span>}
    </header>
  );
}

function Tower({ race, clock, ...rest }: { race: LoadedRace['race']; clock: Clock; selected: number; other: number | null; onSelect: (n: number) => void }) {
  const t = useClock(clock, 4);
  return <Leaderboard rows={standingsAt(race, t)} {...rest} />;
}
