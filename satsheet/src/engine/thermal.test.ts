import { describe, expect, test } from 'vitest';
import type { Project } from '../model/types';
import { createBlankProject, listSamples } from '../samples';
import { convertFromSI, evaluateExpression, evaluateProject, formatQuantity } from '.';
import { computeThermal, earthViewFactor, equilibriumTempK, radiatedPowerW, STEFAN_BOLTZMANN } from './thermal';
import { parseExpression, evalNode } from './expr';
import { convertToSI } from './units';
import { fakeLinks, fakeOrbit } from './__tests__/fixtures';

const close = (a: number, b: number, tol = 1e-9) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol * Math.max(1, Math.abs(b)));
const ev = (s: string) => evalNode(parseExpression(s), () => { throw new Error('no refs'); });

describe('degC offset unit', () => {
  test('literals are absolute temperatures', () => {
    close(ev('20 degC').v, 293.15);
    close(ev('-20 degC').v, 253.15);
    close(ev('0 °C').v, 273.15);
    close(ev('20 degC + 5 K').v, 298.15);
    close(ev('25 degC - 20 degC').v, 5); // difference is a plain K delta
    expect(ev('25 degC - 20 degC').abs).toBeUndefined();
    expect(ev('-20 degC < 0 degC').v).toBe(1);
  });
  test('offset rules are enforced', () => {
    expect(() => ev('20 degC + 10 degC')).toThrow(/two absolute temperatures/);
    expect(() => ev('5 K - 20 degC')).toThrow(/absolute temperature/);
    expect(() => ev('-(20 degC + 1 K)')).toThrow(/negate/);
    expect(() => ev('2 W/degC')).toThrow();
  });
  test('conversion and formatting', () => {
    close(convertFromSI(300, 'K', 'degC'), 26.85);
    close(convertToSI(-20, 'degC'), 253.15);
    expect(formatQuantity(300, 'K', 'degC')).toBe('26.85 °C');
    expect(formatQuantity(253.15, 'K', 'degC')).toBe('-20 °C');
  });
});

describe('thermal physics', () => {
  test('view factor (R/(R+h))²', () => {
    close(earthViewFactor(500), Math.pow(6378.137 / 6878.137, 2));
    close(earthViewFactor(0), 1);
  });
  test('equilibrium temperature and radiated power are inverse', () => {
    const t = equilibriumTempK(50, 0.8, 0.1);
    close(radiatedPowerW(t, 0.8, 0.1), 50, 1e-12);
    close(Math.pow(1361 / (2 * STEFAN_BOLTZMANN), 0.25), equilibriumTempK(1361, 1, 2));
    expect(Number.isNaN(equilibriumTempK(10, 0, 1))).toBe(true);
  });
  const base = {
    absorptivity: 0.6, emissivity: 0.8, sunAreaM2: 0.01, earthAreaM2: 0.01, radiatingAreaM2: 0.06, altitudeKm: 500,
    hot: { solarFlux: 1414, albedo: 0.35, earthIr: 258, eclipseFraction: 0, internalW: 1 },
    cold: { solarFlux: 1322, albedo: 0.25, earthIr: 216, eclipseFraction: 0.4, internalW: 0.5 },
    heaterAvailableW: 0, uncertaintyC: 10,
    components: [
      { componentId: 'a', name: 'battery', opMinC: 0, opMaxC: 45 },
      { componentId: 'b', name: 'obc', opMinC: -80, opMaxC: 85 },
      { componentId: 'c', name: 'no range' },
    ],
  };
  test('hand calculation of hot and cold cases', () => {
    const r = computeThermal(base);
    const F = earthViewFactor(500);
    const qh = 0.6 * 1414 * 0.01 + 0.6 * 1414 * 0.35 * 0.01 * F + 0.8 * 258 * 0.01 * F + 1;
    const qc = 0.6 * 0.6 * 1322 * 0.01 + 0.6 * 0.6 * 1322 * 0.25 * 0.01 * F + 0.8 * 216 * 0.01 * F + 0.5;
    close(r.hotCaseC, Math.pow(qh / (0.8 * STEFAN_BOLTZMANN * 0.06), 0.25) - 273.15);
    close(r.coldCaseC, Math.pow(qc / (0.8 * STEFAN_BOLTZMANN * 0.06), 0.25) - 273.15);
    expect(r.hotCaseC).toBeGreaterThan(r.coldCaseC);
    expect(r.perComponent).toHaveLength(2);
    const bat = r.perComponent[0];
    close(bat.predictedMinC, r.coldCaseC - 10);
    close(bat.marginColdC!, r.coldCaseC - 10 - 0);
    expect(bat.status).toBe('fail');
    expect(r.perComponent[1].status).toBe('pass');
    // heater needed to lift (cold − 10) to 0 °C
    close(radiatedPowerW(273.15 + 10, 0.8, 0.06) - qc, r.heaterRequiredW, 1e-9);
  });
  test('available heater raises the cold case; warning if insufficient', () => {
    const r0 = computeThermal(base);
    const r1 = computeThermal({ ...base, heaterAvailableW: r0.heaterRequiredW });
    close(r1.coldCaseC - 10, 0, 1e-9);
    expect(r1.perComponent[0].marginColdC!).toBeGreaterThanOrEqual(-1e-9);
    const r2 = computeThermal({ ...base, heaterAvailableW: r0.heaterRequiredW / 2 });
    expect(r2.warnings.join()).toMatch(/less than/);
  });
  test('warn band of 5 °C', () => {
    const r = computeThermal({ ...base, components: [{ componentId: 'x', name: 'x', opMaxC: computeThermal(base).hotCaseC + 10 + 3 }] });
    expect(r.perComponent[0].status).toBe('warn');
  });
});

function thermalProject(): Project {
  const p = createBlankProject();
  p.marginPolicy = 'none';
  p.systemMarginPct = 0;
  p.modes = [
    { id: 'm_safe', slug: 'safe', name: 'Safe', duty: { kind: 'none' } },
    { id: 'm_nom', slug: 'nominal', name: 'Nominal', duty: { kind: 'remainder' } },
  ];
  p.components[0].values = { power: { byMode: { m_safe: '1 W', m_nom: '4 W' } } };
  p.components.push({ id: 'c_b', parentId: 'c_spacecraft', name: 'Battery', slug: 'battery', quantity: 1, maturity: 'cots', sort: 1, values: {}, thermal: { opMinC: 0, opMaxC: 45 } });
  p.thermal = {
    absorptivity: '0.6', emissivity: '0.8', sunAreaM2: '0.01 m^2', earthAreaM2: '100 cm^2', radiatingAreaM2: '0.06 m^2',
    solarFluxHot: '1414 W/m^2', solarFluxCold: '1322 W/m^2', albedoHot: '0.35', albedoCold: '25 %', earthIrHot: '258 W/m^2', earthIrCold: '216 W/m^2',
    dissipationFraction: '0.9', uncertaintyC: 10,
  };
  return p;
}

describe('thermal in evaluateProject', () => {
  const orbit = fakeOrbit({ eclipseFractionMin: 0.2, eclipseFractionMax: 0.38, altitudeKm: 500 });
  test('hot = highest-load mode, cold = lowest; references with degC display', () => {
    const p = thermalProject();
    const e = evaluateProject(p, { orbit });
    expect(e.errors).toEqual([]);
    const t = e.thermal!;
    close(t.hotDissipationW, 3.6);
    close(t.coldDissipationW, 0.9);
    const hot = evaluateExpression('thermal.hot_case', p, { orbit });
    expect(hot).toMatchObject({ unit: 'K', displayUnit: 'degC' });
    expect('si' in hot && Math.abs(hot.si - (t.hotCaseC + 273.15)) < 1e-9).toBe(true);
    const mc = evaluateExpression('thermal.margin_cold', p, { orbit });
    expect('si' in mc && Math.abs(mc.si - t.perComponent[0].marginColdC!) < 1e-9).toBe(true);
    const hr = evaluateExpression('thermal.heater_required', p, { orbit });
    expect('si' in hr && Math.abs(hr.si - t.heaterRequiredW) < 1e-9).toBe(true);
    expect(e.references.some((r) => r.ref === 'thermal.cold_case' && r.displayUnit === 'degC' && r.group === 'thermal')).toBe(true);
  });
  test('explicit hot/cold modes and heater', () => {
    const p = thermalProject();
    p.thermal!.hotModeId = 'm_safe';
    p.thermal!.coldModeId = 'm_safe';
    p.thermal!.heaterPowerW = '2 W';
    const t = evaluateProject(p, { orbit }).thermal!;
    close(t.hotDissipationW, 0.9);
    expect(t.warnings.join()).toMatch(/heater/);
  });
  test('requirements with degC literals', () => {
    const p = thermalProject();
    p.requirements = [
      { id: 'r1', identifier: 'T1', title: 't', text: 'cold {{thermal.cold_case}}', status: 'draft', verification: [], check: { left: 'thermal.cold_case', op: '>=', right: '-100 degC' } },
      { id: 'r2', identifier: 'T2', title: 't', text: '', status: 'draft', verification: [], check: { left: 'thermal.hot_case', op: '<=', right: '-100 degC' } },
      { id: 'r3', identifier: 'T3', title: 't', text: '', status: 'draft', verification: [], check: { left: 'thermal.hot_case', op: '<=', right: 'thermal.hot_case + 2 K' } },
    ];
    const e = evaluateProject(p, { orbit });
    expect(e.requirements.r1.status).toBe('pass');
    expect(e.requirements.r1.renderedText).toMatch(/°C$/);
    expect(e.requirements.r1.marginPct).toBeUndefined();
    expect(e.requirements.r2.status).toBe('fail');
    expect(e.requirements.r3.status).toBe('warn'); // 2 K headroom < 5 K band
  });
  test('bad config is an explicit error and thermal refs fail', () => {
    const p = thermalProject();
    p.thermal!.radiatingAreaM2 = '0.06 kg';
    const e = evaluateProject(p, { orbit });
    expect(e.errors.some((x) => /Radiating area must be area/.test(x.message))).toBe(true);
    expect(e.thermal!.perComponent.every((r) => r.status === 'error')).toBe(true);
    const r = evaluateExpression('thermal.hot_case', p, { orbit });
    expect('error' in r && r.error).toMatch(/thermal budget is incomplete/);
  });
  test('no thermal config → no thermal result and refs error', () => {
    const p = thermalProject();
    delete p.thermal;
    expect(evaluateProject(p, { orbit }).thermal).toBeUndefined();
    const r = evaluateExpression('thermal.hot_case', p, { orbit });
    expect('error' in r && r.error).toMatch(/No thermal model/);
  });
  test('demo samples have thermal configs and component ranges', () => {
    // The ESTCube-1 mission sample has no thermal config: the paper publishes none (no thermal control was needed).
    for (const s of listSamples().filter((x) => x.id.startsWith('demo-'))) {
      const p = s.build();
      expect(p.thermal).toBeDefined();
      expect(p.components.filter((c) => c.thermal).length).toBeGreaterThanOrEqual(5);
      const e = evaluateProject(p, { orbit: fakeOrbit(), links: fakeLinks(p) });
      expect(e.thermal).toBeDefined();
      expect(Number.isFinite(e.thermal!.hotCaseC)).toBe(true);
    }
  });
});
