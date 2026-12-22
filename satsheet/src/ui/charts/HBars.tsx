/** Horizontal bar list (label · bar · value) — used for mass breakdown. */
import type { ReactNode } from 'react';

export interface HBar {
  key: string;
  label: string;
  value: number;
  /** optional second (lighter) value drawn behind, e.g. MEV behind CBE */
  value2?: number;
  text: ReactNode;
  color?: string;
  onClick?: () => void;
}

export function HBars({ bars, max }: { bars: HBar[]; max?: number }) {
  const m = max ?? Math.max(1e-12, ...bars.map((b) => Math.max(b.value, b.value2 ?? 0)));
  return (
    <div className="hbars">
      {bars.map((b) => (
        <div key={b.key} className={`hbar ${b.onClick ? 'clickable' : ''}`} onClick={b.onClick} role={b.onClick ? 'button' : undefined}>
          <div className="hbar-label" title={b.label}>
            {b.label}
          </div>
          <div className="hbar-track">
            {b.value2 !== undefined && <div className="hbar-fill2" style={{ width: `${(b.value2 / m) * 100}%`, background: b.color }} />}
            <div className="hbar-fill" style={{ width: `${(b.value / m) * 100}%`, background: b.color }} />
          </div>
          <div className="hbar-val num">{b.text}</div>
        </div>
      ))}
    </div>
  );
}
