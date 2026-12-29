import type { CarPart, Pit } from '../../shared/types.ts';
import type { TimedCall } from './radio.ts';

export interface Finding { part: CarPart | null; level: 'confirmed' | 'likely' | 'unknown'; note: string }

export const PART: Record<CarPart, string> = {
  frontWing: '앞날개', nose: '노즈', wheelFL: '왼쪽 앞바퀴', wheelFR: '오른쪽 앞바퀴', wheelRL: '왼쪽 뒷바퀴', wheelRR: '오른쪽 뒷바퀴',
  floor: '바닥', sidepod: '측면', engine: '엔진·기어박스', halo: '조종석', rearWing: '뒷날개',
};
export const LEVEL = { confirmed: '확인', likely: '추정', unknown: '부위 모름' } as const;

export const fromCalls = (calls: TimedCall[]): Finding[] => calls.filter(c => c.part).map(c => ({ part: c.part!, level: 'confirmed', note: c.ko ? `무전 “${c.ko}”` : '무전에서 언급' }));

/** 피트 전후의 무전. 들어오기 2분 30초 전부터 나간 직후까지 */
export const callsAround = (pit: Pit, driver: number, calls: TimedCall[]): TimedCall[] => calls.filter(c => c.driver === driver && c.t >= pit.enter - 150 && c.t <= pit.exit + 30);

/** 피트스톱과 이어지지 않은 차량 이상. 지금까지 나온 무전만 본다. */
export const troubles = (pits: Pit[], driver: number, calls: TimedCall[], t: number): TimedCall[] =>
  calls.filter(c => c.driver === driver && c.part && c.t <= t && !pits.some(p => callsAround(p, driver, [c]).length));

/** 근거가 있는 이상만 적는다. 없으면 빈 목록이다. */
export function findings(pit: Pit, around: TimedCall[]): Finding[] {
  const out = fromCalls(around);
  const flag = pit.reasons.find(r => r.kind === 'damage'), hit = pit.reasons.find(r => r.kind === 'contact'), long = pit.reasons.find(r => r.kind === 'long');
  if (flag) out.push({ part: null, level: 'unknown', note: flag.note });
  if (out.some(f => f.part)) return out;
  if (hit && long) out.push({ part: 'frontWing', level: 'likely', note: `충돌 뒤 ${long.note}. 앞날개 교체였을 수 있음` });
  else if (long) out.push({ part: null, level: 'unknown', note: `${long.note}. 수리나 작업 지연으로 보이며 부위 기록은 없음` });
  return out;
}
