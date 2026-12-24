/**
 * Small, self-contained display helpers for exports (deliberately not coupled to the engine).
 * Values in the report model are already converted to display units; these helpers only
 * turn numbers into text for the PDF and pick display units for SI values.
 */
import type { CheckStatus, Project } from '../model/types';

/** Format a number with fixed decimals and thousands separators; '—' for null/NaN. */
export function fmtNumber(v: number | null | undefined, decimals = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '-';
  const fixed = Math.abs(v) < 0.5 * 10 ** -decimals ? (0).toFixed(decimals) : v.toFixed(decimals);
  const [int, frac] = fixed.split('.');
  const sign = int.startsWith('-') ? '-' : '';
  const digits = sign ? int.slice(1) : int;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return sign + grouped + (frac !== undefined ? '.' + frac : '');
}

/** Excel number format for a given number of decimals, e.g. 2 → "#,##0.00". */
export function excelFormat(decimals: number): string {
  return decimals > 0 ? `#,##0.${'0'.repeat(decimals)}` : '#,##0';
}

export interface DisplayValue {
  value: number;
  unit: string;
  decimals: number;
}

/**
 * Choose a readable display unit for an SI value (used for requirement left/right values
 * and parameters, whose units vary). Unknown units are passed through unchanged.
 */
export function toDisplay(si: number, siUnit: string | undefined): DisplayValue {
  const u = (siUnit ?? '').trim();
  const a = Math.abs(si);
  switch (u) {
    case 'kg':
      return a !== 0 && a < 1 ? { value: si * 1000, unit: 'g', decimals: 1 } : { value: si, unit: 'kg', decimals: 3 };
    case 'W':
      return a !== 0 && a < 0.1 ? { value: si * 1000, unit: 'mW', decimals: 1 } : { value: si, unit: 'W', decimals: 2 };
    case 'J':
    case 'W*s':
    case 'W s':
      return { value: si / 3600, unit: 'Wh', decimals: 2 };
    case 'bit/s':
      if (a >= 1e6) return { value: si / 1e6, unit: 'Mbit/s', decimals: 2 };
      if (a >= 1e3) return { value: si / 1e3, unit: 'kbit/s', decimals: 2 };
      return { value: si, unit: 'bit/s', decimals: 0 };
    case 'bit':
      if (a >= 8e9) return { value: si / 8e9, unit: 'GB', decimals: 2 };
      if (a >= 8e6) return { value: si / 8e6, unit: 'MB', decimals: 2 };
      if (a >= 1e3) return { value: si / 1e3, unit: 'kbit', decimals: 1 };
      return { value: si, unit: 'bit', decimals: 0 };
    case 'm':
      if (a !== 0 && a < 1e-3) return { value: si * 1e6, unit: '\u00b5m', decimals: 2 };
      if (a !== 0 && a < 0.1) return { value: si * 1e3, unit: 'mm', decimals: 2 };
      return a >= 1000 ? { value: si / 1000, unit: 'km', decimals: 1 } : { value: si, unit: 'm', decimals: 3 };
    case 's':
      if (a >= 86400) return { value: si / 86400, unit: 'd', decimals: 2 };
      if (a >= 3600) return { value: si / 3600, unit: 'h', decimals: 2 };
      if (a >= 60) return { value: si / 60, unit: 'min', decimals: 1 };
      return { value: si, unit: 's', decimals: 1 };
    case 'rad':
      return { value: (si * 180) / Math.PI, unit: 'deg', decimals: 2 };
    case 'm^2':
      return { value: si, unit: 'm^2', decimals: 4 };
    case '':
    case '1':
      return { value: si, unit: '', decimals: a !== 0 && a < 1 ? 4 : 3 };
    default:
      return { value: si, unit: u, decimals: a !== 0 && a < 1 ? 4 : 2 };
  }
}

export function fmtDisplay(si: number | undefined | null, siUnit: string | undefined): string {
  if (si === undefined || si === null || !Number.isFinite(si)) return '-';
  const d = toDisplay(si, siUnit);
  return fmtNumber(d.value, d.decimals) + (d.unit ? ' ' + d.unit : '');
}

/** "2026-12-21 14:05 UTC" from an ISO string (no clock access). */
export function fmtDateTime(iso: string | undefined | null): string {
  if (!iso) return '-';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
}

export function fmtDate(iso: string | undefined | null): string {
  const s = fmtDateTime(iso);
  return s.length >= 10 && /^\d{4}-/.test(s) ? s.slice(0, 10) : s;
}

export const STATUS_LABEL: Record<CheckStatus, string> = {
  pass: 'PASS',
  warn: 'WARN',
  fail: 'FAIL',
  error: 'ERROR',
  unchecked: 'UNCHECKED',
};

/** Fill / text colours per status (hex, no '#'), shared by XLSX and PDF. */
export const STATUS_COLORS: Record<CheckStatus, { fill: string; text: string }> = {
  pass: { fill: 'C6EFCE', text: '006100' },
  warn: { fill: 'FFEB9C', text: '9C5700' },
  fail: { fill: 'FFC7CE', text: '9C0006' },
  error: { fill: 'E7E6E6', text: '595959' },
  unchecked: { fill: 'EDEDED', text: '595959' },
};

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/**
 * Make text safe for jsPDF's built-in (WinAnsi) fonts: replace common Unicode symbols with
 * ASCII/Latin-1 equivalents and drop anything else outside Latin-1.
 */
export function pdfSafe(s: string): string {
  return s
    .replace(/\u0394\u03bb/g, 'delta-lambda')
    .replace(/[\u2070\u00b9\u00b2\u00b3\u2074-\u2079\u207a\u207b]+/g, (c) => (/^[\u00b2\u00b3]$/.test(c) ? c : `^${c.normalize('NFKC')}`)) // 10⁻⁶ → 10^-6; Latin-1 has ² and ³
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\u2260/g, '!=')
    .replace(/\u00d7/g, 'x')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\u03c0/g, 'pi')
    .replace(/\u03b1/g, 'alpha')
    .replace(/\u03c3/g, 'sigma')
    .replace(/\u03b8/g, 'theta')
    .replace(/\u03c1/g, 'rho')
    .replace(/\u03bc/g, '\u00b5')
    .replace(/\u03c6/g, 'phi')
    .replace(/\u03c9/g, 'omega')
    .replace(/\u03a9/g, 'Omega')
    .replace(/\u2211|\u03a3/g, 'Sum ')
    .replace(/[\u2080-\u2089]/g, (c) => c.normalize('NFKC'))
    .replace(/\u03b5/g, 'e')
    .replace(/\u03bb/g, 'lambda')
    .replace(/\u03b7/g, 'eta')
    .replace(/\u03b2/g, 'beta')
    .replace(/\u03c4/g, 'tau')
    .replace(/\u221a/g, 'sqrt')
    .replace(/\u0394v/g, 'delta-v')
    .replace(/\u0394/g, 'Delta')
    .replace(/\u2192/g, '->')
    .replace(/\u2248/g, '~')
    .replace(/[\u2022\u00b7]/g, '\u00b7')
    .replace(/[^\u0000-\u00ff]/g, '?');
}

/** Lowercase, filesystem-safe slug. */
export function fileSlug(s: string): string {
  const slug = s
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[øØ]/g, 'o')
    .replace(/[æÆ]/g, 'ae')
    .replace(/ß/g, 'ss')
    .replace(/[łŁ]/g, 'l')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'satsheet';
}

/**
 * Suggested download filename, e.g. "pulse-a_design-review_2026-12-21.xlsx".
 * `generatedAt` (ISO) gives the date; there is no clock access here.
 */
export function suggestFilename(
  project: Pick<Project, 'name'>,
  ext: 'xlsx' | 'pdf' | string,
  generatedAt?: string,
  kind: 'design-review' | 'change-report' = 'design-review',
): string {
  const date = generatedAt ? fmtDate(generatedAt) : '';
  const datePart = /^\d{4}-\d{2}-\d{2}$/.test(date) ? `_${date}` : '';
  return `${fileSlug(project.name)}_${kind}${datePart}.${ext.replace(/^\./, '')}`;
}
