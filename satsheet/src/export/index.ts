/**
 * EXPORT PUBLIC API (contract). Browser-side; also runs in Node (tests).
 *
 *   const blob = await exportWorkbook(ctx);            // .xlsx Blob
 *   const pdf  = await exportPdf(ctx);                 // .pdf Blob
 *   const name = suggestFilename(ctx.project, 'xlsx', ctx.generatedAt);
 *
 * The heavy libraries (write-excel-file, jsPDF, jspdf-autotable) are loaded with dynamic
 * import() so they are code-split out of the main bundle.
 */
import type { ReportContext } from '../model/types';
import { renderComparisonPdf, renderModelPdf, renderPdf } from './pdf';
import type { ReportModel } from './report-model';
import { renderComparisonWorkbook, renderModelWorkbook, renderWorkbook, XLSX_MIME } from './xlsx';

/** XLSX workbook: Summary, Mass, Power by mode, Power balance, Data, [Thermal], Orbit, Passes, [Imaging targets, Lifetime, Delta-v], Link budgets, [Trade studies, Changes], Requirements, Parameters, Provenance, [Verification]. */
export async function exportWorkbook(ctx: ReportContext): Promise<Blob> {
  const bytes = await renderWorkbook(ctx);
  return new Blob([bytes], { type: XLSX_MIME });
}

/** PDF design-review pack with the same content, version-stamped. */
export async function exportPdf(ctx: ReportContext): Promise<Blob> {
  const bytes = await renderPdf(ctx);
  return new Blob([bytes], { type: 'application/pdf' });
}

/**
 * Standalone "Design change report (<baseline> → <phase>)" PDF (2–4 pages) from ctx.comparison.
 * Throws if ctx.comparison is missing.
 */
export async function exportComparisonPdf(ctx: ReportContext): Promise<Blob> {
  const bytes = await renderComparisonPdf(ctx);
  return new Blob([bytes], { type: 'application/pdf' });
}

/** Design change report as XLSX (Summary, Key metrics, Requirements, Input changes, All changed values). */
export async function exportComparisonXlsx(ctx: ReportContext): Promise<Blob> {
  const bytes = await renderComparisonWorkbook(ctx);
  return new Blob([bytes], { type: XLSX_MIME });
}

/** Stand-alone report model (licensing annex) as a PDF or XLSX Blob. */
export async function exportModel(kind: 'pdf' | 'xlsx', model: ReportModel, kicker: string): Promise<Blob> {
  return kind === 'pdf' ? new Blob([await renderModelPdf(model, kicker)], { type: 'application/pdf' }) : new Blob([await renderModelWorkbook(model)], { type: XLSX_MIME });
}

export { suggestFilename } from './format';
export { comparisonTitle } from './comparison';
export { buildReportModel, buildKpis } from './shape';
export type { ReportModel, Section, Table, Cell, Column, Kpi } from './shape';
export { renderWorkbook, renderComparisonWorkbook, buildWorkbookSheets, buildComparisonSheets, XLSX_MIME } from './xlsx';
export { renderPdf, renderComparisonPdf } from './pdf';
