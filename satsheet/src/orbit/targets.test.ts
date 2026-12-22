import { describe, expect, it } from 'vitest';
import type { OrbitSpec } from '../model/types';
import { computeOrbit } from './index';
import { offNadirDeg } from './targets';
import { compareTargets, TARGET_FIXTURE } from './xcheck';
import { targetGoldenCases } from './golden';
import { slantRangeKm } from './analytic';
import { R_EARTH_KM } from './constants';

describe('off-nadir geometry', () => {
  it('nadir point is 0°; geometry matches the slant-range triangle', () => {
    expect(offNadirDeg({ x: 7000, y: 0, z: 0 }, { x: R_EARTH_KM, y: 0, z: 0 })).toBeLessThan(1e-9);
    // target at elevation ε from a 500 km satellite: sin η = R cos ε / (R + h)
    const eps = 30;
    const eta = (Math.asin((R_EARTH_KM * Math.cos((eps * Math.PI) / 180)) / (R_EARTH_KM + 500)) * 180) / Math.PI;
    const lam = 90 - eps - eta; // Earth central angle
    const g = { x: R_EARTH_KM * Math.cos((lam * Math.PI) / 180), y: R_EARTH_KM * Math.sin((lam * Math.PI) / 180), z: 0 };
    const s = { x: R_EARTH_KM + 500, y: 0, z: 0 };
    expect(Math.abs(offNadirDeg(s, g) - eta)).toBeLessThan(1e-9);
    expect(Math.abs(Math.hypot(g.x - s.x, g.y - s.y) - slantRangeKm(500, eps))).toBeLessThan(1e-6);
  });
});

describe('imaging target access vs Python/Skyfield reference', () => {
  for (const c of compareTargets()) {
    it(`${c.caseId} / ${c.targetId}: exact count, edges within ${TARGET_FIXTURE.tolerances.edgeSec} s`, () => {
      expect(c.countTs).toBe(c.countRef);
      expect(c.maxEdgeErrSec).toBeLessThanOrEqual(TARGET_FIXTURE.tolerances.edgeSec);
    });
  }
  it('golden target cases pass and include a case with ≥ 10 accesses', () => {
    expect(targetGoldenCases().filter((g) => !g.pass)).toEqual([]);
    expect(compareTargets().some((c) => c.countRef >= 10)).toBe(true);
  });
});

describe('target results', () => {
  const spec: OrbitSpec = {
    source: 'elements',
    elements: { altitudeKm: 500, eccentricity: 0, inclinationDeg: 97.4, raanDeg: 0, argPerigeeDeg: 0, meanAnomalyDeg: 0, epoch: '2026-12-21T00:00:00Z', ssoLtanHours: 10.5 },
    analysis: { startUtc: '2026-12-21T00:00:00Z', durationDays: 7, missionDays: 30, shadowModel: 'conical-umbra' },
  };
  const r = computeOrbit(spec, [], { targets: [
    { id: 'a', name: 'Wide', latDeg: 10, lonDeg: 20, maxOffNadirDeg: 45 },
    { id: 'b', name: 'Narrow daylight', latDeg: 10, lonDeg: 20, maxOffNadirDeg: 10, minSunElevationDeg: 10 },
  ] });
  it('fills OrbitResults.targets; narrower/daylight-only target has fewer accesses; stats consistent', () => {
    const [a, b] = r.targets!;
    expect(a.accesses.length).toBeGreaterThan(b.accesses.length);
    expect(a.accessesPerDay).toBeCloseTo(a.accesses.length / 7, 12);
    for (const x of a.accesses) expect(x.minOffNadirDeg).toBeLessThanOrEqual(45 + 1e-6);
    for (const x of b.accesses) expect(x.sunElevationDeg).toBeGreaterThan(10 - 0.5);
    expect(a.maxRevisitHours).toBeGreaterThanOrEqual(a.meanRevisitHours);
  });
  it('omits targets when none are requested', () => {
    expect(computeOrbit(spec, []).targets).toBeUndefined();
  });
});
