import type { Race } from '../../shared/types.ts';

export function DriverSelect({ label, race, value, onChange, color }: { label: string; race: Race; value: number; onChange: (n: number) => void; color?: string }) {
  const list = [...race.drivers].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <label className="driver-select">
      <span>{color && <i className="line" style={{ background: color }} />}{label}</span>
      <select value={value} onChange={e => onChange(Number(e.target.value))}>
        {list.map(d => <option key={d.number} value={d.number}>{d.code} · {d.name}</option>)}
      </select>
    </label>
  );
}
