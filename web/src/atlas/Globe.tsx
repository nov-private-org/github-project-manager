import { useEffect, useRef, useState } from 'react';
import { geoGraticule10, geoOrthographic, geoPath } from './sphere';
import { drawEarth, loadEarth, type Maps } from './earth';
import type { Spot } from './find';
import { places } from './regions';
const grid = geoGraticule10();
export default function Globe({
  selected,
  colors,
  choose,
  focus,
  marks,
  onSpot,
  zoom = 1,
}: {
  focus?: Spot;
  marks?: Spot[];
  onSpot?: (s: Spot) => void;
  zoom?: number;
  selected: string;
  colors: Record<string, string>;
  choose: (id: string) => void;
}) {
  const [maps, setMaps] = useState<Maps>();
  const [moving, drag] = useState(false);
  useEffect(() => {
    let active = true;
    loadEarth()
      .then((d) => {
        if (active) setMaps(d);
      })
      .catch(() => {
        /* vector fallback */
      });
    return () => {
      active = false;
    };
  }, []);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pose, setPose] = useState(focus ? [102, 29] : places[selected]?.center || [102, 29]);
  const frame = useRef(0);
  const current = useRef(pose);
  const start = useRef<number[]>([]);
  const buttons = useRef<{ x: number; y: number; w: number; h: number; spot: Spot }[]>([]);
  const hits = useRef(new Map<number, string>());
  const [hover, setHover] = useState('');
  const [pick] = useState(() => document.createElement('canvas'));
  useEffect(() => {
    const dest = focus?.point || places[selected]?.center;
    drag(false);
    if (!dest) return;
    const [lon, lat] = current.current;
    const dx = ((((dest[0] - lon) % 360) + 540) % 360) - 180,
      dy = dest[1] - lat;
    if (Math.abs(dx) + Math.abs(dy) < 1 || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setPose(dest);
      return;
    }
    const t = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - t) / 480));
      const u = k * k * (3 - 2 * k);
      drag(k < 1);
      setPose([lon + dx * u, lat + dy * u]);
      if (k < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [selected, focus]);
  useEffect(() => {
    current.current = pose;
    const el = canvas.current!,
      index = pick;
    index.width = index.height = 800;
    const ctx = el.getContext('2d')!,
      mask = index.getContext('2d', { willReadFrequently: true })!;
    const proj = geoOrthographic()
      .translate([400, 400])
      .scale(375 * zoom)
      .rotate([-pose[0], -pose[1]]);
    const path = geoPath(proj, ctx),
      hit = geoPath(proj, mask);
    ctx.clearRect(0, 0, 800, 800);
    if (maps) drawEarth(ctx, maps, pose, moving, zoom);
    else {
      const ocean = ctx.createRadialGradient(300, 240, 10, 400, 400, 375);
      ocean.addColorStop(0, '#fbfdff');
      ocean.addColorStop(0.83, '#dcebf9');
      ocean.addColorStop(1, '#cadaee');
      ctx.beginPath();
      path({ type: 'Sphere' });
      ctx.fillStyle = ocean;
      ctx.fill();
      ctx.strokeStyle = '#bfd2ea';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.beginPath();
      path(grid);
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#89abcf50';
      ctx.stroke();
    }
    hits.current.clear();
    buttons.current = [];
    Object.entries(places).forEach(([id, p], i) => {
      const shape = p.shape || { type: 'Point', coordinates: p.center };
      ctx.beginPath();
      path(shape);
      if (!maps || (colors[id] && colors[id] !== '#829fc8')) {
        ctx.fillStyle = (colors[id] || '#ccd0d7') + (maps ? '96' : 'ff');
        ctx.fill();
      }
      ctx.strokeStyle = maps ? '#ffffff58' : '#f7fafe';
      ctx.lineWidth = maps ? 1 : 1.5;
      ctx.stroke();
      mask.beginPath();
      hit(shape);
      mask.fillStyle = 'rgb(' + (i + 1) + ',0,0)';
      mask.fill();
      hits.current.set(i + 1, id);
    });
    if (places[selected]) {
      const p = places[selected];
      ctx.beginPath();
      path(p.shape || { type: 'Point', coordinates: p.center });
      ctx.lineWidth = 7;
      ctx.strokeStyle = '#3b1d27ad';
      ctx.stroke();
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#ffbb64';
      ctx.stroke();
    }
    const occupied: number[][] = [];
    const points = focus ? [focus, ...(marks || []).filter((m) => m.key !== focus.key)] : marks || [];
    if (!marks && places[selected])
      points.push({ key: selected, title: '', country: selected, point: places[selected].center, info: '' });
    for (const [i, spot] of points.entries()) {
      const p = { center: spot.point };
      const [x, y] = proj(p.center);
      if (x < 2 || x > 798 || y < 2 || y > 798) continue;
      const rad = Math.PI / 180;
      if (
        Math.sin(p.center[1] * rad) * Math.sin(pose[1] * rad) +
          Math.cos(p.center[1] * rad) * Math.cos(pose[1] * rad) * Math.cos((p.center[0] - pose[0]) * rad) >
        0
      ) {
        ctx.beginPath();
        ctx.arc(x, y, i === 0 ? 10 : 7, 0, 7);
        ctx.fillStyle = i === 0 ? '#ff642f' : '#174abc';
        ctx.strokeStyle = 'white';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.stroke();
        if (spot.title) buttons.current.push({ x: x - 14, y: y - 14, w: 28, h: 28, spot });
        if (!spot.title || moving || occupied.length >= 7) continue;
        const text = spot.title.slice(0, 12);
        ctx.font = '600 24px system-ui,sans-serif';
        const w = ctx.measureText(text).width + 26;
        const tx = Math.min(792 - w, Math.max(8, x + (x > 505 ? -w - 24 : 24)));
        const ty = [y - 55, y + 16, y - 104, y + 64].find(
          (v) =>
            v > 5 &&
            v < 749 &&
            occupied.every(([l, t, r]) => tx > r + 6 || tx + w < l - 6 || Math.abs(v - t) > 48),
        );
        if (ty === undefined) continue;
        occupied.push([tx, ty, tx + w]);
        buttons.current.push({ x: tx, y: ty, w, h: 42, spot });
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(tx + w / 2, ty + 21);
        ctx.lineWidth = 2;
        ctx.strokeStyle = 'white';
        ctx.stroke();
        ctx.fillStyle = i === 0 ? '#17233c' : '#ffffffef';
        ctx.beginPath();
        ctx.roundRect(tx, ty, w, 42, 8);
        ctx.fill();
        ctx.fillStyle = i === 0 ? 'white' : '#17233c';
        ctx.fillText(text, tx + 13, ty + 29);
      }
    }
  }, [pose, colors, selected, pick, moving, maps, focus, marks, zoom]);
  function at(x: number, y: number) {
    const rect = canvas.current!.getBoundingClientRect();
    return (
      hits.current.get(
        pick
          .getContext('2d')!
          .getImageData(((x - rect.left) * 800) / rect.width, ((y - rect.top) * 800) / rect.height, 1, 1).data[0],
      ) || ''
    );
  }
  return (
    <div className="at-sphere">
      <canvas
        ref={canvas}
        width="800"
        height="800"
        aria-label={focus ? "拖动旋转地球，点击标牌定位" : "拖动旋转地球，点击选择国家或地区，也可使用地区搜索"}
        onPointerDown={(e) => {
          cancelAnimationFrame(frame.current);
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = [e.clientX, e.clientY, ...pose];
        }}
        onPointerMove={(e) => {
          const [x, y, lon, lat] = start.current;
          if (x === undefined) {
            setHover(at(e.clientX, e.clientY));
            return;
          }
          drag(true);
          setHover('');
          const k = 140 / (zoom * e.currentTarget.clientWidth);
          setPose([lon - (e.clientX - x) * k, Math.min(89, Math.max(-89, lat + (e.clientY - y) * k))]);
        }}
        onPointerLeave={() => setHover('')}
        onPointerCancel={() => {
          drag(false);
          start.current = [];
        }}
        onPointerUp={(e) => {
          const [x, y] = start.current;
          drag(false);
          start.current = [];
          if (Math.hypot(x - e.clientX, y - e.clientY) < 6) {
            const rect = e.currentTarget.getBoundingClientRect();
            const cx = (800 * (e.clientX - rect.left)) / rect.width,
              cy = (800 * (e.clientY - rect.top)) / rect.height;
            const target = buttons.current.find(
              (b) => cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h,
            );
            if (target && onSpot) {
              onSpot(target.spot);
              return;
            }
            const id = at(e.clientX, e.clientY);
            if (id) choose(id);
          }
        }}
      />
      <span>{focus ? '拖动旋转，点击标牌定位' : places[hover]?.name || '拖动地球，点击国家查看'}</span>
      <a className="at-credit" href="https://www.solarsystemscope.com/textures/" target="_blank" rel="noreferrer">
        Solar System Scope · CC BY 4.0
      </a>
    </div>
  );
}
