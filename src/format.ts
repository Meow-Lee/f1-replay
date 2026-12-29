import type { Gap } from '../shared/types.ts';

export const DASH = '—';

/** 83.03 → 1:23.030 */
export function lapTime(s: number | null | undefined): string {
  if (s == null) return DASH;
  const ms = Math.round(s * 1000), m = Math.floor(ms / 60000);
  return `${m}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}

/** 출발 기준 경과 시간 */
export function clockTime(s: number): string {
  const v = Math.floor(Math.abs(s)), h = Math.floor(v / 3600), m = Math.floor(v / 60) % 60, r = String(v % 60).padStart(2, '0');
  return `${s < 0 && v > 0 ? '−' : ''}${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${r}`;
}

export function gapText(g: Gap): string {
  if (g === null) return DASH;
  if (typeof g === 'number') return `+${g.toFixed(3)}`;
  const m = /\+?(\d+) LAP/.exec(g);
  return m ? `+${m[1]}랩` : g;
}

export const COMPOUND: Record<string, { letter: string; name: string; color: string }> = {
  SOFT: { letter: 'S', name: '소프트', color: '#ef4a4a' },
  MEDIUM: { letter: 'M', name: '미디엄', color: '#f5c518' },
  HARD: { letter: 'H', name: '하드', color: '#efefef' },
  INTERMEDIATE: { letter: 'I', name: '인터미디어트', color: '#43b047' },
  WET: { letter: 'W', name: '웨트', color: '#3f8fe8' },
};

export const PERIOD: Record<string, { name: string; color: string }> = {
  red: { name: '적기 중단', color: '#dc3c3d' },
  sc: { name: '세이프티카', color: '#fbb315' },
  vsc: { name: '가상 세이프티카', color: '#f18a59' },
  yellow: { name: '황기', color: '#8f7a1f' },
};

/** 보기 좋은 간격의 눈금 */
export function ticks(lo: number, hi: number, count = 4): number[] {
  const raw = (hi - lo) / count || 1, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map(m => m * mag).find(s => s >= raw)!;
  const out: number[] = [];
  for (let i = Math.ceil(lo / step - 1e-9); i * step <= hi + 1e-9; i++) out.push(Math.round(i * step * 1e6) / 1e6 + 0);
  return out;
}
