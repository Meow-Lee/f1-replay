import { useCallback, useState } from 'react';
import type { Series } from '../../shared/series.ts';
import type { Race } from '../../shared/types.ts';
import type { Clock } from '../engine/clock.ts';
import { useClock } from '../hooks.ts';
import { TrackCanvas } from './TrackCanvas.tsx';
import type { Ghost } from './TrackCanvas.tsx';

const KEY = 'f1-replay-view';
// 저장소를 막아 둔 브라우저에서도 동작해야 한다.
const saved = () => { try { return localStorage.getItem(KEY) !== 'map'; } catch { return true; } };

interface Props { race: Race; positions: Map<number, Series>; clock: Clock; selected: number; other: number | null; onSelect: (n: number) => void; ghost: Ghost | null }

export function Stage(props: Props) {
  const { geo } = props.race.track;
  const [wanted, setWanted] = useState(saved);
  const [failed, setFailed] = useState(false);
  const on = wanted && !failed && geo !== null;
  const choose = (satellite: boolean) => {
    setWanted(satellite); setFailed(false);
    try { localStorage.setItem(KEY, satellite ? 'satellite' : 'map'); } catch { /* 이번에만 적용된다 */ }
  };
  const t = useClock(props.clock, 2), gap = props.race.positionGaps.find(g => t >= g.from && t < g.to);
  const fail = useCallback(() => setFailed(true), []);
  return (
    <section className="stage" aria-label="트랙">
      <TrackCanvas {...props} satellite={on} onPhotoFail={fail} />
      <div className="seg view" role="group" aria-label="배경">
        <button aria-pressed={!on} onClick={() => choose(false)}>지도</button>
        <button aria-pressed={on} disabled={!geo} onClick={() => choose(true)}>위성</button>
      </div>
      {gap && <p className="note gap" role="status">{gap.kind === 'missing' ? '이 구간은 원본에 차량 위치 기록이 없습니다.' : '이 구간은 원본의 위치 기록이 부정확해 차가 끊기거나 늦게 움직입니다.'} 순위표는 정상입니다.</p>}
      {geo === null ? <p className="note">이 서킷은 위성사진과 맞출 좌표가 없어 지도로 보여줍니다.</p>
        : wanted && failed && <p className="note" role="status">위성사진을 불러오지 못해 지도로 보여줍니다. 위성을 누르면 다시 시도합니다.</p>}
      {on && <span className="source">Powered by <a href="https://www.esri.com" target="_blank" rel="noreferrer">Esri</a> · Esri, Vantor, Earthstar Geographics, and the GIS User Community</span>}
    </section>
  );
}
