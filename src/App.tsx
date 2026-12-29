import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Series } from '../shared/series.ts';
import type { PrepareStatus, RaceListItem } from '../shared/types.ts';
import { RacePicker } from './components/RacePicker.tsx';
import { Replay } from './components/Replay.tsx';
import { Clock } from './engine/clock.ts';
import { loadIndex, openRace } from './engine/load.ts';
import type { LoadedRace } from './engine/load.ts';

const keyFromHash = () => { const m = /^#(\d+)$/.exec(location.hash); return m ? Number(m[1]) : null; };

export function App() {
  const [races, setRaces] = useState<RaceListItem[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [key, setKey] = useState(keyFromHash);
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<LoadedRace | null>(null);
  const [telemetry, setTelemetry] = useState<Map<number, Series> | null>(null);
  const [progress, setProgress] = useState<PrepareStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    setListError(null);
    loadIndex().then(setRaces, e => setListError(e.message));
  }, []);
  useEffect(() => { if (key === null) refresh(); }, [key, refresh]);
  useEffect(() => {
    const on = () => setKey(keyFromHash());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);

  useEffect(() => {
    setLoaded(null); setTelemetry(null); setProgress(null); setError(null);
    if (key === null) return;
    const ctl = new AbortController();
    openRace(key, ctl.signal, { progress: s => setProgress({ ...s }), race: setLoaded, telemetry: setTelemetry })
      .catch(e => { if (!ctl.signal.aborted) setError(e.message); });
    return () => ctl.abort();
  }, [key, attempt]);

  useEffect(() => { document.title = loaded ? `${loaded.race.year} ${loaded.race.name} · 레이스 리플레이` : '레이스 리플레이'; }, [loaded]);

  const clock = useMemo(() => loaded && new Clock(loaded.race.duration, Math.max(0, loaded.race.raceStart - 5)), [loaded]);
  const close = () => { location.hash = ''; };

  if (loaded && clock) {
    const retry = () => setAttempt(a => a + 1);
    return <Replay key={loaded.race.sessionKey} data={loaded} clock={clock} telemetry={telemetry} progress={progress} telemetryError={error} onRetry={retry} onClose={close} />;
  }
  if (key !== null) {
    const pct = progress?.total ? Math.round((progress.done / progress.total) * 100) : 0;
    const name = races?.find(r => r.sessionKey === key);
    return (
      <main className="loading">
        <h1>{name ? `${name.year} ${name.name}` : '경기 불러오는 중'}</h1>
        {error ? <>
          <p role="alert">{error}</p>
          <p className="row"><button className="primary" onClick={() => setAttempt(a => a + 1)}>다시 시도</button><button onClick={close}>경기 목록</button></p>
        </> : <>
          <progress max={100} value={progress?.total ? pct : undefined} aria-label="다운로드 진행률" />
          <p>{progress?.playable ? '저장된 기록을 여는 중입니다.' : '기록을 내려받고 있습니다. 차량 위치를 다 받으면 바로 시작하고, 다음부터는 저장된 파일로 엽니다.'}</p>
          <p className="row"><button onClick={close}>경기 목록</button></p>
        </>}
      </main>
    );
  }
  return <RacePicker races={races} error={listError} onRetry={refresh} onPick={k => { location.hash = String(k); }} />;
}
