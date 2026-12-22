/**
 * Two stacked charts sharing one time axis: beta angle (deg) and eclipse fraction (%) over the mission.
 * Display only — all values come from OrbitResults.envelope.samples.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { OrbitResults } from '../../model/types';
import { fmtFixed } from '../lib/format';

type Sample = OrbitResults['envelope']['samples'][number];

export function useWidth<T extends HTMLElement>(initial = 800) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const cw = entries[0]?.contentRect.width;
      if (cw && Math.abs(cw - w) > 1) setW(cw);
    });
    ro.observe(el);
    setW(el.clientWidth || initial);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return [ref, w] as const;
}

export function niceTicks(min: number, max: number, count = 5): number[] {
  if (!(max > min)) return [min];
  const span = max - min;
  const raw = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) ?? 10 * mag;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Math.abs(v) < 1e-9 ? 0 : v);
  return out;
}

const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function BetaEclipseChart({ samples, height = 300 }: { samples: Sample[]; height?: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);

  const m = { l: 48, r: 16, t: 22, b: 26 };
  const gap = 44;
  const plotH = (height - m.t - m.b - gap) / 2;
  const plotW = Math.max(50, width - m.l - m.r);

  const data = useMemo(() => samples.map((s) => ({ t: Date.parse(s.t), beta: s.betaDeg, ef: s.eclipseFraction * 100, emin: s.eclipseMin })), [samples]);
  if (data.length < 2) return <div ref={ref} className="muted small">Not enough samples to plot.</div>;

  const t0 = data[0].t;
  const t1 = data[data.length - 1].t;
  const x = (t: number) => m.l + ((t - t0) / (t1 - t0 || 1)) * plotW;

  const bAbs = Math.max(10, ...data.map((d) => Math.abs(d.beta)));
  const bLim = Math.ceil(bAbs / 15) * 15;
  const yB = (v: number) => m.t + plotH / 2 - (v / bLim) * (plotH / 2);
  const efMax = Math.max(5, ...data.map((d) => d.ef));
  const efLim = Math.min(100, Math.ceil(efMax / 10) * 10);
  const top2 = m.t + plotH + gap;
  const yE = (v: number) => top2 + plotH - (v / efLim) * plotH;

  const pathB = data.map((d, i) => `${i ? 'L' : 'M'}${x(d.t).toFixed(1)},${yB(d.beta).toFixed(1)}`).join('');
  const lineE = data.map((d, i) => `${i ? 'L' : 'M'}${x(d.t).toFixed(1)},${yE(d.ef).toFixed(1)}`).join('');
  const areaE = `${lineE}L${x(t1).toFixed(1)},${yE(0)}L${x(t0).toFixed(1)},${yE(0)}Z`;

  // month ticks
  const mticks: { t: number; label: string }[] = [];
  const d0 = new Date(t0);
  const spanDays = (t1 - t0) / 864e5;
  if (spanDays > 45) {
    const cur = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + 1, 1));
    const every = spanDays > 800 ? 6 : spanDays > 400 ? 2 : 1;
    let k = 0;
    while (cur.getTime() <= t1) {
      if (k++ % every === 0) mticks.push({ t: cur.getTime(), label: cur.getUTCMonth() === 0 ? String(cur.getUTCFullYear()) : MONTH[cur.getUTCMonth()] });
      cur.setUTCMonth(cur.getUTCMonth() + 1);
    }
  } else {
    const step = Math.max(1, Math.round(spanDays / 8));
    for (let dd = 0; dd <= spanDays; dd += step) {
      const t = t0 + dd * 864e5;
      const dt = new Date(t);
      mticks.push({ t, label: `${MONTH[dt.getUTCMonth()]} ${dt.getUTCDate()}` });
    }
  }

  const hd = hover !== null ? data[hover] : null;
  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const r = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const px = e.clientX - r.left;
    const t = t0 + (px / r.width) * (t1 - t0);
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < data.length; i++) {
      const dd = Math.abs(data[i].t - t);
      if (dd < bd) {
        bd = dd;
        best = i;
      }
    }
    setHover(best);
  };

  return (
    <div ref={ref} style={{ position: 'relative' }} data-testid="beta-chart">
      <svg className="chart" width={width} height={height} role="img" aria-label="Beta angle and eclipse fraction over the mission">
        {/* panel titles */}
        <text x={m.l - 6} y={m.t - 10} style={{ fontWeight: 600, fill: 'var(--text-2)' }}>
          Beta angle (°)
        </text>
        <text x={m.l - 6} y={top2 - 10} style={{ fontWeight: 600, fill: 'var(--text-2)' }}>
          Eclipse fraction (% of orbit)
        </text>
        {/* beta grid */}
        {niceTicks(-bLim, bLim, 4).map((v) => (
          <g key={`b${v}`}>
            <line className={v === 0 ? 'axis-line' : 'grid-line'} x1={m.l} x2={m.l + plotW} y1={yB(v)} y2={yB(v)} />
            <text x={m.l - 6} y={yB(v) + 3.5} textAnchor="end">
              {v}
            </text>
          </g>
        ))}
        {/* eclipse grid */}
        {niceTicks(0, efLim, 4).map((v) => (
          <g key={`e${v}`}>
            <line className={v === 0 ? 'axis-line' : 'grid-line'} x1={m.l} x2={m.l + plotW} y1={yE(v)} y2={yE(v)} />
            <text x={m.l - 6} y={yE(v) + 3.5} textAnchor="end">
              {v}
            </text>
          </g>
        ))}
        {/* time ticks */}
        {mticks.map((mt) => (
          <g key={mt.t}>
            <line className="grid-line" x1={x(mt.t)} x2={x(mt.t)} y1={m.t} y2={top2 + plotH} strokeDasharray="2 3" />
            <text x={x(mt.t)} y={height - 8} textAnchor="middle">
              {mt.label}
            </text>
          </g>
        ))}
        <path d={pathB} fill="none" stroke="var(--chart-1)" strokeWidth={2} strokeLinejoin="round" />
        <path d={areaE} fill="var(--chart-2)" opacity={0.14} />
        <path d={lineE} fill="none" stroke="var(--chart-2)" strokeWidth={2} strokeLinejoin="round" />
        {hd && (
          <g pointerEvents="none">
            <line x1={x(hd.t)} x2={x(hd.t)} y1={m.t} y2={top2 + plotH} stroke="var(--text-3)" strokeWidth={1} />
            <circle cx={x(hd.t)} cy={yB(hd.beta)} r={4} fill="var(--chart-1)" stroke="var(--bg-elev)" strokeWidth={2} />
            <circle cx={x(hd.t)} cy={yE(hd.ef)} r={4} fill="var(--chart-2)" stroke="var(--bg-elev)" strokeWidth={2} />
          </g>
        )}
        <rect x={m.l} y={m.t} width={plotW} height={top2 + plotH - m.t} fill="transparent" onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
      </svg>
      {hd && (
        <div className="chart-tip" style={{ left: Math.min(Math.max(x(hd.t), 90), width - 90), top: 18 }}>
          <div className="chart-tip-title">{new Date(hd.t).toISOString().slice(0, 10)}</div>
          <div className="chart-tip-row">
            <span className="swatch" style={{ background: 'var(--chart-1)' }} /> Beta <b>{fmtFixed(hd.beta, 1)}°</b>
          </div>
          <div className="chart-tip-row">
            <span className="swatch" style={{ background: 'var(--chart-2)' }} /> Eclipse <b>{fmtFixed(hd.ef, 1)} %</b>
          </div>
          <div className="chart-tip-row muted">
            <span className="swatch" style={{ background: 'transparent' }} /> Eclipse <b>{fmtFixed(hd.emin, 1)} min</b>
          </div>
        </div>
      )}
    </div>
  );
}
