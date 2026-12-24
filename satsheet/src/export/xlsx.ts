/**
 * XLSX renderer: ReportModel → sheet rows (pure, testable) → workbook (write-excel-file).
 * Uses the "universal-single-thread" entry so it works identically in the browser and in Node tests.
 */
import type { ReportContext } from '../model/types';
import { excelFormat, fmtDateTime, STATUS_COLORS } from './format';
import { buildReportModel, GENERATOR, requirementCounts, reviewMeta, type Cell, type Column, type ReportModel, type Section } from './shape';
import { buildComparisonModel } from './comparison';

/** Minimal local mirror of write-excel-file's cell object (kept structural to avoid type coupling). */
export interface XlsxCell {
  value?: string | number;
  type?: StringConstructor | NumberConstructor;
  format?: string;
  fontWeight?: 'bold';
  fontStyle?: 'italic';
  fontSize?: number;
  textColor?: string;
  backgroundColor?: string;
  align?: 'left' | 'center' | 'right';
  indent?: number;
  wrap?: boolean;
  bottomBorderStyle?: 'thin';
  bottomBorderColor?: string;
}
export type XlsxRow = (XlsxCell | null)[];

export interface XlsxSheet {
  sheet: string;
  data: XlsxRow[];
  columns: { width: number }[];
}

const HEADER_FILL = '#DDE3EA';
const TITLE_COLOR = '#1F3A5F';

function toXlsxCell(c: Cell, col: Column | undefined): XlsxCell | null {
  const out: XlsxCell = {};
  if (c.v === null) {
    if (!c.status) return null;
  } else if (c.num !== undefined) {
    out.value = c.num;
    out.type = Number;
  } else if (typeof c.v === 'number') {
    out.value = c.v;
    out.type = Number;
    out.format = excelFormat(c.decimals ?? col?.decimals ?? 2);
  } else {
    out.value = c.v;
    out.type = String;
  }
  if (c.bold) out.fontWeight = 'bold';
  if (c.italic) out.fontStyle = 'italic';
  if (c.indent) out.indent = c.indent;
  const align = col?.align ?? (typeof c.v === 'number' ? 'right' : undefined);
  if (align) out.align = align;
  if (c.status) {
    const sc = STATUS_COLORS[c.status];
    out.backgroundColor = '#' + sc.fill;
    out.textColor = '#' + sc.text;
  }
  return out;
}

const text = (value: string, extra: Partial<XlsxCell> = {}): XlsxCell => ({ value, type: String, ...extra });

/** Pure: lay out one report section as sheet rows + column widths. */
export function sectionToSheet(section: Section, model: ReportModel): XlsxSheet {
  const data: XlsxRow[] = [];
  const widths: number[] = [];
  const fit = (i: number, w: number) => {
    widths[i] = Math.max(widths[i] ?? 8, Math.min(70, Math.ceil(w)));
  };

  data.push([text(section.title, { fontWeight: 'bold', fontSize: 14, textColor: TITLE_COLOR })]);
  data.push([
    text(`${model.projectName} · ${model.title} · ${model.review.documentId}${model.review.revision ? ' Rev ' + model.review.revision : ''} · generated ${fmtDateTime(model.generatedAt)} · ${GENERATOR} v${model.appVersion}`, {
      fontStyle: 'italic',
      textColor: '#595959',
    }),
  ]);
  data.push([]);

  for (const p of section.paragraphs ?? []) {
    data.push([text(p, { fontStyle: 'italic' })]);
    data.push([]);
  }

  for (const table of section.tables) {
    if (table.title) data.push([text(table.title, { fontWeight: 'bold', fontSize: 12 })]);
    data.push(
      table.columns.map((c) =>
        text(c.header, {
          fontWeight: 'bold',
          backgroundColor: HEADER_FILL,
          bottomBorderStyle: 'thin',
          bottomBorderColor: '#8496B0',
          align: c.align,
          wrap: true,
        }),
      ),
    );
    table.columns.forEach((c, i) => fit(i, Math.max(c.width ?? 0, Math.min(c.header.length + 2, 24))));
    for (const row of table.rows) {
      data.push(row.map((c, i) => toXlsxCell(c, table.columns[i])));
      row.forEach((c, i) => {
        if (typeof c.v === 'string') fit(i, Math.min(c.v.length + 2 + (c.indent ?? 0) * 2, table.columns[i]?.width ?? 40));
        else if (typeof c.v === 'number') fit(i, 12);
      });
    }
    if (table.note) data.push([text(table.note, { fontStyle: 'italic', textColor: '#595959' })]);
    data.push([]);
  }
  // Title rows should not force column A to be enormous: column widths come from tables only.
  return { sheet: section.sheetName, data, columns: widths.map((w) => ({ width: w ?? 10 })) };
}

/** Pure: all sheets for a report context. */
export function buildWorkbookSheets(ctx: ReportContext): XlsxSheet[] {
  const model = buildReportModel(ctx);
  return model.sections.map((s) => sectionToSheet(s, model));
}

/** Pure: sheets for the standalone design change report. */
export function buildComparisonSheets(ctx: ReportContext): XlsxSheet[] {
  const model = buildComparisonModel(ctx, { review: reviewMeta(ctx), requirementCounts: requirementCounts(ctx) });
  return model.sections.map((s) => sectionToSheet(s, model));
}

async function writeSheets(list: XlsxSheet[]): Promise<ArrayBuffer> {
  const { default: writeXlsxFile } = await import('write-excel-file/universal-single-thread');
  const sheets = list.map((s) => ({
    sheet: s.sheet,
    data: s.data as any,
    columns: s.columns,
    stickyRowsCount: 0,
  }));
  return writeXlsxFile(sheets as any).toArrayBuffer();
}

/** Render the review-pack workbook to bytes (works in browser and Node). */
export async function renderWorkbook(ctx: ReportContext): Promise<ArrayBuffer> {
  return writeSheets(buildWorkbookSheets(ctx));
}

/** Render the design change report workbook to bytes. */
export async function renderComparisonWorkbook(ctx: ReportContext): Promise<ArrayBuffer> {
  return writeSheets(buildComparisonSheets(ctx));
}

/** Any stand-alone report model (e.g. the licensing annex) as a workbook, one sheet per section. */
export async function renderModelWorkbook(model: ReportModel): Promise<ArrayBuffer> {
  return writeSheets(model.sections.map((s) => sectionToSheet(s, model)));
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
