/**
 * Horizontal bars comparing data generated vs downlink capacity per day (one shared axis, same unit).
 * Pure presentation: values are SI bits/day computed by the engine; labels are pre-formatted by the caller.
 */
import { useLayoutEffect, useRef, useState } from 'react';

export interface DataBar {
  key: string;
  label: string;
  value: number;
  valueLabel: string;
  color: string;
  note?: string;
}

export function DataBars({ bars }: { bars: DataBar[] }) {
  const [hover, setHover] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(560);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(240, el.clientWidth)));
    ro.observe(el);
    setWidth(Math.max(240, el.clientWidth));
    return () => ro.disconnect();
  }, []);
  const finite = bars.filter((b) => Number.isFinite(b.value) && b.value >= 0);
  const max = Math.max(1e-12, ...finite.map((b) => b.value));
  const labelW = 132;
  const valueW = 96;
  const barH = 22;
  const gap = 16;
  const top = 6;
  const plotW = Math.max(60, width - labelW - valueW);
  const height = top + bars.length * (barH + gap) - gap + 22;
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return (
    <div ref={ref} style={{ width: '100%' }}>
    <svg className="chart data-bars" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Data generated versus downlink capacity per day">
      {ticks.map((t) => (
        <line key={t} className="grid-line" x1={labelW + t * plotW} x2={labelW + t * plotW} y1={top - 4} y2={height - 18} />
      ))}
      {bars.map((b, i) => {
        const y = top + i * (barH + gap);
        const ok = Number.isFinite(b.value) && b.value >= 0;
        const w = ok ? Math.max(b.value > 0 ? 4 : 0, (b.value / max) * plotW) : 0;
        return (
          <g key={b.key} onMouseEnter={() => setHover(b.key)} onMouseLeave={() => setHover(null)}>
            <title>{`${b.label}: ${b.valueLabel}${b.note ? `\n${b.note}` : ''}`}</title>
            <rect x={0} y={y - gap / 2} width={width} height={barH + gap} fill="transparent" />
            <text x={labelW - 10} y={y + barH / 2 + 4} textAnchor="end" style={{ fill: 'var(--text-2)', fontSize: 12.5 }}>
              {b.label}
            </text>
            <rect x={labelW} y={y} width={plotW} height={barH} rx={4} fill="var(--bg-sunken)" />
            {w > 0 && <rect x={labelW} y={y} width={w} height={barH} rx={4} fill={b.color} opacity={hover && hover !== b.key ? 0.55 : 1} />}
            <text x={labelW + plotW + 10} y={y + barH / 2 + 4} style={{ fill: 'var(--text)', fontSize: 12, fontFamily: 'var(--font-mono)' }}>
              {b.valueLabel}
            </text>
          </g>
        );
      })}
      <text x={labelW} y={height - 4} style={{ fontSize: 10.5 }}>
        0
      </text>
      <text x={labelW + plotW} y={height - 4} textAnchor="end" style={{ fontSize: 10.5 }}>
        per day
      </text>
    </svg>
    </div>
  );
}
