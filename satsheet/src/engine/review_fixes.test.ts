/** Regression tests for the independent engine review (Phase 3). */
import { describe, expect, test } from 'vitest';
import type { Project } from '../model/types';
import { createBlankProject, listSamples } from '../samples';
import { compareEvaluations, computeThermal, evaluateExpression, evaluateProject } from '.';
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
