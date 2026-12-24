import { describe, expect, test } from 'vitest';
import type { Project, TradeStudy } from '../model/types';
import { listSamples } from '../samples';
import {
  addBaseline,
  compareEvaluations,
  countChanges,
  createBaseline,
  dependenciesOf,
  dependentsOf,
  diffProjects,
  evaluateProject,
  impactedComponentIds,
  parseLiteral,
  previewChange,
  runTradeStudy,
  setVariable,
  solveMinimum,
} from '.';
import { fakeLinks, fakeOrbit } from './__tests__/fixtures';

const demo3u = () => listSamples()[0].build();
const demo6u = () => listSamples()[1].build();
const ext3 = (p: Project) => ({ orbit: fakeOrbit(), links: fakeLinks(p) });
const ext6 = (p: Project) => ({
  orbit: fakeOrbit({ periodMin: 95.6, altitudeKm: 550, inclinationDeg: 97.6, eclipseFractionMax: 0.36, eclipseFractionMin: 0.33, eclipseFractionMean: 0.345, noEclipseDays: 0, contactMinPerDay: 110, passesPerDay: 14, maxGapHours: 8 }),
  links: fakeLinks(p),
});

describe('baselines & diff', () => {
  test('createBaseline deep-copies and strips nested baselines', () => {
    const p = demo3u();
    const b1 = createBaseline(p, 'PDR', 'first', fakeOrbit(), { createdAt: '2027-02-01T00:00:00Z' });
    const p2 = addBaseline(p, b1);
    const b2 = createBaseline(p2, 'PDR');
    expect(b1.id).toBe('b_pdr');
    expect(b2.id).toBe('b_pdr_2');
    expect(b2.snapshot.baselines).toBeUndefined();
    expect(b1.createdAt).toBe('2027-02-01T00:00:00Z');
    expect(b2.createdAt).toBe(p.updatedAt);
    p.components[0].name = 'changed';
    expect(b1.snapshot.components[0].name).toBe('Demo 3U CubeSat');
    expect(b1.orbitSummary?.periodMin).toBe(94.6);
  });
  test('identical projects have no changes', () => {
    expect(countChanges(diffProjects(demo3u(), demo3u()))).toBe(0);
  });
  test('human-readable labels', () => {
    const a = demo3u();
    const b = demo3u();
    b.components.find((c) => c.id === 'c_battery')!.values.mass.expr = '350 g';
    b.components.find((c) => c.id === 'c_obc')!.values.power.expr = '0.5 W';
    b.components.find((c) => c.id === 'c_uhf_trx')!.values.power.byMode!.m_downlink = '4 W';
    b.components = b.components.filter((c) => c.id !== 'c_mli');
    b.components.push({ id: 'c_new', parentId: 'c_spacecraft', name: 'New thing', slug: 'new_thing', quantity: 1, maturity: 'estimate', sort: 99, values: {} });
    b.orbit.elements!.altitudeKm = 550;
    b.parameters[0].expr = '4.5 kg';
    b.modes[2].duty = { kind: 'eclipse', value: 80 };
    b.requirements[0].check!.right = '3.9 kg';
    b.systemMarginPct = 15;
    b.power.batteryCapacityWh = '50 Wh';
    const d = diffProjects(a, b);
    expect(d.components.added).toEqual([{ id: 'c_new', name: 'New thing' }]);
    expect(d.components.removed.map((x) => x.id)).toEqual(['c_mli']);
    const labels = d.components.changed.flatMap((c) => c.changes.map((x) => `${x.label}: ${x.before} → ${x.after}`));
    expect(labels).toContain('Battery pack 38.5 Wh (2s2p Li-ion) · mass: 310 g → 350 g');
    expect(labels).toContain('On-board computer · power: 0.4 W → 0.5 W');
    expect(labels).toContain('UHF transceiver (1 W RF) · power (Downlink): 3.6 W → 4 W');
    expect(d.orbit.map((x) => `${x.label}: ${x.before} → ${x.after}`)).toContain('Orbit altitude: 500 km → 550 km');
    expect(d.parameters[0]).toMatchObject({ label: 'max_mass', before: '4 kg', after: '4.5 kg' });
    expect(d.modes[0]).toMatchObject({ label: 'Mode Payload on · duty', before: 'eclipse 90', after: 'eclipse 80' });
    expect(d.requirements[0].label).toBe('SYS-001 · check');
    expect(d.other.map((x) => x.label)).toEqual(expect.arrayContaining(['System margin', 'Power · batteryCapacityWh']));
  });
  test('compareEvaluations: metrics, changed refs and requirement status changes', () => {
    const a = demo3u();
    const b = demo3u();
    b.components.find((c) => c.id === 'c_payload_exp')!.values.mass.expr = '1.2 kg';
    const ea = evaluateProject(a, ext3(a));
    const eb = evaluateProject(b, ext3(b));
    const r = compareEvaluations(ea, eb, b);
    const m = r.metrics.find((x) => x.ref === 'system.mass')!;
    expect(m.delta).toBeCloseTo(0.6, 9);
    expect(m.deltaPct).toBeCloseTo((0.6 / ea.mass.totalCbe) * 100, 9);
    expect(r.metrics.some((x) => x.ref === 'link.uhf_downlink.margin')).toBe(true);
    expect(r.changedRefs.some((x) => x.ref === 'experiment.mass')).toBe(true);
    expect(r.changedRefs.some((x) => x.ref === 'battery.mass')).toBe(false);
    const sys1 = r.requirementChanges.find((x) => x.identifier === 'SYS-001')!;
    expect(sys1.before).toBe('pass');
    expect(sys1.after).toBe('fail');
    expect(sys1.title).toBe('Launch mass');
    for (const x of [...r.metrics, ...r.changedRefs]) expect(Number.isFinite(x.deltaPct)).toBe(true);
  });
});

describe('dependencies & impact', () => {
  test('dependentsOf battery mass reaches eps, spacecraft, system mass, budgets and requirements', () => {
    const p = demo3u();
    const deps = dependentsOf(p, 'battery.mass');
    const refs = deps.map((d) => d.ref);
    expect(refs).toContain('eps.mass');
    expect(refs).toContain('spacecraft.mass');
    expect(refs).toContain('SYS-001');
    expect(deps.find((d) => d.ref === 'eps.mass')!.depth).toBe(1);
    expect(refs).not.toContain('SYS-005'); // link margin does not depend on mass
    expect(impactedComponentIds(p, 'battery.mass').sort()).toEqual(['c_eps', 'c_spacecraft'].sort());
  });
  test('power value impacts power budget, thermal and power requirements', () => {
    const p = demo3u();
    const refs = dependentsOf(p, 'experiment.power.payload').map((d) => d.ref);
    expect(refs).toEqual(expect.arrayContaining(['payload.power.payload', 'power.*', 'thermal.*', 'SYS-002', 'SYS-003', 'THM-001']));
    expect(refs).not.toContain('SYS-001');
  });
  test('parameters and formulas', () => {
    const p = demo6u();
    const deps = dependentsOf(p, 'focal_length').map((d) => d.ref);
    expect(deps).toEqual(expect.arrayContaining(['gsd', 'PL-001']));
    const back = dependenciesOf(p, 'gsd').map((d) => d.ref);
    expect(back).toEqual(expect.arrayContaining(['pixel_pitch', 'focal_length', 'orbit.*']));
    expect(dependentsOf(p, 'orbit.altitude').map((d) => d.ref)).toEqual(expect.arrayContaining(['gsd', 'power.*', 'link.xband_downlink.*', 'OPS-001']));
    expect(dependentsOf(p, 'focal_length', { direct: true }).map((d) => d.ref)).toEqual(['gsd', 'payload.*']);
  });
  test('dependencies of a requirement', () => {
    const p = demo3u();
    const r = dependenciesOf(p, 'req:r_mass', { hideOwn: true }).map((d) => d.ref);
    expect(r).toEqual(expect.arrayContaining(['max_mass', 'spacecraft.mass', 'battery.mass']));
    expect(r.some((x) => x.endsWith('.own'))).toBe(false);
  });
  test('previewChange swaps a battery and reports impact without mutating the input', () => {
    const p = demo3u();
    const before = JSON.stringify(p);
    const r = previewChange(p, ext3(p), (q) => {
      const b = q.components.find((c) => c.id === 'c_battery')!;
      b.values.mass.expr = '620 g';
      q.power.batteryCapacityWh = '77 Wh';
    });
    expect(JSON.stringify(p)).toBe(before);
    expect(r.metrics.find((m) => m.ref === 'system.mass')!.delta).toBeCloseTo(0.31, 9);
    expect(r.metrics.find((m) => m.ref === 'power.dod')!.delta).toBeLessThan(0);
    expect(r.project.power.batteryCapacityWh).toBe('77 Wh');
  });
});

describe('trade studies', () => {
  test('parseLiteral', () => {
    expect(parseLiteral('20 Wh')).toMatchObject({ value: 20, unit: 'Wh', si: 72000 });
    expect(parseLiteral('-20 degC')).toMatchObject({ value: -20, unit: 'degC' });
    expect(parseLiteral('-20 degC').si).toBeCloseTo(253.15, 9);
    expect(parseLiteral('0.8')).toMatchObject({ value: 0.8, unit: '' });
    expect(() => parseLiteral('battery.mass')).toThrow();
  });
  test('setVariable for parameter, component value (per mode / all modes) and config', () => {
    const p = demo3u();
    expect(setVariable(p, { kind: 'parameter', slug: 'max_mass' }, '5 kg').parameters[0].expr).toBe('5 kg');
    const q = setVariable(p, { kind: 'componentValue', componentId: 'c_uhf_trx', property: 'power', modeId: 'm_downlink' }, '5 W');
    expect(q.components.find((c) => c.id === 'c_uhf_trx')!.values.power.byMode!.m_downlink).toBe('5 W');
    const r = setVariable(p, { kind: 'componentValue', componentId: 'c_uhf_trx', property: 'power' }, '2 W');
    expect(r.components.find((c) => c.id === 'c_uhf_trx')!.values.power).toEqual({ expr: '2 W' });
    expect(setVariable(p, { kind: 'config', path: 'power.panels.areaM2' }, '0.1 m^2').power.panels!.areaM2).toBe('0.1 m^2');
    expect(setVariable(p, { kind: 'config', path: 'systemMarginPct' }, '15').systemMarginPct).toBe(15);
    expect(setVariable(p, { kind: 'config', path: 'thermal.uncertaintyC' }, '10').thermal!.uncertaintyC).toBe(10);
    expect(p.parameters[0].expr).toBe('4 kg'); // input untouched
    expect(() => setVariable(p, { kind: 'parameter', slug: 'nope' }, '1')).toThrow(/Unknown parameter/);
    expect(() => setVariable(p, { kind: 'config', path: 'components.0' }, '1')).toThrow();
  });
  test('battery sweep: DoD falls with capacity; feasibility bounds', () => {
    const p = demo3u();
    const study: TradeStudy = {
      id: 't1', name: 'Battery', variable: { kind: 'config', path: 'power.batteryCapacityWh' },
      range: { from: '10 Wh', to: '60 Wh', steps: 11 }, outputs: ['power.dod', 'system.mass.total', 'nope.x'],
    };
    const r = runTradeStudy(p, ext3(p), study);
    expect(r.points).toHaveLength(11);
    expect(r.points[0].input).toBe(10);
    expect(r.points[10].input).toBe(60);
    expect(r.points[0].inputUnit).toBe('Wh');
    const dods = r.points.map((x) => x.outputs['power.dod']);
    for (let i = 1; i < dods.length; i++) expect(dods[i]).toBeLessThan(dods[i - 1]);
    expect(r.outputUnits['power.dod']).toBe('');
    expect(r.outputUnits['system.mass.total']).toBe('kg');
    expect(r.warnings.join()).toMatch(/nope\.x/);
    // DoD ≤ 30 % needs capacity ≥ Ee/0.3 ≈ 20.3 Wh → infeasible at 10, 15, 20 Wh
    expect(r.points[0].fail).toBeGreaterThan(0);
    expect(r.feasibleMin).toBe(25);
    expect(r.feasibleMax).toBe(60);
  });
  test('solveMinimum sizes the battery for the DoD requirement', () => {
    const p = demo3u();
    const ev = evaluateProject(p, ext3(p));
    const res = solveMinimum(p, ext3(p), { kind: 'config', path: 'power.batteryCapacityWh' }, { from: '5 Wh', to: '100 Wh' }, { requirementId: 'r_dod' });
    expect(res.feasible).toBe(true);
    const expected = ev.power.scenario.eclipseEnergyWh / (0.3 * 0.9); // DoD = Ee/(C·n), n = 0.9
    expect(Math.abs(res.value! - expected) / expected).toBeLessThan(1e-3);
    expect(res.literal).toMatch(/Wh$/);
    expect(res.iterations).toBeLessThan(40);
  });
  test('solveMinimum: whole requirement set, infeasible and already-feasible ranges, max direction', () => {
    const p = demo3u();
    const area = { kind: 'config' as const, path: 'power.panels.areaM2' };
    const r = solveMinimum(p, ext3(p), area, { from: '0.01 m^2', to: '0.2 m^2' });
    expect(r.feasible).toBe(true);
    expect(r.value!).toBeGreaterThan(0.01);
    expect(r.value!).toBeLessThan(0.136); // the sample's current panel area
    expect(solveMinimum(p, ext3(p), area, { from: '0.001 m^2', to: '0.002 m^2' }).feasible).toBe(false);
    expect(solveMinimum(p, ext3(p), area, { from: '0.12 m^2', to: '0.2 m^2' }).message).toMatch(/Already feasible/);
    const mx = solveMinimum(p, ext3(p), { kind: 'componentValue', componentId: 'c_payload_exp', property: 'mass' }, { from: '0.1 kg', to: '3 kg' }, { requirementId: 'r_mass' }, { direction: 'max' });
    expect(mx.feasible).toBe(true);
    expect(mx.value!).toBeGreaterThan(0.6);
    expect(mx.value!).toBeLessThan(1.0);
  });
  test('performance: 25-point study on the 6U sample in < 300 ms', () => {
    const p = demo6u();
    const study: TradeStudy = { id: 't', name: 'area', variable: { kind: 'config', path: 'power.panels.areaM2' }, range: { from: '0.1 m^2', to: '0.4 m^2', steps: 25 }, outputs: ['power.margin', 'thermal.hot_case', 'system.mass.total'] };
    runTradeStudy(p, ext6(p), study); // warm-up
    const t0 = performance.now();
    const r = runTradeStudy(p, ext6(p), study);
    const dt = performance.now() - t0;
    expect(r.points).toHaveLength(25);
    expect(r.warnings).toEqual([]);
    expect(dt).toBeLessThan(process.env.CI ? 1500 : 300); // CI runners are slower
  });
});
