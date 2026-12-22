/**
 * Per-component temperature ranges: each row shows the component's allowable operating range
 * as a bar; the predicted spacecraft range (cold − uncertainty … hot + uncertainty, single node,
 * so the same for every row) is a shaded vertical band. Bar colour = status (with icon + label).
 * Display only — every number comes from evaluation.thermal.
 */
import { useState } from 'react';
import type { CheckStatus, ThermalBudget } from '../../model/types';
import { CircleAlert, CircleCheck, CircleX, CircleHelp } from '../components/icons';
import { fmtFixed, fmtSigned } from '../lib/format';
import { useWidth } from './BetaEclipseChart';

const STATUS_FILL: Record<CheckStatus, string> = {
  pass: 'var(--pass)',
  warn: 'var(--warn)',
  fail: 'var(--fail)',
  error: 'var(--error)',
  unchecked: 'var(--unchecked)',
};
const STATUS_LABEL: Record<CheckStatus, string> = { pass: 'OK', warn: 'Tight', fail: 'Outside', error: 'Error', unchecked: '—' };

function niceStep(span: number) {
  const raw = span / 8;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

export function ThermalRangeChart({ tb, onSelect }: { tb: ThermalBudget; onSelect?: (componentId: string) => void }) {
  const [ref, width] = useWidth<HTMLDivElement>(800);
  const [hover, setHover] = useState<number | null>(null);
  const rows = tb.perComponent;
  if (!rows.length) return null;
  const pMin = rows[0].predictedMinC;
  const pMax = rows[0].predictedMaxC;

  const vals: number[] = [pMin, pMax, 0, tb.coldCaseC, tb.hotCaseC];
  for (const r of rows) {
    if (r.opMinC !== undefined) vals.push(r.opMinC);
    if (r.opMaxC !== undefined) vals.push(r.opMaxC);
  }
  const finite = vals.filter(Number.isFinite);
  let lo = Math.min(...finite);
  let hi = Math.max(...finite);
  const step = niceStep(hi - lo || 10);
  lo = Math.floor((lo - step * 0.3) / step) * step;
  hi = Math.ceil((hi + step * 0.3) / step) * step;

  const labelW = Math.min(250, Math.max(170, width * 0.28));
  const statusW = 86;
  const padR = 12;
  const rowH = 30;
  const top = 26;
  const bottom = 26;
  const W = Math.max(420, width);
  const plotL = labelW + 30;
  const maxChars = Math.floor((labelW - 10) / 6.3);
  const plotR = W - statusW - padR;
  const H = top + rows.length * rowH + bottom;
  const x = (c: number) => plotL + ((c - lo) / (hi - lo)) * (plotR - plotL);
  const ticks: number[] = [];
  for (let t = lo; t <= hi + 1e-9; t += step) ticks.push(Math.round(t * 1e6) / 1e6);

  const okBand = Number.isFinite(pMin) && Number.isFinite(pMax);
  const h = hover !== null ? rows[hover] : null;

  return (
    <div ref={ref} className="trc-wrap" data-testid="thermal-chart">
      <svg className="chart" width={W} height={H} role="img" aria-label="Component operating ranges versus predicted temperature range">
        {/* grid + axis */}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={top - 4} y2={H - bottom} className={t === 0 ? 'trc-zero' : 'grid-line'} />
            <text x={x(t)} y={H - bottom + 15} textAnchor="middle">
              {fmtFixed(t, 0)}
            </text>
          </g>
        ))}
        <text x={plotL - 30} y={H - bottom + 15} className="trc-unit">
          °C
        </text>

        {/* predicted band */}
        {okBand && (
          <g>
            <rect x={x(pMin)} y={top - 4} width={Math.max(1, x(pMax) - x(pMin))} height={rows.length * rowH + 4} className="trc-band" />
            <line x1={x(pMin)} x2={x(pMin)} y1={top - 4} y2={top + rows.length * rowH} className="trc-band-edge trc-cold" />
            <line x1={x(pMax)} x2={x(pMax)} y1={top - 4} y2={top + rows.length * rowH} className="trc-band-edge trc-hot" />
            <text x={x(pMin)} y={top - 9} textAnchor="middle" className="trc-band-label">
              cold {fmtFixed(pMin, 1)}
            </text>
            <text x={x(pMax)} y={top - 9} textAnchor="middle" className="trc-band-label">
              hot {fmtFixed(pMax, 1)}
            </text>
          </g>
        )}

        {rows.map((r, i) => {
          const y = top + i * rowH;
          const has = r.opMinC !== undefined || r.opMaxC !== undefined;
          const a = r.opMinC ?? lo;
          const b = r.opMaxC ?? hi;
          const Icon = r.status === 'pass' ? CircleCheck : r.status === 'warn' ? CircleAlert : r.status === 'fail' ? CircleX : CircleHelp;
          return (
            <g
              key={r.componentId}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onClick={() => onSelect?.(r.componentId)}
              style={{ cursor: onSelect ? 'pointer' : 'default' }}
            >
              <rect x={0} y={y} width={W} height={rowH} className={`trc-row ${hover === i ? 'hover' : ''}`} />
              <text x={8} y={y + rowH / 2 + 4} className="trc-label">
                {r.name.length > maxChars ? r.name.slice(0, maxChars - 1) + '…' : r.name}
              </text>
              {has && (
                <rect
                  x={x(a)}
                  y={y + 9}
                  width={Math.max(2, x(b) - x(a))}
                  height={rowH - 18}
                  rx={3}
                  fill={STATUS_FILL[r.status]}
                  opacity={0.85}
                  className={r.opMinC === undefined || r.opMaxC === undefined ? 'trc-open' : ''}
                />
              )}
              {r.opMinC !== undefined && (
                <text x={x(r.opMinC) - 4} y={y + rowH / 2 + 4} textAnchor="end" className="trc-endlabel">
                  {fmtFixed(r.opMinC, 0)}
                </text>
              )}
              {r.opMaxC !== undefined && (
                <text x={x(r.opMaxC) + 4} y={y + rowH / 2 + 4} className="trc-endlabel">
                  {fmtFixed(r.opMaxC, 0)}
                </text>
              )}
              <foreignObject x={W - statusW} y={y + 5} width={statusW - 4} height={rowH - 10}>
                <span className={`trc-status txt-${r.status}`}>
                  <Icon size={13} strokeWidth={2.4} /> {STATUS_LABEL[r.status]}
                </span>
              </foreignObject>
            </g>
          );
        })}
      </svg>
      {h && (
        <div className="trc-tip" style={{ top: top + (hover! + 1) * rowH + 4, left: Math.min(W - 250, Math.max(plotL, x(((h.opMinC ?? lo) + (h.opMaxC ?? hi)) / 2) - 120)) }}>
          <div className="trc-tip-head">{h.name}</div>
          <div className="trc-tip-row">
            <span>Operating range</span>
            <span className="num">
              {h.opMinC !== undefined ? fmtFixed(h.opMinC, 0) : '—'} … {h.opMaxC !== undefined ? fmtFixed(h.opMaxC, 0) : '—'} °C
            </span>
          </div>
          <div className="trc-tip-row">
            <span>Predicted (± uncertainty)</span>
            <span className="num">
              {fmtFixed(h.predictedMinC, 1)} … {fmtFixed(h.predictedMaxC, 1)} °C
            </span>
          </div>
          <div className="trc-tip-row">
            <span>Cold margin</span>
            <span className={`num ${h.marginColdC !== undefined && h.marginColdC < 0 ? 'txt-fail' : ''}`}>{h.marginColdC !== undefined ? `${fmtSigned(h.marginColdC, 1)} °C` : '—'}</span>
          </div>
          <div className="trc-tip-row">
            <span>Hot margin</span>
            <span className={`num ${h.marginHotC !== undefined && h.marginHotC < 0 ? 'txt-fail' : ''}`}>{h.marginHotC !== undefined ? `${fmtSigned(h.marginHotC, 1)} °C` : '—'}</span>
          </div>
        </div>
      )}
    </div>
  );
}
