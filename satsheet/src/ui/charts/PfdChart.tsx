/** Power flux density and its limit versus angle of arrival (one reference bandwidth, one axis). */
import { useState } from 'react';
import { useWidth } from './BetaEclipseChart';
import { fmtFixed } from '../lib/format';
import type { PfdCurve } from '../../regulatory';

export function PfdChart({ curve, unit }: { curve: PfdCurve; unit: string }) {
  const [ref, width] = useWidth<HTMLDivElement>(640);
  const [hi, setHi] = useState<number | null>(null);
  const W = Math.max(340, width);
  const H = 250;
  const m = { l: 46, r: 16, t: 26, b: 34 };
  const all = curve.points.flatMap((p) => [p.pfd, p.limit]);
  const step = Math.max(...all) - Math.min(...all) > 45 ? 10 : 5;
  const yMin = Math.floor(Math.min(...all) / step - 0.3) * step;
  const yMax = Math.ceil(Math.max(...all) / step + 0.5) * step;
  const x = (e: number) => m.l + (e / 90) * (W - m.l - m.r);
  const y = (v: number) => m.t + ((yMax - v) / (yMax - yMin)) * (H - m.t - m.b);
  const path = (k: 'pfd' | 'limit') => curve.points.map((p, i) => `${i ? 'L' : 'M'}${x(p.elevationDeg).toFixed(1)},${y(p[k]).toFixed(1)}`).join('');
  const yt: number[] = [];
  for (let v = yMin; v <= yMax; v += step) yt.push(v);
  const h = hi === null ? null : curve.points[hi];
  const w = curve.points[curve.worstElevationDeg];
  return (
    <div ref={ref} className="lic-chart" data-testid="pfd-chart">
      <svg className="chart" width={W} height={H} role="img" aria-label={`Power flux density against its limit. Smallest margin ${fmtFixed(curve.marginDb, 1)} dB at ${curve.worstElevationDeg} degrees.`}>
        {yt.map((v) => (
          <g key={v}>
            <line x1={m.l} x2={W - m.r} y1={y(v)} y2={y(v)} className="grid-line" />
            <text x={m.l - 6} y={y(v) + 3.5} textAnchor="end">{fmtFixed(v, 0)}</text>
          </g>
        ))}
        {[0, 15, 30, 45, 60, 75, 90].map((e) => (
          <text key={e} x={x(e)} y={H - m.b + 15} textAnchor="middle">{e}°</text>
        ))}
        <text x={0} y={12}>{unit}</text>
        <text x={W - m.r} y={H - 3} textAnchor="end">angle of arrival above the horizon</text>
        <line x1={m.l} x2={W - m.r} y1={H - m.b} y2={H - m.b} className="axis-line" />
        <line x1={x(w.elevationDeg)} x2={x(w.elevationDeg)} y1={y(w.pfd)} y2={y(w.limit)} className="lic-gap" />
        <path d={path('limit')} className="lic-limit" />
        <path d={path('pfd')} className="lic-pfd" />
        <circle cx={x(w.elevationDeg)} cy={y(w.pfd)} r={4} className="lic-dot" />
        {h && (
          <g pointerEvents="none">
            <line x1={x(h.elevationDeg)} x2={x(h.elevationDeg)} y1={m.t} y2={H - m.b} className="dc-cross lic-cross" />
            <circle cx={x(h.elevationDeg)} cy={y(h.pfd)} r={4} className="lic-dot" />
          </g>
        )}
        <rect
          x={m.l} y={m.t} width={W - m.l - m.r} height={H - m.t - m.b} fill="transparent"
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setHi(Math.min(90, Math.max(0, Math.round(((e.clientX - r.left) / r.width) * 90))));
          }}
          onMouseLeave={() => setHi(null)}
        />
      </svg>
      <div className="chart-legend">
        <span><i className="lic-key pfd" /> PFD at the ground</span>
        <span><i className="lic-key limit" /> Limit</span>
      </div>
      {h && (
        <div className="lic-tip" style={{ left: Math.min(W - 165, x(h.elevationDeg) + 12), top: 34 }}>
          <div><span>Angle</span><b className="num">{h.elevationDeg}°</b></div>
          <div><span>PFD</span><b className="num">{fmtFixed(h.pfd, 1)}</b></div>
          <div><span>Limit</span><b className="num">{fmtFixed(h.limit, 1)}</b></div>
          <div><span>Margin</span><b className="num">{fmtFixed(h.limit - h.pfd, 1)} dB</b></div>
        </div>
      )}
    </div>
  );
}
