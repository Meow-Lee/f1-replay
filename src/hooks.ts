import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Clock } from './engine/clock.ts';

/** 시계를 초당 hz번만 읽어 다시 그린다. 멈춤과 이동은 바로 반영한다. */
export function useClock(clock: Clock, hz = 5): number {
  const [t, setT] = useState(clock.t);
  useEffect(() => {
    let last = 0, timer = 0;
    const flush = () => { last = performance.now(); timer = 0; setT(clock.t); };
    const update = () => {
      const wait = 1000 / hz - (performance.now() - last);
      if (!clock.playing || wait <= 0) { clearTimeout(timer); flush(); }
      else if (!timer) timer = window.setTimeout(flush, wait);
    };
    flush();
    const off = clock.subscribe(update);
    return () => { off(); clearTimeout(timer); };
  }, [clock, hz]);
  return t;
}

/** 재생 여부와 배속처럼 자주 바뀌지 않는 값 */
export function useClockControls(clock: Clock): { playing: boolean; rate: number } {
  const [s, set] = useState({ playing: clock.playing, rate: clock.rate });
  useEffect(() => {
    const update = () => set(p => (p.playing === clock.playing && p.rate === clock.rate ? p : { playing: clock.playing, rate: clock.rate }));
    update();
    return clock.subscribe(update);
  }, [clock]);
  return s;
}

export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}
