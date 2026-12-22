/**
 * Display formatting. All unit maths is delegated to the engine (formatQuantity / convertFromSI);
 * these wrappers only add graceful fallbacks so the UI never crashes on a formatting call.
 */
import { convertFromSI, formatQuantity } from '../../engine';

export function fmtQ(si: number | null | undefined, siUnit: string, displayUnit?: string, digits?: number): string {
  if (si === null || si === undefined || Number.isNaN(si)) return '—';
  try {
    return formatQuantity(si, siUnit, displayUnit, digits);
  } catch {
    return `${fmtNum(si, digits ?? 4)}${siUnit ? ' ' + siUnit : ''}`;
  }
}

/** Number only (no unit) converted to displayUnit. */
export function fmtIn(si: number | null | undefined, siUnit: string, displayUnit: string, digits = 3): string {
  if (si === null || si === undefined || Number.isNaN(si)) return '—';
  try {
    return fmtNum(convertFromSI(si, siUnit, displayUnit), digits);
  } catch {
    return fmtNum(si, digits);
  }
}

export function toDisplay(si: number, siUnit: string, displayUnit: string): number {
  try {
    return convertFromSI(si, siUnit, displayUnit);
  } catch {
    return si;
  }
}

/** Plain number with sensible precision: max `digits` significant-ish decimals, thousands separators. */
export function fmtNum(x: number | null | undefined, digits = 3): string {
  if (x === null || x === undefined || Number.isNaN(x)) return '—';
  if (!Number.isFinite(x)) return x > 0 ? '∞' : '−∞';
  const ax = Math.abs(x);
  let decimals: number;
  if (ax === 0) decimals = 0;
  else if (ax >= 1000) decimals = 0;
  else if (ax >= 100) decimals = Math.max(0, digits - 3);
  else if (ax >= 10) decimals = Math.max(0, digits - 2);
  else if (ax >= 1) decimals = Math.max(0, digits - 1);
  else decimals = Math.min(6, Math.max(digits, Math.ceil(-Math.log10(ax)) + digits - 1));
  const s = x.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: decimals });
  return s.replace('-', '−');
}

/** Fixed decimals, minus sign typographic. */
export function fmtFixed(x: number | null | undefined, decimals = 1): string {
  if (x === null || x === undefined || Number.isNaN(x)) return '—';
  if (!Number.isFinite(x)) return x > 0 ? '∞' : '−∞';
  return x.toFixed(decimals).replace('-', '−');
}

/** Signed fixed: +3.2 / −1.0 */
export function fmtSigned(x: number | null | undefined, decimals = 1): string {
  if (x === null || x === undefined || Number.isNaN(x)) return '—';
  const s = fmtFixed(x, decimals);
  return x > 0 ? '+' + s : s;
}

/** Percent given as percent number (e.g. 12.3 → "12.3 %"). */
export function fmtPct(pct: number | null | undefined, decimals = 1): string {
  if (pct === null || pct === undefined || Number.isNaN(pct)) return '—';
  return `${fmtFixed(pct, decimals)} %`;
}

/** Percent given as fraction (0.123 → "12.3 %"). */
export function fmtFrac(f: number | null | undefined, decimals = 1): string {
  if (f === null || f === undefined || Number.isNaN(f)) return '—';
  return fmtPct(f * 100, decimals);
}

export function fmtUtc(iso: string | undefined | null, withSeconds = false): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const s = d.toISOString().replace('T', ' ');
  return withSeconds ? s.slice(0, 19) : s.slice(0, 16);
}

export function fmtLocal(iso: string | undefined | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
}

export function fmtDuration(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || Number.isNaN(sec)) return '—';
  const total = Math.round(sec);
  const m = Math.floor(total / 60);
  const s = total - m * 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `${h} h ${String(m - h * 60).padStart(2, '0')} min`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function timeAgo(ms: number, now = Date.now()): string {
  const d = Math.max(0, now - ms) / 1000;
  if (d < 5) return 'just now';
  if (d < 60) return `${Math.floor(d)} s ago`;
  if (d < 3600) return `${Math.floor(d / 60)} min ago`;
  if (d < 86400) return `${Math.floor(d / 3600)} h ago`;
  return new Date(ms).toLocaleDateString();
}
