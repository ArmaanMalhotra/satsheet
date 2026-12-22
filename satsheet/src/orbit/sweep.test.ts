import { describe, expect, it } from 'vitest';
import type { OrbitSpec } from '../model/types';
import { sweepAltitude, toElementsSpec } from './sweep';

const spec: OrbitSpec = {
  source: 'elements',
  elements: { altitudeKm: 500, eccentricity: 0, inclinationDeg: 51.6, raanDeg: 0, argPerigeeDeg: 0, meanAnomalyDeg: 0, epoch: '2026-12-21T00:00:00Z' },
  analysis: { startUtc: '2026-12-21T00:00:00Z', durationDays: 7, missionDays: 365, shadowModel: 'conical-umbra' },
};
const CHI = { id: 'chi', name: 'Chicago', latDeg: 41.79, lonDeg: -87.6, altM: 200, minElevationDeg: 10 };

describe('altitude sweep', () => {
  it('20 altitudes with a station and lifetime in < 1 s (5 s on CI); trends are physical', () => {
    const alts = Array.from({ length: 20 }, (_, i) => 350 + i * 25);
    const t0 = performance.now();
    const rows = sweepAltitude(spec, [CHI], alts, { lifetime: { massKg: 4, dragAreaM2: 0.03, cd: 2.2, solarActivity: 'moderate', limitYears: 5 } });
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(1000 * (process.env.CI ? 5 : 1)); // CI runners are ~2× slower; relaxed to avoid flakes
    expect(rows.length).toBe(20);
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i].periodMin).toBeGreaterThan(rows[i - 1].periodMin);
      expect(rows[i].eclipseFractionMax).toBeLessThan(rows[i - 1].eclipseFractionMax);
      if (rows[i - 1].lifetimeYears! < 200) expect(rows[i].lifetimeYears!).toBeGreaterThan(rows[i - 1].lifetimeYears!);
      else expect(rows[i].lifetimeYears).toBe(200);
    }
    expect(rows[0].lifetimeCompliant).toBe(true);
    expect(rows[rows.length - 1].lifetimeCompliant).toBe(false);
    expect(rows[0].model).toMatch(/sweep: 3-day pass window/);
  });
  it('SSO specs re-derive the inclination per altitude', () => {
    const sso: OrbitSpec = { ...spec, elements: { ...spec.elements!, ssoLtanHours: 10.5 } };
    const rows = sweepAltitude(sso, [], [500, 700]);
    expect(Math.abs(rows[0].inclinationDeg - 97.40)).toBeLessThan(0.05);
    expect(Math.abs(rows[1].inclinationDeg - 98.19)).toBeLessThan(0.05);
  });
  it('invalid altitudes give a row with an error instead of throwing; TLE specs convert to elements', () => {
    const rows = sweepAltitude(spec, [], [100, 500]);
    expect(rows[0].error).toMatch(/below 150 km/);
    expect(rows[1].error).toBeUndefined();
    const tle: OrbitSpec = { source: 'tle', tle: { line1: '1 25544U 98067A   26355.57619859  .00004169  00000+0  81143-4 0  9991', line2: '2 25544  51.6323  92.6251 0006942 152.4222 207.7137 15.49941858600801' }, analysis: spec.analysis };
    const el = toElementsSpec(tle);
    expect(el.source).toBe('elements');
    expect(Math.abs(el.elements!.inclinationDeg - 51.6323)).toBeLessThan(1e-6);
    expect(el.elements!.altitudeKm).toBeGreaterThan(400);
    expect(el.elements!.altitudeKm).toBeLessThan(440);
  });
});
