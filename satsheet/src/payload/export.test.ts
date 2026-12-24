import { expect, test } from 'vitest';
import { evaluateProject } from '../engine';
import { fakeLinks, fakeOrbit } from '../engine/__tests__/fixtures';
import { buildReportModel } from '../export/shape';
import { buildWorkbookSheets } from '../export/xlsx';
import { pdfSafe } from '../export/format';
import { orderSectionsForPdf } from '../export/pdf';
import { listSamples } from '../samples';
import type { ReportContext } from '../model/types';

const ctx = (id: string): ReportContext => {
  const project = listSamples().find((s) => s.id === id)!.build();
  const links = fakeLinks(project);
  return { project, evaluation: evaluateProject(project, { orbit: fakeOrbit({ altitudeKm: 550 }), links }), links, generatedAt: '2026-12-23T00:00:00Z', appVersion: 'test' };
};

test('report has an imaging payload chapter with the NOAA workings, and no unprintable symbols', () => {
  const model = buildReportModel(ctx('demo-6u-eo'));
  const s = model.sections.find((x) => x.id === 'payload')!;
  expect(orderSectionsForPdf(model).map((x) => x.id)).toContain('payload');
  const noaa = s.tables.find((t) => t.id === 'payload_noaa')!;
  expect(noaa.note).toMatch(/not independently validated/);
  expect(s.paragraphs!.join(' ')).toMatch(/not legal advice/);
  for (const t of s.tables) for (const r of t.rows) {
    expect(r.length).toBe(t.columns.length);
    for (const c of r) expect(pdfSafe(String(c.v ?? ''))).not.toContain('?');
  }
  const planck = noaa.rows.find((r) => r[1].v === 'h')!;
  expect(planck[3].num).toBe(6.62607015e-34);
  expect(buildWorkbookSheets(ctx('demo-6u-eo')).map((x) => x.sheet)).toContain('Imaging payload');
});

test('no chapter without a payload', () => {
  const c = ctx('demo-6u-eo');
  delete c.evaluation.payload;
  expect(buildReportModel(c).sections.some((x) => x.id === 'payload')).toBe(false);
});

test('a bare off-nadir number is refused, not read as radians', () => {
  const p = listSamples().find((s) => s.id === 'demo-6u-eo')!.build();
  const errors = (v: string) => {
    p.payload!.offNadir = v;
    return evaluateProject(p, {}).payload!.errors;
  };
  expect(errors('20')).toEqual([expect.stringContaining('add an angle unit, e.g. "20 deg"')]);
  expect([errors('20 deg'), errors('0')]).toEqual([[], []]);
});
