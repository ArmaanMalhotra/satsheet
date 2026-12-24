/**
 * Battery charge and stored data over the simulated window, on a shared time axis (two panels, no dual y-axis),
 * with eclipse shading, a ground-pass band and, when zoomed in, the operating modes. Layout only: the
 * values are the simulation's own breakpoints joined by straight lines, which is exact for this model.
 */
import { useMemo, useState } from 'react';
import type { Mode } from '../../model/types';
import type { SimInputs, SimPoint, SimResult } from '../../sim';
import { fmtFixed, fmtQ } from '../lib/format';
import { useWidth } from './BetaEclipseChart';

const M = { l: 56, r: 14, t: 20 };
const SOC_H = 170;
const GAP = 34;
const STO_H = 110;
const BAND_GAP = 12;
const BAND_H = 11;
const AXIS_H = 26;
/** Modes are only drawn when they are wide enough to see. */
const MODE_BAND_MAX_SEC = 2.5 * 86400;
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function niceTicks(lo: number, hi: number, count: number): number[] {
  const raw = (hi - lo) / count;
  if (!(raw > 0) || !Number.isFinite(raw)) return [lo];
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((s) => s >= raw * 0.999) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-6; v += step) out.push(+v.toPrecision(12));
  return out;
}

/** Index of the last point at or before t. */
function indexAt(s: SimPoint[], t: number): number {
  let a = 0;
  let b = s.length - 1;
  while (a < b) {
    const m = (a + b + 1) >> 1;
    if (s[m].t <= t) a = m;
    else b = m - 1;
  }
  return a;
}

function valueAt(s: SimPoint[], t: number): SimPoint {
  const i = indexAt(s, t);
  const p = s[i];
  const q = s[Math.min(i + 1, s.length - 1)];
  const f = q.t > p.t ? Math.min(1, Math.max(0, (t - p.t) / (q.t - p.t))) : 0;
  return { ...p, t, soc: p.soc + f * (q.soc - p.soc), storedBits: p.storedBits + f * (q.storedBits - p.storedBits) };
}

interface Props {
  inputs: SimInputs;
  result: SimResult;
  /** Reference case, drawn in grey behind a what-if. */
  reference?: SimPoint[];
  modes: Mode[];
  from: number;
  to: number;
}

export function MissionSimChart({ inputs, result, reference, modes, from, to }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>(900);
  const [hover, setHover] = useState<number | null>(null);
  const series = result.series ?? [];
  const modeById = useMemo(() => new Map(modes.map((m) => [m.id, m])), [modes]);
  const t0ms = useMemo(() => Date.parse(inputs.timeline.startUtc), [inputs.timeline.startUtc]);

  const plotW = Math.max(200, width - M.l - M.r);
  const span = to - from;
  const x = (t: number) => M.l + ((t - from) / span) * plotW;
  const visible = <T extends { start: number; end: number }>(iv: T[]) => iv.filter((i) => i.end > from && i.start < to).map((i) => ({ ...i, start: Math.max(from, i.start), end: Math.min(to, i.end) }));

  /** Points inside the range plus interpolated ends. */
  const cut = (s: SimPoint[]) => (s.length ? [valueAt(s, from), ...s.filter((p) => p.t > from && p.t < to), valueAt(s, to)] : []);
  const pts = useMemo(() => cut(series), [series, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const refPts = useMemo(() => (reference ? cut(reference) : null), [reference, from, to]); // eslint-disable-line react-hooks/exhaustive-deps

  const limit = 1 - inputs.maxDod;
  const lowest = Math.min(limit, ...[...pts, ...(refPts ?? [])].map((p) => p.soc));
  const socMin = Math.max(0, Math.floor((lowest - 0.02) * 10) / 10);
  const socTicks = niceTicks(socMin, 1, 5);
  const yS = (v: number) => M.t + SOC_H - ((v - socMin) / (1 - socMin)) * SOC_H;

  const stoTop = M.t + SOC_H + GAP;
  const maxQ = pts.reduce((m, p) => Math.max(m, p.storedBits), 0);
  const capShown = inputs.storageBits !== null && inputs.storageBits > 0 && maxQ > 0.25 * inputs.storageBits;
  const qMax = (capShown ? Math.max(maxQ, inputs.storageBits!) : maxQ) * 1.05 || 1;
  const qTicks = maxQ > 0 ? niceTicks(0, qMax, 3) : [0];
  const yQ = (v: number) => stoTop + STO_H - (v / qMax) * STO_H;

  const passTop = stoTop + STO_H + BAND_GAP;
  const showModes = span <= MODE_BAND_MAX_SEC;
  const modeTop = passTop + BAND_H + 5;
  const axisTop = showModes ? modeTop + BAND_H : passTop + BAND_H;
  const H = axisTop + AXIS_H;

  const line = (p: SimPoint[], y: (v: SimPoint) => number) => p.map((q, i) => `${i ? 'L' : 'M'}${x(q.t).toFixed(1)},${y(q).toFixed(1)}`).join('');
  const socPath = line(pts, (p) => yS(p.soc));
  const stoPath = line(pts, (p) => yQ(p.storedBits));

  const eclipses = visible(inputs.timeline.eclipses);
  const contacts = visible(result.contacts ?? []);
  const failed = visible(result.failedPasses ?? []);

  const modeRuns = useMemo(() => {
    if (!showModes) return [];
    const out: { start: number; end: number; id: string }[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const last = out[out.length - 1];
      if (last && last.id === pts[i].modeId) last.end = pts[i + 1].t;
      else out.push({ start: pts[i].t, end: pts[i + 1].t, id: pts[i].modeId });
    }
    return out;
  }, [pts, showModes]);

  // Time ticks at whole UTC days or hours.
  const stepH = span > 20 * 86400 ? 24 * 7 : span > 2 * 86400 ? 24 : span > 86400 ? 6 : 3;
  const ticks: { t: number; label: string }[] = [];
  const stepMs = stepH * 3600e3;
  for (let ms = Math.ceil((t0ms + from * 1000) / stepMs) * stepMs; ms <= t0ms + to * 1000 + 1; ms += stepMs) {
    const d = new Date(ms);
    ticks.push({ t: (ms - t0ms) / 1000, label: stepH >= 24 || d.getUTCHours() === 0 ? `${d.getUTCDate()} ${MONTH[d.getUTCMonth()]}` : `${String(d.getUTCHours()).padStart(2, '0')}:00` });
  }

  const hp = hover !== null && pts.length ? valueAt(series, Math.min(to, Math.max(from, hover))) : null;
  const hx = hp ? x(hp.t) : 0;
  const hoverFailed = hp ? failed.find((p) => p.start <= hp.t && p.end > hp.t) : undefined;
  const hoverContact = hp ? contacts.some((p) => p.start <= hp.t && p.end > hp.t) : false;

  if (pts.length < 2) return <div ref={ref} />;

  return (
    <div ref={ref} className="sim-chart-wrap" data-testid="sim-chart">
      <svg className="chart" width={width} height={H} role="img" aria-label="Battery charge and stored data over the simulated window">
        {eclipses.map((e, i) => (
          <g key={i} data-testid="sim-eclipse">
            <rect x={x(e.start)} y={M.t} width={x(e.end) - x(e.start)} height={SOC_H} fill="var(--eclipse-shade)" />
            <rect x={x(e.start)} y={stoTop} width={x(e.end) - x(e.start)} height={STO_H} fill="var(--eclipse-shade)" />
          </g>
        ))}

        {/* battery */}
        {socTicks.map((v) => (
          <g key={v}>
            <line x1={M.l} x2={M.l + plotW} y1={yS(v)} y2={yS(v)} className="grid-line" />
            <text x={M.l - 8} y={yS(v) + 3.5} textAnchor="end">
              {fmtFixed(v * 100, 0)} %
            </text>
          </g>
        ))}
        <text x={M.l} y={M.t - 8} className="sim-panel-title">
          Battery charge
        </text>
        <line x1={M.l} x2={M.l + plotW} y1={yS(limit)} y2={yS(limit)} stroke="var(--fail)" strokeDasharray="4 3" opacity={0.8} />
        <text x={M.l + plotW - 4} y={yS(limit) + 12} textAnchor="end" className="sim-limit-label">
          Lowest allowed charge ({fmtFixed(limit * 100, 0)} %)
        </text>
        {refPts && <path d={line(refPts, (p) => yS(p.soc))} fill="none" stroke="var(--text-3)" strokeWidth={1} opacity={0.7} />}
        <path d={socPath} fill="none" stroke="var(--chart-2)" strokeWidth={span > 3 * 86400 ? 1.4 : 2} strokeLinejoin="round" />

        {/* storage */}
        {qTicks.map((v) => (
          <g key={v}>
            <line x1={M.l} x2={M.l + plotW} y1={yQ(v)} y2={yQ(v)} className="grid-line" />
            <text x={M.l - 8} y={yQ(v) + 3.5} textAnchor="end">
              {v === 0 ? '0' : fmtQ(v, 'bit')}
            </text>
          </g>
        ))}
        <text x={M.l} y={stoTop - 8} className="sim-panel-title">
          Data on board
        </text>
        {capShown && (
          <g>
            <line x1={M.l} x2={M.l + plotW} y1={yQ(inputs.storageBits!)} y2={yQ(inputs.storageBits!)} stroke="var(--fail)" strokeDasharray="4 3" opacity={0.8} />
            <text x={M.l + plotW - 4} y={yQ(inputs.storageBits!) + 12} textAnchor="end" className="sim-limit-label">
              Storage full ({fmtQ(inputs.storageBits, 'bit', 'GB')})
            </text>
          </g>
        )}
        {refPts && <path d={line(refPts, (p) => Math.max(stoTop, yQ(p.storedBits)))} fill="none" stroke="var(--text-3)" strokeWidth={1} opacity={0.7} />}
        <path d={`${stoPath}L${x(to).toFixed(1)},${yQ(0)}L${x(from).toFixed(1)},${yQ(0)}Z`} fill="var(--chart-1)" opacity={0.1} />
        <path d={stoPath} fill="none" stroke="var(--chart-1)" strokeWidth={span > 3 * 86400 ? 1.4 : 2} strokeLinejoin="round" />

        {/* passes and modes */}
        <text x={M.l - 8} y={passTop + 9} textAnchor="end">
          Passes
        </text>
        <line x1={M.l} x2={M.l + plotW} y1={passTop + BAND_H / 2} y2={passTop + BAND_H / 2} className="grid-line" />
        {contacts.map((c, i) => (
          <rect key={i} data-testid="sim-pass" x={x(c.start)} y={passTop} width={Math.max(1.5, x(c.end) - x(c.start))} height={BAND_H} rx={1} fill="var(--chart-5)" />
        ))}
        {failed.map((c, i) => (
          <rect key={i} data-testid="sim-pass-missed" x={x(c.start)} y={passTop - 2} width={Math.max(2, x(c.end) - x(c.start))} height={BAND_H + 4} rx={1} fill="var(--bg-elev)" stroke="var(--fail)" strokeWidth={1.2} />
        ))}
        {showModes && (
          <g data-testid="sim-mode-band">
            <text x={M.l - 8} y={modeTop + 9} textAnchor="end">
              Mode
            </text>
            {modeRuns.map((r, i) => (
              <rect key={i} x={x(r.start)} y={modeTop} width={Math.max(0.5, x(r.end) - x(r.start) - 0.5)} height={BAND_H} fill={modeById.get(r.id)?.color ?? 'var(--border-strong)'} opacity={0.9} />
            ))}
          </g>
        )}

        <line x1={M.l} x2={M.l + plotW} y1={axisTop + 5} y2={axisTop + 5} className="axis-line" />
        {ticks.map((k) => (
          <g key={k.t}>
            <line x1={x(k.t)} x2={x(k.t)} y1={axisTop + 5} y2={axisTop + 9} className="axis-line" />
            {x(k.t) > M.l + 8 && x(k.t) < M.l + plotW - 14 && (
              <text x={x(k.t)} y={axisTop + 20} textAnchor="middle">
                {k.label}
              </text>
            )}
          </g>
        ))}
        <text x={M.l - 8} y={axisTop + 20} textAnchor="end">
          UTC
        </text>

        {hp && (
          <g pointerEvents="none">
            <line x1={hx} x2={hx} y1={M.t} y2={axisTop} stroke="var(--text-2)" strokeDasharray="2 2" />
            <circle cx={hx} cy={yS(hp.soc)} r={4} fill="var(--chart-2)" stroke="var(--bg-elev)" strokeWidth={2} />
            <circle cx={hx} cy={yQ(hp.storedBits)} r={4} fill="var(--chart-1)" stroke="var(--bg-elev)" strokeWidth={2} />
          </g>
        )}
        <rect
          x={M.l}
          y={M.t}
          width={plotW}
          height={axisTop - M.t}
          fill="transparent"
          style={{ cursor: 'crosshair' }}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setHover(from + ((e.clientX - r.left) / r.width) * span);
          }}
          onMouseLeave={() => setHover(null)}
        />
      </svg>
      {hp && (
        <div className="sim-tip" style={hx + 250 > width ? { left: hx - 12, transform: 'translateX(-100%)' } : { left: hx + 12 }}>
          <div className="sim-tip-head num">{new Date(t0ms + hp.t * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC</div>
          <Row k="Battery charge" v={`${fmtFixed(hp.soc * 100, 1)} %`} />
          <Row k="Data on board" v={fmtQ(hp.storedBits, 'bit')} />
          <Row k="Load" v={fmtQ(hp.loadW, 'W', 'W')} />
          <Row k="Array output" v={fmtQ(hp.arrayW, 'W', 'W')} />
          <Row k="Mode" v={modeById.get(hp.modeId)?.name ?? 'None'} />
          <Row k="Light" v={hp.sunlit ? 'Sunlit' : 'Eclipse'} />
          <Row k="Ground pass" v={hp.downlink ? 'Downlinking' : hoverFailed ? 'Missed' : hoverContact ? 'In view, no downlink' : 'None'} />
        </div>
      )}
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="sim-tip-row">
      <span>{k}</span>
      <span className="num">{v}</span>
    </div>
  );
}
