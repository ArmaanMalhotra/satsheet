/**
 * Altitude trade: re-runs the orbit analysis (sweepAltitude from src/orbit) over a range of altitudes in a
 * Web Worker and charts eclipse max, contact/day and orbital lifetime as small multiples sharing the
 * altitude axis. Display only — every number comes from the orbit module (lifetime inputs are evaluated by
 * the engine from project.lifetime).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { GroundStation, OrbitSpec, Project } from '../../model/types';
import type { SweepOptions, SweepRow } from '../../orbit';
import { evaluateExpression } from '../../engine';
import { useDerived } from '../state/derived';
import { useUi } from '../state/ui';
import { fmtFixed } from '../lib/format';
import { Loader2, Play, TrendingUp } from '../components/icons';
import { niceTicks, useWidth } from './BetaEclipseChart';

type Lifetime = NonNullable<SweepOptions['lifetime']>;

/** Lifetime inputs from project.lifetime, evaluated by the engine (null if not configured / invalid). */
function lifetimeInputs(project: Project, ext: Parameters<typeof evaluateExpression>[2], fallbackMassKg: number | null): Lifetime | null {
  const L = project.lifetime;
  if (!L) return null;
  const ev = (e: string) => {
    try {
      const r = evaluateExpression(e, project, ext);
      return 'error' in r ? NaN : r.si;
    } catch {
      return NaN;
    }
  };
  const area = ev(L.dragAreaM2);
  const cd = ev(L.cd);
  const mass = L.massExpr && L.massExpr.trim() ? ev(L.massExpr) : fallbackMassKg ?? NaN;
  if (![area, cd, mass].every((x) => Number.isFinite(x) && x > 0)) return null;
  return { massKg: mass, dragAreaM2: area, cd, solarActivity: L.solarActivity, limitYears: L.limitYears };
}

/* ---------------- worker hook ---------------- */

function useSweep() {
  const workerRef = useRef<Worker | null>(null);
  const failed = useRef(false);
  const seq = useRef(0);
  const [state, setState] = useState<{ rows: SweepRow[] | null; busy: boolean; error: string | null; ms: number | null }>({ rows: null, busy: false, error: null, ms: null });

  useEffect(
    () => () => {
      workerRef.current?.terminate();
      workerRef.current = null;
    },
    [],
  );

  const run = (spec: OrbitSpec, stations: GroundStation[], altitudes: number[], opts: SweepOptions) => {
    const id = ++seq.current;
    setState((s) => ({ ...s, busy: true, error: null }));
    const done = (msg: { id: number; ok: boolean; rows?: SweepRow[]; error?: string; ms: number }) => {
      if (msg.id !== seq.current) return;
      setState(msg.ok ? { rows: msg.rows ?? [], busy: false, error: null, ms: msg.ms } : (s) => ({ ...s, busy: false, error: msg.error ?? 'Sweep failed', ms: msg.ms }));
    };
    const inline = async () => {
      const t0 = performance.now();
      try {
        const { sweepAltitude } = await import('../../orbit');
        done({ id, ok: true, rows: sweepAltitude(spec, stations, altitudes, opts), ms: performance.now() - t0 });
      } catch (e) {
        done({ id, ok: false, error: e instanceof Error ? e.message : String(e), ms: performance.now() - t0 });
      }
    };
    if (failed.current || typeof Worker === 'undefined') return void inline();
    try {
      if (!workerRef.current) {
        workerRef.current = new Worker(new URL('../workers/sweep.worker.ts', import.meta.url), { type: 'module' });
        workerRef.current.onerror = () => {
          failed.current = true;
          workerRef.current?.terminate();
          workerRef.current = null;
          void inline();
        };
      }
      workerRef.current.onmessage = (ev) => done(ev.data);
      workerRef.current.postMessage({ id, spec, stations, altitudes, opts });
    } catch {
      failed.current = true;
      void inline();
    }
  };
  return { ...state, run };
}

/* ---------------- panel ---------------- */

const round = (x: number, s: number) => Math.round(x / s) * s;

export function AltitudeTradePanel() {
  const { project, ext, evaluation, orbitSummary } = useDerived();
  const curAlt = orbitSummary?.altitudeKm ?? project.orbit.elements?.altitudeKm ?? 500;
  const [from, setFrom] = useState(() => Math.max(250, round(curAlt - 150, 50)));
  const [to, setTo] = useState(() => round(curAlt + 150, 50));
  const [step, setStep] = useState(25);
  const sweep = useSweep();
  const go = useUi((s) => s.go);

  const life = useMemo(
    () => lifetimeInputs(project, ext, evaluation?.mass.totalWithSystemMargin ?? null),
    [project, ext, evaluation],
  );
  const altitudes = useMemo(() => {
    const out: number[] = [];
    if (!(step > 0) || !(to > from)) return out;
    for (let h = from; h <= to + 1e-9 && out.length < 60; h += step) out.push(Math.round(h * 10) / 10);
    return out;
  }, [from, to, step]);
  const invalid = !altitudes.length ? 'Set “to” above “from” and a positive step.' : from < 160 ? 'Lowest altitude must be at least 160 km.' : to > 2000 ? 'Keep the sweep below 2000 km (LEO).' : null;

  const runIt = () => {
    if (invalid) return;
    sweep.run(project.orbit, project.groundStations, altitudes, life ? { lifetime: life } : {});
  };

  const rows = sweep.rows?.filter((r) => !r.error) ?? null;
  const errRows = sweep.rows?.filter((r) => r.error) ?? [];
  const hasLife = !!rows?.some((r) => r.lifetimeYears !== undefined && Number.isFinite(r.lifetimeYears));
  const limit = project.lifetime?.limitYears ?? 5;

  return (
    <div className="card" data-testid="altitude-trade">
      <div className="card-header">
        <TrendingUp size={15} />
        <h2>Altitude trade</h2>
        <span className="muted small">re-runs the orbit analysis at each altitude, keeping inclination / LTAN and stations</span>
      </div>
      <div className="alt-trade-controls">
        <label className="field">
          <span className="field-label">From (km)</span>
          <NumBox value={from} onChange={setFrom} ariaLabel="Sweep from altitude" />
        </label>
        <label className="field">
          <span className="field-label">To (km)</span>
          <NumBox value={to} onChange={setTo} ariaLabel="Sweep to altitude" />
        </label>
        <label className="field">
          <span className="field-label">Step (km)</span>
          <NumBox value={step} onChange={setStep} ariaLabel="Sweep step" />
        </label>
        <button className="btn btn-primary" onClick={runIt} disabled={!!invalid || sweep.busy} data-testid="altitude-trade-run">
          {sweep.busy ? <Loader2 size={14} className="spin" /> : <Play size={14} />} {sweep.busy ? 'Running…' : `Run ${altitudes.length} altitudes`}
        </button>
        <span className="small muted">
          {invalid ? (
            <span className="txt-fail">{invalid}</span>
          ) : life ? (
            <>
              Lifetime: {fmtFixed(life.massKg, 2)} kg, {fmtFixed(life.dragAreaM2 * 1e4, 0)} cm² drag area, C<sub>d</sub> {fmtFixed(life.cd, 1)}, {life.solarActivity} solar activity
            </>
          ) : (
            <>
              Lifetime not included —{' '}
              <a href="#/propulsion" onClick={() => go('propulsion')}>
                set drag area &amp; C<sub>d</sub> on Propulsion &amp; lifetime
              </a>
            </>
          )}
        </span>
        <span className="spacer" />
        {sweep.ms !== null && !sweep.busy && rows && <span className="muted tiny">{rows.length} runs in {Math.round(sweep.ms)} ms</span>}
      </div>
      {sweep.error && <div className="callout fail" style={{ margin: 12 }}>{sweep.error}</div>}
      {errRows.length > 0 && (
        <div className="callout warn" style={{ margin: 12 }}>
          {errRows.length} altitude{errRows.length > 1 ? 's' : ''} could not be analysed: {errRows.map((r) => `${r.altitudeKm} km (${r.error})`).join('; ')}
        </div>
      )}
      {!rows ? (
        <div className="alt-trade-empty">
          {sweep.busy ? 'Running the orbit analysis at each altitude…' : 'Pick a range and press Run to see how eclipse, ground contact and lifetime change with altitude.'}
        </div>
      ) : (
        <div className={`alt-trade-body ${sweep.busy ? 'orb-stale' : ''}`}>
          <div>
            <AltitudeTradeChart rows={rows} currentAltKm={curAlt} limitYears={limit} showLifetime={hasLife} />
            <div className="tiny muted" style={{ marginTop: 6 }}>
              Short-term window and envelope are shortened for speed (see each row’s model note). Lifetime: drag decay from the orbit module’s atmosphere model; FCC 2022 rule = {limit}-year post-mission disposal.
            </div>
          </div>
          <div className="alt-trade-table">
            <table className="tbl">
              <thead>
                <tr>
                  <th className="r">Alt (km)</th>
                  <th className="r">Period</th>
                  <th className="r">Eclipse max</th>
                  <th className="r">Contact/day</th>
                  <th className="r">Max gap</th>
                  {hasLife && <th className="r">Lifetime</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const cur = Math.abs(r.altitudeKm - curAlt) < step / 2;
                  return (
                    <tr key={r.altitudeKm} className={cur ? 'cur' : ''} title={r.model}>
                      <td className="r num">{fmtFixed(r.altitudeKm, 0)}</td>
                      <td className="r num">{fmtFixed(r.periodMin, 1)} min</td>
                      <td className="r num">{fmtFixed(r.eclipseFractionMax * 100, 1)} %</td>
                      <td className="r num">{fmtFixed(r.contactMinPerDay, 1)} min</td>
                      <td className="r num">{fmtFixed(r.maxGapHours, 1)} h</td>
                      {hasLife && (
                        <td className={`r num ${r.lifetimeCompliant === false ? 'txt-fail' : r.lifetimeCompliant ? 'txt-pass' : ''}`}>{fmtYears(r.lifetimeYears)}</td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function fmtYears(y: number | undefined): string {
  if (y === undefined || !Number.isFinite(y)) return '—';
  if (y >= 200) return '> 200 yr';
  if (y < 1) return `${fmtFixed(y * 12, 1)} mo`;
  return `${fmtFixed(y, y < 10 ? 1 : 0)} yr`;
}

function NumBox({ value, onChange, ariaLabel }: { value: number; onChange: (v: number) => void; ariaLabel: string }) {
  const [d, setD] = useState(String(value));
  useEffect(() => setD(String(value)), [value]);
  return (
    <input
      className="input mono"
      inputMode="decimal"
      value={d}
      aria-label={ariaLabel}
      onChange={(e) => setD(e.target.value)}
      onBlur={() => {
        const v = Number(d);
        if (Number.isFinite(v)) onChange(v);
        else setD(String(value));
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
}

/* ---------------- chart ---------------- */

interface Panel {
  key: string;
  title: string;
  unit: string;
  get: (r: SweepRow) => number | undefined;
  log?: boolean;
  fmt: (v: number) => string;
}

export function AltitudeTradeChart({ rows, currentAltKm, limitYears, showLifetime }: { rows: SweepRow[]; currentAltKm: number; limitYears: number; showLifetime: boolean }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hi, setHi] = useState<number | null>(null);
  const panels: Panel[] = [
    { key: 'ecl', title: 'Worst-case eclipse', unit: '% of orbit', get: (r) => r.eclipseFractionMax * 100, fmt: (v) => `${fmtFixed(v, 1)} %` },
    { key: 'contact', title: 'Ground contact', unit: 'min/day', get: (r) => r.contactMinPerDay, fmt: (v) => `${fmtFixed(v, 1)} min` },
  ];
  if (showLifetime) panels.push({ key: 'life', title: 'Orbital lifetime', unit: 'years, log scale', get: (r) => r.lifetimeYears, log: true, fmt: (v) => fmtYears(v) });

  const W = Math.max(320, width);
  const ml = 52;
  const mr = 14;
  const ph = 104;
  const gap = 26;
  const top = 18;
  const H = top + panels.length * (ph + gap) + 8;
  const xs = rows.map((r) => r.altitudeKm);
  const xmin = Math.min(...xs, currentAltKm);
  const xmax = Math.max(...xs, currentAltKm);
  const x = (h: number) => ml + ((h - xmin) / Math.max(1e-9, xmax - xmin)) * (W - ml - mr);
  const xTicks = niceTicks(xmin, xmax, Math.max(3, Math.floor((W - ml) / 90))).map((t) => t);

  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const r = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const px = e.clientX - r.left + ml;
    let best = 0;
    let bd = Infinity;
    rows.forEach((row, i) => {
      const d = Math.abs(x(row.altitudeKm) - px);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    setHi(best);
  };
  const hr = hi !== null ? rows[hi] : null;

  return (
    <div ref={ref} style={{ position: 'relative' }} data-testid="altitude-trade-chart">
      <svg className="chart" width={W} height={H} role="img" aria-label="Eclipse, contact and lifetime versus altitude">
        {panels.map((p, pi) => {
          const y0 = top + pi * (ph + gap);
          const vals = rows.map(p.get).filter((v): v is number => v !== undefined && Number.isFinite(v));
          if (!vals.length) return null;
          const cap = (v: number) => (p.log ? Math.min(Math.max(v, 0.05), 200) : v);
          const tight = p.key === 'ecl';
          let lo = p.log ? Math.min(...vals.map(cap), limitYears) : tight ? Math.floor(Math.min(...vals) - 1) : Math.min(0, ...vals);
          let hiV = p.log ? Math.max(...vals.map(cap), limitYears) : Math.max(...vals);
          if (p.log) {
            lo = Math.pow(10, Math.floor(Math.log10(lo)));
            hiV = Math.pow(10, Math.ceil(Math.log10(hiV)));
          } else {
            if (tight) hiV = Math.ceil(hiV + 1);
            else {
              const t = niceTicks(lo, hiV * 1.05 || 1, 3);
              hiV = Math.max(hiV, t[t.length - 1]);
            }
          }
          const yv = (v: number) =>
            p.log ? y0 + ph - ((Math.log10(cap(v)) - Math.log10(lo)) / Math.max(1e-9, Math.log10(hiV) - Math.log10(lo))) * ph : y0 + ph - ((v - lo) / Math.max(1e-9, hiV - lo)) * ph;
          const ticks = p.log
            ? [0.1, 1, 10, 100, 1000].filter((t) => t >= lo - 1e-9 && t <= hiV + 1e-9)
            : niceTicks(lo, hiV, 3);
          const pts = rows.map((r) => ({ r, v: p.get(r) })).filter((o): o is { r: SweepRow; v: number } => o.v !== undefined && Number.isFinite(o.v));
          const d = pts.map((o, i) => `${i ? 'L' : 'M'}${x(o.r.altitudeKm).toFixed(1)},${yv(o.v).toFixed(1)}`).join('');
          return (
            <g key={p.key}>
              <text x={ml} y={y0 - 6} style={{ fontWeight: 600, fill: 'var(--text-2)', fontSize: 11 }}>
                {p.title} <tspan style={{ fontWeight: 400, fill: 'var(--text-3)' }}>· {p.unit}</tspan>
              </text>
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={ml} x2={W - mr} y1={yv(t)} y2={yv(t)} className="grid-line" />
                  <text x={ml - 6} y={yv(t) + 3.5} textAnchor="end">
                    {p.log ? String(t) : fmtFixed(t, t % 1 ? 1 : 0)}
                  </text>
                </g>
              ))}
              <line x1={ml} x2={W - mr} y1={y0 + ph} y2={y0 + ph} className="axis-line" />
              {p.key === 'life' && (
                <g>
                  <line x1={ml} x2={W - mr} y1={yv(limitYears)} y2={yv(limitYears)} stroke="var(--fail)" strokeWidth={1.5} strokeDasharray="5 4" />
                  <text x={W - mr - 4} y={yv(limitYears) - 5} textAnchor="end" style={{ fill: 'var(--fail)', fontWeight: 600 }}>
                    FCC {limitYears}-yr limit
                  </text>
                </g>
              )}
              <path d={d} fill="none" stroke="var(--chart-1)" strokeWidth={2} strokeLinejoin="round" />
              {pts.map((o) => (
                <circle
                  key={o.r.altitudeKm}
                  cx={x(o.r.altitudeKm)}
                  cy={yv(o.v)}
                  r={hr === o.r ? 4.5 : 2.8}
                  fill={p.key === 'life' && o.r.lifetimeCompliant === false ? 'var(--fail)' : 'var(--chart-1)'}
                  stroke="var(--bg-elev)"
                  strokeWidth={1.5}
                />
              ))}
            </g>
          );
        })}
        {/* current altitude */}
        <line x1={x(currentAltKm)} x2={x(currentAltKm)} y1={top - 2} y2={H - 22} stroke="var(--text-2)" strokeDasharray="2 3" strokeWidth={1} />
        <text x={x(currentAltKm) + 4} y={H - 26} style={{ fill: 'var(--text-2)', fontWeight: 600 }}>
          current {fmtFixed(currentAltKm, 0)} km
        </text>
        {/* shared x axis */}
        {xTicks.map((t, i) => (
          <text key={t} x={x(t)} y={H - 6} textAnchor={i === xTicks.length - 1 && x(t) > W - mr - 20 ? 'end' : 'middle'}>
            {fmtFixed(t, 0)}
            {i === xTicks.length - 1 ? ' km' : ''}
          </text>
        ))}
        {hr && <line x1={x(hr.altitudeKm)} x2={x(hr.altitudeKm)} y1={top - 2} y2={H - 22} stroke="var(--text)" strokeOpacity={0.35} />}
        <rect x={ml} y={0} width={W - ml - mr} height={H} fill="transparent" onMouseMove={onMove} onMouseLeave={() => setHi(null)} />
      </svg>
      {hr && (
        <div className="chart-tip" style={{ left: Math.min(Math.max(x(hr.altitudeKm), 90), W - 90), top: 20 }}>
          <div className="chart-tip-title">{fmtFixed(hr.altitudeKm, 0)} km · {fmtFixed(hr.periodMin, 1)} min period</div>
          {panels.map((p) => {
            const v = p.get(hr);
            return (
              <div className="chart-tip-row" key={p.key}>
                <span className="muted">{p.title}</span>
                <span className="spacer" style={{ flex: 1 }} />
                <span className="num">{v === undefined || !Number.isFinite(v) ? '—' : p.fmt(v)}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
