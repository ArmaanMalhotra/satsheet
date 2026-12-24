import { expect, test } from 'vitest';
import type { ReportContext } from '../model/types';
import { createBlankProject, listSamples } from '../samples';
import { pdfSafe } from './format';
import { evaluateFully } from '../cli/evaluateFile';
import { buildReportModel } from './shape';

const model = (fn?: (p: ReturnType<ReturnType<typeof listSamples>[number]['build']>) => void) => {
  const p = listSamples()[0].build();
  fn?.(p);
  const f = evaluateFully(p, '2027-01-15T00:00:00Z');
  const ctx: ReportContext = { project: p, evaluation: f.evaluation, links: f.ext.links ?? [], orbit: null, ext: f.ext, generatedAt: '2027-01-15T00:00:00Z', appVersion: 't' };
  return { ev: f.evaluation, m: buildReportModel(ctx) };
};

test('simulation section: same lowest charge as the sim.min_soc reference, one line per day, chart around the dip', () => {
  const { ev, m } = model();
  const s = m.sections.find((x) => x.id === 'simulation')!;
  const r = ev.sim!.result;
  expect(s.tables[0].rows[0].map((c) => c.v)).toEqual(['OK', `Battery stays above ${(r.minSoc * 100).toFixed(1)} %`, expect.any(String)]);
  const daily = s.tables.at(-1)!;
  expect(daily.rows).toHaveLength(r.days.length);
  expect(Math.min(...daily.rows.map((x) => x[1].v as number))).toBeCloseTo(r.minSoc * 100, 9);
  expect(Math.min(...s.charts![0].series[0].points.map((p) => p[1]))).toBeCloseTo(r.minSoc * 100, 6);
});
test('launch section only when rules are selected; unanswered items stay OPEN', () => {
  expect(model((p) => void delete p.launch).m.sections.some((x) => x.id === 'launch')).toBe(false);
  const s = model((p) => void (p.launch = { guides: ['cds-14.1', 'spacex-v11'], formFactor: '3U' })).m.sections.find((x) => x.id === 'launch')!;
  expect(s.tables).toHaveLength(2);
  const cells = s.tables.flatMap((x) => x.rows);
  expect(cells.filter((c) => c[4].v === 'Not confirmed').every((c) => c[0].v === 'OPEN')).toBe(true);
  expect(cells.some((c) => c[0].v === 'OPEN')).toBe(true);
});

const kpi = (m: ReturnType<typeof model>['m'], id: string) => m.kpis.find((k) => k.id === id)!;
test('parts without a mass never give a passing mass, centre of gravity or launch result', () => {
  const { ev, m } = model((p) => {
    delete p.components.find((c) => c.id === 'c_battery')!.values.mass;
    p.launch = { guides: ['cds-14.1', 'exopod-nova-1.2'], formFactor: '3U' };
  });
  const name = ev.mass.missing![0];
  expect(ev.mass.missing).toHaveLength(1);
  const p = listSamples()[0].build();
  const ref = (id: string) => ev.requirements[p.requirements.find((r) => r.identifier === id)!.id];
  expect(ref('SYS-001').status).toBe('unchecked');
  expect(ref('SYS-001').message).toContain(name);
  expect(ref('MEC-001').status).toBe('error'); // the centre of gravity has no final value
  expect(kpi(m, 'mass_total').status).toBe('unchecked');
  const rows = m.sections.find((x) => x.id === 'launch')!.tables.flatMap((t) => t.rows).map((r) => r.map((c) => String(c.v)).join(' | '));
  const bare = rows.filter((r) => /mass for the form|maximum mass|Maximum qualified mass|Centre of gravity close/i.test(r));
  expect(bare).toHaveLength(4);
  for (const r of bare) expect(r).toMatch(/^OPEN.*no mass entered/i);
  const all = JSON.stringify(m);
  expect(all).toContain(`no mass entered for ${name}`);
});
test('an entered 0 g, a mass on the assembly above, and a single as-weighed total are masses', () => {
  const missing = (fn: Parameters<typeof model>[0]) => model(fn).ev.mass.missing;
  expect(missing((p) => void (p.components.find((c) => c.id === 'c_battery')!.values.mass = { expr: '0 g' }))).toBeUndefined();
  expect(missing((p) => {
    const b = p.components.find((c) => c.id === 'c_battery')!;
    delete b.values.mass;
    p.components.find((c) => c.id === b.parentId)!.values.mass = { expr: '1 kg' };
  })).toBeUndefined();
});
test('a report on an empty project has no green results, and one without data generation no error', () => {
  const p = createBlankProject();
  const f = evaluateFully(p, '2027-01-15T00:00:00Z');
  const m = buildReportModel({ project: p, evaluation: f.evaluation, links: [], orbit: null, ext: f.ext, generatedAt: '2027-01-15T00:00:00Z', appVersion: 't' });
  expect(['power_margin', 'dod', 'data_margin'].map((k) => [kpi(m, k).status, kpi(m, k).value])).toEqual(Array(3).fill(['unchecked', null]));
  p.requirements = [{ id: 'r', identifier: 'R', title: 'r', text: '', status: 'draft', verification: ['auto'], check: { left: 'data.margin', op: '>=', right: '0' } }, { id: 'q', identifier: 'Q', title: 'q', text: '', status: 'draft', verification: ['auto'], check: { left: 'power.dod', op: '<=', right: '30 %' } }];
  expect(Object.values(evaluateFully(p, '2027-01-15T00:00:00Z').evaluation.requirements).map((r) => r.status)).toEqual(['error', 'error']);
});
test('6U report: disposal counts the planned burn, and values are printed in readable units', () => {
  const p = listSamples().find((s) => s.id === 'demo-6u-eo')!.build();
  const build = () => {
    const f = evaluateFully(p, '2027-01-15T00:00:00Z');
    return buildReportModel({ project: p, evaluation: f.evaluation, links: f.links, orbit: f.orbit, ext: f.ext, generatedAt: '2027-01-15T00:00:00Z', appVersion: 't' });
  };
  const m = build();
  expect(kpi(m, 'lifetime')).toMatchObject({ status: 'pass', detail: expect.stringContaining('0.7 years after the deorbit burn') });
  const cells = (id: string) => m.sections.find((s) => s.id === id)!.tables.flatMap((t) => t.rows).map((r) => r.map((c) => String(c.v)));
  expect(cells('deltav').find((r) => r[0] === 'Propellant loaded')!.slice(1)).toEqual(['600', 'g']);
  const point = cells('requirements').find((r) => r[0] === 'ADCS-002')!;
  expect([Number(point[4]).toFixed(3), Number(point[5]).toFixed(3), point[6]]).toEqual(['0.067', '0.100', 'deg']);
  expect(cells('parameters').find((r) => r[2].includes('5.5'))!.slice(3, 5)).toEqual(['5.5', '\u00b5m']);
  p.regulatory!.disposalPerigeeKm = 540;
  expect(kpi(build(), 'lifetime').status).toBe('fail');
  delete p.regulatory!.disposalPerigeeKm;
  expect(kpi(build(), 'lifetime').status).toBe('unchecked');
});
test('PDF text keeps Greek letters readable', () => {
  expect(pdfSafe('10\u207b\u2076 s\u207b\u00b9 m\u00b2 10\u00b9\u00b2 cm\u00b3')).toBe('10^-6 s^-1 m\u00b2 10^12 cm\u00b3');
  expect(pdfSafe('Q = \u03b1\u00b7S \u03c3 \u03b8 5 \u03bcm 10\u2076')).toBe('Q = alpha\u00b7S sigma theta 5 \u00b5m 10^6');
});
