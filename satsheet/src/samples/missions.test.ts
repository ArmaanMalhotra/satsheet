/**
 * Real-mission validation: our roll-ups must reproduce published budgets.
 * Source: S. Lätt et al., "ESTCube-1 nanosatellite for electric solar wind sail in-orbit technology
 * demonstration", Proc. Estonian Acad. Sci. 63(2S), 200–209 (2014), Tables 1 and 2, §2, §3.2.
 */
import { describe, expect, test } from 'vitest';
import { ESTCUBE1_PUBLISHED as P, listSamples } from '.';
import { evaluateProject } from '../engine';
import { fakeLinks, fakeOrbit } from '../engine/__tests__/fixtures';

const sample = listSamples().find((s) => s.id === 'estcube-1')!;
const orbit = fakeOrbit({ periodMin: 97.7, altitudeKm: 660, inclinationDeg: 98, eclipseFractionMax: 0.361, eclipseFractionMean: 0.3, eclipseFractionMin: 0, eclipseDurationMaxMin: 35.3, contactMinPerDay: 40, passesPerDay: 5 });
const p = sample.build();
const ev = evaluateProject(p, { orbit, links: fakeLinks(p) });
const ref = (r: string) => {
  const x = ev.references.find((y) => y.ref === r);
  if (!x) throw new Error(`missing ref ${r}`);
  return x.si;
};
const modeLoad = (slug: string) => ev.power.perMode.find((m) => m.modeId === p.modes.find((x) => x.slug === slug)!.id)!.loadWithSystemMarginW;

describe('ESTCube-1 published budgets (Lätt et al. 2014)', () => {
  test('sample exists and evaluates cleanly', () => {
    expect(sample.name).toContain('ESTCube-1');
    expect(ev.errors).toEqual([]);
  });

  test('Table 1: subsystem masses and the 1050 g total are reproduced exactly', () => {
    const g = (slug: string) => ref(`${slug}.mass`) * 1000;
    // Exact to floating-point rounding (sums of integer grams).
    expect(g('structure')).toBeCloseTo(P.massG.structure, 9);
    expect(g('eps')).toBeCloseTo(P.massG.eps, 9);
    expect(g('cdhs')).toBeCloseTo(P.massG.cdhs, 9);
    expect(g('com')).toBeCloseTo(P.massG.com, 9);
    expect(g('esail_payload')).toBeCloseTo(P.massG.payload, 9);
    expect(g('cam')).toBeCloseTo(P.massG.cam, 9);
    expect(g('adcs')).toBeCloseTo(P.massG.adcs, 9);
    expect(ev.mass.totalCbe * 1000).toBeCloseTo(1050, 9);
    expect(ref('system.mass.total') * 1000).toBeCloseTo(1050, 9);
    expect(ref('spacecraft.mass') * 1000).toBeCloseTo(1050, 9);
  });

  test('Table 2: mission-average power 220 + 550 + 150 = 920 mW', () => {
    expect(modeLoad('baseline') * 1000).toBeCloseTo(920, 6);
    // Baseline is the only scheduled-continuous mode, so the orbit-average load equals it.
    expect(ev.power.scenario.avgLoadW * 1000).toBeCloseTo(920, 6);
    expect(ref('cdhs.power.baseline') * 1000).toBeCloseTo(P.averageMw.cdhs, 9);
    expect(ref('com.power.baseline') * 1000).toBeCloseTo(P.averageMw.com, 9);
    expect(ref('eps.power.baseline') * 1000).toBeCloseTo(P.averageMw.eps, 9);
  });

  test('Table 2: every line reaches its published peak, and the coincident peak is their sum', () => {
    const peaks: [string, number][] = [
      ['adcs_sensors', P.peakMw.adcsSensors], ['adcs_coils', P.peakMw.adcsCoils], ['cam', P.peakMw.cam],
      ['cdhs', P.peakMw.cdhs], ['com', P.peakMw.com], ['eps', P.peakMw.eps],
      ['esail_payload', P.peakMw.payload], ['antenna_deploy', P.peakMw.antennaDeploy],
    ];
    for (const [slug, mw] of peaks) expect(ref(`${slug}.power.peak`) * 1000, slug).toBeCloseTo(mw, 9);
    const sum = peaks.reduce((s, [, mw]) => s + mw, 0);
    expect(sum).toBe(12290);
    expect(modeLoad('peak') * 1000).toBeCloseTo(sum, 6);
  });

  test('scheduled modes = baseline + the published peak lines', () => {
    expect(modeLoad('spinup') * 1000).toBeCloseTo(920 + 300 + 840, 6);
    expect(modeLoad('imaging') * 1000).toBeCloseTo(920 + 300, 6);
    expect(modeLoad('esail') * 1000).toBeCloseTo(920 + 300 + 4200, 6);
    expect(modeLoad('deploy') * 1000).toBeCloseTo(920 + 4200, 6);
    // §2: payload peak < 6 W.
    const pl = p.requirements.find((r) => r.identifier === 'PL-001')!;
    expect(ev.requirements[pl.id].status).toBe('pass');
  });

  test('§3.2 power sources: 2.4 W array covers the 0.92 W baseline; 15.5 Wh battery', () => {
    expect(ref('power.sunlit_generation')).toBeCloseTo(P.arrayMinW, 12);
    expect(ref('power.battery_capacity') / 3600).toBeCloseTo(P.batteryWh, 12);
    // SMAD eq. 11-5 with Xe = 0.6, Xd = 0.8, f_e = 0.361: P_sa = 0.92·(0.361/0.6 + 0.639/0.8)/0.639.
    const expected = 0.92 * (0.361 / 0.6 + 0.639 / 0.8) / 0.639;
    expect(ev.power.scenario.requiredSunlitGenerationW).toBeCloseTo(expected, 3);
    expect(ev.power.scenario.positive).toBe(true);
    // One 470 s E-sail pass at 5.42 W = 0.7076 Wh.
    expect(ref('esail_pass_energy') / 3600).toBeCloseTo((5.42 * 470) / 3600, 9);
  });

  test('§2 natural decay: our estimate is within ±30 % of the paper\'s 23 years', () => {
    const yrs = ev.lifetime!.lifetimeYears;
    expect(Math.abs(yrs - P.naturalDecayYears) / P.naturalDecayYears).toBeLessThan(0.3);
  });

  test('every checked requirement passes', () => {
    for (const r of p.requirements) if (r.check) expect(ev.requirements[r.id].status, r.identifier).toBe('pass');
  });
});
