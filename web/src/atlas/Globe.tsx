import { useEffect, useRef, useState } from 'react';
import { geoGraticule10, geoOrthographic, geoPath } from './sphere';
import { places } from './regions';
const grid = geoGraticule10();
export default function Globe({
  selected,
  colors,
  choose,
}: {
  selected: string;
  colors: Record<string, string>;
  choose: (id: string) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pose, setPose] = useState([102, 29]);
  const start = useRef<number[]>([]);
  const hits = useRef(new Map<number, string>());
  const [hover, setHover] = useState('');
  const [pick] = useState(() => document.createElement('canvas'));
  useEffect(() => {
    if (places[selected]) setPose(places[selected].center);
  }, [selected]);
  useEffect(() => {
    const el = canvas.current!,
      index = pick;
    index.width = index.height = 800;
    const ctx = el.getContext('2d')!,
      mask = index.getContext('2d', { willReadFrequently: true })!;
    const proj = geoOrthographic().translate([400, 400]).scale(375).rotate([-pose[0], -pose[1]]);
    const path = geoPath(proj, ctx),
      hit = geoPath(proj, mask);
    ctx.clearRect(0, 0, 800, 800);
    const ocean = ctx.createRadialGradient(300, 240, 10, 400, 400, 375);
    ocean.addColorStop(0, '#244db6');
    ocean.addColorStop(0.83, '#0c235f');
    ocean.addColorStop(1, '#2454ad');
    ctx.beginPath();
    path({ type: 'Sphere' });
    ctx.fillStyle = ocean;
    ctx.fill();
    ctx.strokeStyle = '#8ad5ff';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    path(grid);
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#83bcff49';
    ctx.stroke();
    hits.current.clear();
    Object.entries(places).forEach(([id, p], i) => {
      const shape = p.shape || { type: 'Point', coordinates: p.center };
      ctx.beginPath();
      path(shape);
      ctx.fillStyle = colors[id] || '#657699';
      ctx.fill();
      ctx.strokeStyle = '#142b66';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      mask.beginPath();
      hit(shape);
      mask.fillStyle = 'rgb(' + (i + 1) + ',0,0)';
      mask.fill();
      hits.current.set(i + 1, id);
    });
    const shade = ctx.createRadialGradient(333, 259, 95, 400, 400, 378);
    shade.addColorStop(0, '#fff2');
    shade.addColorStop(0.7, '#05135a11');
    shade.addColorStop(0.94, '#06103d80');
    shade.addColorStop(1, '#74e6ff75');
    ctx.beginPath();
    path({ type: 'Sphere' });
    ctx.fillStyle = shade;
    ctx.fill();
    if (places[selected]) {
      const p = places[selected];
      ctx.beginPath();
      path(p.shape || { type: 'Point', coordinates: p.center });
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'white';
      ctx.stroke();
      const [x, y] = proj(p.center);
      const rad = Math.PI / 180;
      if (
        Math.sin(p.center[1] * rad) * Math.sin(pose[1] * rad) +
          Math.cos(p.center[1] * rad) * Math.cos(pose[1] * rad) * Math.cos((p.center[0] - pose[0]) * rad) >
        0
      ) {
        ctx.beginPath();
        ctx.arc(x, y, 10, 0, 7);
        ctx.fillStyle = '#ffb327';
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.stroke();
      }
    }
  }, [pose, colors, selected, pick]);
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
        aria-label="拖动旋转地球，点击选择国家或地区，也可使用地区搜索"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = [e.clientX, e.clientY, ...pose];
        }}
        onPointerMove={(e) => {
          const [x, y, lon, lat] = start.current;
          if (x === undefined) {
            setHover(at(e.clientX, e.clientY));
            return;
          }
          setHover('');
          const k = 140 / e.currentTarget.clientWidth;
          setPose([lon - (e.clientX - x) * k, Math.min(89, Math.max(-89, lat + (e.clientY - y) * k))]);
        }}
        onPointerLeave={() => setHover('')}
        onPointerCancel={() => {
          start.current = [];
        }}
        onPointerUp={(e) => {
          const [x, y] = start.current;
          start.current = [];
          if (Math.hypot(x - e.clientX, y - e.clientY) < 6) {
            const id = at(e.clientX, e.clientY);
            if (id) choose(id);
          }
        }}
      />
      <span>{places[hover]?.name || '拖动旋转 · 点击选区'}</span>
    </div>
  );
}
