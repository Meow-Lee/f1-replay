import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RADIO_URL, radioTime } from '../shared/radio.ts';
import type { RadioCall } from '../shared/radio.ts';
import type { Race } from '../shared/types.ts';
import { profileAt } from '../src/engine/profile.ts';
import type { Career } from '../src/engine/profile.ts';
import { nextCall, prevCall, recentCalls, timeCalls } from '../src/engine/radio.ts';
import ids from '../src/highlights.json';
import { highlightLink } from '../src/highlights.ts';
import profiles from '../src/profiles.json';

const ROOT = join(import.meta.dirname, '..');
const json = (p: string) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
const saved: Race[] = existsSync(join(ROOT, 'data')) ? readdirSync(join(ROOT, 'data')).filter(k => existsSync(join(ROOT, 'data', k, 'race.json'))).map(k => json(`data/${k}/race.json`)) : [];

describe('드라이버 프로필', () => {
  const win = (date: string) => ({ date, name: `${date.slice(0, 4)} Test Grand Prix` });
  const c: Career = { id: 'x', code: 'XXX', name: 'X', nationality: 'British', born: '2000-06-10', titles: [2024, 2025], debut: win('2024-03-02'), firstWin: win('2025-06-01'),
    starts: ['2024-03-02', '2025-06-01', '2025-06-08', '2025-06-15'], wins: ['2025-06-01', '2025-06-08'], podiums: ['2025-06-01', '2025-06-08', '2025-06-15'], topQualifying: ['2025-06-08'] };
  const at = (t0: string, updated = '2025-06-15') => profileAt({ year: Number(t0.slice(0, 4)), t0 }, 'XXX', [c], updated)!;
  it('그 경기와 이후의 성적은 세지 않는다', () => {
    expect(at('2025-06-08T13:00:00Z')).toMatchObject({ starts: 2, wins: 1, podiums: 1, topQualifying: 0, titles: [2024], age: 24, firstWin: { date: '2025-06-01' } });
    expect(at('2025-06-01T13:00:00Z')).toMatchObject({ starts: 1, wins: 0, firstWin: null });
  });
  it('현지 날짜와 UTC 날짜가 달라도 그 경기를 빼고 센다', () => expect(at('2025-06-09T04:00:00Z').wins).toBe(1));
  it('데뷔전과 나이', () => {
    expect(at('2024-03-02T13:00:00Z')).toMatchObject({ starts: 0, debut: null, titles: [], age: 23 });
    expect(at('2025-06-15T13:00:00Z').age).toBe(25);
  });
  it('기록을 받은 뒤의 경기는 기준일을 알린다', () => {
    expect(at('2025-06-15T13:00:00Z').staleSince).toBeNull();
    expect(at('2025-07-06T13:00:00Z').staleSince).toBe('2025-06-15');
  });
  it('모르는 드라이버는 null', () => expect(profileAt({ year: 2025, t0: '2025-06-08T13:00:00Z' }, 'ZZZ', [c])).toBeNull());
  it('자료가 서로 맞는다: 코드는 하나씩, 예선 1위와 우승은 경기마다 한 명', () => {
    expect(new Set(profiles.drivers.map(d => d.code)).size).toBe(profiles.drivers.length);
    for (const k of ['wins', 'topQualifying'] as const) { const all = profiles.drivers.flatMap(d => d[k]); expect(new Set(all).size, k).toBe(all.length); }
    for (const d of profiles.drivers) { expect(d.wins.every(x => d.podiums.includes(x)) && d.podiums.every(x => d.starts.includes(x)), d.code).toBe(true); }
  });
  it.each(saved.map(r => [`${r.year} ${r.name}`, r] as const))('%s의 모든 드라이버가 연결된다', (_, r) => {
    expect(r.drivers.filter(d => !profileAt(r, d.code)).map(d => d.code)).toEqual([]);
  });
});

describe('팀 라디오 시각', () => {
  const url = (hms: string, dir = 'Race') => `https://livetiming.formula1.com/static/2024/${dir}/TeamRadio/TESTER01_1_20241103_${hms}.mp3`;
  const iso = (d: string, u: string) => { const t = radioTime(d, u); return t === null ? null : new Date(t).toISOString().slice(11, 19); };
  it('시간대가 섞여 있어도 녹음마다 맞춘다', () => {
    expect(iso('2024-11-03T14:45:52.000Z', url('084550'))).toBe('14:45:50');
    expect(iso('2024-11-03T14:52:39.000Z', url('115201'))).toBe('14:52:01');
    expect(iso('2024-11-03T16:00:05.000Z', url('125950'))).toBe('15:59:50');
  });
  it('한꺼번에 찍힌 시각처럼 서로 맞지 않으면 뺀다', () => expect(iso('2024-11-03T17:58:56.000Z', url('160735'))).toBeNull());
  it('F1 서버의 mp3만 받아들인다', () => {
    expect(iso('2024-11-03T14:45:52.000Z', url('084550', 'São_Paulo'))).toBe('14:45:50');
    expect(radioTime('2024-11-03T14:45:52Z', 'https://evil.example/static/a_20241103_084550.mp3')).toBeNull();
    expect(radioTime('2024-11-03T14:45:52Z', url('084550') + '?x=1')).toBeNull();
  });
});

describe('팀 라디오 칸', () => {
  const race = { t0: '2025-01-01T00:00:00Z', duration: 1000, drivers: [{ number: 4, code: 'NOR', laps: [{ n: 1, start: 50 }, { n: 2, start: 140 }] }] } as unknown as Race;
  const call = (s: number, driver = 4): RadioCall => ({ at: new Date(Date.parse(race.t0) + s * 1000).toISOString(), driver, topic: '', ko: null, en: null, url: String(s) });
  const calls = timeCalls(race, [300, 10, 100, 200, -50].map(s => call(s)).concat(call(20, 99)));
  it('시간순으로 놓고 랩을 붙인다. 모르는 차와 시작 전은 뺀다', () => expect(calls.map(c => [c.t, c.lap])).toEqual([[10, 0], [100, 1], [200, 2], [300, 2]]));
  it('리플레이가 끝난 뒤의 콜은 마지막 시점에 순서대로 모두 보여준다', () => {
    const late = timeCalls(race, [300, 1100, 1040, 1300, 1200].map(s => call(s)));
    expect(late.map(c => c.t)).toEqual([300, 1000, 1000, 1000, 1000]);
    expect(recentCalls(late, 1000).map(c => c.url)).toEqual(['1300', '1200', '1100', '1040']);
  });
  it('아직 나오지 않은 콜은 보여주지 않는다', () => {
    expect(recentCalls(calls, 5)).toEqual([]);
    expect(recentCalls(calls, 250).map(c => c.t)).toEqual([200, 100, 10]);
    expect(recentCalls(calls, 999).map(c => c.t)).toEqual([300, 200, 100]);
  });
  it('이전, 다음 콜로 차례로 옮겨 간다', () => {
    expect([nextCall(calls, 100)?.t, prevCall(calls, 100)?.t, prevCall(calls, 10), nextCall(calls, 300)]).toEqual([200, 10, undefined, undefined]);
  });

  // 라디오 파일은 저장소에 없다. 있는 PC에서만 확인한다.
  const dir = join(ROOT, 'src/radio'), files = existsSync(dir) ? readdirSync(dir).filter(f => f.endsWith('.json')) : [];
  if (files.length) it.each(files)('%s: 주소, 드라이버, 시각이 맞고 겹치지 않는다', f => {
    const list: RadioCall[] = json(`src/radio/${f}`), r = saved.find(x => x.sessionKey === parseInt(f));
    expect(new Set(list.map(c => c.url)).size).toBe(list.length);
    for (const c of list) { expect(c.url).toMatch(RADIO_URL); expect(c.topic).toBeTruthy(); expect(!c.ko || !!c.en, c.url).toBe(true); }
    if (r) expect(timeCalls(r, list)).toHaveLength(list.length);
  });
});

describe('공식 하이라이트', () => {
  it('영상 ID 형식이 맞고 겹치지 않는다', () => {
    const v = Object.values(ids);
    expect(v.every(x => /^[\w-]{11}$/.test(x))).toBe(true);
    expect(new Set(v).size).toBe(v.length);
  });
  it('영상이 없는 경기는 검색으로 이어진다', () => {
    expect(highlightLink({ sessionKey: 11436, year: 2026, name: 'Abu Dhabi Grand Prix' })).toEqual({ url: `https://www.youtube.com/watch?v=${ids['11436']}`, official: true });
    const r = highlightLink({ sessionKey: 1, year: 2027, name: 'São Paulo Grand Prix' });
    expect(r.official).toBe(false);
    expect(new URL(r.url).searchParams.get('search_query')).toBe('FORMULA 1 Race Highlights 2027 São Paulo Grand Prix');
  });
});
