import { useId, useState } from 'react';
import { useWidth } from '../hooks.ts';

export interface Line { name: string; color: string; points: [x: number, y: number | null][]; faint?: boolean }

interface Props {
  title: string;
  lines: Line[];
  x: [number, number];
  y: [number, number];
  yTicks: number[];
  xTicks?: number[];
  height: number;
  formatX: (v: number) => string;
  formatY: (v: number) => string;
  /** 현재 재생 위치 */
  now?: number;
  /** 0선을 진하게 */
  zero?: boolean;
  step?: boolean;
  onPick?: (x: number) => void;
}

const L = 44, R = 10, T = 6;

export function LineChart({ title, lines, x, y, yTicks, xTicks, height, formatX, formatY, now, zero, step, onPick }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const clip = useId();
  const B = xTicks ? 20 : 6, w = Math.max(1, width - L - R), h = height - T - B;
  const px = (v: number) => L + ((v - x[0]) / (x[1] - x[0] || 1)) * w;
  const py = (v: number) => T + h - ((v - y[0]) / (y[1] - y[0] || 1)) * h;
  const path = (pts: Line['points']) => {
    let d = '', pen = false;
    for (const [a, b] of pts) {
      if (b === null) { pen = false; continue; }
      const X = px(a).toFixed(1), Y = py(b).toFixed(1);
      d += !pen ? `M${X} ${Y}` : step ? `H${X}V${Y}` : `L${X} ${Y}`;
      pen = true;
    }
    return d;
  };
  const move = (e: React.PointerEvent) => {
    const v = x[0] + ((e.clientX - e.currentTarget.getBoundingClientRect().left - L) / w) * (x[1] - x[0]);
    let best: number | null = null;
    for (const l of lines) for (const [a, b] of l.points) if (b !== null && (best === null || Math.abs(a - v) < Math.abs(best - v))) best = a;
    setHover(best);
  };
  const readout = hover === null ? [] : lines.flatMap(l => {
    let best: Line['points'][number] | null = null;
    for (const p of l.points) if (p[1] !== null && (!best || Math.abs(p[0] - hover) < Math.abs(best[0] - hover))) best = p;
    return best && Math.abs(best[0] - hover) <= (x[1] - x[0]) / 40 ? [{ l, v: best[1]! }] : [];
  });

  return (
    <div className="chart" ref={ref}>
      {width > 0 && <svg width={width} height={height} role="img" aria-label={title} onPointerMove={move} onPointerLeave={() => setHover(null)}
        onClick={() => { if (hover !== null) onPick?.(hover); }} style={{ cursor: onPick ? 'pointer' : 'crosshair' }}>
        <clipPath id={clip}><rect x={L} y={T - 2} width={w} height={h + 4} /></clipPath>
        <rect width={width} height={height} fill="transparent" />
        {yTicks.map(v => <g key={v}><line x1={L} x2={L + w} y1={py(v)} y2={py(v)} className={zero && v === 0 ? 'axis' : 'grid'} /><text x={L - 6} y={py(v)} dy=".32em" textAnchor="end">{formatY(v)}</text></g>)}
        {xTicks?.map(v => <text key={v} x={px(v)} y={height - 5} textAnchor="middle">{formatX(v)}</text>)}
        <g clipPath={`url(#${clip})`}>
          {lines.map(l => <path key={l.name} d={path(l.points)} fill="none" stroke={l.color} strokeWidth={l.faint ? 1.25 : 2} strokeLinejoin="round" strokeLinecap="round" />)}
        </g>
        {/* 축 범위를 넘는 값은 위쪽 가장자리에 표시한다 */}
        {lines.map(l => l.points.map(([a, b], i) => b !== null && b > y[1] && <path key={l.name + i} d={`M${px(a) - 3.5} ${T + 5}l3.5 -5l3.5 5z`} fill={l.color} />))}
        {now !== undefined && now >= x[0] && now <= x[1] && <line x1={px(now)} x2={px(now)} y1={T} y2={T + h} className="now" />}
        {hover !== null && <line x1={px(hover)} x2={px(hover)} y1={T} y2={T + h} className="cross" />}
        {readout.map(({ l, v }) => v <= y[1] && v >= y[0] && <circle key={l.name} cx={px(hover!)} cy={py(v)} r={4} fill={l.color} stroke="#191919" strokeWidth={2} />)}
      </svg>}
      {hover !== null && readout.length > 0 && (
        <div className="chart-tip" style={px(hover) > width / 2 ? { right: width - px(hover) + 10 } : { left: px(hover) + 10 }}>
          <span className="muted">{formatX(hover)}</span>
          {readout.map(({ l, v }) => <span key={l.name}><i style={{ background: l.color }} /><b>{formatY(v)}</b> {l.name}</span>)}
        </div>
      )}
    </div>
  );
}
