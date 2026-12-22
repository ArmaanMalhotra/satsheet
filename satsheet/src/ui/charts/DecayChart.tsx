/** Orbital decay: altitude vs years (engine: evaluation.lifetime.samples), with the regulatory limit and re-entry lines. */
import { useState } from 'react';
import { useWidth } from './BetaEclipseChart';
import { fmtFixed } from '../lib/format';

function niceStep(span: number, n = 6) {
  const raw = span / n;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

export function DecayChart({
  samples,
  limitYears,
  reentryKm,
  lifetimeYears,
  limitLabel,
}: {
  samples: { tYears: number; altitudeKm: number }[];
  limitYears: number;
  reentryKm: number;
  lifetimeYears: number;
  limitLabel: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>(700);
  const [hi, setHi] = useState<number | null>(null);
  if (samples.length < 2) return <div ref={ref} className="muted small">No decay profile available.</div>;
  const W = Math.max(360, width);
  const H = 260;
  const m = { l: 50, r: 16, t: 26, b: 32 };
  const tMaxData = samples[samples.length - 1].tYears;
  const xMaxRaw = Math.max(tMaxData, Number.isFinite(lifetimeYears) ? lifetimeYears : 0, limitYears) * 1.06;
  const xs = niceStep(xMaxRaw);
  const xMax = Math.ceil(xMaxRaw / xs) * xs;
  const altMax = Math.max(...samples.map((s) => s.altitudeKm));
  const ys = niceStep(altMax - Math.min(reentryKm, 100), 5);
  const yMin = Math.floor(Math.min(reentryKm, ...samples.map((s) => s.altitudeKm)) / ys) * ys;
  const yMax = Math.ceil((altMax * 1.03) / ys) * ys;
  const x = (t: number) => m.l + (t / xMax) * (W - m.l - m.r);
  const y = (a: number) => m.t + (1 - (a - yMin) / (yMax - yMin)) * (H - m.t - m.b);
  const d = samples.map((s, i) => `${i ? 'L' : 'M'}${x(s.tYears).toFixed(1)},${y(s.altitudeKm).toFixed(1)}`).join('');
  const xt: number[] = [];
  for (let t = 0; t <= xMax + 1e-9; t += xs) xt.push(Math.round(t * 1e6) / 1e6);
  const yt: number[] = [];
  for (let a = yMin; a <= yMax + 1e-9; a += ys) yt.push(Math.round(a * 1e6) / 1e6);
  const hp = hi !== null ? samples[hi] : null;
  const exceeds = lifetimeYears > limitYears;

  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const t = ((e.clientX - r.left) / r.width) * xMax;
    let best = 0;
    let bd = Infinity;
    samples.forEach((s, i) => {
      const dd = Math.abs(s.tYears - t);
      if (dd < bd) {
        bd = dd;
        best = i;
      }
    });
    setHi(best);
  };

  return (
    <div ref={ref} className="dc-wrap" data-testid="decay-chart">
      <svg className="chart" width={W} height={H} role="img" aria-label={`Altitude decay over ${fmtFixed(lifetimeYears, 1)} years`}>
        {yt.map((a) => (
          <g key={`y${a}`}>
            <line x1={m.l} x2={W - m.r} y1={y(a)} y2={y(a)} className="grid-line" />
            <text x={m.l - 6} y={y(a) + 3.5} textAnchor="end">
              {fmtFixed(a, 0)}
            </text>
          </g>
        ))}
        {xt.map((t) => (
          <text key={`x${t}`} x={x(t)} y={H - m.b + 15} textAnchor="middle">
            {fmtFixed(t, xs < 1 ? 1 : 0)}
          </text>
        ))}
        <text x={m.l - 6} y={m.t - 12} textAnchor="end" className="dc-unit">
          km
        </text>
        <text x={W - m.r} y={H - 4} textAnchor="end" className="dc-unit">
          years
        </text>
        <line x1={m.l} x2={W - m.r} y1={H - m.b} y2={H - m.b} className="axis-line" />

        {/* re-entry line */}
        <line x1={m.l} x2={W - m.r} y1={y(reentryKm)} y2={y(reentryKm)} className="dc-reentry" />
        <text x={W - m.r - 4} y={y(reentryKm) - 5} textAnchor="end" className="dc-note">
          re-entry ≈ {fmtFixed(reentryKm, 0)} km
        </text>

        {/* regulatory limit */}
        <rect x={x(limitYears)} y={m.t} width={Math.max(0, W - m.r - x(limitYears))} height={H - m.t - m.b} className="dc-over" />
        <line x1={x(limitYears)} x2={x(limitYears)} y1={m.t} y2={H - m.b} className="dc-limit" />
        <text x={x(limitYears) + 5} y={m.t + 11} className="dc-limit-label">
          {limitLabel}
        </text>

        <path d={d} className={`dc-line ${exceeds ? 'exceeds' : ''}`} />
        {Number.isFinite(lifetimeYears) && lifetimeYears <= xMax && (
          <g>
            <circle cx={x(lifetimeYears)} cy={y(reentryKm)} r={4.5} className="dc-end" />
            <text x={x(lifetimeYears)} y={y(reentryKm) + 16} textAnchor="middle" className="dc-end-label">
              {fmtFixed(lifetimeYears, 1)} yr
            </text>
          </g>
        )}

        {hp && (
          <g pointerEvents="none">
            <line x1={x(hp.tYears)} x2={x(hp.tYears)} y1={m.t} y2={H - m.b} className="dc-cross" />
            <circle cx={x(hp.tYears)} cy={y(hp.altitudeKm)} r={4} className="dc-dot" />
          </g>
        )}
        <rect x={m.l} y={m.t} width={W - m.l - m.r} height={H - m.t - m.b} fill="transparent" onMouseMove={onMove} onMouseLeave={() => setHi(null)} />
      </svg>
      {hp && (
        <div className="dc-tip" style={{ left: Math.min(W - 170, Math.max(m.l, x(hp.tYears) + 10)), top: Math.max(4, y(hp.altitudeKm) - 54) }}>
          <div className="dc-tip-row">
            <span>Time</span>
            <span className="num">{fmtFixed(hp.tYears, 2)} yr</span>
          </div>
          <div className="dc-tip-row">
            <span>Mean altitude</span>
            <span className="num">{fmtFixed(hp.altitudeKm, 1)} km</span>
          </div>
        </div>
      )}
    </div>
  );
}
