import { describe, expect, it } from 'vitest';
import { estimateLifetime, lifetimeRange, decayRates } from './lifetime';
import { atmosphereDensity, scaleHeightKm, valladoExponentialDensity, VALLADO_EXPONENTIAL } from './atmosphere';
import { lifetimeGoldenCases } from './golden';
import { MU_EARTH, R_EARTH_KM } from './constants';

const CUBE3U = { massKg: 4, dragAreaM2: 0.03, cd: 2.2 };

describe('atmosphere', () => {
  it('NRLMSIS table: density decreases with altitude and increases with solar activity (100–1500 km)', () => {
    for (let h = 100; h < 1500; h += 7) {
      expect(atmosphereDensity(h + 7, 'moderate')).toBeLessThan(atmosphereDensity(h, 'moderate'));
      if (h >= 200) {
        expect(atmosphereDensity(h, 'low')).toBeLessThan(atmosphereDensity(h, 'moderate'));
        expect(atmosphereDensity(h, 'moderate')).toBeLessThan(atmosphereDensity(h, 'high'));
      }
    }
  });
  it('moderate MSIS density is within ×1.5 of Vallado Table 8-4 (CIRA-72 mean) at 300–600 km', () => {
    for (const h of [300, 400, 500, 600]) {
      const r = atmosphereDensity(h, 'moderate') / valladoExponentialDensity(h);
      expect(r).toBeGreaterThan(1 / 1.5);
      expect(r).toBeLessThan(1.5);
    }
  });
  it('Vallado exponential reproduces its own table nodes; scale height ~ 50–70 km at 400–500 km', () => {
    for (const [h0, rho0] of VALLADO_EXPONENTIAL) expect(Math.abs(valladoExponentialDensity(h0) / rho0 - 1)).toBeLessThan(1e-12);
    expect(scaleHeightKm(450)).toBeGreaterThan(45);
    expect(scaleHeightKm(450)).toBeLessThan(75);
  });
  it('solar max/min density ratio at 500 km is ~10× or more (research: order of magnitude)', () => {
    expect(atmosphereDensity(500, 'high') / atmosphereDensity(500, 'low')).toBeGreaterThan(8);
  });
});

describe('lifetime integrator', () => {
  it('matches the closed-form quadrature for a single-layer exponential atmosphere (< 0.5 %)', () => {
    const rho0 = 3e-12;
    const h0 = 400;
    const H = 60;
    const rho = (h: number) => rho0 * Math.exp(-(h - h0) / H);
    const B = CUBE3U.massKg / (CUBE3U.cd * CUBE3U.dragAreaM2);
    const r = estimateLifetime({ altitudeKm: 450, ...CUBE3U, solarActivity: 'moderate', densityFn: rho });
    // independent Simpson quadrature t = ∫ B / (ρ √(μ a)) da
    const N = 20000;
    const a0 = (R_EARTH_KM + 120) * 1000;
    const a1 = (R_EARTH_KM + 450) * 1000;
    const g = (a: number) => B / (rho(a / 1000 - R_EARTH_KM) * Math.sqrt(MU_EARTH * 1e9 * a));
    let s = g(a0) + g(a1);
    const dx = (a1 - a0) / N;
    for (let k = 1; k < N; k++) s += (k % 2 ? 4 : 2) * g(a0 + k * dx);
    const years = (s * dx) / 3 / (365.25 * 86400);
    expect(Math.abs(r.lifetimeYears / years - 1)).toBeLessThan(0.005);
  });
  it('eccentric orbit decays faster than circular at its mean altitude and slower than circular at its perigee', () => {
    const ecc = estimateLifetime({ perigeeKm: 400, apogeeKm: 800, ...CUBE3U, solarActivity: 'moderate' }).lifetimeYears;
    const atMean = estimateLifetime({ altitudeKm: 600, ...CUBE3U, solarActivity: 'moderate' }).lifetimeYears;
    const atPerigee = estimateLifetime({ altitudeKm: 400, ...CUBE3U, solarActivity: 'moderate' }).lifetimeYears;
    expect(ecc).toBeLessThan(atMean);
    expect(ecc).toBeGreaterThan(atPerigee);
  });
  it('orbit-averaged rates reduce to the circular formula as e → 0', () => {
    const rho = (h: number) => atmosphereDensity(h, 'moderate');
    const a = (R_EARTH_KM + 500) * 1000;
    const c = decayRates(a, 0, 60, rho);
    const e = decayRates(a, 2e-4, 60, rho);
    expect(Math.abs(e.dadt / c.dadt - 1)).toBeLessThan(0.01);
  });
  it('lifetime scales linearly with ballistic coefficient', () => {
    const a = estimateLifetime({ altitudeKm: 450, ...CUBE3U, solarActivity: 'moderate' }).lifetimeYears;
    const b = estimateLifetime({ altitudeKm: 450, ...CUBE3U, massKg: 8, solarActivity: 'moderate' }).lifetimeYears;
    expect(Math.abs(b / a - 2)).toBeLessThan(0.01);
  });
  it('ordering low > moderate > high; FCC 5-year compliance flag; 200-year cap', () => {
    const r = lifetimeRange({ altitudeKm: 500, ...CUBE3U });
    expect(r.low).toBeGreaterThan(r.moderate);
    expect(r.moderate).toBeGreaterThan(r.high);
    expect(estimateLifetime({ altitudeKm: 400, ...CUBE3U, solarActivity: 'moderate', limitYears: 5 }).compliant).toBe(true);
    const hi = estimateLifetime({ altitudeKm: 900, ...CUBE3U, solarActivity: 'low', limitYears: 5 });
    expect(hi.compliant).toBe(false);
    expect(hi.lifetimeYears).toBe(200);
    expect(hi.warnings.join(' ')).toMatch(/capped/);
  });
  it('samples decrease monotonically to 120 km; input errors are reported, not thrown', () => {
    const r = estimateLifetime({ altitudeKm: 450, ...CUBE3U, solarActivity: 'high' });
    for (let i = 1; i < r.samples.length; i++) expect(r.samples[i].altitudeKm).toBeLessThanOrEqual(r.samples[i - 1].altitudeKm + 1e-9);
    expect(Math.abs(r.samples[r.samples.length - 1].altitudeKm - 120)).toBeLessThan(1e-6);
    expect(r.samples.length).toBeLessThanOrEqual(201);
    expect(Number.isNaN(estimateLifetime({ altitudeKm: 450, ...CUBE3U, massKg: 0, solarActivity: 'low' }).lifetimeYears)).toBe(true);
  });
  it('golden lifetime cases (Python cross-check, published band, model spread) all pass', () => {
    const g = lifetimeGoldenCases();
    expect(g.length).toBeGreaterThanOrEqual(13);
    expect(g.filter((c) => !c.pass)).toEqual([]);
  });
});
