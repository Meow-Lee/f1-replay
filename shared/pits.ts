import type { Lap, Pit, Stint } from './types.ts';

interface Car { stints: Stint[]; laps: Lap[]; pits: Pit[] }

/** 피트로 들어온 랩. 기록의 랩 번호는 경기에 따라 하나씩 어긋나므로 시각으로 찾는다. */
export const inLap = (d: Car, p: Pick<Pit, 'enter' | 'lap'>): number => d.laps.findLast(l => l.start <= p.enter)?.n ?? p.lap;

/** 피트 전후의 타이어. 기록이 맞지 않으면 null */
export function tyresAround(d: Car, p: Pick<Pit, 'enter' | 'lap'>): { before: Stint | null; after: Stint | null } {
  // 새 스틴트의 첫 랩은 경기에 따라 들어온 랩이거나 그다음 랩으로 적혀 있다.
  const i = d.stints.findIndex((s, k) => k > 0 && (s.from === p.lap + 1 || s.from === p.lap));
  if (i < 0) return { before: d.stints.findLast(s => s.from <= p.lap) ?? null, after: null };
  return { before: d.stints[i - 1], after: d.stints[i] };
}
