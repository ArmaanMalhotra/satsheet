/**
 * PDF renderer: ReportModel → A4 portrait design-review pack (jsPDF + jspdf-autotable).
 * Layout: cover · executive summary (KPI boxes) · requirements · budgets · orbit · links ·
 * parameters · provenance; header and "Page i of N" footer on every page.
 */
import type { ReportContext } from '../model/types';
import { fmtDate, fmtDateTime, fmtNumber, hexToRgb, pdfSafe, STATUS_COLORS, STATUS_LABEL } from './format';
import { buildReportModel, cellText, GENERATOR, requirementCounts, reviewMeta, type ChartSpec, type Kpi, type ReportModel, type Section, type Table } from './shape';
import { buildComparisonModel } from './comparison';
import { drawChart } from './pdf-chart';

const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 15;
const CONTENT_W = PAGE_W - 2 * MARGIN;
const NAVY: [number, number, number] = [31, 58, 95];
const GREY: [number, number, number] = [89, 89, 89];
const LIGHT: [number, number, number] = [221, 227, 234];

/** Order of sections in the PDF (requirements right after the executive summary). */
export const PDF_SECTION_ORDER = [
  'summary',
  'requirements',
  'closeout',
  'launch',
  'mass',
  'massprops',
  'power_modes',
  'power_balance',
  'data',
  'simulation',
  'payload',
  'thermal',
  'orbit',
  'passes',
  'targets',
  'lifetime',
  'deltav',
  'pointing',
  'links',
  'trades',
  'changes',
  'parameters',
  'provenance',
  'verification',
];

/** Sections that start on a new page. */
export const NEW_PAGE_SECTIONS = new Set(['summary', 'requirements', 'launch', 'simulation', 'mass', 'massprops', 'pointing', 'power_modes', 'payload', 'thermal', 'orbit', 'lifetime', 'links', 'trades', 'changes', 'provenance', 'verification']);

/** Sections numbered as appendices (letters) rather than chapters. */
export const APPENDIX_SECTIONS = new Set(['verification']);

export function orderSectionsForPdf(model: ReportModel): Section[] {
  const byId = new Map(model.sections.map((s) => [s.id, s]));
  const ordered = PDF_SECTION_ORDER.map((id) => byId.get(id)).filter((s): s is Section => !!s);
  for (const s of model.sections) if (!PDF_SECTION_ORDER.includes(s.id)) ordered.push(s);
  return ordered;
}

/** Pure: autotable head/body for a table, with status colouring, indentation and row limit. */
export function tableToAutoTable(table: Table): { head: any[][]; body: any[][]; columnStyles: Record<number, any>; truncatedNote?: string } {
  const limit = table.pdfMaxRows;
  const rows = limit !== undefined && table.rows.length > limit ? table.rows.slice(0, limit) : table.rows;
  const head = [table.columns.map((c) => ({ content: pdfSafe(c.header), styles: { halign: c.align ?? 'left' } }))];
  const body = rows.map((row) =>
    row.map((c, i) => {
      const col = table.columns[i];
      const styles: Record<string, unknown> = {};
      if (c.bold) styles.fontStyle = 'bold';
      if (c.italic) styles.fontStyle = c.bold ? 'bolditalic' : 'italic';
      if (c.indent) styles.cellPadding = { top: 1.2, bottom: 1.2, right: 1.5, left: 1.5 + 3.5 * c.indent };
      if (c.status) {
        const sc = STATUS_COLORS[c.status];
        styles.fillColor = hexToRgb(sc.fill);
        styles.textColor = hexToRgb(sc.text);
      }
      return { content: pdfSafe(cellText(c, col)), styles };
    }),
  );
  const columnStyles: Record<number, any> = {};
  table.columns.forEach((c, i) => {
    columnStyles[i] = { halign: c.align ?? 'left' };
  });
  // A long value (a vector, a source note) otherwise squeezes the label column to one word per line.
  if (table.compact && columnStyles[0]) columnStyles[0].cellWidth = 58;
  const truncatedNote =
    limit !== undefined && table.rows.length > limit
      ? `First ${limit} of ${table.rows.length} rows shown; the spreadsheet export contains all rows.`
      : undefined;
  return { head, body, columnStyles, truncatedNote };
}

type Doc = any;

function lastY(doc: Doc, fallback: number): number {
  return doc.lastAutoTable?.finalY ?? fallback;
}

function ensureSpace(doc: Doc, y: number, needed: number): number {
  if (y + needed > PAGE_H - 20) {
    doc.addPage();
    return 22;
  }
  return y;
}

/** Document identifier printed on the cover and in the header (from the report model). */
export function documentId(model: Pick<ReportModel, 'review'>): string {
  return model.review.documentId;
}

const PHASE_NAMES: Record<string, string> = {
  SRR: 'System Requirements Review',
  PDR: 'Preliminary Design Review',
  CDR: 'Critical Design Review',
  FRR: 'Flight Readiness Review',
};

function drawCover(doc: Doc, model: ReportModel, autoTable: (d: Doc, o: any) => void): void {
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, PAGE_W, 100, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(pdfSafe(GENERATOR.toUpperCase()), MARGIN, 28);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(26);
  const nameLines = doc.splitTextToSize(pdfSafe(model.projectName), CONTENT_W).slice(0, 3);
  doc.text(nameLines, MARGIN, 50);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(16);
  const subY = 50 + nameLines.length * 10.5 + 3;
  doc.text(pdfSafe(model.title), MARGIN, subY);
  doc.setFontSize(10);
  doc.text(pdfSafe('System budgets, requirements compliance and analysis results for design reviews'), MARGIN, subY + 7);
  if (model.review.organisation) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(pdfSafe(model.review.organisation), MARGIN, 90);
  }

  let y = 118;
  if (model.projectDescription) {
    doc.setTextColor(...GREY);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(10.5);
    const lines = doc.splitTextToSize(pdfSafe(model.projectDescription), CONTENT_W).slice(0, 4);
    doc.text(lines, MARGIN, y);
    y += lines.length * 5 + 6;
  }

  const c = model.requirementCounts;
  autoTable(doc, {
    startY: y,
    margin: { left: MARGIN, right: MARGIN },
    theme: 'plain',
    styles: { font: 'helvetica', fontSize: 10, cellPadding: { top: 1.6, bottom: 1.6, left: 0, right: 2 }, textColor: [33, 33, 33] },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 45, textColor: GREY } },
    body: (
      [
        ['Document', documentId(model)],
        ['Revision', model.review.revision],
        ['Review', model.review.phase ? `${model.review.phase} (${PHASE_NAMES[model.review.phase] ?? model.review.phase})` : undefined],
        ['Author', model.review.author],
        ['Organisation', model.review.organisation],
        ['Issue date', fmtDate(model.generatedAt)],
        ['Generated', fmtDateTime(model.generatedAt)],
        ['Tool', `${GENERATOR} v${model.appVersion}`],
        ['Requirements', `${c.pass} pass, ${c.warn} warn, ${c.fail} fail, ${c.error} error, ${c.unchecked} unchecked`],
      ].filter((r): r is [string, string] => typeof r[1] === 'string' && r[1].length > 0)
    ).map((r) => r.map(pdfSafe)),
  });
  y = lastY(doc, y) + 10;

  // Sign-off block, left blank for the review board.
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...NAVY);
  doc.text('Document approval', MARGIN, y);
  autoTable(doc, {
    startY: y + 2,
    margin: { left: MARGIN, right: MARGIN },
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 9, minCellHeight: 10, lineColor: [200, 206, 214], lineWidth: 0.1, textColor: [33, 33, 33] },
    headStyles: { fillColor: LIGHT, textColor: NAVY, fontStyle: 'bold', minCellHeight: 6 },
    head: [['Role', 'Name', 'Signature', 'Date']],
    body: [['Prepared by', pdfSafe(model.review.author ?? ''), '', ''], ['Reviewed by', '', '', ''], ['Approved by', '', '', '']],
    columnStyles: { 0: { cellWidth: 32, fontStyle: 'bold' } },
  });

  doc.setDrawColor(...LIGHT);
  doc.line(MARGIN, PAGE_H - 40, PAGE_W - MARGIN, PAGE_H - 40);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...GREY);
  doc.text(
    doc.splitTextToSize(
      pdfSafe(
        `This data pack was generated automatically by ${GENERATOR}, an open-source tool, from the project model at the time shown. ` +
          'Values are only as reliable as their inputs: review the open issues, warnings and the models & assumptions section before relying on them.',
      ),
      CONTENT_W,
    ),
    MARGIN,
    PAGE_H - 34,
  );
}

function sectionHeading(doc: Doc, title: string, y: number): number {
  y = ensureSpace(doc, y, 30);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...NAVY);
  doc.text(pdfSafe(title), MARGIN, y);
  doc.setDrawColor(...NAVY);
  doc.setLineWidth(0.5);
  doc.line(MARGIN, y + 2, PAGE_W - MARGIN, y + 2);
  doc.setLineWidth(0.2);
  return y + 9;
}

function paragraph(doc: Doc, s: string, y: number, size = 9, color = GREY, italic = false): number {
  doc.setFont('helvetica', italic ? 'italic' : 'normal');
  doc.setFontSize(size);
  doc.setTextColor(...color);
  const lines = doc.splitTextToSize(pdfSafe(s), CONTENT_W);
  y = ensureSpace(doc, y, lines.length * size * 0.45 + 2);
  doc.text(lines, MARGIN, y);
  return y + lines.length * size * 0.42 + 3;
}

function drawKpiBoxes(doc: Doc, kpis: Kpi[], y: number): number {
  const cols = 3;
  const gap = 4;
  const w = (CONTENT_W - gap * (cols - 1)) / cols;
  const h = 25;
  kpis.forEach((k, i) => {
    const col = i % cols;
    if (col === 0 && i > 0) y += h + gap;
    if (col === 0) y = ensureSpace(doc, y, h + 2);
    const x = MARGIN + col * (w + gap);
    const sc = k.status ? STATUS_COLORS[k.status] : null;
    doc.setFillColor(...(sc ? hexToRgb(sc.fill) : ([244, 246, 249] as [number, number, number])));
    doc.setDrawColor(...(sc ? hexToRgb(sc.text) : LIGHT));
    doc.roundedRect(x, y, w, h, 1.5, 1.5, 'FD');
    doc.setTextColor(...GREY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(doc.splitTextToSize(pdfSafe(k.label), w - (k.status ? 17 : 5))[0], x + 2.5, y + 5);
    doc.setTextColor(...(sc ? hexToRgb(sc.text) : NAVY));
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    const value = k.value === null ? '-' : fmtNumber(k.value, k.decimals);
    doc.text(pdfSafe(value), x + 2.5, y + 14);
    const vw = doc.getTextWidth(pdfSafe(value));
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(pdfSafe(k.unit), x + 2.5 + vw + 1.5, y + 14);
    if (k.status) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.text(STATUS_LABEL[k.status], x + w - 2.5, y + 5, { align: 'right' });
    }
    if (k.detail) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(...GREY);
      doc.text(doc.splitTextToSize(pdfSafe(k.detail), w - 5).slice(0, 2), x + 2.5, y + 19);
    }
  });
  return y + h + 8;
}

function drawTable(doc: Doc, autoTable: (d: Doc, o: any) => void, table: Table, y: number): number {
  if (table.pdf === false || table.rows.length === 0) return y;
  if (table.title) {
    y = ensureSpace(doc, y, 18);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...NAVY);
    doc.text(pdfSafe(table.title), MARGIN, y);
    y += 2.5;
  }
  const { head, body, columnStyles, truncatedNote } = tableToAutoTable(table);
  const many = table.columns.length >= 9;
  autoTable(doc, {
    head,
    body,
    startY: y,
    tableWidth: table.compact ? Math.min(CONTENT_W, 140) : 'auto',
    margin: { left: MARGIN, right: MARGIN, top: 22, bottom: 18 },
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: many ? 6.5 : 8,
      cellPadding: { top: 1.2, bottom: 1.2, left: 1.5, right: 1.5 },
      lineColor: [200, 206, 214],
      lineWidth: 0.1,
      textColor: [33, 33, 33],
      overflow: 'linebreak',
      valign: 'middle',
    },
    headStyles: { fillColor: LIGHT, textColor: NAVY, fontStyle: 'bold', fontSize: many ? 6.5 : 8 },
    alternateRowStyles: { fillColor: [250, 251, 252] },
    columnStyles,
    rowPageBreak: 'avoid',
  });
  y = lastY(doc, y) + 3;
  const notes = [table.note, truncatedNote].filter(Boolean) as string[];
  for (const nte of notes) y = paragraph(doc, nte, y + 1, 7, GREY, true);
  return y + 3;
}

function drawHeadersAndFooters(doc: Doc, model: ReportModel): void {
  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...GREY);
    if (i > 1) {
      doc.text(doc.splitTextToSize(pdfSafe(`${model.projectName} · ${model.title}`), CONTENT_W * 0.58)[0], MARGIN, 11);
      doc.text(pdfSafe(`${documentId(model)} · ${fmtDate(model.generatedAt)}`), PAGE_W - MARGIN, 11, { align: 'right' });
      doc.setDrawColor(...LIGHT);
      doc.line(MARGIN, 13, PAGE_W - MARGIN, 13);
    }
    doc.setDrawColor(...LIGHT);
    doc.line(MARGIN, PAGE_H - 12, PAGE_W - MARGIN, PAGE_H - 12);
    const rev = model.review.revision ? ` Rev ${model.review.revision}` : '';
    doc.text(pdfSafe(`${documentId(model)}${rev} · ${GENERATOR} v${model.appVersion} · ${fmtDateTime(model.generatedAt)}`), MARGIN, PAGE_H - 7);
    doc.text(`Page ${i} of ${total}`, PAGE_W - MARGIN, PAGE_H - 7, { align: 'right' });
  }
}

/** Section titles as they appear in the PDF (numbered). */
export const PDF_TITLES: Record<string, string> = {
  summary: 'Executive summary',
  requirements: 'Requirements compliance matrix',
  closeout: 'Verification close-out',
  mass: 'Mass budget',
  power_modes: 'Power budget by operating mode',
  power_balance: 'Orbit-average power and energy balance',
  data: 'Data budget',
  orbit: 'Orbit, eclipse and ground contact',
  passes: 'Ground-station passes',
  links: 'RF link budgets',
  thermal: 'Thermal budget',
  targets: 'Imaging targets: access and revisit',
  lifetime: 'Orbital lifetime and disposal',
  deltav: 'Delta-v and propellant budget',
  trades: 'Trade studies',
  verification: 'Verification summary (golden validation cases)',
  parameters: 'Parameters',
  provenance: 'Models, assumptions and provenance',
};

interface TocEntry {
  num: string;
  title: string;
  page: number;
  y: number;
}

function drawToc(doc: Doc, tocPage: number, toc: TocEntry[]): void {
  doc.setPage(tocPage);
  let y = sectionHeading(doc, 'Contents', 22) + 4;
  for (const e of toc) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(33, 33, 33);
    const label = pdfSafe(`${e.num}   ${e.title}`);
    const pageStr = String(e.page);
    doc.text(label, MARGIN, y);
    doc.text(pageStr, PAGE_W - MARGIN, y, { align: 'right' });
    // dotted leader
    const x0 = MARGIN + doc.getTextWidth(label) + 2;
    const x1 = PAGE_W - MARGIN - doc.getTextWidth(pageStr) - 2;
    doc.setTextColor(170, 170, 170);
    doc.setFontSize(9);
    let dots = '';
    while (doc.getTextWidth(dots + ' .') < x1 - x0) dots += ' .';
    doc.text(dots, x1, y, { align: 'right' });
    doc.link(MARGIN, y - 5, CONTENT_W, 7, { pageNumber: e.page });
    y += 8.5;
  }
  y += 6;
  y = paragraph(
    doc,
    'Status colours used throughout: green = PASS (requirement met / margin above guideline), amber = WARN (met, but inside the warning band), ' +
      'red = FAIL, grey = ERROR or UNCHECKED (no machine-checkable criterion or an evaluation error). ' +
      'Masses in kg, powers in W, energies in Wh, data in Mbit or Gbit, link terms in dB. Times are UTC.',
    y,
    8.5,
    GREY,
    false,
  );
  // PDF bookmarks (outline) for viewers that show them.
  const outline = doc.outline;
  if (outline?.add) {
    for (const e of toc) outline.add(null, pdfSafe(`${e.num} ${e.title}`), { pageNumber: e.page });
  }
}

const CHART_H = 62;
const HALF_CHART_H = 56;

/** Draw the charts of a section: full-width ones stacked, half-width ones in pairs. */
function drawCharts(doc: Doc, charts: ChartSpec[], y: number): number {
  let i = 0;
  while (i < charts.length) {
    const c = charts[i];
    if (c.half) {
      const pair = charts[i + 1]?.half ? [c, charts[i + 1]] : [c];
      y = ensureSpace(doc, y, HALF_CHART_H + 4);
      const w = (CONTENT_W - 6) / 2;
      pair.forEach((pc, k) => drawChart(doc, pc, MARGIN + k * (w + 6), y, w, HALF_CHART_H));
      y += HALF_CHART_H + 5;
      i += pair.length;
    } else {
      y = ensureSpace(doc, y, CHART_H + 4);
      drawChart(doc, c, MARGIN, y, CONTENT_W, CHART_H);
      y += CHART_H + 5;
      i += 1;
    }
  }
  return y;
}

function drawSectionBody(doc: Doc, autoTable: (d: Doc, o: any) => void, section: Section, y: number): number {
  for (const p of section.paragraphs ?? []) y = paragraph(doc, p, y, 9, GREY, true);
  for (const tbl of section.tables) y = drawTable(doc, autoTable, tbl, y);
  if (section.charts?.length) y = drawCharts(doc, section.charts, y + 2);
  return y;
}

/** Build the jsPDF document (exposed for tests). */
export async function buildPdfDocument(ctx: ReportContext): Promise<Doc> {
  const [{ jsPDF }, autoTableMod] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const autoTable = (autoTableMod as any).autoTable ?? (autoTableMod as any).default;
  const model = buildReportModel(ctx);
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({
    title: `${model.projectName} - ${model.title}`,
    subject: model.title,
    creator: GENERATOR,
    author: GENERATOR,
    keywords: 'spacecraft budgets, design review',
  });

  drawCover(doc, model, autoTable);
  doc.addPage(); // page 2: table of contents, filled in once page numbers are known
  const tocPage = doc.getNumberOfPages();
  const toc: TocEntry[] = [];

  let y = 22;
  let num = 0;
  let appendix = 0;
  for (const section of orderSectionsForPdf(model)) {
    // Major sections start on a fresh page; the others continue below the previous one.
    if (NEW_PAGE_SECTIONS.has(section.id) || doc.getNumberOfPages() === tocPage) {
      doc.addPage();
      y = 22;
    } else {
      y = ensureSpace(doc, y + 4, 60);
    }
    const isAppendix = APPENDIX_SECTIONS.has(section.id);
    const label = isAppendix ? `Appendix ${String.fromCharCode(65 + appendix++)}` : String(++num);
    const title = PDF_TITLES[section.id] ?? section.title;
    y = sectionHeading(doc, `${label}  ${title}`, y);
    toc.push({ num: label, title, page: doc.getCurrentPageInfo().pageNumber, y: y - 9 });
    if (section.id === 'summary') {
      y = drawKpiBoxes(doc, model.kpis, y);
      // KPI table is shown as boxes; requirement counts are in the KPI boxes and the matrix.
      for (const tbl of section.tables.filter((x) => x.id !== 'kpis' && x.id !== 'req_counts')) y = drawTable(doc, autoTable, tbl, y);
      continue;
    }
    y = drawSectionBody(doc, autoTable, section, y);
  }

  drawToc(doc, tocPage, toc);
  drawHeadersAndFooters(doc, model);
  return doc;
}

/** Render the PDF to bytes (works in browser and Node). */
export async function renderPdf(ctx: ReportContext): Promise<ArrayBuffer> {
  const doc = await buildPdfDocument(ctx);
  return doc.output('arraybuffer') as ArrayBuffer;
}

/* ------------------------------------------------------------------ */
/* Standalone design change report                                     */
/* ------------------------------------------------------------------ */

function drawComparisonHeader(doc: Doc, model: ReportModel, kicker = 'DESIGN CHANGE REPORT'): number {
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, PAGE_W, 62, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(pdfSafe(`${GENERATOR.toUpperCase()} · ${kicker}`), MARGIN, 16);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  const name = doc.splitTextToSize(pdfSafe(model.projectName), CONTENT_W).slice(0, 2);
  doc.text(name, MARGIN, 29);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(13);
  const ty = 29 + name.length * 8 + 1;
  doc.text(pdfSafe(model.title), MARGIN, ty);
  doc.setFontSize(8.5);
  const meta = [
    model.review.documentId,
    model.review.revision ? `Rev ${model.review.revision}` : '',
    fmtDate(model.generatedAt),
    model.review.author ?? '',
    model.review.organisation ?? '',
  ].filter(Boolean);
  doc.text(pdfSafe(meta.join('  ·  ')), MARGIN, ty + 7);
  let y = 72;
  if (model.projectDescription) y = paragraph(doc, model.projectDescription, y, 9.5, GREY, true) + 1;
  return y;
}

/** Build the standalone change-report document (exposed for tests). */
export async function buildComparisonPdfDocument(ctx: ReportContext): Promise<Doc> {
  const [{ jsPDF }, autoTableMod] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const autoTable = (autoTableMod as any).autoTable ?? (autoTableMod as any).default;
  const model = buildComparisonModel(ctx, { review: reviewMeta(ctx), requirementCounts: requirementCounts(ctx) });
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({ title: `${model.projectName} - ${model.title}`, subject: model.title, creator: GENERATOR, author: GENERATOR });
  let y = drawComparisonHeader(doc, model);
  y = drawKpiBoxes(doc, model.kpis, y);
  let num = 0;
  for (const section of model.sections) {
    if (section.id === 'cmp_overview') {
      for (const tbl of section.tables) y = drawTable(doc, autoTable, tbl, y);
      continue;
    }
    y = sectionHeading(doc, `${++num}  ${section.title}`, ensureSpace(doc, y + 2, 50));
    y = drawSectionBody(doc, autoTable, section, y);
  }
  drawHeadersAndFooters(doc, model);
  return doc;
}

export async function renderComparisonPdf(ctx: ReportContext): Promise<ArrayBuffer> {
  const doc = await buildComparisonPdfDocument(ctx);
  return doc.output('arraybuffer') as ArrayBuffer;
}

/** Any stand-alone report model (e.g. the licensing annex) as a PDF: header, KPI boxes, then its sections in order. */
export async function renderModelPdf(model: ReportModel, kicker: string): Promise<ArrayBuffer> {
  const [{ jsPDF }, autoTableMod] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const autoTable = (autoTableMod as any).autoTable ?? (autoTableMod as any).default;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({ title: `${model.projectName} - ${model.title}`, subject: model.title, creator: GENERATOR, author: GENERATOR });
  let y = drawKpiBoxes(doc, model.kpis, drawComparisonHeader(doc, model, kicker));
  model.sections.forEach((section, i) => {
    y = sectionHeading(doc, `${i + 1}  ${section.title}`, ensureSpace(doc, y + 2, 50));
    y = drawSectionBody(doc, autoTable, section, y);
  });
  drawHeadersAndFooters(doc, model);
  return doc.output('arraybuffer') as ArrayBuffer;
}
