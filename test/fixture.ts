import type { Row } from '../server/openf1.ts';

/** 원형 트랙을 세 대가 다섯 바퀴 도는 작은 경기. 응답 모양은 OpenF1과 같다. */
export const KEY = 1;
export const START = Date.parse('2026-01-01T13:00:00Z');
export const LAP = 60;
const iso = (s: number) => new Date(START + s * 1000).toISOString().replace('Z', '000+00:00');
const offset: Record<number, number> = { 1: 0, 2: 1, 3: 2 };
const id = { session_key: KEY, meeting_key: 9 };

/** 3번 차는 3랩 중간(150초)에 멈춘다. */
export const place = (n: number, s: number): [number, number] => {
  const run = Math.max(0, Math.min(s, n === 3 ? 150 : Infinity) - offset[n]);
  const a = (run / LAP) * 2 * Math.PI;
  return [Math.round(Math.cos(a) * 5000) + 7000, Math.round(Math.sin(a) * 5000)];
};

export const tables: Record<string, Row[]> = {
  sessions: [{ ...id, year: 2026, circuit_short_name: 'Test', country_name: 'Testland', date_start: iso(0), date_end: iso(3600) }],
  meetings: [{ meeting_key: 9, meeting_name: 'Test Grand Prix' }],
  drivers: [1, 2, 3].map(n => ({ ...id, driver_number: n, name_acronym: `D0${n}`, full_name: `Driver ${n}`, team_name: n < 3 ? 'Alpha' : 'Beta', team_colour: '112233' })),
  laps: [1, 2, 3].flatMap(n => Array.from({ length: n === 3 ? 3 : 5 }, (_, i) => ({
    ...id, driver_number: n, lap_number: i + 1,
    // 1번 차의 4랩은 시작 시각이 빠져 있다.
    date_start: n === 1 && i === 3 ? null : iso(i === 0 ? 0 : i * LAP + offset[n]),
    lap_duration: n === 3 && i === 2 ? null : i === 0 ? LAP + offset[n] : LAP,
    duration_sector_1: 20, duration_sector_2: 20, duration_sector_3: 20, is_pit_out_lap: n === 2 && i === 3,
  }))).concat({
    // 체커기 뒤 피트로 돌아오는 랩
    ...id, driver_number: 1, lap_number: 6, date_start: iso(300), lap_duration: null, duration_sector_1: 30, duration_sector_2: 30, duration_sector_3: 30, is_pit_out_lap: false,
  }),
  stints: [
    { ...id, driver_number: 1, stint_number: 1, lap_start: 1, lap_end: 5, compound: 'HARD', tyre_age_at_start: 3 },
    { ...id, driver_number: 2, stint_number: 1, lap_start: 1, lap_end: 3, compound: 'SOFT', tyre_age_at_start: 0 },
    { ...id, driver_number: 2, stint_number: 2, lap_start: 4, lap_end: 5, compound: 'UNKNOWN', tyre_age_at_start: 0 },
  ],
  pit: [{ ...id, driver_number: 2, lap_number: 3, date: iso(190), lane_duration: 20, stop_duration: 2.5 }],
  position: [
    ...[2, 1, 3].map((n, i) => ({ ...id, driver_number: n, position: i + 1, date: iso(-3000) })),
    { ...id, driver_number: 1, position: 1, date: iso(10) }, { ...id, driver_number: 2, position: 2, date: iso(10) },
  ],
  intervals: [
    { ...id, driver_number: 1, gap_to_leader: 0, interval: 0, date: iso(20) },
    { ...id, driver_number: 2, gap_to_leader: 1, interval: 1, date: iso(20) },
    { ...id, driver_number: 2, gap_to_leader: '+1 LAP', interval: null, date: iso(200) },
  ],
  race_control: [
    { ...id, date: iso(70), category: 'SafetyCar', message: 'SAFETY CAR DEPLOYED', flag: null, scope: null, sector: null },
    { ...id, date: iso(100), category: 'SafetyCar', message: 'SAFETY CAR IN THIS LAP', flag: null, scope: null, sector: null },
    { ...id, date: iso(150), category: 'Flag', message: 'YELLOW IN TRACK SECTOR 3', flag: 'YELLOW', scope: 'Sector', sector: 3 },
    { ...id, date: iso(155), category: 'Flag', message: 'YELLOW IN TRACK SECTOR 4', flag: 'YELLOW', scope: 'Sector', sector: 4 },
    { ...id, date: iso(160), category: 'Flag', message: 'CLEAR IN TRACK SECTOR 3', flag: 'CLEAR', scope: 'Sector', sector: 3 },
    { ...id, date: iso(165), category: 'Flag', message: 'CLEAR IN TRACK SECTOR 4', flag: 'CLEAR', scope: 'Sector', sector: 4 },
    { ...id, date: iso(200), category: 'Other', message: 'FIA STEWARDS: 5 SECOND TIME PENALTY FOR CAR 2 (D02) - SPEEDING', flag: null, scope: null, sector: null },
    { ...id, date: iso(210), category: 'Other', message: 'FIA STEWARDS: PENALTY SERVED - 5 SECOND TIME PENALTY FOR CAR 2 (D02)', flag: null, scope: null, sector: null },
    { ...id, date: iso(300), category: 'Flag', message: 'CHEQUERED FLAG', flag: 'CHEQUERED', scope: 'Track', sector: null },
  ],
  overtakes: [
    { ...id, overtaking_driver_number: 1, overtaken_driver_number: 2, position: 1, date: iso(10) },
    { ...id, overtaking_driver_number: 3, overtaken_driver_number: 2, position: 2, date: iso(180) },
  ],
  session_result: [
    { ...id, driver_number: 1, position: 1, number_of_laps: 5, points: 25, dnf: false, dns: false, dsq: false, gap_to_leader: 0 },
    { ...id, driver_number: 2, position: 2, number_of_laps: 5, points: 18, dnf: false, dns: false, dsq: false, gap_to_leader: 1 },
    { ...id, driver_number: 3, position: null, number_of_laps: 2, points: 0, dnf: true, dns: false, dsq: false, gap_to_leader: null },
  ],
  weather: [{ ...id, date: iso(5), air_temperature: 20.4, track_temperature: 31, rainfall: 1 }],
};

/** OpenF1처럼 답하는 가짜 API */
export function fakeApi(query: string): Row[] {
  const [name, q] = query.split('?');
  if (name !== 'location' && name !== 'car_data') return tables[name] ?? [];
  const p = decodeURIComponent(q);
  const from = Date.parse(/date>=([^&]+)/.exec(p)![1] + 'Z'), to = Date.parse(/date<([^&]+)/.exec(p)![1] + 'Z');
  const out: Row[] = [];
  for (let t = Math.ceil(from / 250) * 250; t < to; t += 250) {
    const s = (t - START) / 1000;
    // 99번은 참가 드라이버가 아니다.
    for (const n of [1, 2, 3, 99]) {
      const [x, y] = place(n === 99 ? 1 : n, s);
      const lost = n === 1 && s >= 20 && s < 21;
      out.push(name === 'location'
        ? { ...id, driver_number: n, date: iso(s), x: lost ? 0 : x, y: lost ? 0 : y, z: 0 }
        : { ...id, driver_number: n, date: iso(s), speed: 200, n_gear: 5, throttle: n === 2 ? 104 : 80, brake: 0, drs: null, rpm: 9000 });
    }
  }
  return out;
}
