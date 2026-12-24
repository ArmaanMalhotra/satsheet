import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import golden from '../../validation/golden/link-neutron1.json';
import type { LinkBudgetInput } from '../model/types';
import {
  atmosphericLossEstimateDb,
  computeLink,
  defaultLink,
  fsplDb,
  ionosphericLossEstimateDb,
  linkMarginStatus,
  pointingLossDb,
  polarizationLossDb,
  runLinkGoldenCases,
  slantRangeKm,
} from './index';

const n1 = golden.cases[0].input as LinkBudgetInput;

describe('golden cases (AMSAT/IARU NEUTRON-1, slant range, FSPL, polarization)', () => {
  const results = runLinkGoldenCases();
  it('produces results for every case', () => {
    expect(results.length).toBe(2 * 7 + golden.slantRange.length + golden.fspl.length + golden.polarization.length);
  });
  for (const r of results) {
    it(`${r.id} ${r.quantity}: expected ${r.expected} ${r.unit}`, () => {
      expect(Math.abs(r.actual - r.expected)).toBeLessThanOrEqual(r.tolerance);
      expect(r.pass).toBe(true);
      expect(r.area).toBe('link');
      expect(r.source.length).toBeGreaterThan(10);
    });
  }
});

describe('NEUTRON-1 downlink line items', () => {
  const res = computeLink(n1, {});
  it('uses the computed slant range from 400 km / 10 deg (AMSAT: 1439.8 km)', () => {
    expect(res.slantRangeKm).toBeCloseTo(1439.8, 1);
  });
  it('lists the full chain with signs', () => {
    const keys = res.items.map((i) => i.key);
    for (const k of ['eirp', 'fspl', 'atmospheric_loss', 'isotropic_rx', 'g_over_t', 'boltzmann', 'cn0', 'ebn0', 'margin']) {
      expect(keys).toContain(k);
    }
    expect(res.items.find((i) => i.key === 'boltzmann')!.value).toBeCloseTo(228.6, 6);
    expect(res.items.find((i) => i.key === 'margin')!.sign).toBe('=');
    expect(res.items.find((i) => i.key === 'fspl')!.sign).toBe('-');
  });
  it('chain sums are self-consistent', () => {
    const v = (k: string) => res.items.find((i) => i.key === k)!.value;
    const signed = ['tx_power', 'tx_line_loss', 'tx_gain'].map((k) => {
      const it = res.items.find((i) => i.key === k)!;
      return it.sign === '-' ? -it.value : it.value;
    });
    expect(signed.reduce((a, b) => a + b, 0)).toBeCloseTo(v('eirp'), 9);
    expect(v('cn0') - v('data_rate')).toBeCloseTo(v('ebn0'), 9);
    expect(v('ebn0') - v('required_ebn0') - v('implementation_loss')).toBeCloseTo(v('margin'), 9);
  });
  it('has no warnings for a healthy link', () => {
    expect(res.warnings).toEqual([]);
  });
});

describe('closed forms', () => {
  it('FSPL identity 32.45 + 20log f(MHz) + 20log d(km)', () => {
    fc.assert(
      fc.property(fc.double({ min: 10, max: 1e5, noNaN: true }), fc.double({ min: 1, max: 1e5, noNaN: true }), (f, d) => {
        const alt = 20 * Math.log10((4 * Math.PI * 1e9) / 299792458) + 20 * Math.log10(f) + 20 * Math.log10(d);
        return Math.abs(fsplDb(d, f) - alt) < 1e-9;
      }),
    );
  });
  it('slant range at zenith equals altitude; law of cosines holds', () => {
    expect(slantRangeKm(500, 90)).toBeCloseTo(500, 9);
    fc.assert(
      fc.property(fc.double({ min: 200, max: 40000, noNaN: true }), fc.double({ min: 0, max: 90, noNaN: true }), (h, el) => {
        const R = 6378.137;
        const d = slantRangeKm(h, el);
        // (R+h)² = R² + d² + 2·R·d·sin(el)
        const lhs = (R + h) ** 2;
        const rhs = R * R + d * d + 2 * R * d * Math.sin((el * Math.PI) / 180);
        return Math.abs(lhs - rhs) / lhs < 1e-9;
      }),
    );
  });
  it('pointing loss SMAD 12(e/θ)²: half-beamwidth error gives 3 dB', () => {
    expect(pointingLossDb(10, 20)).toBeCloseTo(3, 9);
  });
  it('polarization: matched circular = 0 dB, crossed linear huge', () => {
    expect(polarizationLossDb(0, 0, 0)).toBeCloseTo(0, 9);
    expect(polarizationLossDb(30, 30, 90)).toBeCloseTo(23.99, 1);
    expect(polarizationLossDb(500, 0, 0)).toBeCloseTo(3.0103, 3);
  });
});

describe('atmospheric and ionospheric estimates', () => {
  it('matches the Ippolito/AMSAT table at its nodes (UHF)', () => {
    expect(atmosphericLossEstimateDb(10, 435).lossDb).toBeCloseTo(1.1, 9);
    expect(atmosphericLossEstimateDb(30, 435).lossDb).toBeCloseTo(0.4, 9);
    expect(atmosphericLossEstimateDb(45, 435).lossDb).toBeCloseTo(0.3, 9);
    expect(atmosphericLossEstimateDb(20, 435).lossDb).toBeCloseTo(0.75, 9);
  });
  it('is labelled approximate and warns above 10 GHz', () => {
    const e = atmosphericLossEstimateDb(10, 26000);
    expect(e.model).toMatch(/not ITU-R/);
    expect(e.warnings.length).toBeGreaterThan(0);
    expect(atmosphericLossEstimateDb(10, 8000).warnings).toEqual([]);
  });
  it('decreases with elevation', () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 89, noNaN: true }), fc.double({ min: 100, max: 30000, noNaN: true }), (el, f) => {
        return atmosphericLossEstimateDb(el + 1, f).lossDb <= atmosphericLossEstimateDb(el, f).lossDb + 1e-12;
      }),
    );
  });
  it('ionosphere matches the AMSAT table nodes', () => {
    expect(ionosphericLossEstimateDb(146)).toBeCloseTo(0.7, 9);
    expect(ionosphericLossEstimateDb(438)).toBeCloseTo(0.4, 9);
    expect(ionosphericLossEstimateDb(2410)).toBeCloseTo(0.1, 9);
  });
  it('auto atmospheric loss is used when atmosphericLossDb is null', () => {
    const r = computeLink({ ...n1, atmosphericLossDb: null }, {});
    const item = r.items.find((i) => i.key === 'atmospheric_loss')!;
    expect(item.value).toBeCloseTo(1.1, 9);
    expect(item.note).toMatch(/Approximate/);
  });
});

describe('properties', () => {
  const base = defaultLink('l1', 'uhf');
  const arb = fc.record({
    d: fc.double({ min: 300, max: 5000, noNaN: true }),
    p: fc.double({ min: 0.01, max: 100, noNaN: true }),
  });
  it('doubling distance adds 6.02 dB of path loss and removes 6.02 dB of margin', () => {
    fc.assert(
      fc.property(arb, ({ d, p }) => {
        const a = computeLink({ ...base, txPowerW: p, slantRangeKmOverride: d, atmosphericLossDb: 1 }, {});
        const b = computeLink({ ...base, txPowerW: p, slantRangeKmOverride: 2 * d, atmosphericLossDb: 1 }, {});
        return Math.abs(b.fsplDb - a.fsplDb - 20 * Math.log10(2)) < 1e-9 && Math.abs(a.marginDb - b.marginDb - 6.0206) < 1e-3;
      }),
    );
  });
  it('doubling transmit power adds 3.01 dB of margin', () => {
    fc.assert(
      fc.property(arb, ({ d, p }) => {
        const a = computeLink({ ...base, txPowerW: p, slantRangeKmOverride: d }, {});
        const b = computeLink({ ...base, txPowerW: 2 * p, slantRangeKmOverride: d }, {});
        return Math.abs(b.marginDb - a.marginDb - 10 * Math.log10(2)) < 1e-9;
      }),
    );
  });
  it('margin is monotonic in transmit power', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.01, max: 50, noNaN: true }), fc.double({ min: 0.001, max: 50, noNaN: true }), (p, dp) => {
        const a = computeLink({ ...base, txPowerW: p }, { altitudeKm: 500 });
        const b = computeLink({ ...base, txPowerW: p + dp }, { altitudeKm: 500 });
        return b.marginDb > a.marginDb;
      }),
    );
  });
  it('margin decreases with data rate (10 dB per decade)', () => {
    const a = computeLink({ ...base, dataRateBps: 1000 }, { altitudeKm: 500 });
    const b = computeLink({ ...base, dataRateBps: 10000 }, { altitudeKm: 500 });
    expect(a.marginDb - b.marginDb).toBeCloseTo(10, 9);
  });
});

describe('context, overrides and warnings', () => {
  const base = defaultLink('l1', 'uhf');
  it('defaultLink is a closing UHF 9600 bit/s downlink at 500 km', () => {
    const r = computeLink(base, { altitudeKm: 500 });
    expect(base.frequencyMHz).toBe(435);
    expect(base.dataRateBps).toBe(9600);
    expect(r.marginDb).toBeGreaterThan(3);
    expect(r.warnings).toEqual([]);
  });
  it('altitude override wins over orbit; slant override wins over both', () => {
    const a = computeLink({ ...base, altitudeKmOverride: 400 }, { altitudeKm: 800 });
    expect(a.slantRangeKm).toBeCloseTo(slantRangeKm(400, 10), 9);
    const b = computeLink({ ...base, slantRangeKmOverride: 1234 }, { altitudeKm: 800 });
    expect(b.slantRangeKm).toBe(1234);
  });
  it('warns (and yields NaN) without any altitude', () => {
    const r = computeLink(base, {});
    expect(Number.isNaN(r.marginDb)).toBe(true);
    expect(r.warnings.join(' ')).toMatch(/altitude/);
    expect(linkMarginStatus(r.marginDb)).toBe('error');
  });
  it('warns for low margin, negative margin and low elevation', () => {
    const low = computeLink({ ...base, txPowerW: 0.05 }, { altitudeKm: 500 });
    expect(low.marginDb).toBeLessThan(3);
    expect(low.warnings.join(' ')).toMatch(/GSFC-STD-1000|does not close/);
    const el = computeLink({ ...base, elevationDeg: 2 }, { altitudeKm: 500 });
    expect(el.warnings.join(' ')).toMatch(/below 5°/);
  });
  it('linkMarginStatus thresholds', () => {
    expect(linkMarginStatus(5)).toBe('pass');
    expect(linkMarginStatus(2)).toBe('warn');
    expect(linkMarginStatus(-1)).toBe('fail');
  });
});

describe('input traps', () => {
  const link = (over: Partial<LinkBudgetInput> = {}) => ({ ...defaultLink('l', 'l'), ...over });
  it('a loss typed as a negative number is flagged (it would raise the margin by twice its size)', () => {
    const good = computeLink(link({ txLineLossDb: 2 }), { altitudeKm: 500 });
    const bad = computeLink(link({ txLineLossDb: -2 }), { altitudeKm: 500 });
    expect(bad.marginDb - good.marginDb).toBeCloseTo(4, 9);
    expect(bad.warnings.join(' ')).toMatch(/Transmit line losses .*-2 dB/);
    expect(good.warnings.join(' ')).not.toMatch(/negative loss/i);
  });
  it('eccentric orbit: states the margin at apogee', () => {
    // a − R = 1300 km, e = 0.1: time-averaged altitude = 7678.137·(1 + 0.005) − 6378.137 = 1338.4 km;
    // apogee = 7678.137·1.1 − 6378.137 = 2067.8 km. At 10° elevation d = R(√(k² − cos²ε) − sin ε):
    // k = 1.20984 → 3374.7 km; k = 1.32420 → 4538.7 km; ΔFSPL = 20·log10(4538.7/3374.7) = 2.57 dB.
    const r = computeLink(link(), { altitudeKm: 1338.4, eccentricity: 0.1 });
    const w = r.warnings.find((x) => /apogee/.test(x))!;
    expect(w).toMatch(/2068 km/);
    expect(w).toMatch(/2\.6 dB/);
    expect(computeLink(link(), { altitudeKm: 500, eccentricity: 0.001 }).warnings.join(' ')).not.toMatch(/apogee/);
  });
});
