import { describe, expect, it } from 'vitest';
import type { ReportContext } from '../model/types';
import { evaluateProject } from '../engine';
import { fakeLinks, fakeOrbit } from '../engine/__tests__/fixtures';
import { listSamples } from '../samples';
import { makeFixtureContext } from './__fixtures__/reportContext';
import { buildPdfDocument } from './pdf';
import { buildReportModel } from './shape';
import { buildWorkbookSheets } from './xlsx';

const demo = (edit?: (p: ReturnType<ReturnType<typeof listSamples>[0]['build']>) => void): ReportContext => {
  const project = listSamples()[0].build();
  edit?.(project);
  const evaluation = evaluateProject(project, { orbit: fakeOrbit(), links: fakeLinks(project) });
  return { ...makeFixtureContext(), project, evaluation, links: fakeLinks(project), orbit: null };
};
const section = (c: ReportContext, id: string) => buildReportModel(c).sections.find((s) => s.id === id)!;
const text = (c: ReportContext, id: string) => JSON.stringify(section(c, id));

describe('mass properties and pointing in exports', () => {
  it('leaves both sections out of projects without a layout', () => {
    const ids = buildReportModel(makeFixtureContext()).sections.map((s) => s.id);
    expect(ids).not.toContain('massprops');
    expect(ids).not.toContain('pointing');
  });
  it('shows the engine values, the masses used, the source and the illustrative label', () => {
    const c = demo();
    const s = section(c, 'massprops');
    const row = s.tables[0].rows[0];
    expect(row[3].v).toBeCloseTo(c.evaluation.massProperties!.stowed.cgOffset![0] * 1000, 9);
    expect(s.tables[1].rows[0][1].v).toBeCloseTo(c.evaluation.massProperties!.stowed.inertia!.xx, 12);
    expect(text(c, 'massprops')).toMatch(/Illustrative positions/);
    expect(text(c, 'massprops')).toMatch(/Rev\. 14\.1/);
    expect(text(c, 'massprops')).toMatch(/CBE masses/);
    expect(text(c, 'pointing')).toMatch(/ECSS-E-HB-60-10A/);
  });
  it('says provisional and lists open issues when a part has no position', () => {
    const c = demo((p) => { delete p.components.find((x) => x.slug === 'battery')!.layout; });
    expect(text(c, 'massprops')).toMatch(/PROVISIONAL: 11\.6 % of the mass has no position/);
    expect(section(c, 'massprops').tables.find((t) => t.id === 'massprops_limits')!.rows.every((r) => r[5].status === 'unchecked')).toBe(true);
    const issues = JSON.stringify(section(c, 'summary').tables.find((t) => t.id === 'open_issues'));
    expect(issues).toMatch(/Mass with a position/);
    expect(buildReportModel(c).kpis.find((k) => k.id === 'cg_offset')!.status).toBe('unchecked');
  });
  it('reaches the workbook and the PDF without unprintable characters', async () => {
    const c = demo();
    expect(buildWorkbookSheets(c).map((s) => JSON.stringify(s).includes('Mass properties')).some(Boolean)).toBe(true);
    const doc = await buildPdfDocument(c);
    const pages = (doc as unknown as { internal: { pages: string[][] } }).internal.pages.slice(1).map((p) => p.join('\n'));
    const mine = pages.filter((p) => /Inertia about the centre|Worst-case disturbance|Pointing error sources/.test(p)).join('\n');
    expect(mine).toMatch(/Inertia about the centre/);
    expect(mine).toMatch(/Pointing error sources/);
    expect(mine).not.toMatch(/\?/);
  });
});
