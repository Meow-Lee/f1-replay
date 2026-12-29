import { useEffect, useRef } from 'react';
import type { Series } from '../../shared/series.ts';
import type { Driver, Race } from '../../shared/types.ts';
import type { Clock } from '../engine/clock.ts';
import { positionAt } from '../engine/interpolate.ts';
import { periodAt, rowAt } from '../engine/state.ts';
import { apply, tilesFor } from '../engine/tiles.ts';
import type { Matrix, Tile } from '../engine/tiles.ts';
import { PERIOD } from '../format.ts';

/** 타이어를 다르게 바꿨다고 가정한 차. at은 시각 t의 위치를 실제 차가 지나간 시각으로 바꾼다. */
export interface Ghost { driver: Driver; at: (t: number) => number | null }

interface Props { race: Race; positions: Map<number, Series>; clock: Clock; selected: number; other: number | null; onSelect: (n: number) => void; ghost: Ghost | null; satellite: boolean; onPhotoFail: () => void }
type Point = [number, number];

// 이 레이어는 저장이 허용되지 않아 볼 때마다 불러온다. 공개 배포 전에는 README의 Esri 항목을 확인할 것.
const tileUrl = (t: Tile) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${t.z}/${t.y}/${t.x}`;

export function TrackCanvas({ race, positions, clock, selected, other, onSelect, ghost, satellite, onPhotoFail }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const view = useRef({ selected, other, ghost });
  view.current = { selected, other, ghost };
  const cars = useRef<{ n: number; x: number; y: number }[]>([]);
  const redraw = useRef(() => {});

  useEffect(() => { redraw.current(); }, [selected, other, ghost]);

  useEffect(() => {
    const canvas = ref.current!, ctx = canvas.getContext('2d')!;
    const base = document.createElement('canvas'), photo = document.createElement('canvas');
    const geo = satellite ? race.track.geo : null;
    const images = new Map<string, HTMLImageElement>();
    let tiles: Tile[] = [], photoDirty = false, alive = true;
    let W = 0, H = 0, dpr = 1, dirty = true, frame = 0, status = '';
    let screen: Matrix = [1, 0, 0, 1, 0, 0];
    const project = (x: number, y: number): Point => apply(screen, x, y);
    const angle = (race.track.rotation * Math.PI) / 180, cos = Math.cos(angle), sin = Math.sin(angle);
    const turn = (x: number, y: number): Point => [x * cos - y * sin, -(x * sin + y * cos)];

    const fit = () => {
      const box = canvas.parentElement!.getBoundingClientRect();
      W = box.width; H = box.height; dpr = devicePixelRatio || 1;
      for (const c of [canvas, base, photo]) { c.width = Math.max(1, Math.round(W * dpr)); c.height = Math.max(1, Math.round(H * dpr)); }
      const pts = [...race.track.outline, ...race.track.pitLane].map(p => turn(p[0], p[1]));
      const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const pad = Math.min(56, W * 0.09);
      const k = Math.max(1e-6, Math.min((W - pad * 2) / (x1 - x0), (H - pad * 2) / (y1 - y0)));
      screen = [cos * k, -sin * k, -sin * k, -cos * k, W / 2 - ((x0 + x1) / 2) * k, H / 2 - ((y0 + y1) / 2) * k];
      status = ''; dirty = true;
      if (geo && W && H) loadPhoto(geo.m);
    };

    const loadPhoto = (m: Matrix) => {
      tiles = tilesFor(screen, m, W, H, dpr);
      photoDirty = true;
      for (const t of tiles) {
        const url = tileUrl(t);
        if (images.has(url)) continue;
        const img = new Image();
        images.set(url, img);
        img.onload = () => { photoDirty = dirty = true; };
        img.onerror = () => {
          images.delete(url);
          // 조각이 하나도 오지 않으면 단순 지도로 돌아간다.
          if (alive && !images.size) onPhotoFail();
        };
        img.src = url;
      }
    };

    const drawPhoto = () => {
      photoDirty = false;
      const c = photo.getContext('2d')!;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, photo.width, photo.height);
      for (const t of tiles) {
        const img = images.get(tileUrl(t));
        if (!img?.complete || !img.naturalWidth) continue;
        const [a, b, d, e, x, y] = t.matrix;
        c.setTransform(a * dpr, b * dpr, d * dpr, e * dpr, x * dpr, y * dpr);
        // 돌려 그릴 때 조각 사이에 실금이 보이지 않게 조금 겹친다.
        c.drawImage(img, 0, 0, 256.6, 256.6);
      }
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-atop';
      c.fillStyle = 'rgba(8,8,8,.42)';
      c.fillRect(0, 0, photo.width, photo.height);
      c.globalCompositeOperation = 'source-over';
    };

    const path = (c: CanvasRenderingContext2D, pts: Point[], closed: boolean) => {
      const p = pts.map(q => project(q[0], q[1]));
      const mid = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      c.beginPath();
      if (closed) {
        c.moveTo(...mid(p[p.length - 1], p[0]));
        p.forEach((q, i) => c.quadraticCurveTo(...q, ...mid(q, p[(i + 1) % p.length])));
        c.closePath();
      } else p.forEach((q, i) => (i ? c.lineTo(...q) : c.moveTo(...q)));
    };

    const drawBase = (color: string) => {
      const c = base.getContext('2d')!;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, W, H);
      c.lineJoin = c.lineCap = 'round';
      if (race.track.pitLane.length) { path(c, race.track.pitLane, false); c.strokeStyle = geo ? 'rgba(255,255,255,.45)' : '#474747'; c.lineWidth = geo ? 1.25 : 2; c.stroke(); }
      path(c, race.track.outline, true);
      if (geo) {
        // 양쪽 가장자리만 그려 실제 노면이 보이게 한다.
        c.strokeStyle = 'rgba(0,0,0,.55)'; c.lineWidth = 14; c.stroke();
        c.strokeStyle = color; c.lineWidth = 11; c.stroke();
        c.globalCompositeOperation = 'destination-out'; c.lineWidth = 7.5; c.stroke();
        c.globalCompositeOperation = 'source-over';
      } else {
        c.strokeStyle = color; c.lineWidth = 13; c.stroke();
        c.strokeStyle = '#2b2b2b'; c.lineWidth = 9; c.stroke();
      }
      const o = race.track.outline, [ax, ay] = project(...o[0]), [bx, by] = project(...o[Math.min(3, o.length - 1)]);
      const len = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / len, ny = (bx - ax) / len;
      c.beginPath(); c.moveTo(ax - nx * 10, ay - ny * 10); c.lineTo(ax + nx * 10, ay + ny * 10);
      c.strokeStyle = '#fff'; c.lineWidth = 3; c.lineCap = 'butt'; c.stroke();
      c.font = '11px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = geo ? '#fff' : '#9c9c9c';
      c.strokeStyle = 'rgba(0,0,0,.75)'; c.lineWidth = 3;
      for (const k of race.track.corners) {
        const a = (k.angle * Math.PI) / 180, [x, y] = project(k.x, k.y), [u, v] = project(k.x + Math.cos(a) * 100, k.y + Math.sin(a) * 100);
        const l = Math.hypot(u - x, v - y) || 1;
        const tx = x + ((u - x) / l) * 19, ty = y + ((v - y) / l) * 19;
        if (geo) c.strokeText(k.label, tx, ty);
        c.fillText(k.label, tx, ty);
      }
    };

    const draw = () => {
      dirty = false;
      const t = clock.t, now = periodAt(race, t)?.kind ?? 'none';
      if (now !== status) { status = now; drawBase(now === 'none' ? (geo ? '#f2f2f2' : '#5c5c5c') : PERIOD[now].color); }
      if (photoDirty) drawPhoto();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (geo) ctx.drawImage(photo, 0, 0);
      ctx.drawImage(base, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const { selected: A, other: B } = view.current;
      const list = race.drivers.flatMap(d => {
        const s = positions.get(d.number), row = rowAt(race, d, t);
        // 멈춘 차는 잠시 흐리게 남겼다가 지운다.
        if (!s || row.status === 'dns' || (row.status === 'out' && t > d.retiredAt! + 60)) return [];
        const p = positionAt(s, t);
        if (!p) return [];
        const [x, y] = project(p[0], p[1]);
        return x < -50 || y < -50 || x > W + 50 || y > H + 50 ? [] : [{ d, row, x, y, main: d.number === A || d.number === B }];
      });
      list.sort((p, q) => Number(p.main) - Number(q.main) || (q.row.position ?? 99) - (p.row.position ?? 99));
      cars.current = list.map(c => ({ n: c.d.number, x: c.x, y: c.y }));
      for (const c of list) {
        const r = c.main ? 9 : 7;
        ctx.globalAlpha = c.row.status === 'out' ? 0.4 : 1;
        ctx.beginPath(); ctx.arc(c.x, c.y, r + 2, 0, 7); ctx.fillStyle = c.main ? '#fff' : '#0b0b0b'; ctx.fill();
        ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, 7); ctx.fillStyle = c.d.color; ctx.fill();
        if (c.d.second) { ctx.beginPath(); ctx.arc(c.x, c.y, r * 0.42, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); }
      }
      // 이름표는 앞 순위부터, 다른 차나 이름표를 가리지 않을 때만 붙인다.
      const boxes = list.map((c): [number, number, number, number] => [c.x - 7, c.y - 7, c.x + 7, c.y + 7]);
      ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      for (const c of [...list].reverse()) {
        ctx.font = `${c.main ? 700 : 500} 12px system-ui, sans-serif`;
        const w = ctx.measureText(c.d.code).width + 8;
        const spots: Point[] = [[11, -14], [11, 14], [-11 - w, -14], [-11 - w, 14], [13, 0], [-13 - w, 0], [-w / 2, -20], [-w / 2, 20]];
        const spot = spots.find(([dx, dy]) => !boxes.some(b => c.x + dx < b[2] && c.x + dx + w > b[0] && c.y + dy - 8 < b[3] && c.y + dy + 8 > b[1])) ?? (c.main ? spots[0] : null);
        if (!spot) continue;
        const x = c.x + spot[0], y = c.y + spot[1];
        boxes.push([x, y - 8, x + w, y + 8]);
        ctx.globalAlpha = c.row.status === 'out' ? 0.5 : 1;
        ctx.fillStyle = c.main ? '#efefef' : 'rgba(11,11,11,.72)';
        ctx.beginPath(); ctx.roundRect(x, y - 8, w, 16, 3); ctx.fill();
        ctx.fillStyle = c.main ? '#0b0b0b' : '#efefef';
        ctx.fillText(c.d.code, x + 4, y + 0.5);
      }
      ctx.globalAlpha = 1;
      const g = view.current.ghost, at = g?.at(t), s = g && positions.get(g.driver.number), p = s && at != null ? positionAt(s, at) : null;
      if (g && p) {
        const [x, y] = project(p[0], p[1]), text = `${g.driver.code} 가정`;
        ctx.beginPath(); ctx.arc(x, y, 9, 0, 7);
        ctx.globalAlpha = 0.45; ctx.fillStyle = g.driver.color; ctx.fill();
        ctx.globalAlpha = 1; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.setLineDash([3, 3]); ctx.stroke(); ctx.setLineDash([]);
        ctx.font = '700 12px system-ui, sans-serif';
        const w = ctx.measureText(text).width + 8, below = y + 30 < H, ty = below ? y + 22 : y - 22, tx = Math.min(Math.max(x - w / 2, 2), W - w - 2);
        ctx.fillStyle = 'rgba(11,11,11,.85)'; ctx.beginPath(); ctx.roundRect(tx, ty - 8, w, 16, 3); ctx.fill();
        ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = '#efefef'; ctx.fillText(text, tx + 4, ty + 0.5);
      }
    };

    const loop = () => { if (dirty) draw(); frame = requestAnimationFrame(loop); };
    const mark = () => { dirty = true; };
    redraw.current = mark;
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(canvas.parentElement!);
    const off = clock.subscribe(mark);
    frame = requestAnimationFrame(loop);
    return () => { alive = false; for (const i of images.values()) i.onload = i.onerror = null; cancelAnimationFrame(frame); ro.disconnect(); off(); };
  }, [race, positions, clock, satellite, onPhotoFail]);

  const click = (e: React.MouseEvent) => {
    const box = ref.current!.getBoundingClientRect(), x = e.clientX - box.left, y = e.clientY - box.top;
    let best: { n: number; d: number } | null = null;
    for (const c of cars.current) { const d = Math.hypot(c.x - x, c.y - y); if (d < 20 && (!best || d < best.d)) best = { n: c.n, d }; }
    if (best) onSelect(best.n);
  };
  return <canvas ref={ref} onClick={click} role="img" aria-label={`${race.circuit} 트랙 위 차량 위치. 순위와 상태는 순위표에 있습니다.`} />;
}
