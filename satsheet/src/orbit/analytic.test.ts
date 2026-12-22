import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import analytic from '../../validation/golden/orbit-analytic.json';
import { R_EARTH_KM } from './constants';
import {
  betaAngleDeg,
  betaStarDeg,
  eclipseFractionAnalytic,
  keplerPeriodSec,
  maxPassDurationSec,
  raanRateDegPerDay,
  slantRangeKm,
  ssoInclinationDeg,
} from './analytic';
import { analyticGoldenCases } from './golden';

describe('analytic eclipse table (research 06 §A1.1; Rickman TFAWS 2014; SMAD)', () => {
  for (const row of analytic.eclipseTable.rows) {
    it(`h=${row.altKm} km β=${row.betaDeg}°`, () => {
      const T = keplerPeriodSec(R_EARTH_KM + row.altKm) / 60;
      const fe = eclipseFractionAnalytic(row.altKm, row.betaDeg);
      expect(Math.abs(fe - row.eclipseFraction)).toBeLessThanOrEqual(1e-4);
      expect(Math.abs(T - row.periodMin)).toBeLessThanOrEqual(0.001);
      expect(Math.abs(fe * T - row.eclipseMin)).toBeLessThanOrEqual(0.002);
    });
  }
  it('β* values (70.2°, 68.0°, 66.1°)', () => {
    for (const r of analytic.betaStar.rows) expect(Math.abs(betaStarDeg(r.altKm) - r.betaStarDeg)).toBeLessThanOrEqual(0.05);
  });
  it('f_e = 0 exactly at and beyond β*, and β = 0 reduces to asin(R/a)/π', () => {
    for (const h of [300, 500, 800]) {
      const bs = betaStarDeg(h);
      expect(eclipseFractionAnalytic(h, bs + 1e-9)).toBe(0);
      expect(eclipseFractionAnalytic(h, -bs - 0.1)).toBe(0);
      expect(eclipseFractionAnalytic(h, bs - 0.5)).toBeGreaterThan(0);
      expect(Math.abs(eclipseFractionAnalytic(h, 0) - Math.asin(R_EARTH_KM / (R_EARTH_KM + h)) / Math.PI)).toBeLessThan(1e-12);
    }
  });
  it('property: f_e ∈ [0, 0.5), even in β, non-increasing in |β|', () => {
    fc.assert(
      fc.property(fc.double({ min: 160, max: 5000, noNaN: true }), fc.double({ min: 0, max: 89, noNaN: true }), fc.double({ min: 0, max: 89, noNaN: true }), (h, b1, b2) => {
        const f1 = eclipseFractionAnalytic(h, b1);
        const f2 = eclipseFractionAnalytic(h, b2);
        expect(f1).toBeGreaterThanOrEqual(0);
        expect(f1).toBeLessThan(0.5);
        expect(Math.abs(eclipseFractionAnalytic(h, -b1) - f1)).toBeLessThan(1e-15);
        if (b1 < b2) expect(f1).toBeGreaterThanOrEqual(f2 - 1e-15);
      }),
    );
  });
});

describe('J2 nodal regression', () => {
  it('Rickman ISS example: 408 km, 51.6° → −4.98 °/day ± 0.05', () => {
    expect(Math.abs(raanRateDegPerDay(R_EARTH_KM + 408, 0, 51.6) - -4.98)).toBeLessThanOrEqual(0.05);
  });
  for (const r of analytic.raanRate.rows) {
    it(`${r.altKm} km ${r.incDeg}° → ${r.raanRateDegPerDay} °/day`, () => {
      expect(Math.abs(raanRateDegPerDay(R_EARTH_KM + r.altKm, 0, r.incDeg) - r.raanRateDegPerDay)).toBeLessThanOrEqual(r.tolerance);
    });
  }
  it('polar orbit has zero nodal regression; retrograde is positive', () => {
    expect(Math.abs(raanRateDegPerDay(7000, 0, 90))).toBeLessThan(1e-12);
    expect(raanRateDegPerDay(7000, 0, 98)).toBeGreaterThan(0);
  });
});

describe('sun-synchronous inclination (Vallado §11)', () => {
  for (const r of analytic.ssoInclination.rows) {
    it(`${r.altKm} km → ${r.incDeg}°`, () => {
      expect(Math.abs(ssoInclinationDeg(R_EARTH_KM + r.altKm, 0) - r.incDeg)).toBeLessThanOrEqual(0.05);
    });
  }
  it('gives a nodal rate of 360°/tropical year', () => {
    const a = R_EARTH_KM + 600;
    expect(Math.abs(raanRateDegPerDay(a, 0, ssoInclinationDeg(a, 0)) - 360 / 365.2421897)).toBeLessThan(1e-9);
  });
  it('returns NaN where no SSO exists', () => {
    expect(Number.isNaN(ssoInclinationDeg(R_EARTH_KM + 8000, 0))).toBe(true);
  });
});

describe('slant range (SMAD §5)', () => {
  it('500 km at 30° → 909.6 km (research 06 §A2, PULSE-A poster "~900 km")', () => {
    expect(Math.abs(slantRangeKm(500, 30) - 909.6)).toBeLessThanOrEqual(0.1);
  });
  it('400 km at 10° → 1440 km (AMSAT/IARU NEUTRON-1 budget)', () => {
    expect(Math.abs(slantRangeKm(400, 10) - 1440)).toBeLessThanOrEqual(1);
  });
  it('zenith slant range equals altitude', () => {
    expect(Math.abs(slantRangeKm(550, 90) - 550)).toBeLessThan(1e-9);
  });
  it('analytic overhead pass maxima at 500 km: 11.6 / 7.4 / 3.5 min (research 06 §A2)', () => {
    expect(Math.abs(maxPassDurationSec(500, 0) / 60 - 11.6)).toBeLessThan(0.05);
    expect(Math.abs(maxPassDurationSec(500, 10) / 60 - 7.4)).toBeLessThan(0.05);
    expect(Math.abs(maxPassDurationSec(500, 30) / 60 - 3.5)).toBeLessThan(0.05);
  });
});

describe('beta angle', () => {
  it('Sun along orbit normal gives β = 90°; Sun in the orbit plane gives 0', () => {
    expect(Math.abs(betaAngleDeg(0, Math.PI / 2, { x: 0, y: -1, z: 0 }) - 90)).toBeLessThan(1e-9);
    expect(Math.abs(betaAngleDeg(0, Math.PI / 2, { x: 1, y: 0, z: 0 }))).toBeLessThan(1e-9);
  });
});

describe('analytic golden runner', () => {
  it('all analytic golden cases pass', () => {
    const cases = analyticGoldenCases();
    expect(cases.length).toBeGreaterThan(20);
    const failed = cases.filter((c) => !c.pass);
    expect(failed).toEqual([]);
  });
});
