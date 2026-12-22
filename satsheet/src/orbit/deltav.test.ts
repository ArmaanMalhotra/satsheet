import { describe, expect, it } from 'vitest';
import { availableDv, circularSpeedMs, computeDeltaVBudget, deorbitDv, dragMakeupDvPerYear, G0, hohmannDv, hohmannDvAlt, planeChangeDv, propellantMass } from './deltav';
import { deltaVGoldenCases } from './golden';
import { R_EARTH_KM } from './constants';

describe('Δv helpers', () => {
  it('Vallado Example 6-1 Hohmann LEO→GEO: 2.4570 + 1.4782 = 3.9352 km/s, 5.256 h', () => {
    const r = hohmannDvAlt(191.34411, 35781.34857);
    expect(Math.abs(r.dv1Ms - 2457.0)).toBeLessThan(1);
    expect(Math.abs(r.dv2Ms - 1478.2)).toBeLessThan(1);
    expect(Math.abs(r.totalMs - 3935.2)).toBeLessThan(1);
    expect(Math.abs(r.transferTimeSec / 3600 - 5.256)).toBeLessThan(0.002);
  });
  it('Hohmann is symmetric (raising = lowering) and zero for r1 = r2', () => {
    const a = hohmannDv(7000, 8000);
    const b = hohmannDv(8000, 7000);
    expect(Math.abs(a.totalMs - b.totalMs)).toBeLessThan(1e-9);
    expect(hohmannDv(7000, 7000).totalMs).toBeLessThan(1e-9);
  });
  it('small Hohmann ≈ Δa·v/(2a) (500 → 510 km ≈ 5.5 m/s)', () => {
    const r = hohmannDvAlt(500, 510);
    const a = R_EARTH_KM + 505;
    expect(Math.abs(r.totalMs - (10 * circularSpeedMs(a)) / (2 * a))).toBeLessThan(0.01);
  });
  it('deorbit 700 km → 300 km perigee ≈ 110 m/s; no burn needed if already lower', () => {
    expect(Math.abs(deorbitDv(700, 300) - 110)).toBeLessThan(1);
    expect(deorbitDv(300, 400)).toBe(0);
  });
  it('plane change: 2 v sin(Δi/2); 60° equals v', () => {
    expect(Math.abs(planeChangeDv(7612.6, 1) - 132.86)).toBeLessThan(0.05);
    expect(Math.abs(planeChangeDv(7500, 60) - 7500)).toBeLessThan(1e-9);
  });
  it('rocket equation identities', () => {
    expect(Math.abs(propellantMass(220 * G0, 220, 10) - 10 * (1 - 1 / Math.E))).toBeLessThan(1e-12);
    const dv = availableDv(220, 10, 1.5);
    expect(Math.abs(propellantMass(dv, 220, 10) - 1.5)).toBeLessThan(1e-12);
    expect(propellantMass(0, 220, 10)).toBe(0);
  });
  it('drag make-up: ~ a_drag × 1 yr, more at solar max, ∝ 1/B', () => {
    const lo = dragMakeupDvPerYear(400, 60, 'low');
    const hi = dragMakeupDvPerYear(400, 60, 'high');
    expect(hi).toBeGreaterThan(lo);
    expect(Math.abs(dragMakeupDvPerYear(400, 120, 'moderate') * 2 - dragMakeupDvPerYear(400, 60, 'moderate'))).toBeLessThan(1e-9);
    // 3U at 400 km, moderate: tens of m/s per year
    const m = dragMakeupDvPerYear(400, 60, 'moderate');
    expect(m).toBeGreaterThan(20);
    expect(m).toBeLessThan(200);
  });
  it('golden Δv cases pass', () => {
    expect(deltaVGoldenCases().filter((c) => !c.pass)).toEqual([]);
  });
});

describe('Δv budget', () => {
  it('sequential maneuvers update altitude and mass; margins apply to propellant', () => {
    const b = computeDeltaVBudget({
      ispS: 220,
      wetMassKg: 12,
      propellantKg: 1,
      altitudeKm: 400,
      ballisticCoeffKgM2: 90,
      solarActivity: 'moderate',
      maneuvers: [
        { id: 'raise', name: 'Raise to 500 km', kind: 'hohmann', targetAltitudeKm: 500, marginPct: 10 },
        { id: 'drag', name: 'Drag make-up 2 yr', kind: 'dragMakeup', years: 2 },
        { id: 'deorbit', name: 'Deorbit', kind: 'deorbit', targetAltitudeKm: 100 },
        { id: 'att', name: 'Attitude', kind: 'attitude', dvMs: 5 },
      ],
    });
    expect(b.maneuvers.length).toBe(4);
    expect(Math.abs(b.maneuvers[0].dvMs - hohmannDvAlt(400, 500).totalMs)).toBeLessThan(1e-9);
    expect(Math.abs(b.maneuvers[0].dvWithMarginMs - 1.1 * b.maneuvers[0].dvMs)).toBeLessThan(1e-9);
    expect(Math.abs(b.maneuvers[2].dvMs - deorbitDv(500, 100))).toBeLessThan(1e-9);
    expect(Math.abs(b.totalDvMs - b.maneuvers.reduce((s, m) => s + m.dvMs, 0))).toBeLessThan(1e-9);
    // total propellant equals one-shot rocket equation for the total Δv incl. margin
    expect(Math.abs(b.requiredPropellantKg - propellantMass(b.totalDvWithMarginMs, 220, 12))).toBeLessThan(1e-9);
    expect(b.availableDvMs).toBeGreaterThan(0);
    expect(b.propellantMarginPct).toBeDefined();
  });
  it('warns when propellant is insufficient or inputs are missing', () => {
    const b = computeDeltaVBudget({ ispS: 220, wetMassKg: 5, propellantKg: 0.01, altitudeKm: 500, maneuvers: [{ id: 'd', name: 'Deorbit', kind: 'deorbit', targetAltitudeKm: 50 }, { id: 'x', name: 'Drag', kind: 'dragMakeup', years: 1 }] });
    expect(b.warnings.join(' ')).toMatch(/less than required/);
    expect(b.warnings.join(' ')).toMatch(/ballistic coefficient/);
  });
});
