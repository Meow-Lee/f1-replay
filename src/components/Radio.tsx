import { useMemo, useRef, useState } from 'react';
import type { RadioCall } from '../../shared/radio.ts';
import type { Race } from '../../shared/types.ts';
import type { Clock } from '../engine/clock.ts';
import { nextCall, prevCall, recentCalls, timeCalls } from '../engine/radio.ts';
import type { TimedCall } from '../engine/radio.ts';
import { useClock } from '../hooks.ts';
import { Dot } from './Leaderboard.tsx';

export function Radio({ race, clock, raw }: { race: Race; clock: Clock; raw: RadioCall[] | null | undefined }) {
  const t = useClock(clock, 4);
  const [open, setOpen] = useState(() => localStorage.getItem('radio') !== 'closed');
  const [active, setActive] = useState<TimedCall | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const calls = useMemo(() => timeCalls(race, raw ?? []), [race, raw]);

  const toggle = (c: TimedCall) => {
    const el = audio.current!;
    if (active?.url === c.url) { el.pause(); setActive(null); return; }
    setActive(c); setFailed(null);
    el.src = c.url;
    // 다른 콜을 눌러 끊긴 것은 실패가 아니다.
    el.play().catch((e: Error) => { if (e.name !== 'AbortError') { setActive(null); setFailed(c.url); } });
  };
  const fold = () => { localStorage.setItem('radio', open ? 'closed' : 'open'); setOpen(!open); };
  const goto = (c: TimedCall | undefined) => { if (c) clock.seek(c.t); };

  if (raw === undefined) return <section className="radio" aria-label="팀 라디오" />;
  if (!calls.length) return <section className="radio" aria-label="팀 라디오"><header><h2>팀 라디오</h2><span className="muted">{raw ? '이 경기는 팀 라디오 녹음이 없습니다.' : '이 경기의 팀 라디오는 아직 정리하지 않았습니다.'}</span></header></section>;

  const recent = recentCalls(calls, t), prev = prevCall(calls, t), next = nextCall(calls, t);
  return (
    <section className="radio" aria-label="팀 라디오">
      <header>
        <h2>팀 라디오</h2>
        {!open && recent[0] && <span className="muted brief">{recent[0].who.code} {recent[0].ko ?? recent[0].topic}</span>}
        <span className="row">
          <button onClick={() => goto(prev)} disabled={!prev}>이전 콜</button>
          <button onClick={() => goto(next)} disabled={!next}>다음 콜</button>
          <button onClick={fold} aria-expanded={open}>{open ? '접기' : '펼치기'}</button>
        </span>
      </header>
      {open && <>
        <ol>
          {recent.map(c => {
            const on = active?.url === c.url;
            return (
              <li key={c.url}><button className={on ? 'on' : ''} aria-pressed={on} onClick={() => toggle(c)} title={on ? '정지' : '듣기'}>
                <span className="icon" aria-hidden="true">{on ? '■' : '▶'}</span>
                <span className="n muted">{c.after ? '경기 후' : c.lap ? `${c.lap}랩` : '출발 전'}</span>
                <b><Dot color={c.who.color} second={c.who.second} />{c.who.code}</b>
                <span className="topic">{c.topic}</span>
                <span className="say">{failed === c.url ? <span role="alert">음성을 불러오지 못했습니다.</span> : c.ko ? `“${c.ko}”` : <span className="muted">내용이 또렷하지 않습니다. 직접 들어 보세요.</span>}</span>
              </button></li>
            );
          })}
          {!recent.length && <li className="muted none">아직 나온 콜이 없습니다.</li>}
        </ol>
        <p className="muted" title={active?.en ?? undefined}>
          {active ? <><button onClick={() => toggle(active)}>정지</button> {active.who.code} {active.en ? `원문: ${active.en}` : '듣는 중'}</> : '주요 콜만 골랐습니다. 자동 받아쓰기를 옮긴 내용이라 틀릴 수 있습니다.'}
        </p>
      </>}
      <audio ref={audio} preload="none" onEnded={() => setActive(null)} />
    </section>
  );
}
