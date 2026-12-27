import { useRef, useState, type PointerEvent } from 'react';
import type { Shape } from '@pims/shared';
import type { Annotation } from '../api/types';

export type Position = Annotation['position'];
type Size = { width: number; height: number };
const RED = '#c22f26';

/** A revision cloud: small arcs along the four sides of a rectangle. */
function cloudPath(x: number, y: number, w: number, h: number) {
  const across = Math.max(2, Math.round(w / 16));
  const down = Math.max(2, Math.round(h / 16));
  const arc = (dx: number, dy: number) => `a ${Math.hypot(dx, dy) / 1.7} ${Math.hypot(dx, dy) / 1.7} 0 0 1 ${dx} ${dy}`;
  return [`M ${x} ${y}`, ...Array(across).fill(arc(w / across, 0)), ...Array(down).fill(arc(0, h / down)), ...Array(across).fill(arc(-w / across, 0)), ...Array(down).fill(arc(0, -h / down)), 'Z'].join(' ');
}

function Mark({ shape, position, size, number, comment, selected }: { shape: Shape; position: Position; size: Size; number?: number; comment?: string; selected?: boolean }) {
  const [x, y, w, h] = [position.x * size.width, position.y * size.height, position.width * size.width, position.height * size.height];
  const stroke = { stroke: RED, strokeWidth: selected ? 4 : 2.5, fill: selected ? 'rgba(198,40,40,.12)' : 'rgba(198,40,40,.03)' };
  const badge = number !== undefined && <g transform={`translate(${x} ${y})`}><circle r={11} fill={RED} stroke="#fff" strokeWidth={selected ? 3 : 1.5} /><text textAnchor="middle" dy="4" fontSize={12} fontWeight={700} fill="#fff">{number}</text></g>;
  return (
    <>
      {shape === 'RECTANGLE' && <rect x={x} y={y} width={w} height={h} {...stroke} />}
      {shape === 'CLOUD' && <path d={cloudPath(x, y, w, h)} {...stroke} />}
      {shape === 'TEXT' && <text x={x + 16} y={y + 5} fontSize={16} fontWeight={600} fill={RED} stroke="#fff" strokeWidth={4} paintOrder="stroke">{comment}</text>}
      {badge}
    </>
  );
}

/** The markup is drawn above the page and saved as data. The PDF itself is never changed. */
export function MarkupLayer({ size, annotations, tool, selected, onSelect, onDraw }: {
  size: Size; annotations: (Annotation & { number: number })[]; tool: Shape | null; selected: string | null; onSelect: (id: string) => void; onDraw: (shape: Shape, position: Position) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [from, setFrom] = useState<{ x: number; y: number } | null>(null);
  const [draft, setDraft] = useState<Position | null>(null);
  const at = (e: PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) };
  };
  const down = (e: PointerEvent) => {
    if (!tool || e.button !== 0) return;
    const point = at(e);
    if (tool === 'PIN' || tool === 'TEXT') return onDraw(tool, { ...point, width: 0, height: 0 });
    svg.current!.setPointerCapture(e.pointerId);
    setFrom(point);
  };
  const move = (e: PointerEvent) => {
    if (!from) return;
    const p = at(e);
    setDraft({ x: Math.min(from.x, p.x), y: Math.min(from.y, p.y), width: Math.abs(p.x - from.x), height: Math.abs(p.y - from.y) });
  };
  const up = () => {
    if (tool && draft && draft.width * size.width > 8 && draft.height * size.height > 8) onDraw(tool, draft);
    setFrom(null); setDraft(null);
  };
  return (
    <svg ref={svg} width={size.width} height={size.height} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { setFrom(null); setDraft(null); }}
      style={{ position: 'absolute', inset: 0, cursor: tool ? 'crosshair' : 'default', touchAction: tool ? 'none' : 'auto' }} role="img" aria-label="Markups">
      {annotations.map((a) => (
        <g key={a._id} onClick={() => !tool && onSelect(a._id)} style={{ cursor: tool ? 'crosshair' : 'pointer' }}><title>{a.comment}</title>
          <Mark shape={a.shape} position={a.position} size={size} number={a.number} comment={a.comment} selected={selected === a._id} />
        </g>
      ))}
      {tool && draft && <Mark shape={tool} position={draft} size={size} />}
    </svg>
  );
}
