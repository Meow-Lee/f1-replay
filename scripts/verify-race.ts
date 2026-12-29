/** 저장된 경기를 공식 기록과 대조한다: npm run verify [-- <session_key> …] */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { decodeSeries } from '../shared/series.ts';
import type { Race } from '../shared/types.ts';
import { carLine } from '../src/engine/carline.ts';
import { positionAt } from '../src/engine/interpolate.ts';
import { finishTime, leaderLapStarts, standingsAt } from '../src/engine/state.ts';

const DATA = join(import.meta.dirname, '..', 'data');
const keys = process.argv.length > 2 ? process.argv.slice(2) : (await readdir(DATA)).filter(f => /^\d+$/.test(f));
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const bin = async (k: string, f: string) => { const b = await readFile(join(DATA, k, f)); return decodeSeries(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer); };

await Promise.all(keys.map(async key => {
  const out: string[] = [];
  const fail = (m: string) => { out.push(`  ✗ ${m}`); process.exitCode = 1; };
  const race: Race = JSON.parse(await readFile(join(DATA, key, 'race.json'), 'utf8'));
  const [pos, tele] = await Promise.all([bin(key, 'positions.bin'), bin(key, 'telemetry.bin')]);
  out.push(`■ ${key} ${race.year} ${race.name}: ${race.totalLaps}랩, 드라이버 ${race.drivers.length}, 출발 ${mmss(race.raceStart)}, 체커기 ${race.raceEnd === null ? '없음' : mmss(race.raceEnd)}, 길이 ${mmss(race.duration)}`);

  // 1. 재생이 끝났을 때의 순위 = 공식 결과 (페널티로 바뀐 경우는 따로 설명돼야 한다)
  const end = standingsAt(race, race.duration), diff = end.filter(r => r.status === 'finished' && r.driver.result?.position != null && r.driver.result.position !== r.position);
  const penal = new Set(race.events.filter(e => e.kind === 'penalty').flatMap(e => e.drivers));
  out.push(`  순위: 완주 ${end.filter(r => r.status === 'finished').length}대 중 불일치 ${diff.length} ${diff.map(r => `${r.driver.code} 트랙${r.position}/최종${r.driver.result!.position}`).join(', ')}`);
  if (diff.length && !penal.size && !race.drivers.some(d => d.result?.status === 'dsq')) out.push('  ! 경기 중 페널티 기록 없이 순위가 다름 (경기 후 판정 가능성)');
  const bad = end.filter(r => r.driver.result?.status === 'finished' && r.status !== 'finished');
  if (bad.length) fail(`완주했는데 완주 상태가 아님: ${bad.map(r => `${r.driver.code}(${r.status}, 랩 ${r.lap}/${r.driver.result?.laps})`).join(', ')}`);

  // 2. 랩을 시작하는 순간 결승선 근처에 있는가
  const [fx, fy] = race.track.outline[0], dist: number[] = [];
  let missing = 0;
  for (const d of race.drivers) for (const l of d.laps) {
    if (l.n < 2 || race.positionGaps.some(g => l.start >= g.from - 10 && l.start <= g.to + 10) || d.pits.some(p => l.start >= p.enter - 2 && l.start <= p.exit + 2)) continue;
    const p = pos.get(d.number) && positionAt(pos.get(d.number)!, l.start);
    if (p) dist.push(Math.hypot(p[0] - fx, p[1] - fy) / 10); else missing++;
  }
  dist.sort((a, b) => a - b);
  const q = (f: number) => dist[Math.floor(dist.length * f)];
  out.push(`  결승선 거리: 중앙값 ${q(0.5).toFixed(1)}m, 95% ${q(0.95).toFixed(1)}m, 최대 ${dist.at(-1)!.toFixed(0)}m (${dist.length}회, 위치 없음 ${missing})`);
  if (q(0.95) > 60) fail('결승선에서 너무 멀다');

  // 3. 구간과 이벤트
  const starts = leaderLapStarts(race);
  if (starts.filter(Boolean).length !== race.totalLaps) fail(`랩 시작 기록 ${starts.filter(Boolean).length}/${race.totalLaps}`);
  out.push(`  구간: ${race.periods.filter(p => p.kind !== 'yellow').map(p => `${p.kind} ${mmss(p.from - race.raceStart)}~${mmss(p.to - race.raceStart)}`).join(', ') || '없음'} / 황기 ${race.periods.filter(p => p.kind === 'yellow').length}회`);
  const count = (k: string) => race.events.filter(e => e.kind === k).length;
  out.push(`  추월 ${count('overtake')}, 피트 ${count('pit')}, 페널티 ${count('penalty')}`);
  // 차량별 타임라인을 모두 더하면 원본 이벤트와 같아야 한다.
  const lines = race.drivers.map(d => carLine(race, d)), add = (f: (l: (typeof lines)[number]) => number) => lines.reduce((s, l) => s + f(l), 0);
  for (const [name, got, want] of [['추월', add(l => l.gained.length), count('overtake')], ['추월당함', add(l => l.lost.length), count('overtake')], ['피트', add(l => l.pits.length), count('pit')], ['사고·페널티', add(l => l.trouble.length), count('penalty') + count('retire')]] as const) if (got !== want) fail(`차량별 ${name} ${got} ≠ 전체 ${want}`);
  out.push(`  리타이어: ${race.drivers.filter(d => d.retiredAt !== null).map(d => `${d.code}(${d.result?.status}, ${d.result?.laps}랩, ${mmss(d.retiredAt! - race.raceStart)})`).join(', ') || '없음'}`);
  const gapless = race.drivers.filter(d => d.result?.status === 'finished' && (d.laps.length !== d.result.laps || !d.stints.length || finishTime(d) === null));
  if (gapless.length) out.push(`  ! 랩·타이어 기록이 빠진 완주자: ${gapless.map(d => `${d.code} 랩 ${d.laps.length}/${d.result!.laps} 스틴트 ${d.stints.length}`).join(', ')}`);

  // 4. 기록이 끊긴 정도
  const holes = [...pos.values()].map(s => { let n = 0; for (let i = 1; i < s.t.length; i++) if (s.t[i] - s.t[i - 1] > 5000) n++; return n; }).reduce((a, b) => a + b, 0);
  out.push(`  위치 5초 이상 끊김 ${holes}회, 위치 ${pos.size}대, 텔레메트리 ${tele.size}대, 트랙 ${race.track.outline.length}점, 피트레인 ${race.track.pitLane.length}점, 코너 ${race.track.corners.length}`);
  out.push(`  지도: ${race.track.geo ? `${race.track.geo.circuit}, 오차 ${race.track.geo.error}m` : '맞는 서킷 없음'} / 위치 기록 문제: ${race.positionGaps.map(g => `${g.kind} ${mmss(g.from - race.raceStart)}~${mmss(g.to - race.raceStart)}`).join(', ') || '없음'}`);
  if (tele.size < race.drivers.length - 2) fail('텔레메트리 없는 차가 많다');
  console.log(out.join('\n'));
}));
