/**
 * Trade-study chart: one small panel per output (shared x axis, one y-scale per panel — never a dual axis),
 * feasible region shaded green, infeasible points marked, current design value as a dashed line,
 * hover crosshair with a readout of every output and the requirement counts.
 */
import { useMemo, useState } from 'react';
import type { TradeStudyResult } from '../../model/types';
import { isFeasible } from '../../engine';
import { useWidth } from './BetaEclipseChart';
import { fmtNum, fmtQ, toDisplay } from '../lib/format';

export interface TradeSeries {
  ref: string;
  label: string;
  unit: string;
  displayUnit?: string;
}

interface Props {
  result: TradeStudyResult;
  series: TradeSeries[];
  inputLabel: string;
  inputUnit: string;
  currentInput?: number | null;
  optimum?: number | null;
}

const PANEL_H = 112;
const LABEL_H = 20;
const GAP = 10;
const M = { l: 64, r: 18, t: 10, b: 34 };

function niceTicks(min: number, max: number, n = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (min === max) {
    const d = Math.abs(min) * 0.1 || 1;
    min -= d;
    max += d;
  }
  const span = max - min;
  const step0 = span / n;
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const err = step0 / mag;
  const step = (err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1) * mag;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

export function TradeChart({ result, series, inputLabel, inputUnit, currentInput, optimum }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>(820);
  const [hover, setHover] = useState<number | null>(null);
  const pts = result.points;
  const W = Math.max(320, width);
  const plotW = W - M.l - M.r;
  const nPanels = Math.max(1, series.length);
  const H = M.t + nPanels * (PANEL_H + LABEL_H) + (nPanels - 1) * GAP + M.b;

  const xs = pts.map((p) => p.input);
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const x = (v: number) => M.l + (xMax === xMin ? plotW / 2 : ((v - xMin) / (xMax - xMin)) * plotW);
  const xTicks = niceTicks(xMin, xMax, Math.max(3, Math.floor(plotW / 110)));

  const panels = useMemo(
    () =>
      series.map((s, i) => {
        const vals = pts.map((p) => {
          const v = p.outputs[s.ref];
          return v === undefined ? null : s.displayUnit ? toDisplay(v, s.unit, s.displayUnit) : v;
        });
        const finite = vals.filter((v): v is number => v !== null && Number.isFinite(v));
        let lo = finite.length ? Math.min(...finite) : 0;
        let hi = finite.length ? Math.max(...finite) : 1;
        if (lo === hi) {
          const d = Math.abs(lo) * 0.1 || 1;
          lo -= d;
          hi += d;
        }
        const pad = (hi - lo) * 0.08;
        const ticks = niceTicks(lo - pad, hi + pad, 3);
        const yMin = Math.min(lo - pad, ticks[0] ?? lo);
        const yMax = Math.max(hi + pad, ticks[ticks.length - 1] ?? hi);
        const top = M.t + LABEL_H + i * (PANEL_H + LABEL_H + GAP);
        const y = (v: number) => top + PANEL_H - ((v - yMin) / (yMax - yMin)) * PANEL_H;
        return { s, vals, ticks: ticks.filter((t) => t >= yMin && t <= yMax), top, y };
      }),
    [series, pts],
  );

  // feasible runs (contiguous points with no failing requirement) → shaded spans between midpoints
  const spans: { x0: number; x1: number }[] = [];
  for (let i = 0; i < pts.length; i++) {
    if (!isFeasible(pts[i])) continue;
    const left = i === 0 ? x(pts[0].input) : (x(pts[i - 1].input) + x(pts[i].input)) / 2;
    const right = i === pts.length - 1 ? x(pts[i].input) : (x(pts[i].input) + x(pts[i + 1].input)) / 2;
    const last = spans[spans.length - 1];
    if (last && Math.abs(last.x1 - left) < 0.5) last.x1 = right;
    else spans.push({ x0: left, x1: right });
  }

  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const r = (e.currentTarget as SVGRectElement).getBoundingClientRect();
    const px = e.clientX - r.left + M.l;
    let best = 0;
    let bd = Infinity;
    pts.forEach((p, i) => {
      const d = Math.abs(x(p.input) - px);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    setHover(best);
  };

  if (!pts.length) return null;
  const hp = hover !== null ? pts[hover] : null;
  const fmtIn = (v: number) => `${fmtNum(v, 4)}${inputUnit ? ' ' + inputUnit : ''}`;
  const plotBottom = M.t + nPanels * (PANEL_H + LABEL_H) + (nPanels - 1) * GAP;

  return (
    <div ref={ref} className="tc-wrap">
      <svg className="chart" width={W} height={H} data-testid="trade-chart" role="img" aria-label={`Trade study: outputs versus ${inputLabel}`}>
        {panels.map(({ s, vals, ticks, top, y }) => {
          let d = '';
          let pen = false;
          vals.forEach((v, i) => {
            if (v === null || !Number.isFinite(v)) {
              pen = false;
              return;
            }
            d += `${pen ? 'L' : 'M'}${x(pts[i].input).toFixed(1)},${y(v).toFixed(1)}`;
            pen = true;
          });
          return (
            <g key={s.ref}>
              {spans.map((sp, k) => (
                <rect key={k} x={sp.x0} y={top} width={Math.max(2, sp.x1 - sp.x0)} height={PANEL_H} className="tc-feasible" data-testid="feasible-region" />
              ))}
              <rect x={M.l} y={top} width={plotW} height={PANEL_H} className="tc-panel" />
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={M.l} x2={M.l + plotW} y1={y(t)} y2={y(t)} className="grid-line" />
                  <text x={M.l - 6} y={y(t) + 3.5} textAnchor="end">
                    {fmtNum(t, 3)}
                  </text>
                </g>
              ))}
              <text x={M.l} y={top - 7} className="tc-panel-label">
                {s.label}
                {(s.displayUnit || s.unit) && <tspan className="tc-panel-unit"> [{s.displayUnit || s.unit || '–'}]</tspan>}
              </text>
              <path d={d} className="tc-line" />
              {vals.map((v, i) =>
                v === null || !Number.isFinite(v) ? null : !isFeasible(pts[i]) ? (
                  <circle key={i} cx={x(pts[i].input)} cy={y(v)} r={3.2} className="tc-pt-bad" />
                ) : (
                  <circle key={i} cx={x(pts[i].input)} cy={y(v)} r={2.6} className="tc-pt" />
                ),
              )}
              {hp && vals[hover!] !== null && Number.isFinite(vals[hover!] as number) && (
                <circle cx={x(hp.input)} cy={y(vals[hover!] as number)} r={5} className="tc-pt-hover" />
              )}
            </g>
          );
        })}
        {/* x axis */}
        <line x1={M.l} x2={M.l + plotW} y1={plotBottom} y2={plotBottom} className="axis-line" />
        {xTicks.map((t) => (
          <text key={t} x={x(t)} y={plotBottom + 15} textAnchor="middle">
            {fmtNum(t, 3)}
          </text>
        ))}
        <text x={M.l + plotW / 2} y={H - 4} textAnchor="middle" className="tc-axis-title">
          {inputLabel}
          {inputUnit ? ` [${inputUnit}]` : ''}
        </text>
        {currentInput !== null && currentInput !== undefined && currentInput >= xMin && currentInput <= xMax && (
          <g>
            <line x1={x(currentInput)} x2={x(currentInput)} y1={M.t + LABEL_H} y2={plotBottom} className="tc-current" />
            <text x={x(currentInput) + 4} y={plotBottom - 5} className="tc-mark-label">
              current
            </text>
          </g>
        )}
        {optimum !== null && optimum !== undefined && optimum >= xMin && optimum <= xMax && (
          <g>
            <line x1={x(optimum)} x2={x(optimum)} y1={M.t + LABEL_H} y2={plotBottom} className="tc-optimum" />
            <text x={x(optimum) + 4} y={M.t + LABEL_H + 12} className="tc-mark-label tc-opt-label">
              optimum
            </text>
          </g>
        )}
        {hp && <line x1={x(hp.input)} x2={x(hp.input)} y1={M.t + LABEL_H} y2={plotBottom} className="tc-cross" />}
        <rect x={M.l} y={M.t} width={plotW} height={plotBottom - M.t} fill="transparent" onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
      </svg>
      {hp && (
        <div className="tc-tip" style={x(hp.input) > W * 0.6 ? { right: W - x(hp.input) + 12, top: M.t + LABEL_H + 4 } : { left: x(hp.input) + 12, top: M.t + LABEL_H + 4 }}>
          <div className="tc-tip-x">
            {inputLabel} = <strong>{fmtIn(hp.input)}</strong>
          </div>
          {series.map((s) => (
            <div key={s.ref} className="tc-tip-row">
              <span className="muted">{s.label}</span>
              <span className="num">{hp.outputs[s.ref] === undefined ? '—' : fmtQ(hp.outputs[s.ref], s.unit, s.displayUnit)}</span>
            </div>
          ))}
          <div className={`tc-tip-status ${isFeasible(hp) ? 'ok' : 'bad'}`}>
            {isFeasible(hp) ? '✓ ' : '✗ '}
            {hp.pass} pass · {hp.warn} warn · {hp.fail} fail{hp.open ? ` · ${hp.open} open` : ''}
          </div>
        </div>
      )}
    </div>
  );
}
