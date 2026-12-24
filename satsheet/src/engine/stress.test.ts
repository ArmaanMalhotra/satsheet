/**
 * Independent stress tests of the engine: each expected value is derived here from first principles
 * (or cited), not copied from the code under test.
 */
import { describe, expect, it } from 'vitest';
import type { OrbitSpec, Project } from '../model/types';
import { computeOrbit, estimateLifetime, summarizeOrbit } from '../orbit';
import { createBlankProject, listSamples } from '../samples';
import { fakeLinks, fakeOrbit } from './__tests__/fixtures';
import { evaluateExpression, evaluateProject, runTradeStudy, solveMinimum } from '.';

const root = (p: Project) => p.components.find((c) => c.parentId === null)!;
/** Blank project with a 10 kg spacecraft and no margins, so totals are easy to check by hand. */
function base(): Project {
  const p = createBlankProject();
  p.marginPolicy = 'none';
  p.systemMarginPct = 0;
  root(p).values = { mass: { expr: '10 kg' } };
  p.requirements = [];
  return p;
}

describe('lifetime of an orbit given as a TLE', () => {
  // Synthetic GTO-like element set: e = 0.7300000, n = 2.28 rev/day → a = (μ/n²)^(1/3) = 24 384 km,
  // perigee altitude a(1 − e) − R = 205 km, apogee 35 807 km. Low perigee: it must decay.
  const L1 = '1 99999U 26001A   26355.00000000  .00000000  00000-0  00000-0 0  999';
  const L2 = '2 99999  27.0000   0.0000 7300000   0.0000   0.0000  2.28000000    1';
  const sum = (l: string) => [...l].reduce((s, c) => s + (c >= '0' && c <= '9' ? +c : c === '-' ? 1 : 0), 0) % 10;
  it('uses the eccentricity of the element set, not that of the unused elements block', () => {
    const p = base();
    const orbit: OrbitSpec = {
      ...p.orbit,
      source: 'tle',
      tle: { line1: L1 + sum(L1), line2: L2.padEnd(68) + sum(L2) },
      analysis: { ...p.orbit.analysis, startUtc: '2026-12-21T00:00:00Z', durationDays: 1, missionDays: 30 },
    };
    p.orbit = orbit;
    p.lifetime = { dragAreaM2: '0.1 m^2', cd: '2.2', solarActivity: 'moderate', limitYears: 5 };
    const n = (2.28 * 2 * Math.PI) / 86400;
    const a = Math.cbrt(398600.4418 / (n * n));
    const ref = estimateLifetime({ perigeeKm: a * 0.27 - 6378.137, apogeeKm: a * 1.73 - 6378.137, massKg: 10, dragAreaM2: 0.1, cd: 2.2, solarActivity: 'moderate' }).lifetimeYears;
    const ev = evaluateProject(p, { orbit: summarizeOrbit(computeOrbit(orbit, [])) });
    expect(ref).toBeLessThan(50); // it does decay; with e = 0 at the mean altitude the tool said > 200 yr
    expect(ev.lifetime!.lifetimeYears / ref).toBeGreaterThan(0.9);
    expect(ev.lifetime!.lifetimeYears / ref).toBeLessThan(1.1);
  });
});

describe('sizing with requirements that pull in opposite directions', () => {
  // Battery at 200 Wh/kg on a 3 kg bus. x Wh weighs x/200 kg.
  //   capacity ≥ 40 Wh  →  x ≥ 40
  //   mass ≤ 3.4 kg     →  x ≤ 0.4 kg × 200 Wh/kg = 80
  // so exactly [40, 80] Wh is feasible, and both ends of a 10–200 Wh search range fail.
  const project = (): Project => {
    const p = base();
    root(p).values = { mass: { expr: '3 kg + cap / 200 Wh * 1 kg' } };
    p.parameters = [{ id: 'cap', slug: 'cap', name: 'Capacity', expr: '10 Wh' }];
    const req = (id: string, left: string, op: '<=' | '>=', right: string) => ({ id, identifier: id, title: id, text: '', status: 'draft' as const, verification: [], check: { left, op, right } });
    p.requirements = [req('CAP', 'cap', '>=', '40 Wh'), req('MASS', 'system.mass', '<=', '3.4 kg')];
    return p;
  };
  const v = { kind: 'parameter' as const, slug: 'cap' };
  it('finds the smallest feasible battery (40 Wh) although the largest one is too heavy', () => {
    const r = solveMinimum(project(), {}, v, { from: '10 Wh', to: '200 Wh' });
    expect(r.feasible).toBe(true);
    expect(r.value!).toBeCloseTo(40, 1);
    expect(r.message).toMatch(/fail again above it \(they do at 84.35 Wh\)/);
  });
  it('finds the largest feasible battery (80 Wh) although the smallest one is too small', () => {
    const r = solveMinimum(project(), {}, v, { from: '10 Wh', to: '200 Wh' }, undefined, { direction: 'max' });
    expect(r.feasible).toBe(true);
    expect(r.value!).toBeCloseTo(80, 1);
  });
  it('a study says so when the feasible values are not one continuous range', () => {
    const p = project();
    // |x − 100| ≥ 50: feasible below 50 and above 150, not between.
    p.requirements = [{ ...p.requirements[0], check: { left: 'abs(cap - 100 Wh)', op: '>=', right: '50 Wh' } }];
    const r = runTradeStudy(p, {}, { id: 's', name: 's', variable: v, range: { from: '10 Wh', to: '200 Wh', steps: 20 }, outputs: [] });
    expect([r.feasibleMin, r.feasibleMax]).toEqual([10, 200]);
    expect(r.warnings.join(' ')).toMatch(/not one continuous range/);
  });
});

describe('percent and degree traps in requirements', () => {
  // power.dod is a fraction (0.3 = 30 %). "power.dod <= 30" compares 0.95 with 30 and would be green at 95 % DoD.
  const status = (left: string, op: '<=' | '>=', right: string) => {
    const p = base();
    p.parameters = [{ id: 'd', slug: 'dod_now', name: 'd', expr: '95 %' }, { id: 'i', slug: 'inc', name: 'i', expr: '97.4 deg' }, { id: 'r', slug: 'ratio', name: 'r', expr: '0.95' }];
    p.requirements = [{ id: 'q', identifier: 'Q', title: '', text: '', status: 'draft', verification: [], check: { left, op, right } }];
    return evaluateProject(p, {}).requirements.q;
  };
  it('a fraction against a bare number above 1 is an error, not a pass', () => {
    expect(status('dod_now', '<=', '30').status).toBe('error');
    expect(status('dod_now', '<=', '30').message).toMatch(/30 %/);
    expect(status('30', '>=', 'dod_now').status).toBe('error');
  });
  it('an angle against a bare number of degrees is an error, not a pass', () => {
    expect(status('inc', '<=', '90').status).toBe('error');
    expect(status('inc', '<=', '90').message).toMatch(/90 deg/);
  });
  it('unambiguous forms keep working', () => {
    expect(status('dod_now', '<=', '30 %').status).toBe('fail');
    expect(status('dod_now', '<=', '0.3').status).toBe('fail');
    expect(status('dod_now', '<=', '1').status).not.toMatch(/error|fail/);
    expect(status('inc', '<=', '98 deg').status).toBe('warn');
    expect(status('inc', '<=', '1.8').status).toBe('pass');
    expect(status('ratio', '<=', '30').status).toBe('pass');
  });
});

describe('Δv budget with a manoeuvre that has no Δv yet', () => {
  // Error policy (docs/ENGINE.md §3): a requirement never shows pass on top of an incomplete number.
  const withManeuvers = (maneuvers: NonNullable<Project['propulsion']>['maneuvers']) => {
    const p = base();
    p.propulsion = { ispS: '220 s', propellantMassExpr: '0.3 kg', maneuvers };
    p.requirements = [{ id: 'q', identifier: 'Q', title: '', text: '', status: 'draft', verification: [], check: { left: 'deltav.propellant_margin', op: '>=', right: '10 %' } }];
    return evaluateProject(p, {});
  };
  const ok = { id: 'a', name: 'Avoidance', kind: 'custom' as const, dvExpr: '10 m/s' };
  it('the complete budget passes (10 m/s from 10 kg at 220 s needs 46.2 g; 300 g loaded)', () => {
    // m = 10·(1 − e^(−10/(220·9.80665))) = 0.04624 kg
    const ev = withManeuvers([ok]);
    expect(ev.deltaV!.requiredPropellantKg).toBeCloseTo(0.04624, 5);
    expect(ev.requirements.q.status).toBe('pass');
  });
  it.each([
    [{ id: 'b', name: 'Drag make-up', kind: 'dragMakeup' as const, years: 5 }],
    [{ id: 'b', name: 'Collision', kind: 'custom' as const }],
    [{ id: 'b', name: 'Raise', kind: 'hohmann' as const }],
    [{ id: 'b', name: 'Plane', kind: 'planeChange' as const }],
  ])('$name without its input: requirement is an error, not a pass; the partial sum still shows', (m) => {
    const ev = withManeuvers([ok, m]);
    expect(ev.requirements.q.status).toBe('error');
    expect(ev.deltaV!.requiredPropellantKg).toBeCloseTo(0.04624, 5);
    expect(ev.errors.some((e) => e.message.includes(m.name))).toBe(true);
  });
});

describe('unit traps', () => {
  const val = (e: string) => evaluateExpression(e, createBlankProject(), {});
  it('"10 mbps" is not 0.01 bit/s: sub-bit data units are rejected with a hint', () => {
    for (const u of ['mbps', 'mbit/s', 'mbit', 'mb', 'mB', 'ubit', 'cb', 'nbps']) expect(val(`10 ${u}`), u).toHaveProperty('error');
    expect((val('10 mbps') as { error: string }).error).toMatch(/Mbps/);
    // IEC 80000-13: M = 10^6, k = 10^3, B = 8 bit.
    expect(val('10 Mbps')).toMatchObject({ si: 1e7 });
    expect(val('1 MB')).toMatchObject({ si: 8e6 });
    expect(val('1 kbit')).toMatchObject({ si: 1e3 });
  });
  it('"110 %" is out of range for an efficiency or DoD, not 1.1 %', () => {
    const p = base();
    p.power.maxDodPct = '110 %';
    const ev = evaluateProject(p, {});
    expect(ev.errors.map((e) => e.message).join(' ')).toMatch(/depth of discharge must be between 0 and 100 %/i);
    expect(ev.power.battery.maxDodPct).not.toBeCloseTo(1.1, 6);
    p.power.maxDodPct = '30'; // a bare number is still read as percent, with a warning
    expect(evaluateProject(p, {}).power.battery.maxDodPct).toBeCloseTo(30, 9);
  });
});

describe('power budget: battery discharge in sunlight', () => {
  // T = 90 min, eclipse 30 min. Array 30 W, ideal paths, 40 Wh battery.
  //   eclipse: 10 W × 0.5 h = 5 Wh                                      → 12.5 %
  //   then 30 min of a 40 W mode in sun: deficit (40 − 30) × 0.5 h = 5 Wh → 25 % below full
  //   last 30 min: surplus 20 W × 0.5 h = 10 Wh → full again, so the orbit is sustainable.
  // DoD is defined on eclipse energy (SMAD §11.4) and stays 12.5 %, but the user must be told about 25 %.
  const run = (highW: number) => {
    const p = base();
    p.modes = [
      { id: 'hi', slug: 'hi', name: 'Downlink', duty: { kind: 'sunlit', value: 50 } },
      { id: 'lo', slug: 'lo', name: 'Idle', duty: { kind: 'remainder' } },
    ];
    root(p).values.power = { byMode: { hi: `${highW} W`, lo: '10 W' } };
    p.power = { arrayMode: 'direct', sunlitGenerationW: '30 W', batteryCapacityWh: '40 Wh', maxDodPct: '20 %', batteryEfficiency: '1', eclipsePathEfficiency: '1', daylightPathEfficiency: '1', eclipseCase: 'max' };
    return evaluateProject(p, { orbit: fakeOrbit({ periodMin: 90, eclipseFractionMax: 1 / 3 }) }).power;
  };
  it('warns that the battery goes deeper than the eclipse DoD', () => {
    const b = run(40);
    expect(b.scenario.positive).toBe(true);
    expect(b.scenario.dodPct).toBeCloseTo(12.5, 6);
    expect(Math.min(...b.profile.map((x) => x.socPct))).toBeCloseTo(75, 6);
    expect(b.warnings.join(' ')).toMatch(/25\.0 % below full/);
  });
  it('says nothing when sunlight always covers the load', () => {
    expect(run(25).warnings.join(' ')).not.toMatch(/below full/);
  });
});

describe('data budget over a link that does not close', () => {
  it('warns that the capacity is not real', () => {
    const p = listSamples()[0].build();
    const run = (marginDb: number) => evaluateProject(p, { orbit: fakeOrbit(), links: fakeLinks(p, marginDb) }).data.warnings.join(' ');
    expect(run(-2)).toMatch(/does not close/);
    expect(run(6)).not.toMatch(/does not close/);
  });
});

describe('an infinite value never passes a "<=" requirement', () => {
  // DoD = Ee / (C·n) → ∞ as C → 0. The comparison tolerance 1e-9 × max(|l|, |r|) was then ∞ too, so ∞ <= 30 % held.
  const project = (cap: string): Project => {
    const p = base();
    p.modes = [{ id: 'm', slug: 'm', name: 'M', duty: { kind: 'remainder' } }];
    root(p).values.power = { expr: '5 W' };
    p.power = { ...p.power, arrayMode: 'direct', sunlitGenerationW: '20 W', batteryCapacityWh: cap, maxDodPct: '30 %', batteryEfficiency: '0.9' };
    p.requirements = [{ id: 'q', identifier: 'Q', title: '', text: '', status: 'draft', verification: [], check: { left: 'power.dod', op: '<=', right: '30 %' } }];
    return p;
  };
  const ext = { orbit: fakeOrbit({ periodMin: 90, eclipseFractionMax: 1 / 3 }) };
  it('a 0 Wh battery fails the DoD requirement', () => {
    expect(evaluateProject(project('0 Wh'), ext).requirements.q.status).toBe('fail');
    expect(evaluateProject(project('-10 Wh'), ext).requirements.q.status).toBe('fail');
  });
  it('sizing from 0 Wh finds 5 W × 0.5 h / (0.3 × 0.9) = 9.26 Wh, not 0 Wh', () => {
    const r = solveMinimum(project('0 Wh'), ext, { kind: 'config', path: 'power.batteryCapacityWh' }, { from: '0 Wh', to: '50 Wh' });
    expect(r.value!).toBeCloseTo(2.5 / 0.27, 1);
  });
  it('the same holds inside if()', () => {
    const p = project('0 Wh');
    p.parameters = [{ id: 'f', slug: 'flag', name: 'f', expr: 'if(power.dod <= 30 %, 1, 0)' }];
    expect(evaluateProject(p, ext).params.f.si).toBe(0);
  });
});

describe('battery on an orbit whose ground pass falls in eclipse', () => {
  // T = 95 min, eclipse 35 min, 6 W base load, 45 W downlink, 40 Wh × 0.9 = 36 Wh deliverable.
  // Contact 30 min/day → 30/1440 × 95 = 1.98 min per average orbit, 0.73 min of it in eclipse:
  //   average DoD = (6 × 35 + 39 × 0.729)/60 / 36 = 11.0 %
  // One real 10-minute pass in eclipse: (6 × 25 + 45 × 10)/60 = 10 Wh → 27.8 %.
  it('warns with the DoD of that orbit; the average figure is unchanged', () => {
    const p = base();
    p.modes = [
      { id: 'n', slug: 'n', name: 'Nominal', duty: { kind: 'remainder' } },
      { id: 'd', slug: 'dl', name: 'Downlink', duty: { kind: 'contact', value: 100 } },
    ];
    root(p).values.power = { byMode: { n: '6 W', d: '45 W' } };
    p.power = { arrayMode: 'direct', sunlitGenerationW: '30 W', batteryCapacityWh: '40 Wh', maxDodPct: '25 %', batteryEfficiency: '0.9', eclipsePathEfficiency: '0.6', daylightPathEfficiency: '0.8', eclipseCase: 'max' };
    const orbit = fakeOrbit({ periodMin: 95, eclipseFractionMax: 35 / 95, contactMinPerDay: 30, longestEclipseContactMin: 10 });
    const b = evaluateProject(p, { orbit }).power;
    expect(b.scenario.dodPct).toBeCloseTo(((6 * 35 + 39 * (30 / 1440) * 35) / 60 / 36) * 100, 6);
    expect(b.warnings.join(' ')).toMatch(/27\.8 %/);
    delete orbit.longestEclipseContactMin;
    expect(evaluateProject(p, { orbit }).power.warnings.join(' ')).not.toMatch(/ground pass/);
  });
});

describe('disposal compliance depends on solar activity', () => {
  it('compliant at moderate activity but not at low: says so with the low-activity lifetime', () => {
    // 3U at 500 km, B = 33.3 kg/m²: 1.9 yr at moderate, 11.8 yr at low activity (same NRLMSIS tables).
    const p = base();
    root(p).values = { mass: { expr: '3.66 kg' } };
    p.lifetime = { dragAreaM2: '0.05 m^2', cd: '2.2', solarActivity: 'moderate', limitYears: 5 };
    const low = estimateLifetime({ altitudeKm: 500, massKg: 3.66, dragAreaM2: 0.05, cd: 2.2, solarActivity: 'low' }).lifetimeYears;
    const lt = evaluateProject(p, { orbit: fakeOrbit() }).lifetime!;
    expect(low).toBeGreaterThan(5);
    expect(lt.compliant).toBe(true);
    expect(lt.warnings.join(' ')).toContain(`${low.toFixed(1)} yr`);
    p.lifetime.solarActivity = 'low';
    expect(evaluateProject(p, { orbit: fakeOrbit() }).lifetime!.compliant).toBe(false);
  });
});

it('stations that count passes below the elevation of the link budget are named', () => {
  const p = listSamples().find((x) => x.id === 'demo-6u-eo')!.build();
  const warn = () => evaluateProject(p, {}).data.warnings.filter((w) => w.includes('its margin is lower') || w.includes('Its margin is lower'));
  expect(warn()).toEqual([]);
  p.groundStations[0].minElevationDeg = 5;
  expect(warn()).toEqual([expect.stringMatching(/Svalbard.*counts passes below 10°/)]);
  p.groundStations[0].useForData = false;
  expect(warn()).toEqual([]);
});
