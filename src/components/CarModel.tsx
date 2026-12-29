import { useEffect, useRef, useState } from 'react';
import type { CarPart } from '../../shared/types.ts';
import { DEFAULT_VIEW, PITCH, carOf, centre, facing, projectCar, projector } from '../engine/car3d.ts';
import type { View } from '../engine/car3d.ts';
import { LOOK, drawCar } from '../engine/cargl.ts';
import { LEVEL, PART } from '../engine/damage.ts';
import type { Finding } from '../engine/damage.ts';
import { COMPOUND } from '../format.ts';

const TONE = { confirmed: '#eb6263', likely: '#fbb315', unknown: '#fbb315' };
const clamp = (v: number, [a, b]: [number, number]) => Math.min(b, Math.max(a, v));
type Mode = 'car' | 'plan';
/** 피트스톱을 옮겨 다녀도 고른 보기를 유지한다. */
let last: Mode | null = null;

/** 돌려 보는 차. 바퀴에는 뗀 타이어의 색을, 이상이 있는 부위에는 색과 이름표를 붙인다. */
export function CarModel({ year, color, tyre, findings }: { year: number; color: string; tyre: string | null; findings: Finding[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const view = useRef<View>({ ...DEFAULT_VIEW });
  const redraw = useRef(() => {});
  const goal = useRef(0);
  const marked = findings.filter((f): f is Finding & { part: CarPart } => f.part !== null);
  // 고르기 전에는, 이상이 있으면 팀 색에 묻히지 않는 설계도로 연다.
  const [picked, setPicked] = useState(last);
  const car = carOf(year), blueprint = (picked ?? (marked.length ? 'plan' : 'car')) === 'plan';
  const key = marked.map(f => f.part + f.level).join();

  useEffect(() => {
    const canvas = ref.current!, ctx = canvas.getContext('2d')!;
    const rubber = tyre ? COMPOUND[tyre]?.color ?? null : null, spots = marked.map(m => centre(car, m.part));
    const draw = () => {
      const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio || 1;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const image = drawCar(car, { view: view.current, width: w, height: h, dpr, color, tyre: rubber, blueprint, marks: marked.map(m => ({ part: m.part, color: TONE[m.level] })) });
      if (image) ctx.drawImage(image, 0, 0, w, h); else flat(ctx, w, h);
      ctx.font = '600 12px system-ui, sans-serif'; ctx.textBaseline = 'middle';
      const { at } = projector(view.current, w, h);
      marked.forEach((m, i) => {
        const [x, y] = at(spots[i]), text = `${PART[m.part]} · ${LEVEL[m.level]}`, tw = ctx.measureText(text).width + 12;
        const lx = clamp(x - tw / 2, [4, w - tw - 4]), ly = 14 + i * 22;
        ctx.strokeStyle = TONE[m.level]; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(lx + tw / 2, ly + 9); ctx.stroke();
        ctx.fillStyle = '#0b0b0b'; ctx.beginPath(); ctx.roundRect(lx, ly - 9, tw, 18, 3); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#efefef'; ctx.fillText(text, lx + 6, ly + 0.5);
      });
    };
    /** WebGL이 없을 때: 먼 면부터 덮어 그린다. */
    const flat = (g: CanvasRenderingContext2D, w: number, h: number) => {
      g.lineJoin = 'round'; g.lineWidth = 0.6;
      for (const f of projectCar(view.current, w, h, car.faces)) {
        const hit = marked.find(m => m.part === f.part);
        const base = hit ? TONE[hit.level] : blueprint ? '#28435a' : f.mat === 'paint' ? color : f.mat === 'band' ? rubber ?? LOOK.band[0] : LOOK[f.mat][0];
        const v = parseInt(base.slice(1), 16), k = 0.45 + f.light * 0.55, q = (s: number) => Math.round(((v >> s) & 255) * k);
        g.beginPath(); f.points.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.closePath();
        g.fillStyle = `rgb(${q(16)},${q(8)},${q(0)})`; g.fill();
        // 면 사이의 틈을 같은 색으로 메운다.
        g.strokeStyle = g.fillStyle; g.stroke();
      }
    };
    redraw.current = draw;
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [tyre, key, car, color, blueprint]);

  // 이상이 있는 부위가 보이도록 돌아간다.
  useEffect(() => {
    const to = marked.length ? facing(car, marked[0].part) : DEFAULT_VIEW, from = { ...view.current }, began = performance.now();
    const turn = Math.atan2(Math.sin(to.yaw - from.yaw), Math.cos(to.yaw - from.yaw));
    const time = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 700;
    const step = (now: number) => {
      const u = time ? Math.min(1, Math.max(0, now - began) / time) : 1, e = 1 - (1 - u) ** 3;
      view.current = { yaw: from.yaw + turn * e, pitch: from.pitch + (to.pitch - from.pitch) * e };
      redraw.current();
      if (u < 1) goal.current = requestAnimationFrame(step);
    };
    goal.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(goal.current);
  }, [key, car]);

  const rotate = (dx: number, dy: number) => {
    cancelAnimationFrame(goal.current);
    view.current = { yaw: view.current.yaw - dx, pitch: clamp(view.current.pitch + dy, PITCH) };
    redraw.current();
  };
  const keys: Record<string, [number, number]> = { ArrowLeft: [-0.2, 0], ArrowRight: [0.2, 0], ArrowUp: [0, 0.12], ArrowDown: [0, -0.12] };
  const pick = (m: Mode) => { last = m; setPicked(m); };
  return (
    <div className="carview">
      <canvas ref={ref} className={blueprint ? 'carmodel plan' : 'carmodel'} tabIndex={0} role="img"
        aria-label={`차량 모형. ${marked.length ? marked.map(m => `${PART[m.part]} 이상 ${LEVEL[m.level]}`).join(', ') : '표시할 이상 없음'}. 드래그하거나 화살표 키로 돌립니다.`}
        onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={e => { if (e.buttons) rotate(e.movementX * 0.012, e.movementY * 0.01); }}
        onKeyDown={e => { const k = keys[e.key]; if (k) { rotate(...k); e.preventDefault(); e.stopPropagation(); } }} />
      <span className="carnote muted">{car.name} 일반 모형</span>
      <div className="seg" role="group" aria-label="차량 보기"><button aria-pressed={!blueprint} onClick={() => pick('car')}>차량</button><button aria-pressed={blueprint} onClick={() => pick('plan')}>설계도</button></div>
    </div>
  );
}
