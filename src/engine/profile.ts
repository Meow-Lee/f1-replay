import data from '../profiles.json';
import type { Race } from '../../shared/types.ts';

export type Career = (typeof data.drivers)[number];
export interface Profile {
  nationality: string;
  age: number;
  titles: number[];
  starts: number;
  wins: number;
  podiums: number;
  topQualifying: number;
  /** 이 경기가 첫 출전이면 null */
  debut: { date: string; name: string } | null;
  firstWin: { date: string; name: string } | null;
  /** 기록을 받은 뒤에 열린 경기라 최근 성적이 빠졌을 수 있으면 그 기준일 */
  staleSince: string | null;
}

const DAY = 86_400_000;

/** 그 경기 직전까지의 경력. 이후 성적도, 그 경기의 결과도 섞이지 않는다. */
export function profileAt(race: Pick<Race, 'year' | 't0'>, code: string, drivers: Career[] = data.drivers, updated = data.updated): Profile | null {
  const c = drivers.find(d => d.code === code);
  if (!c) return null;
  // 경기 날짜는 현지 기준이라 하루쯤 어긋날 수 있다. 그랑프리는 엿새 이상 떨어져 있으므로 사흘 여유를 둔다.
  const before = Date.parse(race.t0) - 3 * DAY;
  const past = (date: string) => Date.parse(date) < before;
  const count = (dates: string[]) => dates.filter(past).length;
  const only = (x: Career['firstWin']) => (x && past(x.date) ? x : null);
  const on = new Date(race.t0), born = new Date(c.born);
  const birthday = on.getUTCMonth() * 31 + on.getUTCDate() >= born.getUTCMonth() * 31 + born.getUTCDate();
  return {
    nationality: c.nationality, age: on.getUTCFullYear() - born.getUTCFullYear() - (birthday ? 0 : 1),
    titles: c.titles.filter(y => y < race.year), starts: count(c.starts), wins: count(c.wins), podiums: count(c.podiums), topQualifying: count(c.topQualifying),
    debut: only(c.debut), firstWin: only(c.firstWin),
    staleSince: Date.parse(race.t0) - Date.parse(updated) > 3 * DAY ? updated : null,
  };
}
