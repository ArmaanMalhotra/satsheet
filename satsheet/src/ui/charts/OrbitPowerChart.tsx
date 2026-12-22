/**
 * One-orbit power profile (from evaluation.power.profile, computed by the engine).
 * Two stacked panels sharing the time axis (no dual y-axis): load & generation (W) on top,
 * battery state of charge (%) below, and a mode band along the bottom. Eclipse is shaded.
 * Hover shows a crosshair with a readout. The chart only lays out numbers; it computes nothing.
 */
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Mode, PowerBudget } from '../../model/types';
import { fmtFixed, fmtQ } from '../lib/format';

type Pt = PowerBudget['profile'][number];

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(800);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const el = ref.current;
    setW(el.clientWidth);
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** "Nice" axis ticks for layout. */
function niceTicks(max: number, count = 4): number[] {
  if (!(max > 0) || !Number.isFinite(max)) return [0, 1];
  const raw = max / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = 0; v <= max + step * 0.001; v += step) out.push(+v.toFixed(10));
  if (out[out.length - 1] < max) out.push(+(out[out.length - 1] + step).toFixed(10));
  return out;
}

interface Props {
  profile: PowerBudget['profile'];
  modes: Mode[];
  maxDodPct?: number;
  height?: number;
}

const M = { l: 48, r: 16, t: 20 };
const POWER_H = 168;
const GAP = 34;
const SOC_H = 84;
const BAND_GAP = 18;
const BAND_H = 12;
const AXIS_H = 26;

export function OrbitPowerChart({ profile, modes, maxDodPct }: Props) {
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const modeById = useMemo(() => new Map(modes.map((m) => [m.id, m])), [modes]);

  if (profile.length < 2) {
    return (
      <div ref={wrapRef} className="muted small" style={{ padding: 24, textAlign: 'center' }}>
        No profile yet — define at least one mode with a duty and an orbit period.
      </div>
    );
  }

  const T = profile[profile.length - 1].tMin;
  const plotW = Math.max(100, width - M.l - M.r);
  const x = (t: number) => M.l + (t / T) * plotW;
  const maxP = Math.max(...profile.map((p) => Math.max(p.loadW, p.generationW)), 0.1);
  const pTicks = niceTicks(maxP * 1.08, 4);
  const pMax = pTicks[pTicks.length - 1];
  const yP = (v: number) => M.t + POWER_H - (v / pMax) * POWER_H;
  const socTop = M.t + POWER_H + GAP;
  const yS = (v: number) => socTop + SOC_H - (Math.max(0, Math.min(100, v)) / 100) * SOC_H;
  const bandTop = socTop + SOC_H + BAND_GAP;
  const axisTop = bandTop + BAND_H;
  const H = axisTop + AXIS_H;

  // Segments: runs of identical (sunlit) and (modeId)
  const runs = <K extends keyof Pt>(key: K) => {
    const out: { start: number; end: number; v: Pt[K] }[] = [];
    for (let i = 0; i < profile.length - 1; i++) {
      const p = profile[i];
      const last = out[out.length - 1];
      if (last && last.v === p[key]) last.end = profile[i + 1].tMin;
      else out.push({ start: p.tMin, end: profile[i + 1].tMin, v: p[key] });
    }
    return out;
  };
  const eclipseRuns = runs('sunlit').filter((r) => r.v === false);
  const modeRuns = runs('modeId');

  const stepPath = (get: (p: Pt) => number, y: (v: number) => number) => {
    let d = '';
    profile.forEach((p, i) => {
      const yy = y(get(p)).toFixed(1);
      if (i === 0) d += `M${x(p.tMin).toFixed(1)},${yy}`;
      else d += `H${x(p.tMin).toFixed(1)}V${yy}`;
    });
    return d;
  };
  const linePath = (get: (p: Pt) => number, y: (v: number) => number) =>
    profile.map((p, i) => `${i ? 'L' : 'M'}${x(p.tMin).toFixed(1)},${y(get(p)).toFixed(1)}`).join('');

  const tStep = T > 150 ? 20 : T > 60 ? 10 : 5;
  const tTicks: number[] = [];
  for (let t = 0; t <= T + 1e-6; t += tStep) tTicks.push(t);

  const minSoc = Math.min(...profile.map((p) => p.socPct));
  const dodLine = maxDodPct !== undefined && Number.isFinite(maxDodPct) ? 100 - maxDodPct : null;

  const hp = hover !== null ? profile[hover] : null;
  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const r = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const t = ((e.clientX - r.left) / r.width) * T;
    let idx = 0;
    for (let i = 0; i < profile.length; i++) if (profile[i].tMin <= t) idx = i;
    setHover(idx);
  };

  const tipLeft = hp ? Math.min(Math.max(x(hp.tMin) + 12, 0), width - 200) : 0;
  const flip = hp ? x(hp.tMin) + 212 > width : false;

  return (
    <div ref={wrapRef} className="opc-wrap">
      <svg className="chart" width={width} height={H} data-testid="power-chart" role="img" aria-label="Power profile over one orbit">
        {/* eclipse shading across both panels */}
        {eclipseRuns.map((r, i) => (
          <g key={i}>
            <rect x={x(r.start)} y={M.t} width={x(r.end) - x(r.start)} height={POWER_H} fill="var(--eclipse-shade)" />
            <rect x={x(r.start)} y={socTop} width={x(r.end) - x(r.start)} height={SOC_H} fill="var(--eclipse-shade)" />
            <text x={(x(r.start) + x(r.end)) / 2} y={M.t + 12} textAnchor="middle" className="opc-ecl-label">
              Eclipse
            </text>
          </g>
        ))}

        {/* power grid + axis */}
        {pTicks.map((v) => (
          <g key={v}>
            <line x1={M.l} x2={M.l + plotW} y1={yP(v)} y2={yP(v)} className="grid-line" />
            <text x={M.l - 8} y={yP(v) + 3.5} textAnchor="end">
              {fmtFixed(v, v < 10 && pMax < 20 ? 1 : 0)}
            </text>
          </g>
        ))}
        <text x={M.l - 8} y={M.t - 10} textAnchor="end" className="opc-unit">
          W
        </text>
        <path d={stepPath((p) => p.generationW, yP)} fill="none" stroke="var(--chart-3)" strokeWidth={2} strokeLinejoin="round" />
        <path d={stepPath((p) => p.loadW, yP)} fill="none" stroke="var(--chart-1)" strokeWidth={2} strokeLinejoin="round" />

        {/* SOC panel */}
        {[0, 50, 100].map((v) => (
          <g key={v}>
            <line x1={M.l} x2={M.l + plotW} y1={yS(v)} y2={yS(v)} className="grid-line" />
            <text x={M.l - 8} y={yS(v) + 3.5} textAnchor="end">
              {v}
            </text>
          </g>
        ))}
        <text x={M.l - 8} y={socTop - 10} textAnchor="end" className="opc-unit">
          SOC %
        </text>
        {dodLine !== null && (
          <g>
            <line x1={M.l} x2={M.l + plotW} y1={yS(dodLine)} y2={yS(dodLine)} stroke="var(--fail)" strokeDasharray="4 3" strokeWidth={1} opacity={0.7} />
            <text x={M.l + plotW - 4} y={yS(dodLine) + 12} textAnchor="end" className="opc-dod-label">
              Max DoD ({fmtFixed(maxDodPct!, 0)} %)
            </text>
          </g>
        )}
        <path d={linePath((p) => p.socPct, yS)} fill="none" stroke="var(--chart-2)" strokeWidth={2} strokeLinejoin="round" />
        <text x={M.l + 4} y={socTop + SOC_H - 5} className="opc-min-label">
          min {fmtFixed(minSoc, 1)} %
        </text>

        {/* mode band */}
        {modeRuns.map((r, i) => {
          const m = modeById.get(r.v as string);
          return (
            <rect
              key={i}
              x={x(r.start) + 0.5}
              y={bandTop}
              width={Math.max(0, x(r.end) - x(r.start) - 1)}
              height={BAND_H}
              rx={3}
              fill={m?.color ?? 'var(--border-strong)'}
              opacity={m ? 0.9 : 0.5}
            />
          );
        })}

        {/* time axis */}
        <line x1={M.l} x2={M.l + plotW} y1={axisTop + 4} y2={axisTop + 4} className="axis-line" />
        {tTicks.map((t) => (
          <text key={t} x={x(t)} y={axisTop + 18} textAnchor="middle">
            {t}
          </text>
        ))}
        <text x={M.l - 8} y={axisTop + 18} textAnchor="end" className="opc-unit">
          min
        </text>

        {/* crosshair */}
        {hp && (
          <g pointerEvents="none">
            <line x1={x(hp.tMin)} x2={x(hp.tMin)} y1={M.t} y2={bandTop + BAND_H} stroke="var(--text-2)" strokeWidth={1} strokeDasharray="2 2" />
            <circle cx={x(hp.tMin)} cy={yP(hp.loadW)} r={4} fill="var(--chart-1)" stroke="var(--bg-elev)" strokeWidth={2} />
            <circle cx={x(hp.tMin)} cy={yP(hp.generationW)} r={4} fill="var(--chart-3)" stroke="var(--bg-elev)" strokeWidth={2} />
            <circle cx={x(hp.tMin)} cy={yS(hp.socPct)} r={4} fill="var(--chart-2)" stroke="var(--bg-elev)" strokeWidth={2} />
          </g>
        )}
        <rect
          x={M.l}
          y={M.t}
          width={plotW}
          height={bandTop + BAND_H - M.t}
          fill="transparent"
          onMouseMove={onMove}
          onMouseLeave={() => setHover(null)}
          style={{ cursor: 'crosshair' }}
        />
      </svg>
      {hp && (
        <div className="opc-tip" style={flip ? { left: x(hp.tMin) - 12, transform: 'translateX(-100%)' } : { left: tipLeft }}>
          <div className="opc-tip-head">
            <span className="swatch" style={{ background: modeById.get(hp.modeId)?.color ?? 'var(--border-strong)' }} />
            <strong>{modeById.get(hp.modeId)?.name ?? 'Unassigned'}</strong>
            <span className="muted">· {hp.sunlit ? 'Sunlit' : 'Eclipse'}</span>
          </div>
          <div className="opc-tip-row">
            <span>t</span>
            <span className="num">{fmtFixed(hp.tMin, 0)} min</span>
          </div>
          <div className="opc-tip-row">
            <span>
              <i style={{ background: 'var(--chart-1)' }} />
              Load
            </span>
            <span className="num">{fmtQ(hp.loadW, 'W', 'W')}</span>
          </div>
          <div className="opc-tip-row">
            <span>
              <i style={{ background: 'var(--chart-3)' }} />
              Generation
            </span>
            <span className="num">{fmtQ(hp.generationW, 'W', 'W')}</span>
          </div>
          <div className="opc-tip-row">
            <span>
              <i style={{ background: 'var(--chart-2)' }} />
              Battery SOC
            </span>
            <span className="num">{fmtFixed(hp.socPct, 1)} %</span>
          </div>
        </div>
      )}
    </div>
  );
}
