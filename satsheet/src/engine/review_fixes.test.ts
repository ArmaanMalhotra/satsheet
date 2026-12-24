/** Regression tests for the independent engine review (Phase 3). */
import { describe, expect, test } from 'vitest';
import type { ComparisonOp, Project } from '../model/types';
import { createBlankProject, listSamples } from '../samples';
import { compareEvaluations, computeThermal, evaluateExpression, evaluateProject, runTradeStudy, solveMinimum } from '.';
import { eclipseCooldownK, equilibriumTempK, radiatedPowerW } from './thermal';
import { computePowerBudget } from './power';
import { fakeLinks, fakeOrbit } from './__tests__/fixtures';

const demo3u = () => listSamples()[0].build();
const ext = (p: Project) => ({ orbit: fakeOrbit(), links: fakeLinks(p) });
const val = (e: string, p: Project = createBlankProject()) => evaluateExpression(e, p, {});

describe('review #1/#4: thermal dissipation', () => {
  test('margins never make the cold case warmer (cold uses CBE load)', () => {
    const withM = demo3u();
    const noM = demo3u();
    noM.marginPolicy = 'none';
    noM.systemMarginPct = 0;
    const a = evaluateProject(withM, ext(withM)).thermal!;
    const b = evaluateProject(noM, ext(noM)).thermal!;
    expect(a.coldCaseC).toBeLessThanOrEqual(b.coldCaseC + 1e-9);
    expect(a.coldDissipationW).toBeCloseTo(b.coldDissipationW, 9);
    // …while the hot case does include margins.
    expect(a.hotCaseC).toBeGreaterThan(b.hotCaseC);
  });

  test('hot case defaults to the orbit-average scenario load; hotModeId forces a mode', () => {
    const p = demo3u();
    const ev = evaluateProject(p, ext(p));
    const diss = 0.9;
    expect(ev.thermal!.hotDissipationW).toBeCloseTo(ev.power.scenario.avgLoadW * diss, 9);
    p.thermal!.hotModeId = 'm_payload';
    const ev2 = evaluateProject(p, ext(p));
    const pm = ev2.power.perMode.find((m) => m.modeId === 'm_payload')!;
    expect(ev2.thermal!.hotDissipationW).toBeCloseTo(pm.loadWithSystemMarginW * diss, 9);
    expect(ev2.thermal!.hotDissipationW).toBeGreaterThan(ev.thermal!.hotDissipationW);
  });
});

describe('review #2: solar-cell degradation', () => {
  const psa = (deg: string) => {
    const p = demo3u();
    p.power.panels!.degradationPerYearPct = deg;
    const ev = evaluateProject(p, ext(p));
    return { w: ev.power.sunlitGenerationW, warnings: ev.power.warnings };
  };
  test('bare "1" is read as 1 %/yr with a warning, not 100 %/yr', () => {
    const a = psa('1');
    const b = psa('1 %');
    expect(a.w).toBeGreaterThan(0);
    expect(a.w).toBeCloseTo(b.w, 9);
    expect(a.warnings.some((w) => /read as 1 %\/yr/.test(w))).toBe(true);
  });
  test('more than 10 %/yr warns; 100 % or more is an error', () => {
    expect(psa('15 %').warnings.some((w) => /unusually high/.test(w))).toBe(true);
    const p = demo3u();
    p.power.panels!.degradationPerYearPct = '150';
    const ev = evaluateProject(p, ext(p));
    expect(ev.power.warnings.some((w) => /Error: .*below 100/.test(w))).toBe(true);
  });
});

describe('review #3: absolute temperatures through functions', () => {
  test('min/max keep the degC flag when all arguments are absolute', () => {
    const r = val('max(20 degC, 30 degC)');
    expect('si' in r && r.si).toBeCloseTo(303.15, 9);
    expect('error' in val('max(20 degC, 30 degC) + 10 degC')).toBe(true);
    expect('si' in val('max(20 degC, 30 degC) + 10 K')).toBe(true);
    expect('error' in val('min(20 degC, 5 K)')).toBe(true);
  });
  test('scaling by a pure number keeps it absolute; σT⁴ is allowed', () => {
    expect('error' in val('2 * 20 degC + 1 degC')).toBe(true);
    expect('error' in val('20 degC / 2 + 1 degC')).toBe(true);
    const r = val('5.670374419e-8 W/m^2/K^4 * (27 degC)^4');
    expect('si' in r && r.si).toBeCloseTo(5.670374419e-8 * 300.15 ** 4, 6);
    expect('error' in val('sum(20 degC, 30 degC)')).toBe(true);
    expect('error' in val('round(20 degC) + 1 degC')).toBe(true);
  });
});

describe('review #5: battery discharge efficiency in DoD', () => {
  test('DoD = Ee / (C·n), default n = 0.9 in the samples', () => {
    const p = demo3u();
    const ev = evaluateProject(p, ext(p));
    const s = ev.power.scenario;
    expect(s.dodPct).toBeCloseTo((s.eclipseEnergyWh / (38.5 * 0.9)) * 100, 9);
    p.power.batteryEfficiency = '1';
    const ev1 = evaluateProject(p, ext(p));
    expect(ev1.power.scenario.dodPct).toBeCloseTo((s.eclipseEnergyWh / 38.5) * 100, 9);
    for (const m of ev.power.perMode) expect(m.continuous.dodPct).toBeCloseTo((m.continuous.eclipseEnergyWh / (38.5 * 0.9)) * 100, 9);
  });
  test('pure function: SMAD capacity relation C = Ee/(DoD·n) round-trips', () => {
    const b = computePowerBudget({
      periodMin: 100, eclipseFraction: 0.35, sunlitGenerationW: 20, capacityWh: 20, maxDodPct: 30, batteryEfficiency: 0.9,
      Xe: 0.6, Xd: 0.8, modes: [{ id: 'm', slug: 'm', name: 'M', duty: { kind: 'remainder' } }],
      loads: [{ modeId: 'm', name: 'M', loadCbeW: 5, loadMevW: 5, loadW: 5 }],
      alloc: { perMode: { m: { sunMin: 65, eclMin: 35 } }, unassignedSunMin: 0, unassignedEclMin: 0, warnings: [] },
      warnings: [],
    });
    const Ee = (5 * 35) / 60;
    expect(b.scenario.dodPct).toBeCloseTo((Ee / (20 * 0.9)) * 100, 9);
  });
});

describe('review #7: end-of-eclipse transient', () => {
  test('equilibrium input keeps the temperature constant; no input cools', () => {
    const T0 = 280;
    const q = radiatedPowerW(T0, 0.85, 0.2);
    expect(eclipseCooldownK(T0, q, 0.85, 0.2, 3000, 2100)).toBeCloseTo(T0, 6);
    const cooled = eclipseCooldownK(T0, 0, 0.85, 0.2, 3000, 2100);
    expect(cooled).toBeLessThan(T0);
    // Analytic solution for pure radiation: 1/T³ = 1/T0³ + 3εσA·t/(mc).
    const k = (0.85 * 5.670374419e-8 * 0.2) / 3000;
    const exact = Math.pow(1 / T0 ** 3 + 3 * k * 2100, -1 / 3);
    expect(cooled).toBeCloseTo(exact, 4);
  });
  test('budget: cold minimum is at the end of eclipse when heat capacity is known', () => {
    const p = demo3u();
    const t = evaluateProject(p, ext(p)).thermal!;
    expect(t.coldEclipseC!).toBeLessThan(t.coldCaseC);
    for (const r of t.perComponent) expect(r.predictedMinC).toBeCloseTo(t.coldEclipseC! - t.uncertaintyC, 9);
    // Without capacity it falls back to the orbit average.
    const base = { absorptivity: 0.5, emissivity: 0.85, sunAreaM2: 0.03, earthAreaM2: 0.03, radiatingAreaM2: 0.2, altitudeKm: 500, heaterAvailableW: 0, uncertaintyC: 5, components: [] };
    const c = { solarFlux: 1361, albedo: 0.3, earthIr: 237, eclipseFraction: 0.35, internalW: 2 };
    const r = computeThermal({ ...base, hot: c, cold: c });
    expect(r.coldEclipseC).toBeCloseTo(r.coldCaseC, 12);
    expect(equilibriumTempK(radiatedPowerW(300, 0.85, 0.2), 0.85, 0.2)).toBeCloseTo(300, 9);
  });
});

describe('review #8: unit exponent binds through whitespace', () => {
  test('"2 m ^2" and "2 m ^ 2" are 2 m², parentheses square the quantity', () => {
    for (const e of ['2 m^2', '2 m ^2', '2 m ^ 2']) {
      const r = val(e);
      expect('si' in r && r.si, e).toBeCloseTo(2, 12);
      expect('unit' in r && r.unit, e).toBe('m^2');
    }
    const q = val('(2 m)^2');
    expect('si' in q && q.si).toBeCloseTo(4, 12);
  });
});

describe('review #9: temperature metric deltas', () => {
  test('deltaPct is 0 for temperatures; delta is in K', () => {
    const a = demo3u();
    const b = demo3u();
    b.thermal!.absorptivity = '0.6';
    const r = compareEvaluations(evaluateProject(a, ext(a)), evaluateProject(b, ext(b)), b, a);
    const m = r.metrics.find((x) => x.ref === 'thermal.hot_case')!;
    expect(m.delta).toBeGreaterThan(0);
    expect(m.deltaPct).toBe(0);
  });
});

describe('results that depend on a mass nobody entered stay open', () => {
  const build = (checks: [string, ComparisonOp, string][], full = false) => {
    const p = createBlankProject();
    const root = p.components[0];
    root.values = {};
    const kid = (id: string, mass?: string) => ({ ...structuredClone(root), id, slug: id, name: id, parentId: root.id, values: (mass ? { mass: { expr: mass } } : {}) as Record<string, { expr: string }> });
    p.components.push(kid('bus', '4 kg'), kid('camera', full ? '1 kg' : undefined));
    p.parameters = [{ id: 'q', slug: 'wet', name: 'wet', expr: 'system.mass.total' }] as Project['parameters'];
    p.lifetime = { dragAreaM2: '0.03 m^2', cd: '2.2', solarActivity: 'moderate', limitYears: 25 };
    p.propulsion = { ispS: '220 s', propellantMassExpr: '0.3 kg', maneuvers: [{ id: 'm', name: 'm', kind: 'custom', dvExpr: '10 m/s' }] };
    p.requirements = checks.map(([left, op, right], i) => ({ id: `r${i}`, identifier: `R${i}`, title: '', text: '', status: 'draft', verification: ['auto'], check: { left, op, right } }));
    const ext = { orbit: { ...fakeOrbit(), altitudeKm: 450, perigeeKm: 450, apogeeKm: 450 }, links: [] };
    return { p, ext, st: Object.values(evaluateProject(p, ext).requirements).map((r) => r.status) };
  };
  const CASES: [string, ComparisonOp, string, 'pass' | 'unchecked'][] = [
    ['system.mass.total', '<=', '40 kg', 'unchecked'],
    ['40 kg', '>=', 'wet', 'unchecked'],
    ['system.mass.total', '>=', '1 kg', 'pass'], // more mass only helps
    ['1 kg', '<=', 'wet', 'pass'],
    ['20 N / system.mass.total', '>=', '1 m/s^2', 'unchecked'], // thrust to mass gets worse
    ['30 kg - system.mass.total', '>=', '1 kg', 'unchecked'],
    ['orbit.lifetime', '<=', '90 yr', 'unchecked'],
    ['orbit.lifetime', '>=', '0.01 yr', 'pass'],
    ['deltav.propellant_margin', '>=', '0', 'unchecked'],
    ['deltav.available', '>=', '20 m/s', 'unchecked'],
    ['lifetime.limit', '<=', '30 yr', 'pass'],
    ['deltav.total', '<=', '100 m/s', 'pass'], // a typed Δv does not depend on the mass
  ];
  test('each check', () => {
    expect(build(CASES.map(([a, b, c]) => [a, b, c])).st).toEqual(CASES.map((c) => c[3]));
    expect(new Set(build(CASES.map(([a, b, c]) => [a, b, c]), true).st)).toEqual(new Set(['pass']));
  });
  test('a mass typed on the lifetime page replaces the budget', () => {
    const { p, ext } = build([['orbit.lifetime', '<=', '90 yr']]);
    p.lifetime!.massExpr = '5 kg';
    expect(evaluateProject(p, ext).requirements.r0.status).toBe('pass');
  });
  test('a trade study does not call such a point feasible, and says why', () => {
    const { p, ext } = build([['system.mass.total', '<=', '40 kg']]);
    const variable = { kind: 'componentValue' as const, componentId: 'bus', property: 'mass' };
    const r = runTradeStudy(p, ext, { id: 't', name: 't', variable, range: { from: '1 kg', to: '5 kg', steps: 3 }, outputs: [] });
    expect([r.feasibleMin, r.points.map((x) => x.open)]).toEqual([undefined, [1, 1, 1]]);
    expect(r.warnings.join()).toMatch(/no mass is entered for camera/);
    expect(solveMinimum(p, ext, variable, { from: '1 kg', to: '5 kg' })).toMatchObject({ feasible: false, message: expect.stringMatching(/No value can be confirmed.*camera/) });
  });
});

test('nothing is reported as fine while no loads and no data are entered', () => {
  const p = createBlankProject();
  const mode = p.modes[0].slug;
  const refs = ['power.avg_load', 'power.energy_balance', 'power.eclipse_energy', 'power.required_generation', `power.${mode}.load`, `power.${mode}.margin`, `power.${mode}.dod`, 'data.generated_per_day'];
  for (const r of refs) expect(evaluateExpression(r, p, {}), r).toHaveProperty('error');
  // An entered 0 is a value: a mode with everything off, or a spacecraft that makes no data.
  p.components[0].values.power = { expr: '1 W', byMode: { [p.modes[0].id]: '0 W' } };
  p.components[0].values.data_rate = { expr: '0 bit/s' };
  for (const r of refs) expect(evaluateExpression(r, p, {}), r).toHaveProperty('si');
  // One passive part at 0 W does not show that the loads are known.
  const q = createBlankProject();
  const kid = (id: string, values: Project['components'][number]['values']) => ({ ...structuredClone(q.components[0]), id, slug: id, name: id, parentId: q.components[0].id, values });
  q.components[0].values = {};
  q.components.push(kid('frame', { power: { expr: '0 W' }, data_rate: { expr: '0 bit/s' } }), kid('obc', { mass: { expr: '0.1 kg' } }));
  for (const r of refs) expect(evaluateExpression(r, q, {}), r).toHaveProperty('error');
  // A mode in which only the star tracker has a value, and that is 0 W.
  q.components[2].values.power = { byMode: { [q.modes[1].id]: '1 W' } };
  for (const r of ['load', 'margin', 'dod']) expect(evaluateExpression(`power.${mode}.${r}`, q, {}), r).toHaveProperty('error');
  expect(evaluateExpression(`power.${q.modes[1].slug}.load`, q, {})).toHaveProperty('si');
});
