/**
 * Independent stress tests of the orbit module: each expected value is derived here from first
 * principles (or cited), not copied from the code under test.
 */
import { describe, expect, it } from 'vitest';
import type { OrbitSpec } from '../model/types';
import { eclipseFractionAnalytic, eclipseFractionEccentric } from './analytic';
import { maxGapSec } from './compute';
import { computeOrbit } from './index';

const EPOCH = '2026-12-21T00:00:00Z';
type El = NonNullable<OrbitSpec['elements']>;
const spec = (el: Partial<El>, an: Partial<OrbitSpec['analysis']> = {}): OrbitSpec => ({
  source: 'elements',
  elements: { altitudeKm: 500, eccentricity: 0, inclinationDeg: 51.6, raanDeg: 0, argPerigeeDeg: 0, meanAnomalyDeg: 0, epoch: EPOCH, ...el },
  analysis: { startUtc: EPOCH, durationDays: 2, missionDays: 365, shadowModel: 'cylindrical', ...an },
});

describe('period of eccentric orbits', () => {
  // Kepler's third law: T = 2π√(a³/μ), μ = 398600.4418 km³/s². It depends on a only, not on the
  // time-averaged radius (1/2π)∫a(1 − e·cos E)² dE = a(1 + e²/2).
  it('GTO 185 × 35 786 km: a = 24 363.6 km → 630.8 min', () => {
    // rp = 6563.137, ra = 42164.137 → a = 24363.637 km, e = 0.73061; T = 2π√(24363.637³/398600.4418) = 37846 s = 630.8 min
    const r = computeOrbit(spec({ altitudeKm: 17985.5, eccentricity: 0.73061, inclinationDeg: 27 }), []);
    expect(Math.abs(r.periodMin - 630.8)).toBeLessThan(2);
  });
  it('Molniya: half a sidereal day (86164.1 s / 2 = 718.0 min)', () => {
    // a = (μ (T/2π)²)^(1/3) with T = 43082.05 s → 26561.8 km
    const r = computeOrbit(spec({ altitudeKm: 26561.8 - 6378.137, eccentricity: 0.74, inclinationDeg: 63.4, argPerigeeDeg: 270 }), []);
    expect(Math.abs(r.periodMin - 718.0)).toBeLessThan(2);
  });
});

describe('long-term eclipse envelope of eccentric orbits', () => {
  // The numerically propagated SGP4 eclipse events (checked against Skyfield/DE421 to < 1 s in xcheck.test.ts)
  // are the reference: over the same dates, the envelope that sizes the battery must not be shorter.
  const worstEventMin = (el: Partial<El>, days: number) => {
    let worst = 0;
    for (let d = 0; d < days; d += 60) {
      const startUtc = new Date(Date.parse(EPOCH) + d * 86400e3).toISOString();
      const r = computeOrbit(spec(el, { startUtc, durationDays: 60, missionDays: 1 }), []);
      for (const e of r.eclipseEvents) worst = Math.max(worst, e.durationSec / 60);
    }
    return worst;
  };
  for (const [altitudeKm, eccentricity, inclinationDeg] of [[1200, 0.05, 51.6], [1300, 0.1, 51.6], [3000, 0.25, 63.4]] as const) {
    it(`a − R = ${altitudeKm} km, e = ${eccentricity}: longest eclipse in a year within 1 % of the propagated events`, () => {
      const el = { altitudeKm, eccentricity, inclinationDeg };
      const ref = worstEventMin(el, 360);
      const env = computeOrbit(spec(el, { missionDays: 360 }), []).envelope;
      expect(env.eclipseDurationMaxMin / ref).toBeGreaterThan(0.99);
      expect(env.eclipseDurationMaxMin / ref).toBeLessThan(1.01);
    }, 60000);
  }
  it('apogee deep in shadow (GTO, Sun on the perigee side, in the orbit plane): closed form 135.3 min', () => {
    // Perifocal axes: Sun along +x, so the satellite is dark where x < 0 and |y| < R. With y = b·sin E,
    // b = a√(1−e²), the dark arc is E = π ± δ, δ = asin(R/b); by Kepler's equation its share of the period is
    // (δ + e·sin δ)/π. a = 24363.6, e = 0.73061: b = 16637 km, δ = 0.3935 rad → 0.2144 × 630.77 min = 135.3 min.
    // The circular formula at the time-averaged altitude gives 42 min for the same orbit.
    const a = 24363.6;
    const e = 0.73061;
    const f = eclipseFractionEccentric(a, e, 0, 0, 0, { x: 1.496e8, y: 0, z: 0 });
    const d = Math.asin(6378.137 / (a * Math.sqrt(1 - e * e)));
    expect(f).toBeCloseTo((d + e * Math.sin(d)) / Math.PI, 5);
    expect(f * 630.77).toBeCloseTo(135.3, 0);
  });
  it('e = 0 reproduces the circular closed form at any beta', () => {
    for (const beta of [0, 20, 45, 60, 66, 70, 80]) {
      const sun = { x: Math.cos((beta * Math.PI) / 180), y: 0, z: Math.sin((beta * Math.PI) / 180) };
      expect(eclipseFractionEccentric(6878.137, 0, 0, 0, 1.1, sun)).toBeCloseTo(eclipseFractionAnalytic(500, beta), 4);
    }
  });
});

describe('longest gap / worst revisit includes the ends of the window', () => {
  // A stretch of the window with no access is an observed gap whether or not another access follows it:
  // the true gap is at least that long. Leaving it out reports a "worst case" that the same results disprove.
  it('two passes in the first minutes of a 100 s window: 97 s without contact, not 1 s', () => {
    expect(maxGapSec([{ start: 0, end: 1 }, { start: 2, end: 3 }], 0, 100)).toBe(97);
    expect(maxGapSec([{ start: 90, end: 91 }, { start: 95, end: 100 }], 0, 100)).toBe(90);
  });
  it('daylight imaging from 51.6°: all 22 accesses fall in one part of the 30-day window, then 18 days with none (was 23.6 h)', () => {
    const DAYS = 30;
    const r = computeOrbit(spec({}, { durationDays: DAYS, missionDays: 1 }), [], {
      targets: [{ id: 't', name: 'Mid-latitude', latDeg: 45, lonDeg: 36.8, maxOffNadirDeg: 45, minSunElevationDeg: 10 }],
    });
    const t = r.targets![0];
    const h = (iso: string) => (Date.parse(iso) - Date.parse(EPOCH)) / 3600e3;
    expect(t.accesses.length).toBeGreaterThan(1);
    const edges = [0, ...t.accesses.flatMap((a) => [h(a.start), h(a.end)]), DAYS * 24];
    let uncovered = 0;
    for (let k = 0; k < edges.length; k += 2) uncovered = Math.max(uncovered, edges[k + 1] - edges[k]);
    expect(uncovered).toBeGreaterThan(400);
    expect(t.maxRevisitHours).toBeCloseTo(uncovered, 3);
  });
});
