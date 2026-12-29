import { useState } from 'react';
import type { Row } from '../engine/state.ts';
import { COMPOUND, DASH, gapText } from '../format.ts';

export function Dot({ color, second }: { color: string; second: boolean }) {
  return <svg className="dot" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="5.5" fill={color} />{second && <circle cx="6" cy="6" r="2.4" fill="#fff" />}</svg>;
}

export function Tyre({ compound }: { compound: string | null }) {
  const c = compound ? COMPOUND[compound] : undefined;
  return <span className="tyre" style={{ borderColor: c?.color ?? '#474747' }} title={c?.name ?? '타이어 기록 없음'}>{c?.letter ?? DASH}</span>;
}

function gapCell(r: Row, mode: 'leader' | 'ahead'): string {
  if (r.status === 'dns') return '불참';
  if (r.status === 'out') return 'OUT';
  if (r.status === 'pit') return '피트';
  if (r.status === 'grid') return DASH;
  if (r.position === 1) return mode === 'leader' ? '선두' : DASH;
  return gapText(mode === 'leader' ? r.gap : r.ahead);
}

export function Leaderboard({ rows, selected, other, onSelect }: { rows: Row[]; selected: number; other: number | null; onSelect: (n: number) => void }) {
  const [mode, setMode] = useState<'leader' | 'ahead'>('leader');
  return (
    <section className="tower" aria-label="순위표">
      <table>
        <thead><tr>
          <th>순위</th><th className="l">드라이버</th><th>타이어</th><th title="타이어 사용 랩 수">사용</th><th title="피트스톱 횟수">스톱</th>
          <th className="r"><button onClick={() => setMode(m => (m === 'leader' ? 'ahead' : 'leader'))} title="눌러서 기준 바꾸기">{mode === 'leader' ? '선두와' : '앞차와'}</button></th>
        </tr></thead>
        <tbody>
          {rows.map(r => {
            const d = r.driver, off = r.status === 'out' || r.status === 'dns';
            const final = r.status === 'finished' ? d.result?.status === 'dsq' ? '실격' : d.result?.position != null && d.result.position !== r.position ? `최종 P${d.result.position}` : null : null;
            return (
              <tr key={d.number} className={[d.number === selected && 'sel', d.number === other && 'oth', off && 'off', r.status === 'pit' && 'inpit'].filter(Boolean).join(' ')} onClick={() => onSelect(d.number)}>
                <td className="pos">{off ? DASH : r.position ?? DASH}</td>
                <td className="l">
                  <button aria-pressed={d.number === selected} title={`${d.name} · ${d.team}`}><Dot color={d.color} second={d.second} />{d.code}</button>
                  {r.gained ? <span className={r.gained > 0 ? 'gain up' : 'gain down'} title={`그리드 대비 ${Math.abs(r.gained)}계단 ${r.gained > 0 ? '상승' : '하락'}`}>{r.gained > 0 ? '▲' : '▼'}{Math.abs(r.gained)}</span> : null}
                </td>
                <td><Tyre compound={r.compound} /></td>
                <td className="n">{r.tyreAge ?? DASH}</td>
                <td className="n">{r.stops ?? DASH}</td>
                <td className="r n" title={final ? '경기 후 확정된 결과' : undefined}>{final ?? gapCell(r, mode)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
