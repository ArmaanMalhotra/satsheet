import { describe, expect, test } from 'vitest';
import type { Mode, Project } from '../model/types';
import { createBlankProject } from '../samples';
import { evaluateExpression, evaluateProject } from '.';
import { allocateModes, requiredArrayPowerW, requiredBatteryCapacityWh, solarArrayOutputW } from './power';
import { fakeOrbit } from './__tests__/fixtures';

const close = (a: number, b: number, tol = 1e-9) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol * Math.max(1, Math.abs(b)));
const mode = (id: string, kind: Mode['duty']['kind'], value?: number): Mode => ({ id, slug: id, name: id, duty: value === undefined ? { kind } : { kind, value } });

describe('allocateModes', () => {
  const T = 100;
  const fe = 0.4; // Te = 40, Ts = 60
  test('eclipse / sunlit / contact / fraction / minutes / remainder / none', () => {
    const a = allocateModes(
      [mode('ecl', 'eclipse', 50), mode('sun', 'sunlit', 10), mode('con', 'contact'), mode('fr', 'fraction', 5), mode('mpo', 'minutesPerOrbit', 2), mode('rem', 'remainder'), mode('off', 'none')],
      T,
      fe,
      144, // 144 min/day → 10 min per 100-min orbit
    );
    expect(a.warnings).toEqual([]);
    close(a.perMode.ecl.eclMin, 20);
    close(a.perMode.ecl.sunMin, 0);
    close(a.perMode.sun.sunMin, 6);
    close(a.perMode.con.eclMin, 4);
    close(a.perMode.con.sunMin, 6);
    close(a.perMode.fr.eclMin, 2);
    close(a.perMode.fr.sunMin, 3);
    close(a.perMode.mpo.eclMin, 0.8);
    close(a.perMode.mpo.sunMin, 1.2);
    close(a.perMode.rem.eclMin, 40 - 20 - 4 - 2 - 0.8);
    close(a.perMode.rem.sunMin, 60 - 6 - 6 - 3 - 1.2);
    expect(a.perMode.off).toEqual({ sunMin: 0, eclMin: 0 });
    const total = Object.values(a.perMode).reduce((s, x) => s + x.sunMin + x.eclMin, 0);
    close(total, T);
  });
  test('over-allocation of eclipse is scaled down with a warning', () => {
    const a = allocateModes([mode('ecl', 'eclipse', 100), mode('con', 'contact', 100), mode('rem', 'remainder')], T, fe, 144);
    expect(a.warnings.join()).toMatch(/eclipse.*scaled down/);
    close(a.perMode.ecl.eclMin + a.perMode.con.eclMin, 40);
    close(a.perMode.ecl.eclMin / a.perMode.con.eclMin, 40 / 4);
    close(a.perMode.rem.eclMin, 0);
  });
  test('over-allocation of sunlight', () => {
    const a = allocateModes([mode('a', 'fraction', 80), mode('b', 'sunlit', 100)], T, fe, 0);
    expect(a.warnings.join()).toMatch(/sunlight.*scaled down/);
    close(a.perMode.a.sunMin + a.perMode.b.sunMin, 60);
  });
  test('no remainder mode → unassigned time is reported as zero load', () => {
    const a = allocateModes([mode('a', 'fraction', 50)], T, fe, 0);
    close(a.unassignedEclMin + a.unassignedSunMin, 50);
    expect(a.warnings.join()).toMatch(/ZERO load/);
  });
  test('several remainder modes share leftover equally', () => {
    const a = allocateModes([mode('a', 'remainder'), mode('b', 'remainder')], T, fe, 0);
    close(a.perMode.a.sunMin, 30);
    close(a.perMode.b.eclMin, 20);
    expect(a.warnings.join()).toMatch(/shared equally/);
  });
  test('no eclipse (fe = 0) and clamping', () => {
    const a = allocateModes([mode('a', 'eclipse', 150), mode('b', 'remainder')], T, 0, 0);
    close(a.perMode.a.eclMin, 0);
    close(a.perMode.b.sunMin, 100);
    expect(a.warnings.join()).toMatch(/clamped/);
  });
});

describe('SMAD helpers', () => {
  test('required array power (SMAD worked example, research 06 §A3)', () => {
    close(requiredArrayPowerW(6, 35.754, 6, 94.616 - 35.754, 0.6, 0.8), 13.574, 1e-4);
  });
  test('battery capacity', () => {
    close(requiredBatteryCapacityWh(6, 35.754, 0.3, 0.9), 13.2422, 1e-4);
  });
  test('array output with degradation', () => {
    const p = solarArrayOutputW({ fluxWm2: 1361, areaM2: 0.1, efficiency: 0.3, packingFactor: 0.9, cosineFactor: 0.5, degradationPerYear: 0.0275, years: 2 });
    close(p, 1361 * 0.1 * 0.3 * 0.9 * 0.5 * Math.pow(0.9725, 2));
  });
});

/** One remainder mode, root load L, direct generation G. */
function simple(L: string, G: string, extra: (p: Project) => void = () => {}): Project {
  const p = createBlankProject();
  p.marginPolicy = 'none';
  p.systemMarginPct = 0;
  p.modes = [mode('m_a', 'remainder')];
  p.modes[0].slug = 'a';
  p.components[0].values = { power: { expr: L } };
  p.power = { arrayMode: 'direct', sunlitGenerationW: G, batteryCapacityWh: '20 Wh', maxDodPct: '30 %', eclipsePathEfficiency: '0.6', daylightPathEfficiency: '0.8', eclipseCase: 'max' };
  extra(p);
  return p;
}

describe('power budget', () => {
  const orbit = fakeOrbit({ periodMin: 100, eclipseFractionMax: 0.4, eclipseFractionMean: 0.3, contactMinPerDay: 0 });
  test('scenario numbers by hand', () => {
    const ev = evaluateProject(simple('6 W', '15 W'), { orbit });
    const s = ev.power.scenario;
    close(ev.power.eclipseMin, 40);
    close(ev.power.sunlitMin, 60);
    close(s.eclipseEnergyWh, 4);
    close(s.energyConsumedWh, 10);
    close(s.requiredArrayEnergyWh!, 6 / 0.8 + 4 / 0.6);
    close(s.energyGeneratedWh, 15);
    close(s.energyBalanceWh, 15 - (7.5 + 4 / 0.6));
    close(s.marginPct, ((15 - (7.5 + 4 / 0.6)) / (7.5 + 4 / 0.6)) * 100);
    close(s.requiredSunlitGenerationW, (6 * 40 / 0.6 + 6 * 60 / 0.8) / 60);
    close(s.dodPct, (4 / (20 * 0.9)) * 100); // DoD = Ee/(C·n), default n = 0.9
    close(s.avgLoadW, 6);
    close(s.avgGenerationW, 9);
    expect(s.positive).toBe(true);
    expect(ev.power.battery).toEqual({ capacityWh: 20, maxDodPct: 30 });
  });
  test('eclipseCase mean', () => {
    const ev = evaluateProject(simple('6 W', '15 W', (p) => (p.power.eclipseCase = 'mean')), { orbit });
    close(ev.power.eclipseFractionUsed, 0.3);
  });
  test('continuous per-mode analysis', () => {
    const p = simple('6 W', '15 W');
    p.modes.push({ id: 'm_hi', slug: 'hi', name: 'High', duty: { kind: 'none' } });
    p.components[0].values.power = { byMode: { m_a: '6 W', m_hi: '20 W' } };
    const ev = evaluateProject(p, { orbit });
    const hi = ev.power.perMode.find((m) => m.modeId === 'm_hi')!;
    expect(hi.orbitFraction).toBe(0);
    close(hi.continuous.eclipseEnergyWh, 20 * 40 / 60);
    close(hi.continuous.dodPct, (20 * 40 / 60 / (20 * 0.9)) * 100);
    const req = 20 * 60 / 60 / 0.8 + 20 * 40 / 60 / 0.6;
    close(hi.continuous.marginPct, ((15 - req) / req) * 100);
    close(hi.continuous.marginW, (15 - req) * 60 / 100);
    expect(hi.continuous.positive).toBe(false);
    const r = evaluateExpression('power.hi.margin', p, { orbit });
    expect('si' in r && Math.abs(r.si - (15 - req) / req) < 1e-12).toBe(true);
  });
  test('panel array mode', () => {
    const p = simple('1 W', '0 W', (pp) => {
      pp.power.arrayMode = 'panels';
      pp.power.panels = { areaM2: '0.06 m^2', cellEfficiency: '30 %', packingFactor: '0.9', avgCosineFactor: '0.5', degradationPerYearPct: '2.75 %', missionYears: '2 yr', solarFluxWm2: '1361 W/m^2' };
    });
    const ev = evaluateProject(p, { orbit });
    expect(ev.errors).toEqual([]);
    close(ev.power.sunlitGenerationW, 1361 * 0.06 * 0.3 * 0.9 * 0.5 * Math.pow(1 - 0.0275, 2));
  });
  test('efficiency written as 80 is read as 80 % with a warning', () => {
    const ev = evaluateProject(simple('6 W', '15 W', (p) => (p.power.daylightPathEfficiency = '80')), { orbit });
    expect(ev.power.warnings.join()).toMatch(/read as 80 %/);
    close(ev.power.scenario.requiredArrayEnergyWh!, 6 / 0.8 + 4 / 0.6);
  });
  test('config errors are reported and make power.* references errors', () => {
    const p = simple('6 W', '15 kg');
    const ev = evaluateProject(p, { orbit });
    expect(ev.errors.some((e) => /Sunlit generation must be power/.test(e.message))).toBe(true);
    const r = evaluateExpression('power.margin', p, { orbit });
    expect('error' in r && r.error).toMatch(/power budget is incomplete/);
  });
  test('no orbit → default 500 km orbit with a warning', () => {
    const ev = evaluateProject(simple('6 W', '15 W'), {});
    expect(ev.power.warnings.join()).toMatch(/default 500 km/);
    close(ev.power.periodMin, 94.616, 1e-4); // 2π√(a³/μ), a = 6878.137 km (research 06 §A3: T = 94.62 min)
    close(ev.power.eclipseFractionUsed, 0.3776, 1e-3);
  });
  test('system margin is applied to loads in the budget', () => {
    const ev = evaluateProject(simple('5 W', '15 W', (p) => (p.systemMarginPct = 20)), { orbit });
    close(ev.power.scenario.avgLoadW, 6);
  });
  test('profile: starts at eclipse exit, sunlit then eclipse, SOC back at 100 % when positive', () => {
    const ev = evaluateProject(simple('6 W', '15 W'), { orbit });
    const pr = ev.power.profile;
    expect(pr[0].tMin).toBe(0);
    expect(pr[0].sunlit).toBe(true);
    expect(pr[pr.length - 1].tMin).toBeCloseTo(100, 9);
    const eclStart = pr.find((x) => !x.sunlit)!;
    expect(eclStart.tMin).toBeCloseTo(60, 9);
    expect(eclStart.socPct).toBeCloseTo(100, 6);
    expect(eclStart.generationW).toBe(0);
    close(pr[pr.length - 1].socPct, 100 - (4 / (20 * 0.9)) * 100, 1e-9); // DoD = 4 Wh / (20 Wh × 0.9)
    for (const x of pr) expect(x.socPct).toBeLessThanOrEqual(100);
  });
  test('profile: power-negative scenario never recovers to 100 %', () => {
    const ev = evaluateProject(simple('12 W', '15 W'), { orbit });
    const eclStart = ev.power.profile.find((x) => !x.sunlit)!;
    expect(eclStart.socPct).toBeLessThan(100);
    expect(ev.power.scenario.positive).toBe(false);
    expect(ev.power.warnings.join()).toMatch(/power-negative/);
  });
});

describe('data budget', () => {
  test('generated vs capacity', () => {
    const p = simple('1 W', '10 W', (pp) => {
      pp.modes = [
        { id: 'm_a', slug: 'a', name: 'A', duty: { kind: 'remainder' } },
        { id: 'm_d', slug: 'dl', name: 'DL', duty: { kind: 'contact' } },
      ];
      pp.components[0].values = { data_rate: { byMode: { m_a: '1 kbit/s', m_d: '500 bit/s' } } };
      pp.data = { downlinkRateExpr: '9600 bit/s', usableContactFraction: '70 %', storageExpr: '1 GB' };
    });
    const orbit = fakeOrbit({ periodMin: 100, eclipseFractionMax: 0.4, contactMinPerDay: 36 });
    const ev = evaluateProject(p, { orbit });
    expect(ev.errors).toEqual([]);
    const d = ev.data;
    const fDl = 2.5 / 100; // 36 min/day → 2.5 min per 100-min orbit
    close(d.perMode.find((m) => m.modeId === 'm_d')!.orbitFraction, fDl);
    const gen = 1000 * (1 - fDl) * 86400 + 500 * fDl * 86400;
    close(d.generatedBitsPerDay, gen);
    close(d.downlinkCapacityBitsPerDay, 9600 * 36 * 60 * 0.7);
    close(d.marginPct, ((9600 * 36 * 60 * 0.7 - gen) / gen) * 100);
    close(d.storageBits!, 8e9);
    close(d.daysOfStorage!, 8e9 / gen);
    const r = evaluateExpression('data.storage_days', p, { orbit });
    expect('si' in r && Math.abs(r.si - (8e9 / gen) * 86400) < 1e-6).toBe(true);
  });
  test('downlink rate from a selected link', () => {
    const p = simple('1 W', '10 W', (pp) => {
      pp.links = [{ id: 'l1', slug: 'x', name: 'X', direction: 'downlink', frequencyMHz: 8200, dataRateBps: 50e6, txPowerW: 2, txLineLossDb: 1, txAntennaGainDbi: 16, txPointingLossDb: 1, polarizationLossDb: 0.5, ionosphericLossDb: 0, rainLossDb: 1, rxAntennaGainDbi: 43, rxLineLossDb: 0.5, rxPointingLossDb: 0.5, systemNoiseTempK: 150, requiredEbN0Db: 4, implementationLossDb: 2, elevationDeg: 10 }];
      pp.data = { downlinkLinkId: 'l1', usableContactFraction: '0.8' };
    });
    const ev = evaluateProject(p, { orbit: fakeOrbit({ contactMinPerDay: 100 }) });
    expect(ev.data.downlinkRateBps).toBe(50e6);
    close(ev.data.downlinkCapacityBitsPerDay, 50e6 * 6000 * 0.8);
  });
});
