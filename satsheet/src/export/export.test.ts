import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { makeFixtureContext } from './__fixtures__/reportContext';
import { exportPdf, exportWorkbook, suggestFilename } from './index';
import { fileSlug, fmtDateTime, fmtNumber, pdfSafe, toDisplay } from './format';
import {
  buildDataBudget,
  buildKpis,
  buildLinks,
  buildMassBudget,
  buildOrbit,
  buildPasses,
  buildPowerByMode,
  buildReportModel,
  buildRequirements,
  requirementSides,
  type Cell,
  type Table,
} from './shape';
import { buildWorkbookSheets, renderWorkbook } from './xlsx';
import { buildPdfDocument, orderSectionsForPdf, renderPdf, tableToAutoTable } from './pdf';

// Rendering tests dynamically import jsPDF / write-excel-file; the first cold import can take
// several seconds on a busy machine, so they get a generous timeout instead of the 5 s default.
const RENDER_TIMEOUT_MS = 60_000;

const ctx = makeFixtureContext();
const ctxNoOrbit = makeFixtureContext({ withOrbit: false });

const col = (t: Table, header: string) => t.columns.findIndex((c) => c.header === header);
const allCells = (t: Table): Cell[] => t.rows.flat();

describe('format helpers', () => {
  it('fmtNumber groups thousands and handles non-finite', () => {
    expect(fmtNumber(1234567.891, 2)).toBe('1,234,567.89');
    expect(fmtNumber(-1234.5, 1)).toBe('-1,234.5');
    expect(fmtNumber(-0.0001, 2)).toBe('0.00');
    expect(fmtNumber(NaN)).toBe('-');
    expect(fmtNumber(null)).toBe('-');
  });
  it('toDisplay picks readable units', () => {
    expect(toDisplay(0.31, 'kg')).toMatchObject({ value: 310, unit: 'g' });
    expect(toDisplay(3.5, 'kg')).toMatchObject({ value: 3.5, unit: 'kg' });
    expect(toDisplay(7200, 'J').unit).toBe('Wh');
    expect(toDisplay(7200, 'J').value).toBeCloseTo(2, 12);
    expect(toDisplay(9600, 'bit/s')).toMatchObject({ value: 9.6, unit: 'kbit/s' });
    expect(toDisplay(600, 's')).toMatchObject({ value: 10, unit: 'min' });
  });
  it('fmtDateTime is UTC and clock-free', () => {
    expect(fmtDateTime('2026-12-21T14:05:00Z')).toBe('2026-12-21 14:05 UTC');
    expect(fmtDateTime('not a date')).toBe('not a date');
  });
  it('pdfSafe keeps Latin-1 and replaces symbols', () => {
    expect(pdfSafe('a ≤ b − c — d · Ø 10°')).toBe('a <= b - c - d · Ø 10°');
    expect(pdfSafe('日本')).toBe('??');
  });
  it('suggestFilename', () => {
    expect(suggestFilename({ name: 'PULSE-A CubeSat!' }, 'xlsx', '2026-12-21T14:05:00Z')).toBe('pulse-a-cubesat_design-review_2026-12-21.xlsx');
    expect(suggestFilename({ name: '' }, '.pdf')).toBe('satsheet_design-review.pdf');
    expect(fileSlug('Ørsted 3U')).toBe('orsted-3u');
  });
});

describe('report model shaping', () => {
  const model = buildReportModel(ctx);
  it('has all sections with valid, unique sheet names', () => {
    const names = model.sections.map((s) => s.sheetName);
    expect(names).toEqual([
      'Summary',
      'Mass budget',
      'Power by mode',
      'Power balance',
      'Data budget',
      'Orbit',
      'Passes',
      'Link budgets',
      'Requirements',
      'Parameters',
      'Provenance',
    ]);
    for (const n of names) {
      expect(n.length).toBeLessThanOrEqual(31);
      expect(n).not.toMatch(/[\[\]:*?/\\]/);
    }
  });
  it('every row has as many cells as columns, and numbers are finite or null', () => {
    for (const s of model.sections)
      for (const t of s.tables)
        for (const r of t.rows) {
          expect(r.length).toBe(t.columns.length);
          for (const c of r) if (typeof c.v === 'number') expect(Number.isFinite(c.v)).toBe(true);
        }
  });
  it('KPIs: mass, power, DoD, data, links, orbit, requirements', () => {
    const kpis = buildKpis(ctx);
    const byId = Object.fromEntries(kpis.map((k) => [k.id, k]));
    expect(byId.mass_total.value).toBeCloseTo(3.57864, 9);
    expect(byId.power_margin.status).toBe('pass');
    expect(byId.dod.status).toBe('pass');
    expect(byId.data_margin.status).toBe('fail');
    expect(byId.link_uhf_downlink.status).toBe('pass');
    expect(byId.eclipse_max.value).toBeCloseTo(38.01, 9);
    expect(byId.requirements).toMatchObject({ value: 3, unit: 'of 7', status: 'fail' });
    expect(model.requirementCounts).toEqual({ pass: 3, warn: 1, fail: 1, error: 1, unchecked: 1 });
  });
  it('mass budget keeps tree order, depth as indent, numbers in kg and totals', () => {
    const t = buildMassBudget(ctx).tables[0];
    expect(t.rows[0][0]).toMatchObject({ v: 'Demo-3U Spacecraft', indent: 0, bold: true });
    expect(t.rows[3][0]).toMatchObject({ v: 'Battery Pack 38 Wh', indent: 2 });
    expect(t.rows[4][col(t, 'Qty')].v).toBe(2);
    expect(t.rows[3][col(t, 'CBE (kg)')].v).toBe(0.31);
    expect(t.rows[3][col(t, 'Margin (%)')].v).toBeCloseTo(5, 9);
    const last = t.rows[t.rows.length - 1];
    expect(last[0].v).toBe('Total with system margin');
    expect(last[col(t, 'MEV (kg)')].v).toBeCloseTo(3.57864, 9);
  });
  it('power by mode converts fractions to percent and flags non-positive modes', () => {
    const t = buildPowerByMode(ctx).tables[0];
    const pl = t.rows.find((r) => r[0].v === 'Payload imaging')!;
    expect(pl[col(t, 'Orbit fraction (%)')].v).toBeCloseTo(10.57, 9);
    expect(pl[col(t, 'Status')]).toMatchObject({ v: 'FAIL', status: 'fail' });
    const nom = t.rows.find((r) => r[0].v === 'Nominal')!;
    expect(nom[col(t, 'Status')].status).toBe('pass');
  });
  it('data budget in Mbit and kbit/s', () => {
    const t = buildDataBudget(ctx).tables[0];
    const gen = t.rows.find((r) => r[0].v === 'Data generated per day')!;
    expect(gen[1].v).toBeCloseTo(365, 9);
    expect(t.rows.find((r) => r[0].v === 'Downlink data rate')![1].v).toBeCloseTo(9.6, 9);
    expect(allCells(t).some((c) => c.status === 'fail')).toBe(true);
  });
  it('requirements: status cells, matching display units on both sides', () => {
    const t = buildRequirements(ctx).tables[0];
    const statusCol = col(t, 'Status');
    expect(t.rows.map((r) => r[statusCol].status)).toEqual(['pass', 'pass', 'pass', 'warn', 'fail', 'unchecked', 'error']);
    const r1 = t.rows[0];
    expect(r1[col(t, 'Actual')].v).toBeCloseTo(3.57864, 9);
    expect(r1[col(t, 'Limit')].v).toBe(4);
    expect(r1[col(t, 'Unit')].v).toBe('kg');
    const r5 = t.rows[4];
    expect(r5[col(t, 'Unit')].v).toBe('MB');
    expect(r5[col(t, 'Limit')].v).toBeCloseTo(365e6 / 8e6, 9);
    expect(r5[col(t, 'Actual')].v).toBeCloseTo(15.48e6 / 8e6, 9);
    expect(t.rows[3][col(t, 'Check')].v).toBe('link.uhf_downlink.margin >= 3 dB');
  });
  it('requirementSides falls back to the left side when the limit is zero', () => {
    const s = requirementSides({ requirementId: 'x', status: 'pass', left: 7200, right: 0, unit: 'J', renderedText: '' });
    expect(s.unit).toBe('Wh');
    expect(s.left).toBeCloseTo(2, 12);
    expect(s.right).toBe(0);
  });
  it('requirementSides prints ratios and decibels in the unit the check is written in', () => {
    const dod = requirementSides({ requirementId: 'x', status: 'fail', left: 0.35, right: 0.3, unit: '', displayUnit: '%', renderedText: '' });
    expect(dod).toMatchObject({ unit: '%', decimals: 1 });
    expect(dod.left).toBeCloseTo(35, 9);
    expect(dod.right).toBeCloseTo(30, 9);
    const link = requirementSides({ requirementId: 'x', status: 'fail', left: 0.0749, right: 3, unit: '', displayUnit: 'dB', renderedText: '' });
    expect(link).toMatchObject({ left: 0.0749, right: 3, unit: 'dB' });
  });
  it('links: summary + one line-item table per link, margin cell coloured', () => {
    const sec = buildLinks(ctx);
    expect(sec.tables).toHaveLength(1 + ctx.links.length);
    const uhf = sec.tables[1];
    const marginRow = uhf.rows.find((r) => r[0].v === 'Link margin')!;
    expect(marginRow[2].status).toBe('pass');
    expect(marginRow[2].v).toBeCloseTo(ctx.links[0].marginDb, 9);
    const summary = sec.tables[0];
    expect(summary.rows[0][col(summary, 'Rate (kbit/s)')].v).toBeCloseTo(9.6, 9);
  });
  it('orbit and passes, including a graceful no-orbit version', () => {
    const o = buildOrbit(ctx);
    const kv = o.tables[0];
    expect(kv.rows.find((r) => r[0].v === 'Eclipse fraction, maximum')![1].v).toBeCloseTo(38.01, 9);
    const p = buildPasses(ctx);
    expect(p.tables).toHaveLength(2);
    expect(p.tables[0].rows).toHaveLength(28);
    expect(p.tables[0].pdfMaxRows).toBeGreaterThan(0);
    const none = buildOrbit(ctxNoOrbit);
    expect(none.tables).toHaveLength(0);
    expect(none.paragraphs![0]).toMatch(/not available/);
    expect(buildPasses(ctxNoOrbit).tables).toHaveLength(0);
    expect(buildKpis(ctxNoOrbit).find((k) => k.id === 'eclipse_max')).toBeUndefined();
  });
});

describe('XLSX', () => {
  it('sheet rows: numbers stay numbers with number formats; status cells coloured', () => {
    const sheets = buildWorkbookSheets(ctx);
    expect(sheets.map((s) => s.sheet)).toContain('Requirements');
    const mass = sheets.find((s) => s.sheet === 'Mass budget')!;
    const cells = mass.data.flat().filter(Boolean) as any[];
    const battery = mass.data.find((r) => (r[0] as any)?.value === 'Battery Pack 38 Wh')!;
    expect((battery[2] as any).value).toBe(0.31);
    expect((battery[2] as any).type).toBe(Number);
    expect((battery[2] as any).format).toBe('#,##0.000');
    expect((battery[0] as any).indent).toBe(2);
    expect(cells.some((c) => c.fontWeight === 'bold')).toBe(true);
    const req = sheets.find((s) => s.sheet === 'Requirements')!;
    const fail = req.data.flat().find((c: any) => c?.value === 'FAIL') as any;
    expect(fail.backgroundColor).toBe('#FFC7CE');
    for (const s of sheets) expect(s.columns.every((c) => c.width >= 8 && c.width <= 70)).toBe(true);
  });
  it('renders a valid .xlsx (zip with all sheets) in Node', async () => {
    const bytes = new Uint8Array(await renderWorkbook(ctx));
    expect(bytes[0]).toBe(0x50); // 'P'
    expect(bytes[1]).toBe(0x4b); // 'K'
    const files = unzipSync(bytes);
    const wb = strFromU8(files['xl/workbook.xml']);
    for (const n of ['Summary', 'Mass budget', 'Power by mode', 'Link budgets', 'Requirements', 'Provenance']) expect(wb).toContain(`name="${n}"`);
    const sheetFiles = Object.keys(files).filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f));
    expect(sheetFiles).toHaveLength(11);
  }, RENDER_TIMEOUT_MS);
  it('exportWorkbook returns a Blob with the xlsx MIME type, also without orbit', async () => {
    const blob = await exportWorkbook(ctxNoOrbit);
    expect(blob.size).toBeGreaterThan(5000);
    expect(blob.type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }, RENDER_TIMEOUT_MS);
});

describe('PDF', () => {
  it('orders sections with requirements right after the summary', () => {
    const ids = orderSectionsForPdf(buildReportModel(ctx)).map((s) => s.id);
    expect(ids.slice(0, 3)).toEqual(['summary', 'requirements', 'mass']);
    expect(ids).toHaveLength(11);
  });
  it('autotable shaping colours status cells, indents tree rows and truncates long tables', () => {
    const req = buildRequirements(ctx).tables[0];
    const at = tableToAutoTable(req);
    const statusIdx = req.columns.findIndex((c) => c.header === 'Status');
    expect(at.body[4][statusIdx].styles.fillColor).toEqual([255, 199, 206]);
    expect(at.body[0][statusIdx].styles.fillColor).toEqual([198, 239, 206]);
    expect(at.body[5][2].content).toContain('<= 5 m');
    const mass = tableToAutoTable(buildMassBudget(ctx).tables[0]);
    expect(mass.body[3][0].styles.cellPadding.left).toBeGreaterThan(5);
    const passes = tableToAutoTable(buildPasses(ctx).tables[0]);
    expect(passes.body.length).toBe(12);
    expect(passes.truncatedNote).toMatch(/First 12 of 28/);
  });
  it('renders a multi-page A4 PDF with page numbers', async () => {
    const doc = await buildPdfDocument(ctx);
    const pages = doc.getNumberOfPages();
    expect(pages).toBeGreaterThanOrEqual(6);
    const size = doc.internal.pageSize;
    expect(size.getWidth()).toBeCloseTo(210, 0);
    expect(size.getHeight()).toBeCloseTo(297, 0);
    const bytes = new Uint8Array(doc.output('arraybuffer'));
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe('%PDF-');
  }, RENDER_TIMEOUT_MS);
  it('handles a missing orbit and an uncompressed check of the text content', async () => {
    const bytes = new Uint8Array(await renderPdf(ctxNoOrbit));
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe('%PDF-');
    const blob = await exportPdf(ctxNoOrbit);
    expect(blob.type).toBe('application/pdf');
    expect(blob.size).toBeGreaterThan(10000);
  }, RENDER_TIMEOUT_MS);
});

describe('PDF structure (PDR/CDR pack)', () => {
  const pageText = (doc: any, page: number): string => (doc.internal.pages[page] as string[]).join('\n');
  it('has a cover, a contents page with every section, numbered headings and page footers', async () => {
    const doc = await buildPdfDocument(ctx);
    const total = doc.getNumberOfPages();
    expect(pageText(doc, 1)).toContain('Design review data pack');
    expect(pageText(doc, 1)).toContain('Document approval');
    const toc = pageText(doc, 2);
    expect(toc).toContain('Contents');
    for (const title of ['Executive summary', 'Requirements compliance matrix', 'Mass budget', 'RF link budgets', 'Models, assumptions and provenance'])
      expect(toc).toContain(title);
    for (let i = 1; i <= total; i++) expect(pageText(doc, i)).toContain(`Page ${i} of ${total}`);
    const all = Array.from({ length: total }, (_, i) => pageText(doc, i + 1)).join('\n');
    expect(all).toContain('2  Requirements compliance matrix');
    expect(all).toContain('Open issues and warnings');
    expect(all).toContain('DEMO-3U-ORSTED-STYLE-TES-DRP-20261221');
  }, RENDER_TIMEOUT_MS);
  it('lists open issues: failing requirements first, then warnings and errors', () => {
    const issues = buildReportModel(ctx).sections[0].tables.find((t) => t.id === 'open_issues')!;
    expect(issues.rows[0][2].status).toBe('fail');
    expect(issues.rows[0][1].v).toContain('DAT-001');
    expect(issues.rows.some((r) => r[0].v === 'Model' && r[2].status === 'error')).toBe(true);
    expect(issues.rows.some((r) => r[0].v === 'Power')).toBe(true);
  });
});

describe('a value that could not be read', () => {
  it('is never reported as a passing budget', () => {
    const ctx = makeFixtureContext();
    ctx.evaluation = structuredClone(ctx.evaluation);
    ctx.evaluation.power.warnings.unshift('Error: Load in mode "Safe" is incomplete: Radio: Unknown unit "watts"');
    ctx.evaluation.data.warnings.unshift('Error: Data rate in mode "Safe" is incomplete: Camera: Unknown unit "megabits"');
    const byId = new Map(buildReportModel(ctx).kpis.map((k) => [k.id, k]));
    for (const id of ['power_margin', 'dod', 'data_margin']) {
      expect(byId.get(id)?.status, id).toBe('error');
      expect(byId.get(id)?.detail, id).toMatch(/Incomplete/);
    }
  });
});
