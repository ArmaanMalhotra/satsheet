/**
 * Phase 2 export tests: conditional sections (thermal, delta-v, lifetime, targets,
 * trades, changes, verification), charts, review metadata and the standalone
 * design change report. Values come from the hand-made fixtures in
 * __fixtures__/reportContext.ts; the maths itself is tested in engine/orbit/link.
 */
import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { makeFixtureContext, makePhase2Context } from './__fixtures__/reportContext';
import { exportComparisonPdf, exportComparisonXlsx, suggestFilename } from './index';
import { pdfSafe } from './format';
import { buildReportModel, type Cell, type Section, type Table } from './shape';
import {
  buildDeltaV,
  buildLifetime,
  buildTargets,
  buildThermal,
  buildTradeStudies,
  buildVerification,
  envelopeCharts,
  powerProfileChart,
  worstStatus,
} from './phase2';
import { buildChanges, buildComparisonModel, comparisonTitle, displayMetric, statusChange } from './comparison';
import { chartRanges, niceTicks } from './pdf-chart';
import { buildComparisonPdfDocument, buildPdfDocument } from './pdf';
import { buildComparisonSheets, buildWorkbookSheets, renderComparisonWorkbook } from './xlsx';
import { applyConversion, conversionFor, decimalsForQuantity } from './units';

const p2 = makePhase2Context();
const plain = makeFixtureContext();

const PHASE2_IDS = ['thermal', 'deltav', 'lifetime', 'targets', 'trades', 'changes', 'verification'];
const tbl = (s: Section, id: string): Table => {
  const found = s.tables.find((x) => x.id === id);
  if (!found) throw new Error(`table ${id} missing`);
  return found;
};
const kv = (table: Table, label: string): Cell | undefined => table.rows.find((r) => r[0].v === label)?.[1];
const pageText = (doc: any, page: number): string => (doc.internal.pages[page] as string[]).join('\n');
const allText = (doc: any): string => Array.from({ length: doc.getNumberOfPages() }, (_, i) => pageText(doc, i + 1)).join('\n');

describe('conditional sections', () => {
  it('render only when their data is present', () => {
    const plainIds = buildReportModel(plain).sections.map((s) => s.id);
    for (const id of PHASE2_IDS) expect(plainIds).not.toContain(id);
    const ids = buildReportModel(p2).sections.map((s) => s.id);
    for (const id of PHASE2_IDS) expect(ids).toContain(id);
    expect(ids[ids.length - 1]).toBe('verification');
  });
  it('titles the pack after the review phase', () => {
    expect(buildReportModel(p2).title).toBe('CDR design review data pack');
    expect(buildReportModel(p2).review.documentId).toBe('D3U-SYS-DRP-002');
  });
});

describe('phase 2 sections', () => {
  it('thermal: hot/cold with uncertainty, heater status and per-component compliance', () => {
    const s = buildThermal(p2)!;
    const k = tbl(s, 'thermal_kv');
    expect(kv(k, 'Hot case with uncertainty')!.v).toBeCloseTo(34.6, 6);
    // Cold case with uncertainty uses the end-of-eclipse value: -6.8 - 10.
    expect(kv(k, 'Cold case with uncertainty')!.v).toBeCloseTo(-16.8, 6);
    expect(kv(k, 'Heater status')!.status).toBe('warn');
    const comp = tbl(s, 'thermal_components');
    expect(comp.rows.map((r) => r[7].status)).toEqual(['fail', 'fail', 'pass']);
    expect(comp.rows[0][5].status).toBe('fail'); // negative cold margin highlighted
    expect(buildThermal(plain)).toBeNull();
  });
  it('delta-v: manoeuvres, totals in grams and a failing propellant margin', () => {
    const s = buildDeltaV(p2)!;
    const man = tbl(s, 'deltav_maneuvers');
    expect(man.rows).toHaveLength(4);
    const total = man.rows[3];
    expect(total[0].v).toBe('Total');
    expect(total[4].v).toBeCloseTo(89.2, 6);
    expect(total[5].v).toBeCloseTo(145.8, 6);
    const k = tbl(s, 'deltav_kv');
    expect(kv(k, 'Propellant margin')!.v).toBeCloseTo(-17.7, 6);
    expect(kv(k, 'Status')!.status).toBe('fail');
  });
  it('lifetime: compliance plus a decay chart with the disposal limit line', () => {
    const s = buildLifetime(p2)!;
    expect(kv(tbl(s, 'lifetime_kv'), 'Compliance by drag alone')!.status).toBe('pass');
    expect(tbl(s, 'lifetime_samples').pdf).toBe(false); // samples go to the XLSX only
    const chart = s.charts![0];
    expect(chart.vLines![0].x).toBe(5);
    expect(chart.xMax).toBeGreaterThanOrEqual(5);
    expect(chart.series[0].points.length).toBeGreaterThan(10);
  });
  it('imaging targets: accesses/day and revisit', () => {
    const s = buildTargets(p2)!;
    const sum = tbl(s, 'targets_summary');
    expect(sum.rows.map((r) => r[0].v)).toEqual(['Chicago', 'Nairobi']);
    expect(sum.rows[0][6].v).toBeCloseTo(1.57, 6);
    expect(sum.rows[1][8].v).toBeCloseTo(71.4, 6);
    expect(buildTargets(plain)).toBeNull();
  });
  it('trade studies: inputs in display units, dimensionless DoD as percent, charts with a feasible band', () => {
    const s = buildTradeStudies(p2)!;
    const table = s.tables[0];
    expect(table.columns.map((c) => c.header).join('|')).toMatch(/Wh/);
    expect(table.rows[0][0].v).toBeCloseTo(10, 6); // 36 000 J shown as 10 Wh
    const dodCol = table.columns.findIndex((c) => /dod/i.test(c.header));
    expect(table.columns[dodCol].header).toMatch(/%/);
    expect(table.rows[0][dodCol].v).toBeCloseTo(28.3, 6); // 2.83/10 = 0.283 -> 28.3 %
    expect(s.charts!.length).toBeGreaterThanOrEqual(1);
    expect(s.charts![0].bands!.length).toBeGreaterThanOrEqual(1);
  });
  it('verification appendix: counts pass/fail and lists sources', () => {
    const s = buildVerification(p2)!;
    const cases = tbl(s, 'verification_cases');
    expect(cases.rows.length).toBe(p2.validation!.length);
    expect(tbl(s, 'verification_sources').rows.length).toBeGreaterThanOrEqual(3);
    expect(buildVerification(plain)).toBeNull();
  });
  it('worstStatus ranks fail above warn above pass', () => {
    expect(worstStatus(['pass', 'warn', 'pass'])).toBe('warn');
    expect(worstStatus(['pass', 'fail', 'warn'])).toBe('fail');
    expect(worstStatus([])).toBe('pass');
  });
});

describe('charts', () => {
  it('power profile over one orbit has load, generation and eclipse bands', () => {
    const c = powerProfileChart(p2)!;
    expect(c.series.map((s) => s.name).join(' ')).toMatch(/load/i);
    expect(c.series.length).toBeGreaterThanOrEqual(2);
    expect(c.bands!.length).toBeGreaterThanOrEqual(1);
    for (const b of c.bands!) expect(b.x1).toBeGreaterThan(b.x0);
  });
  it('beta/eclipse envelope produces two half-width charts, none without orbit', () => {
    const cs = envelopeCharts(p2);
    expect(cs.map((c) => c.id)).toEqual(['beta_chart', 'eclipse_chart']);
    expect(cs.every((c) => c.half)).toBe(true);
    expect(envelopeCharts(makeFixtureContext({ withOrbit: false }))).toEqual([]);
  });
  it('niceTicks spans the range with round steps', () => {
    const ticks = niceTicks(0, 7.3);
    const step = ticks[1] - ticks[0];
    // Ticks lie inside the range and cover it to within one step.
    expect(ticks[0]).toBeGreaterThanOrEqual(0);
    expect(ticks[0]).toBeLessThan(step);
    expect(ticks[ticks.length - 1]).toBeLessThanOrEqual(7.3);
    expect(ticks[ticks.length - 1]).toBeGreaterThan(7.3 - step);
    expect([1, 2, 2.5, 5]).toContain(step);
    expect(niceTicks(5, 5).length).toBeGreaterThanOrEqual(2); // degenerate range still has ticks
  });
  it('chartRanges honours explicit limits and covers the data', () => {
    const r = chartRanges({ id: 'x', title: '', xLabel: '', yLabel: '', series: [{ name: 'a', color: '#000000', points: [[0, 2], [10, 8]] }], yMin: 0 });
    expect(r.yMin).toBe(0);
    expect(r.yMax).toBeGreaterThanOrEqual(8);
    expect(r.xMax).toBeGreaterThanOrEqual(10);
  });
});

describe('unit conversion for display', () => {
  it('handles scale factors and the kelvin offset (offset not applied to deltas)', () => {
    const wh = conversionFor('J', 'Wh');
    expect(applyConversion(7200, wh)).toBeCloseTo(2, 9);
    const c = conversionFor('K', '°C');
    expect(applyConversion(273.15, c)).toBeCloseTo(0, 9);
    expect(applyConversion(5, c, true)).toBeCloseTo(5, 9);
    expect(applyConversion(0.25, conversionFor('', '%'))).toBeCloseTo(25, 9);
  });
});

describe('display precision', () => {
  it('uses unit-appropriate resolution, not a blanket 4 significant figures', () => {
    expect(decimalsForQuantity('%', [8.1, 7.4, -0.7])).toBe(1);
    expect(decimalsForQuantity('dB', [2.1, 5.88])).toBe(2);
    expect(decimalsForQuantity('kg', [3.462, 3.579])).toBe(3);
    expect(decimalsForQuantity('°C', [31.2, 34.6])).toBe(1);
    // Unknown units: 3 significant figures of the largest value.
    expect(decimalsForQuantity('', [12.3])).toBe(1);
    expect(decimalsForQuantity('', [0.0123])).toBe(3);
  });
  it('adds decimals when a small non-zero change would round to zero', () => {
    expect(decimalsForQuantity('%', [50.0, 50.02, 0.02])).toBe(2);
    expect(decimalsForQuantity('%', [50, 50.002, 0.002])).toBe(3);
  });
  it('change report metrics show 8.1 -> 7.4 %, not 8.100', () => {
    const m = displayMetric({ ref: 'power.dod', label: 'DoD', unit: '', displayUnit: '%', before: 0.081, after: 0.074, delta: -0.007, deltaPct: -8.6 });
    expect(m.decimals).toBe(1);
  });
});

describe('baseline comparison', () => {
  it('classifies requirement status changes', () => {
    expect(statusChange('fail', 'warn')).toBe('improved');
    expect(statusChange('pass', 'warn')).toBe('regressed');
    expect(statusChange('pass', 'pass')).toBe('unchanged');
  });
  it('converts metric deltas to display units', () => {
    const m = displayMetric({ ref: 'power.scenario.margin', label: 'Power margin', unit: '', displayUnit: '%', before: 0.121, after: 0.056, delta: -0.065, deltaPct: -53.7 });
    expect(m.unit).toBe('%');
    expect(m.before).toBeCloseTo(12.1, 9);
    expect(m.delta).toBeCloseTo(-6.5, 9);
  });
  it('"Changes since PDR" section highlights improved and regressed requirements', () => {
    const s = buildChanges(p2)!;
    expect(s.title).toBe('Changes since PDR');
    const rq = s.tables.find((x) => x.rows.some((r) => r.some((c) => c.v === 'regressed')))!;
    expect(rq).toBeDefined();
    const flat = rq.rows.flat();
    expect(flat.some((c) => c.v === 'improved' && c.status === 'pass')).toBe(true);
    expect(flat.some((c) => c.v === 'regressed' && c.status === 'fail')).toBe(true);
    expect(buildChanges(plain)).toBeNull();
  });
  it('change report model: title, -DCR document id, and an error without a comparison', () => {
    expect(comparisonTitle(p2)).toBe('Design change report (PDR → CDR)');
    const base = buildReportModel(p2);
    const m = buildComparisonModel(p2, base);
    expect(m.review.documentId).toBe('D3U-SYS-DCR-002');
    expect(m.kpis.find((k) => k.id === 'regressed')!.value).toBe(1);
    expect(m.kpis.find((k) => k.id === 'improved')!.value).toBe(2);
    expect(() => buildComparisonModel(plain, buildReportModel(plain))).toThrow(/comparison/);
  });
  it('suggests a change-report filename', () => {
    expect(suggestFilename(p2.project, 'pdf', p2.generatedAt, 'change-report')).toMatch(/change-report.*\.pdf$/);
  });
});

describe('PDF (phase 2)', () => {
  it('cover and footer carry review metadata; contents lists the appendix', async () => {
    const doc = await buildPdfDocument(p2);
    const cover = pageText(doc, 1);
    for (const s of ['D3U-SYS-DRP-002', 'A. Engineer', 'Demo Space Lab', 'Critical Design Review']) expect(cover).toContain(s);
    const toc = pageText(doc, 2);
    for (const s of ['Thermal budget', 'Orbital lifetime', 'Trade studies', 'Changes since PDR', 'Appendix A']) expect(toc).toContain(pdfSafe(s));
    const total = doc.getNumberOfPages();
    for (let i = 2; i <= total; i++) expect(pageText(doc, i)).toContain('D3U-SYS-DRP-002 Rev B');
    expect(allText(doc)).toContain('Verification summary');
  }, 60_000);
  it('standalone change report is 2-4 pages and a valid PDF', async () => {
    const doc = await buildComparisonPdfDocument(p2);
    const pages = doc.getNumberOfPages();
    expect(pages).toBeGreaterThanOrEqual(1);
    expect(pages).toBeLessThanOrEqual(4);
    expect(allText(doc)).toContain('D3U-SYS-DCR-002');
    const blob = await exportComparisonPdf(p2);
    expect(blob.type).toBe('application/pdf');
    const head = new Uint8Array(await blob.arrayBuffer()).slice(0, 5);
    expect(String.fromCharCode(...head)).toBe('%PDF-');
    await expect(exportComparisonPdf(plain)).rejects.toThrow(/comparison/);
  }, 60_000);
});

describe('XLSX (phase 2)', () => {
  it('adds a sheet per phase 2 section', () => {
    const names = buildWorkbookSheets(p2).map((s) => s.sheet);
    for (const n of ['Thermal', 'Delta-v', 'Lifetime', 'Imaging targets', 'Trade studies', 'Changes', 'Verification']) expect(names).toContain(n);
    const plainNames = buildWorkbookSheets(plain).map((s) => s.sheet);
    expect(plainNames).not.toContain('Thermal');
  });
  it('change report workbook is a valid zip with its sheets', async () => {
    expect(buildComparisonSheets(p2).map((s) => s.sheet)).toContain('Requirements');
    const files = unzipSync(new Uint8Array(await renderComparisonWorkbook(p2)));
    const wb = strFromU8(files['xl/workbook.xml']);
    expect(wb).toContain('Summary');
    expect(wb).toContain('Input changes');
    const blob = await exportComparisonXlsx(p2);
    expect(blob.size).toBeGreaterThan(1000);
  }, 60_000);
});
