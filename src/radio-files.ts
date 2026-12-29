import { useEffect, useState } from 'react';
import type { RadioCall } from '../shared/radio.ts';

/** 팀 라디오는 사용 권리를 확인할 때까지 저장소와 공개용 빌드(vite build --mode public)에서 뺀다.
 * 정리해 둔 경기만 파일이 있다. 빈 목록이면 원본에 녹음이 없는 경기다. */
const FILES = import.meta.env.MODE !== 'public' ? import.meta.glob<{ default: RadioCall[] }>('./radio/*.json') : {};
/** 저장소에는 라디오 파일이 없다. 하나도 없으면 라디오 화면을 모두 숨긴다. */
export const RADIO = import.meta.env.MODE !== 'public' && Object.keys(FILES).length > 0;

/** 불러오는 중이면 undefined, 정리하지 않은 경기면 null */
export function useRadio(sessionKey: number): RadioCall[] | null | undefined {
  const [calls, setCalls] = useState<RadioCall[] | null | undefined>();
  useEffect(() => {
    let live = true;
    const load = FILES[`./radio/${sessionKey}.json`];
    if (!load) setCalls(null);
    else load().then(m => { if (live) setCalls(m.default); }, () => { if (live) setCalls(null); });
    return () => { live = false; };
  }, [sessionKey]);
  return calls;
}

/** 목록에 있는 경기의 팀 라디오 콜 수. 녹음이 없거나 정리하지 않은 경기는 들어가지 않는다. */
export function useRadioCounts(sessionKeys: number[]): Map<number, number> {
  const [counts, setCounts] = useState(new Map<number, number>());
  const keys = sessionKeys.join();
  useEffect(() => {
    let live = true;
    for (const key of sessionKeys) FILES[`./radio/${key}.json`]?.().then(m => { if (live && m.default.length) setCounts(c => new Map(c).set(key, m.default.length)); }, () => {});
    return () => { live = false; };
  }, [keys]);
  return counts;
}
