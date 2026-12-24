/**
 * Renderer-neutral report model (sections → tables → cells, charts) and the small cell helpers
 * used by all section builders. Pure, no I/O.
 */
import type { CheckStatus } from '../model/types';
import { STATUS_LABEL } from './format';

export const GENERATOR = 'Satsheet';
export const LINK_MARGIN_GUIDELINE_DB = 3;

/* ------------------------------------------------------------------ */
/* Model                                                               */
/* ------------------------------------------------------------------ */

export type CellValue = string | number | null;

export interface Cell {
  v: CellValue;
  /** Full-precision number behind a text value: written to Excel as a General-format number. */
  num?: number;
  /** Decimals for numbers (overrides the column default). */
  decimals?: number;
  status?: CheckStatus;
  bold?: boolean;
  italic?: boolean;
  /** Indent level (tree depth). */
  indent?: number;
}

export interface Column {
  header: string;
  /** Default decimals for numeric cells in this column. */
  decimals?: number;
  align?: 'left' | 'right' | 'center';
  /** Preferred width in characters (XLSX) — a hint. */
  width?: number;
}

export interface Table {
  id: string;
  title?: string;
  columns: Column[];
  rows: Cell[][];
  /** Small print under the table. */
  note?: string;
  /** Leave this table out of the PDF (long data tables). */
  pdf?: boolean;
  /** In the PDF show at most this many rows (with a "first N of M" note). */
  pdfMaxRows?: number;
  /** Narrow key/value table: the PDF draws it at reduced width. */
  compact?: boolean;
}

export interface Section {
  id: string;
  /** Excel sheet name (≤ 31 chars, no []:*?/\). */
  sheetName: string;
  title: string;
  tables: Table[];
  paragraphs?: string[];
  /** Vector charts (PDF only; the XLSX carries the underlying data tables). */
  charts?: ChartSpec[];
}

/** Renderer-neutral line chart. */
export interface ChartSpec {
  id: string;
  title: string;
  xLabel: string;
  yLabel: string;
  series: { name: string; color: string; points: Array<[number, number]>; step?: boolean; dashed?: boolean }[];
  /** Shaded x-ranges (e.g. eclipse, feasible region). */
  bands?: { x0: number; x1: number; color: string; label?: string }[];
  hLines?: { y: number; label: string; color: string }[];
  vLines?: { x: number; label: string; color: string }[];
  xMin?: number;
  xMax?: number;
  yMin?: number;
  yMax?: number;
  /** Half-width chart (two side by side in the PDF). */
  half?: boolean;
}

export interface ReviewMeta {
  phase?: string;
  documentId: string;
  revision?: string;
  author?: string;
  organisation?: string;
}

export interface Kpi {
  id: string;
  label: string;
  value: number | null;
  unit: string;
  decimals: number;
  status?: CheckStatus;
  detail?: string;
}

export interface ReportModel {
  title: string;
  projectName: string;
  projectDescription?: string;
  generatedAt: string;
  appVersion: string;
  kpis: Kpi[];
  requirementCounts: Record<CheckStatus, number>;
  sections: Section[];
  review: ReviewMeta;
}

/* ------------------------------------------------------------------ */
/* Cell helpers                                                        */
/* ------------------------------------------------------------------ */

export function cell(v: CellValue | undefined, opts: Omit<Cell, 'v'> = {}): Cell {
  const value = v === undefined ? null : typeof v === 'number' && !Number.isFinite(v) ? null : v;
  return { v: value, ...opts };
}

export const n = (v: number | null | undefined, decimals?: number, opts: Omit<Cell, 'v' | 'decimals'> = {}): Cell =>
  cell(v ?? null, decimals === undefined ? opts : { ...opts, decimals });
export const t = (v: string | null | undefined, opts: Omit<Cell, 'v'> = {}): Cell => cell(v ?? null, opts);
export const statusCell = (s: CheckStatus, text = STATUS_LABEL[s]): Cell => ({ v: text, status: s, bold: true });

/** Key/value/unit table. */
export function kvTable(id: string, title: string | undefined, rows: Array<[string, Cell, string?]>, note?: string): Table {
  // Right-align the value column only when it holds numbers (text values read better left-aligned).
  const numeric = rows.every(([, v]) => typeof v.v === 'number' || v.v === null || v.status !== undefined);
  return {
    id,
    title,
    compact: true,
    columns: [
      { header: 'Quantity', width: 38 },
      { header: 'Value', align: numeric ? 'right' : 'left', width: 16 },
      { header: 'Unit', width: 12 },
    ],
    rows: rows.map(([label, value, unit]) => [t(label), value, t(unit ?? '')]),
    note,
  };
}

export function warningsTable(id: string, warnings: string[] | undefined): Table[] {
  if (!warnings || warnings.length === 0) return [];
  return [
    {
      id,
      title: 'Warnings',
      columns: [{ header: 'Warning', width: 100 }],
      rows: warnings.map((w) => [t(w, { status: 'warn' })]),
    },
  ];
}

export const pct = (fraction: number | undefined | null) =>
  fraction === undefined || fraction === null || !Number.isFinite(fraction) ? null : fraction * 100;

export function sheetName(s: string): string {
  return s.replace(/[\[\]:*?/\\]/g, ' ').slice(0, 31);
}
