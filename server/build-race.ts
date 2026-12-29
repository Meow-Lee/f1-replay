import { addPitReasons } from './pit-reason.ts';
import { FORMAT_VERSION } from '../shared/types.ts';
import type { Driver, Gap, Lap, Period, PeriodKind, Pit, PositionGap, Race, RaceEvent, Result, Stint, Track } from '../shared/types.ts';
import { MISSING } from '../shared/series.ts';
import type { Series } from '../shared/series.ts';
import { positionAt } from '../src/engine/interpolate.ts';
import { georeference } from './georef.ts';
import type { Row } from './openf1.ts';

export interface RawRace {
  session: Row; meeting: Row | null; circuit: Row | null;
  drivers: Row[]; laps: Row[]; stints: Row[]; pit: Row[]; position: Row[]; intervals: Row[];
  race_control: Row[]; overtakes: Row[]; session_result: Row[]; weather: Row[];
}

const LEAD_IN = 20;
const TAIL = 45;

const ms = (iso: unknown): number => {
  if (typeof iso !== 'string') return NaN;
  // 시간대가 빠진 값은 UTC로 읽는다.
  return Date.parse(/(Z|[+-]\d\d:?\d\d)$/.test(iso) ? iso : iso + 'Z');
};
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const byTime = (a: { t: number }, b: { t: number }) => a.t - b.t;
const round = (v: number, d = 3) => Math.round(v * 10 ** d) / 10 ** d;

function groupBy(rows: Row[], key: string): Map<number, Row[]> {
  const m = new Map<number, Row[]>();
  for (const r of rows) { const k = r[key]; const g = m.get(k); if (g) g.push(r); else m.set(k, [r]); }
  return m;
}

/** 레이스 출발 시각(ms). 랩 기록이 우선이고, 없으면 관제 메시지를 쓴다. */
export function findRaceStart(raw: RawRace): number {
  const firsts = raw.laps.filter(l => l.lap_number === 1).map(l => ms(l.date_start)).filter(Number.isFinite);
  if (firsts.length) return Math.min(...firsts);
  const started = raw.race_control.find(r => r.category === 'SessionStatus' && /STARTED/.test(r.message ?? ''));
  const t = started ? ms(started.date) : ms(raw.session.date_start);
  if (!Number.isFinite(t)) throw new Error('레이스 출발 시각을 찾지 못했습니다');
  return t;
}

/** 좌표를 받을 시간 범위(ms). */
export function timeRange(raw: RawRace): { from: number; to: number } {
  const start = findRaceStart(raw);
  let end = 0;
  for (const l of raw.laps) {
    const s = ms(l.date_start);
    if (Number.isFinite(s)) end = Math.max(end, s + (num(l.lap_duration) ?? 0) * 1000);
  }
  const flag = raw.race_control.find(r => r.flag === 'CHEQUERED');
  if (flag) end = Math.max(end, ms(flag.date));
  if (end <= start) end = ms(raw.session.date_end);
  if (!(end > start)) throw new Error('레이스 종료 시각을 찾지 못했습니다');
  return { from: start - LEAD_IN * 1000, to: end + TAIL * 1000 };
}

function buildLaps(rows: Row[], sec: (iso: unknown) => number, raceStart: number): Lap[] {
  const laps: Lap[] = [];
  for (const r of [...rows].sort((a, b) => a.lap_number - b.lap_number)) {
    const prev = laps.at(-1);
    let start = sec(r.date_start);
    // 1랩은 모두 같은 순간에 시작한다. 재출발 시각이 잘못 적힌 기록이 있다.
    if (r.lap_number === 1 && Math.abs(start - raceStart) > 60) start = raceStart;
    if (!Number.isFinite(start)) {
      if (r.lap_number === 1) start = raceStart;
      else if (prev && prev.n === r.lap_number - 1 && prev.time != null) start = prev.start + prev.time;
      else continue;
    }
    laps.push({
      n: r.lap_number, start: round(start), time: num(r.lap_duration),
      s1: num(r.duration_sector_1), s2: num(r.duration_sector_2), s3: num(r.duration_sector_3),
      pitOut: r.is_pit_out_lap === true,
    });
  }
  return laps;
}

/** 세이프티카, VSC, 적기, 황기 구간을 관제 메시지에서 뽑는다. */
export function buildPeriods(control: { t: number; row: Row }[], leaderLapStarts: number[], start: number, end: number): Period[] {
  const out: Period[] = [];
  const open: Partial<Record<PeriodKind, number>> = {};
  const begin = (k: PeriodKind, t: number) => { open[k] ??= Math.max(t, start); };
  const close = (k: PeriodKind, t: number) => {
    const from = open[k];
    if (from !== undefined && t > from) out.push({ kind: k, from: round(from), to: round(t) });
    delete open[k];
  };
  const yellow = new Set<number | string>();
  let greenAt: number | null = null;

  for (const { t, row } of control) {
    if (t > end) break;
    if (greenAt !== null && t >= greenAt) { close('sc', greenAt); greenAt = null; }
    const msg: string = row.message ?? '';
    if (row.category === 'SafetyCar') {
      const virtual = /VSC|VIRTUAL/.test(msg);
      if (/DEPLOYED/.test(msg)) { begin(virtual ? 'vsc' : 'sc', t); if (!virtual) greenAt = null; }
      else if (virtual && /ENDING/.test(msg)) close('vsc', t);
      // 세이프티카는 그 랩이 끝날 때 들어간다.
      else if (/IN THIS LAP/.test(msg)) greenAt = leaderLapStarts.find(s => s > t) ?? t;
    }
    // 적기 메시지 없이 세션 중단만 기록된 경기가 있다.
    if (row.flag === 'RED' || (row.category === 'SessionStatus' && /ABORTED/.test(msg))) { begin('red', t); close('sc', t); close('vsc', t); greenAt = null; }
    else if (open.red !== undefined &&
      ((row.category === 'SessionStatus' && /STARTED|RESUMED/.test(msg)) || /^(RACE|SESSION)( WILL)? RESUME[DS]?$/.test(msg))) close('red', t);

    if (row.flag === 'YELLOW' || row.flag === 'DOUBLE YELLOW') {
      yellow.add(row.sector ?? 'track'); begin('yellow', t);
    } else if (row.flag === 'CLEAR' || row.flag === 'GREEN') {
      if (row.scope === 'Track' || row.sector == null) yellow.clear(); else yellow.delete(row.sector);
      if (!yellow.size) close('yellow', t);
    }
  }
  if (greenAt !== null) close('sc', greenAt);
  for (const k of Object.keys(open) as PeriodKind[]) close(k, end);
  return out.filter(p => p.to > start).sort((a, b) => a.from - b.from);
}

/** 좌표 원본을 드라이버별 시계열로. (0,0)은 신호 없음이라 버린다. */
export function buildPositions(rows: Row[], numbers: Set<number>, t0: number): Series[] {
  return toSeries(rows.filter(r => r.x !== 0 || r.y !== 0), numbers, t0, r => [r.x, r.y], 2, r => num(r.x) !== null && num(r.y) !== null);
}

/** 속도(km/h), 기어, 스로틀(%), 브레이크(%). 범위를 벗어난 값은 누락으로 둔다. */
export function buildTelemetry(rows: Row[], numbers: Set<number>, t0: number): Series[] {
  const within = (v: unknown, max: number) => { const n = num(v); return n === null || n < 0 || n > max ? MISSING : n; };
  return toSeries(rows, numbers, t0, r => [within(r.speed, 400), within(r.n_gear, 8), within(r.throttle, 100), within(r.brake, 100)], 4);
}

function toSeries(rows: Row[], numbers: Set<number>, t0: number, pick: (r: Row) => number[], cols: number, ok: (r: Row) => boolean = () => true): Series[] {
  const out: Series[] = [];
  for (const [number, group] of groupBy(rows, 'driver_number')) {
    if (!numbers.has(number)) continue;
    const pts = group.filter(ok).map(r => ({ t: Math.round(ms(r.date) - t0), v: pick(r) })).filter(p => Number.isFinite(p.t)).sort(byTime);
    const uniq = pts.filter((p, i) => i === 0 || p.t !== pts[i - 1].t);
    out.push({
      number,
      t: Int32Array.from(uniq, p => p.t),
      cols: Array.from({ length: cols }, (_, c) => Int32Array.from(uniq, p => p.v[c])),
    });
  }
  return out.sort((a, b) => a.number - b.number);
}

const lowerBound = (a: Int32Array, v: number) => {
  let lo = 0, hi = a.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < v) lo = m + 1; else hi = m; }
  return lo;
};

function slice(s: Series, from: number, to: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = lowerBound(s.t, from * 1000); i < s.t.length && s.t[i] <= to * 1000; i++) out.push([s.cols[0][i], s.cols[1][i]]);
  return out;
}

/** 자리가 실제로 바뀐 표본 수. 원본이 같은 좌표를 되풀이하며 멈춰 있는 구간을 가려낸다. */
const moves = (pts: [number, number][]) => pts.filter((p, i) => i > 0 && (p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1])).length;

/**
 * 위치 기록이 비었거나(missing) 믿기 어려운(poor) 구간. 달리는 차의 절반 이상이 그럴 때만 친다.
 * poor는 좌표가 띄엄띄엄하거나, 랩을 시작하는 순간 결승선에서 멀리 있는 경우(원본이 늦게 기록됨)다.
 */
export function findPositionGaps(drivers: Driver[], positions: Series[], finish: [number, number], start: number, end: number, reds: Period[]): PositionGap[] {
  const BIN = 10, by = new Map(positions.map(s => [s.number, s]));
  const crossings = new Map<number, { t: number; far: number[] }>();
  for (const d of drivers) for (const l of d.laps) {
    const s = by.get(d.number);
    if (l.n < 2 || !s || d.pits.some(p => l.start >= p.enter - 5 && l.start <= p.exit + 5)) continue;
    const c = crossings.get(l.n) ?? { t: Infinity, far: [] }, p = positionAt(s, l.start);
    c.t = Math.min(c.t, l.start);
    if (p) c.far.push(Math.hypot(p[0] - finish[0], p[1] - finish[1]) / 10);
    crossings.set(l.n, c);
  }
  const late = [...crossings].filter(([, c]) => c.far.length >= 3 && c.far.sort((a, b) => a - b)[c.far.length >> 1] > 100)
    .map(([n, c]) => ({ from: crossings.get(n - 1)?.t ?? start, to: crossings.get(n + 1)?.t ?? end, t: c.t }));

  const out: PositionGap[] = [];
  for (let t = start; t + BIN <= end; t += BIN) {
    // 적기 중에는 차가 서 있는 것이 정상이므로, 기록이 아예 없을 때만 문제로 본다.
    const red = reds.some(p => p.from < t + BIN + 60 && p.to > t - 60);
    let running = 0, none = 0, coarse = 0;
    for (const d of drivers) {
      const last = d.laps.at(-1);
      if (d.result?.status === 'dns' || (d.retiredAt !== null && t + BIN > d.retiredAt - 60) || !last || (last.time !== null && t + BIN > last.start + last.time)) continue;
      running++;
      const s = by.get(d.number), pts = s ? slice(s, t, t + BIN) : [];
      if (!pts.length) none++; else if (!red && moves(pts) < 8) coarse++;
    }
    const kind = running >= 3 && none + coarse >= running / 2 ? (none >= coarse ? 'missing' : 'poor') : !red && late.some(l => t < l.to && t + BIN > l.from) ? 'poor' : null;
    if (!kind) continue;
    const prev = out.at(-1);
    // 잠깐 괜찮아 보이는 틈은 이어서 하나로 본다.
    if (prev && prev.kind === kind && t - prev.to <= 30.01) prev.to = round(t + BIN); else out.push({ kind, from: round(t), to: round(t + BIN) });
  }
  return out.filter(g => g.to - g.from >= 30);
}

/** 방해 없이 달린 가장 빠른 랩의 좌표로 트랙을 그린다. */
export function buildTrack(drivers: Driver[], positions: Series[], periods: Period[], circuit: Row | null): Track {
  const series = new Map(positions.map(s => [s.number, s]));
  const overlaps = (a: number, b: number) => periods.some(p => p.from < b && p.to > a);
  const candidates = drivers.flatMap(d => d.laps
    .filter(l => l.n > 1 && l.time != null && !l.pitOut && !d.pits.some(p => p.enter < l.start + l.time! && p.exit > l.start))
    .map(l => ({ d, l })))
    .sort((a, b) => a.l.time! - b.l.time!);
  const clean = candidates.filter(c => !overlaps(c.l.start, c.l.start + c.l.time!));

  let outline: [number, number][] = [];
  for (const { d, l } of [...clean, ...candidates]) {
    const s = series.get(d.number);
    if (!s) continue;
    const i = lowerBound(s.t, l.start * 1000), j = lowerBound(s.t, (l.start + l.time!) * 1000);
    let worst = 0;
    for (let k = Math.max(1, i); k <= j && k < s.t.length; k++) worst = Math.max(worst, s.t[k] - s.t[k - 1]);
    if (j - i < 100 || worst > 900) continue;
    const pts = slice(s, l.start, l.start + l.time!);
    if (moves(pts) < pts.length * 0.9) continue;
    // 첫 점은 표본이 아니라 랩을 시작한 순간의 위치, 곧 결승선이다.
    if (i > 0) {
      const u = (l.start * 1000 - s.t[i - 1]) / (s.t[i] - s.t[i - 1]);
      pts.unshift([0, 1].map(c => Math.round(s.cols[c][i - 1] + (s.cols[c][i] - s.cols[c][i - 1]) * u)) as [number, number]);
    }
    // 한 바퀴가 제대로 닫히는지: 시작과 끝이 200m 이내.
    const [a, b] = [pts[0], pts.at(-1)!];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 2000) continue;
    outline = pts.filter((p, k) => k === 0 || Math.hypot(p[0] - pts[k - 1][0], p[1] - pts[k - 1][1]) > 20);
    break;
  }
  if (!outline.length && Array.isArray(circuit?.x)) outline = circuit.x.map((x: number, i: number) => [x, circuit.y[i]]);
  if (!outline.length) throw new Error('트랙 모양을 만들 좌표가 부족합니다');

  let pitLane: [number, number][] = [];
  const stops = drivers.flatMap(d => d.pits.map(p => ({ d, p }))).filter(x => x.p.lane > 10 && x.p.lane < 60).sort((a, b) => a.p.lane - b.p.lane);
  for (const { d, p } of stops) {
    const s = series.get(d.number);
    const pts = s ? slice(s, p.enter, p.exit) : [];
    if (moves(pts) > 20 && moves(pts) > pts.length * 0.5) { pitLane = pts; break; }
  }

  return {
    outline, pitLane, geo: georeference(outline),
    rotation: num(circuit?.rotation) ?? 0,
    corners: (circuit?.corners ?? []).map((c: Row) => ({
      label: `${c.number}${c.letter ?? ''}`, x: c.trackPosition.x, y: c.trackPosition.y, angle: c.angle,
    })),
  };
}

/** 피트레인에서 1.5초 넘게 서 있었는지. 위치가 없으면 멈춘 것으로 본다. */
export function didStop(s: Series | undefined, enter: number, exit: number): boolean {
  if (!s) return true;
  let anchor = lowerBound(s.t, enter * 1000);
  const first = anchor;
  for (let i = anchor; i < s.t.length && s.t[i] <= exit * 1000; i++) {
    if (Math.hypot(s.cols[0][i] - s.cols[0][anchor], s.cols[1][i] - s.cols[1][anchor]) > 10) anchor = i;
    else if (s.t[i] - s.t[anchor] >= 1500) return true;
  }
  return first >= s.t.length || s.t[first] > exit * 1000;
}

/** 리타이어한 차가 마지막으로 멈춘 시각(초). */
export function findRetirement(s: Series | undefined, lastLapStart: number, raceEnd: number, reds: Period[]): number {
  if (!s) return lastLapStart;
  const from = lowerBound(s.t, lastLapStart * 1000);
  let anchor = from;
  for (let i = from; i < s.t.length; i++) {
    const moved = Math.hypot(s.cols[0][i] - s.cols[0][anchor], s.cols[1][i] - s.cols[1][anchor]) > 100;
    if (moved) { anchor = i; continue; }
    const a = s.t[anchor] / 1000, b = s.t[i] / 1000;
    if (b - a >= 45 && !reds.some(p => p.from < b && p.to > a)) return round(a);
  }
  const lastSeen = s.t.length ? s.t[s.t.length - 1] / 1000 : lastLapStart;
  return round(Math.min(raceEnd, Math.max(lastLapStart, from < s.t.length ? s.t[anchor] / 1000 : lastSeen)));
}

export function buildRace(raw: RawRace, positions: Series[], t0: number, end: number): Race {
  const sec = (iso: unknown) => (ms(iso) - t0) / 1000;
  const duration = round((end - t0) / 1000);
  const raceStart = round((findRaceStart(raw) - t0) / 1000);
  const control = raw.race_control.map(row => ({ t: sec(row.date), row })).filter(c => Number.isFinite(c.t)).sort(byTime);
  const flag = control.find(c => c.row.flag === 'CHEQUERED' && c.t > raceStart);
  const raceEnd = flag ? round(flag.t) : null;

  const by = {
    laps: groupBy(raw.laps, 'driver_number'), stints: groupBy(raw.stints, 'driver_number'), pit: groupBy(raw.pit, 'driver_number'),
    position: groupBy(raw.position, 'driver_number'), intervals: groupBy(raw.intervals, 'driver_number'),
    result: groupBy(raw.session_result, 'driver_number'),
  };
  const series = new Map(positions.map(s => [s.number, s]));
  const teams = new Set<string>();
  const seen = new Set<number>();
  const drivers: Driver[] = [];
  for (const d of [...raw.drivers].sort((a, b) => a.driver_number - b.driver_number)) {
    const number: number = d.driver_number;
    if (seen.has(number)) continue;
    seen.add(number);
    const get = (m: Map<number, Row[]>) => m.get(number) ?? [];

    const changes = get(by.position).map(r => ({ t: sec(r.date), p: r.position as number })).filter(r => Number.isFinite(r.t) && num(r.p) !== null).sort(byTime);
    // 출발 전 변화는 그리드 하나로 접는다.
    const grid = changes.filter(c => c.t < raceStart).at(-1);
    const later = changes.filter(c => c.t >= raceStart && c.t <= duration);
    const order = (grid ? [{ t: 0, p: grid.p }, ...later] : later).map(c => [round(c.t), c.p] as [number, number]);

    const gaps = get(by.intervals).map(r => ({ t: sec(r.date), leader: (r.gap_to_leader ?? null) as Gap, ahead: (r.interval ?? null) as Gap }))
      .filter(r => r.t >= raceStart && r.t <= duration).sort(byTime);

    const pits: Pit[] = get(by.pit).flatMap(r => {
      const exit = sec(r.date), lane = num(r.lane_duration) ?? num(r.pit_duration);
      if (!Number.isFinite(exit) || lane === null || exit < raceStart) return [];
      // OpenF1의 date는 피트를 나가는 시각이다.
      const stop = num(r.stop_duration);
      return [{ lap: r.lap_number, enter: round(exit - lane), exit: round(exit), lane, stop, stopped: (stop !== null && stop > 0) || didStop(series.get(number), exit - lane, exit), reasons: [] }];
    }).sort((a, b) => a.exit - b.exit);

    const stints: Stint[] = [...get(by.stints)].sort((a, b) => a.stint_number - b.stint_number)
      .filter(r => num(r.lap_start) !== null)
      .map(r => ({ from: r.lap_start, to: num(r.lap_end) ?? r.lap_start, compound: r.compound && r.compound !== 'UNKNOWN' ? r.compound : null, ageAtStart: num(r.tyre_age_at_start) }));

    const res = get(by.result)[0];
    const result: Result | null = res ? {
      position: num(res.position), laps: num(res.number_of_laps), points: num(res.points),
      status: res.dsq ? 'dsq' : res.dns ? 'dns' : res.dnf ? 'dnf' : 'finished', gap: res.gap_to_leader ?? null,
    } : null;

    const team: string = d.team_name ?? '';
    drivers.push({
      number, code: d.name_acronym ?? String(number), name: d.full_name ?? d.broadcast_name ?? String(number), team,
      color: /^[0-9a-f]{6}$/i.test(d.team_colour ?? '') ? `#${d.team_colour}` : '#9c9c9c',
      second: team !== '' && teams.has(team),
      // 완주한 뒤 피트로 돌아오는 랩은 뺀다.
      laps: buildLaps(get(by.laps), sec, raceStart).filter(l => result?.status !== 'finished' || !result.laps || l.n <= result.laps), stints, pits, positions: order,
      gaps: { t: gaps.map(g => round(g.t, 2)), leader: gaps.map(g => g.leader), ahead: gaps.map(g => g.ahead) },
      result, retiredAt: null,
    });
    teams.add(team);
  }

  // 각 랩을 가장 먼저 시작한 시각 = 선두의 랩 시작.
  const lapStarts: number[] = [];
  for (const d of drivers) for (const l of d.laps) lapStarts[l.n] = Math.min(lapStarts[l.n] ?? Infinity, l.start);
  const leaderLapStarts = lapStarts.filter(s => s !== undefined);
  const lapAt = (t: number) => { let n: number | null = null; lapStarts.forEach((s, i) => { if (s <= t) n = i; }); return n; };

  const periods = buildPeriods(control, leaderLapStarts, raceStart, raceEnd ?? duration);
  const track = buildTrack(drivers, positions, periods, raw.circuit);
  const reds = periods.filter(p => p.kind === 'red');
  for (const d of drivers) {
    if (d.result?.status === 'dnf') d.retiredAt = findRetirement(series.get(d.number), d.laps.at(-1)?.start ?? raceStart, raceEnd ?? duration, reds);
    else if (d.result?.status === 'dns') d.retiredAt = 0;
  }

  addPitReasons(drivers, control, periods);

  const code = new Map(drivers.map(d => [d.number, d.code]));
  const events: RaceEvent[] = [{ t: raceStart, kind: 'start', text: '레이스 출발', drivers: [], lap: 1 }];
  const push = (t: number, kind: RaceEvent['kind'], text: string, list: number[] = []) => events.push({ t: round(t), kind, text, drivers: list, lap: lapAt(t) });
  const label = { sc: '세이프티카', vsc: '가상 세이프티카', red: '적기' } as const;
  for (const p of periods) if (p.kind !== 'yellow') push(p.from, p.kind, label[p.kind]);
  for (const d of drivers) {
    for (const p of d.pits) {
      // 세이프티카가 모두를 피트레인으로 이끈 경우는 이벤트로 치지 않는다.
      if (!p.stopped && periods.some(q => q.kind === 'sc' && p.enter >= q.from && p.enter <= q.to)) continue;
      push(p.enter, 'pit', p.stopped ? `${d.code} 피트인` : `${d.code} 피트레인 통과`, [d.number]);
    }
    if (d.retiredAt !== null && d.result?.status === 'dnf') push(d.retiredAt, 'retire', `${d.code} 리타이어`, [d.number]);
  }
  const find = new Map(drivers.map(d => [d.number, d]));
  const away = (n: number, t: number) => {
    const d = find.get(n)!;
    // 피트에 들른 차나 멈춘 차를 지나친 것은 트랙 위 추월이 아니다.
    return d.pits.some(p => t >= p.enter - 5 && t <= p.exit + 5) || (d.retiredAt !== null && t >= d.retiredAt - 30);
  };
  for (const o of raw.overtakes) {
    const t = sec(o.date), a = o.overtaking_driver_number, b = o.overtaken_driver_number;
    if (!(t > raceStart) || t > (raceEnd ?? duration) || !find.has(a) || !find.has(b) || away(a, t) || away(b, t)) continue;
    if (reds.some(p => t >= p.from && t <= p.to)) continue;
    push(t, 'overtake', `${code.get(a)}, ${code.get(b)} 추월${num(o.position) ? ` (P${o.position})` : ''}`, [a, b]);
  }
  for (const { t, row } of control) {
    const m = /FIA STEWARDS: (.*PENALTY) FOR CAR (\d+)/.exec(row.message ?? '');
    if (!m || /SERVED/.test(m[1]) || t < raceStart || t > duration) continue;
    const n = Number(m[2]), s = /(\d+) SECOND/.exec(m[1]);
    push(t, 'penalty', `${code.get(n) ?? n} ${s ? `${s[1]}초 페널티` : /DRIVE/.test(m[1]) ? '드라이브스루 페널티' : /STOP/.test(m[1]) ? '스톱앤고 페널티' : '페널티'}`, [n]);
  }
  if (raceEnd !== null) push(raceEnd, 'finish', '체커기');
  events.sort(byTime);

  const maxLap = Math.max(0, ...drivers.map(d => d.result?.laps ?? 0));
  return {
    version: FORMAT_VERSION, sessionKey: raw.session.session_key, year: raw.session.year,
    name: raw.meeting?.meeting_name ?? `${raw.session.country_name} Grand Prix`,
    circuit: raw.session.circuit_short_name, country: raw.session.country_name,
    t0: new Date(t0).toISOString(), duration, raceStart, raceEnd,
    totalLaps: maxLap || lapStarts.length - 1, hasPits: raw.pit.length > 0,
    drivers, events, periods, track, positionGaps: findPositionGaps(drivers, positions, track.outline[0], raceStart, raceEnd ?? duration, reds),
    weather: raw.weather.map(w => ({ t: round(sec(w.date), 1), air: num(w.air_temperature), track: num(w.track_temperature), rain: Number(w.rainfall) > 0 }))
      .filter(w => w.t > -300 && w.t <= duration).sort(byTime),
  };
}
