/** 한 시즌의 모든 서킷이 실제 지도와 맞는지 확인한다: node scripts/check-circuits.ts 2026 [서킷 이름 일부 …] */
import { georeference } from '../server/georef.ts';
import { createClient } from '../server/openf1.ts';

const api = createClient(), year = Number(process.argv[2] ?? 2026);
const only = process.argv.slice(3);
const races = (await api(`sessions?year=${year}&session_name=Race`)).filter(s => !s.is_cancelled && (!only.length || only.some(o => s.circuit_short_name.includes(o))));
await Promise.all(races.map(async s => {
  const laps = (await api(`laps?session_key=${s.session_key}&lap_number=12`)).filter(l => l.lap_duration && l.date_start && !l.is_pit_out_lap).sort((a, b) => a.lap_duration - b.lap_duration);
  const lap = laps[0];
  if (!lap) { console.log(`? ${s.circuit_short_name}: 랩 기록 없음`); return; }
  const from = Date.parse(lap.date_start), iso = (t: number) => new Date(t).toISOString().slice(0, 23);
  const rows = (await api(`location?session_key=${s.session_key}&driver_number=${lap.driver_number}&date%3E=${iso(from)}&date%3C${iso(from + lap.lap_duration * 1000)}`)).filter(r => r.x || r.y).sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const g = georeference(rows.map(r => [r.x, r.y]));
  console.log(`${g ? '✓' : '✗'} ${s.circuit_short_name}: ${g ? `${g.circuit}, 오차 ${g.error}m` : `맞는 서킷 없음 (${rows.length}점)`}`);
}));
