/** Two orthographic views at one scale: component boxes, outer dimensions, allowed CG region and CG. */
import { useState } from 'react';
import type { MassPropertiesResult, MassPropertiesState, PlacedBody } from '../../../adcs/types';
import { fmtFixed, fmtNum } from '../../lib/format';

const PAD = 34;
const GAP = 46;
const H = 420;
const mm = (m: number) => fmtFixed(m * 1000, 1);

export function LayoutDrawing({ result, state, selected, onSelect }: { result: MassPropertiesResult; state: MassPropertiesState; selected: string | null; onSelect: (id: string | null) => void }) {
  const [hover, setHover] = useState<{ b: PlacedBody; x: number; y: number } | null>(null);
  const c0 = result.centreM;
  const half = (k: number) => (result.envelopeM ? result.envelopeM[k] / 2 : 0);
  const lo = [0, 1, 2].map((k) => Math.min(c0[k] - half(k), ...state.bodies.map((b) => b.position[k] - (b.size?.[k] ?? 0) / 2)));
  const hi = [0, 1, 2].map((k) => Math.max(c0[k] + half(k), ...state.bodies.map((b) => b.position[k] + (b.size?.[k] ?? 0) / 2)));
  const span = [0, 1, 2].map((k) => Math.max(hi[k] - lo[k], 0.01));
  // One scale for both views, so they line up and compare.
  const W = 760;
  const s = Math.min((H - 2 * PAD) / span[2], (W - 2 * PAD - GAP) / (span[0] + span[1]));
  const width = Math.max(420, (span[0] + span[1]) * s + 2 * PAD + GAP);
  const height = span[2] * s + 2 * PAD;
  const x0 = (width - (span[0] + span[1]) * s - GAP) / 2;
  const views = [
    { k: 0, title: 'Front: X to the right, Z up', left: x0 },
    { k: 1, title: 'Side: Y to the right, Z up', left: x0 + span[0] * s + GAP },
  ];
  // Limits apply to the launch configuration.
  const limit = state.configuration === 'stowed' ? result.limits.find((l) => l.axes.length > 0) : undefined;
  const range = (k: number): [number, number] | null => {
    const a = limit?.axes.find((x) => x.label === 'XYZ'[k]);
    if (!a || a.minM === null || a.maxM === null || a.valueM === null || !result.stowed.cg) return null;
    const zero = result.stowed.cg[k] - a.valueM; // where this limit measures from
    return [zero + a.minM, zero + a.maxM];
  };
  const drawn = [...state.bodies].sort((a, b) => vol(b) - vol(a));
  return (
    <div className="mp-draw" onMouseLeave={() => setHover(null)}>
      <svg className="chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Component layout, front and side view" data-testid="mp-drawing" style={{ maxHeight: H }}>
        {views.map(({ k, title, left }) => {
          const X = (v: number) => left + (v - lo[k]) * s;
          const Y = (v: number) => PAD + (hi[2] - v) * s;
          const rx = range(k);
          const rz = range(2);
          return (
            <g key={k}>
              <text x={left + (span[k] * s) / 2} y={PAD - 14} textAnchor="middle">{title}</text>
              {result.envelopeM && <rect className="mp-env" x={X(c0[k] - half(k))} y={Y(c0[2] + half(2))} width={2 * half(k) * s} height={2 * half(2) * s} />}
              {drawn.map((b, i) => {
                const on = b.componentId === selected || hover?.b === b;
                const props = {
                  className: `mp-body${on ? ' on' : ''}${b.together ? ' spread' : ''}`,
                  'data-testid': 'mp-body',
                  onMouseMove: (e: React.MouseEvent) => {
                    const r = (e.currentTarget as SVGElement).ownerSVGElement!.parentElement!.getBoundingClientRect();
                    setHover({ b, x: e.clientX - r.left, y: e.clientY - r.top });
                    onSelect(b.componentId);
                  },
                };
                if (!b.size || b.shape === 'point') return <circle key={i} {...props} cx={X(b.position[k])} cy={Y(b.position[2])} r={3.5} />;
                const w = b.size[k] * s;
                const h = b.size[2] * s;
                const round = b.shape === (k === 0 ? 'cyl-y' : 'cyl-x');
                return round ? (
                  <ellipse key={i} {...props} cx={X(b.position[k])} cy={Y(b.position[2])} rx={Math.max(w / 2, 1)} ry={Math.max(h / 2, 1)} />
                ) : (
                  <rect key={i} {...props} x={X(b.position[k]) - Math.max(w, 1.5) / 2} y={Y(b.position[2]) - Math.max(h, 1.5) / 2} width={Math.max(w, 1.5)} height={Math.max(h, 1.5)} />
                );
              })}
              {rx && rz && <rect className="mp-limit" x={X(rx[0])} y={Y(rz[1])} width={(rx[1] - rx[0]) * s} height={(rz[1] - rz[0]) * s} />}
              {state.cg && (
                <g className={`mp-cg${state.cgFinal ? '' : ' provisional'}`} transform={`translate(${X(state.cg[k])} ${Y(state.cg[2])})`} data-testid={k === 0 ? 'mp-cg-marker' : undefined}>
                  <circle r={7} />
                  <path d="M0,0 L7,0 A7,7 0 0 1 0,7 Z M0,0 L-7,0 A7,7 0 0 1 0,-7 Z" />
                </g>
              )}
            </g>
          );
        })}
        <g className="mp-scale" transform={`translate(${x0} ${height - 10})`}>
          <path d={`M0,-4 V0 H${0.1 * s} V-4`} />
          <text x={0.1 * s + 6} y={1}>100 mm</text>
        </g>
      </svg>
      <div className="chart-legend">
        <span><i className="mp-key cg" /> {state.cgFinal ? 'Centre of gravity' : 'Centre of gravity, provisional'}</span>
        {limit && range(0) && <span><i className="mp-key limit" /> Allowed CG region ({limit.name})</span>}
        {result.envelopeM && <span><i className="mp-key env" /> Outer dimensions</span>}
        {state.bodies.some((b) => b.together) && <span><i className="mp-key spread" /> Placed as one body (harness, fasteners)</span>}
      </div>
      {hover && (
        <div className="mp-tip" style={{ left: Math.max(0, hover.x - 90), top: hover.y + 16 }}>
          <strong>{hover.b.name}{hover.b.unit > 0 ? ` #${hover.b.unit}` : ''}</strong>
          <div><span>Mass</span><span className="num">{fmtNum(hover.b.massKg * 1000, 4)} g</span></div>
          <div><span>CG</span><span className="num">{hover.b.position.map(mm).join(', ')} mm</span></div>
          {hover.b.size && <div><span>Size</span><span className="num">{hover.b.size.map((v) => fmtNum(v * 1000, 4)).join(' × ')} mm</span></div>}
        </div>
      )}
    </div>
  );
}

const vol = (b: PlacedBody) => (b.size ? b.size[0] * b.size[1] * b.size[2] : 0);
