import { describe, expect, it } from 'vitest';
import { sgp4 } from 'satellite.js';
import type { OrbitSpec } from '../model/types';
import { buildSatellite, tleChecksum, validateTle } from './elements';
import { XCHECK_FIXTURES } from './xcheck';

const L1 = '1 25544U 98067A   26355.57619859  .00004169  00000+0  81143-4 0  9991';
const L2 = '2 25544  51.6323  92.6251 0006942 152.4222 207.7137 15.49941858600801';
// Same element set as OMM JSON, as served by CelesTrak GP (2026-12-21).
const OMM = {
  OBJECT_NAME: 'ISS (ZARYA)', OBJECT_ID: '1998-067A', EPOCH: '2026-12-21T13:49:43.558176', MEAN_MOTION: 15.49941858, ECCENTRICITY: 0.00069429,
  INCLINATION: 51.6323, RA_OF_ASC_NODE: 92.6251, ARG_OF_PERICENTER: 152.4222, MEAN_ANOMALY: 207.7137, EPHEMERIS_TYPE: 0, CLASSIFICATION_TYPE: 'U',
  NORAD_CAT_ID: 25544, ELEMENT_SET_NO: 999, REV_AT_EPOCH: 60080, BSTAR: 8.1143216e-5, MEAN_MOTION_DOT: 4.169e-5, MEAN_MOTION_DDOT: 0,
};
const an = { startUtc: '2026-12-21T14:00:00Z', durationDays: 1, missionDays: 30, shadowModel: 'conical-umbra' as const };

describe('TLE handling', () => {
  it('checksums of a real ISS TLE validate', () => {
    expect(tleChecksum(L1)).toBe(1);
    expect(tleChecksum(L2)).toBe(1);
    expect(validateTle(L1, L2)).toEqual([]);
  });
  it('a single mistyped digit is caught by the checksum with a helpful message', () => {
    const bad = L2.replace('51.6323', '51.6333');
    const p = validateTle(L1, bad);
    expect(p.join(' ')).toMatch(/line 2 checksum/);
  });
  it('truncated lines and mismatched catalogue numbers are reported', () => {
    expect(validateTle(L1.slice(0, 60), L2).join(' ')).toMatch(/69 characters/);
    const other = `2 25545${L2.slice(7, 68)}`;
    const fixed = other + tleChecksum(other);
    expect(validateTle(L1, fixed).join(' ')).toMatch(/different catalogue numbers/);
  });
});

describe('OMM handling', () => {
  it('OMM and TLE of the same element set propagate to the same position (< 50 m)', () => {
    const a = buildSatellite({ source: 'tle', tle: { line1: L1, line2: L2 }, analysis: an });
    const b = buildSatellite({ source: 'omm', omm: OMM, analysis: an });
    for (const tmin of [0, 600, 1440 * 3]) {
      const pa = sgp4(a.satrec, tmin + (b.epochJd - a.epochJd) * 1440)!.position;
      const pb = sgp4(b.satrec, tmin)!.position;
      expect(Math.hypot(pa.x - pb.x, pa.y - pb.y, pa.z - pb.z)).toBeLessThan(0.05);
    }
    expect(a.noradId).toBe(25544);
    expect(b.noradId).toBe(25544);
  });
  it('works with a 6-digit NORAD catalogue number (≥ 100000, TLE format exhausted 2026-07-11)', () => {
    const b = buildSatellite({ source: 'omm', omm: { ...OMM, NORAD_CAT_ID: 123456 }, analysis: an });
    expect(b.noradId).toBe(123456);
    expect(sgp4(b.satrec, 100)).not.toBeNull();
  });
  it('accepts numbers given as strings (CSV-derived OMM) and fills a missing BSTAR with a note', () => {
    const o: Record<string, unknown> = { ...OMM, MEAN_MOTION: '15.49941858' };
    delete o.BSTAR;
    const b = buildSatellite({ source: 'omm', omm: o, analysis: an });
    expect(b.notes.join(' ')).toMatch(/BSTAR/);
  });
});

describe('design elements', () => {
  it('SSO: inclination and RAAN match the independent Python fixture (same LTAN convention)', () => {
    const fx = XCHECK_FIXTURES.find((f) => f.id.includes('sso'))!;
    const b = buildSatellite(fx.orbitSpecEclipse as OrbitSpec);
    const inp = fx.satelliteInput as { inclinationDeg: number; raanDeg: number; meanMotionRevPerDay: number };
    expect(Math.abs(b.inclinationDeg - inp.inclinationDeg)).toBeLessThan(1e-9);
    expect(Math.abs(b.raanDeg - inp.raanDeg)).toBeLessThan(1e-9);
    expect(Math.abs(b.meanMotionRevPerDay - inp.meanMotionRevPerDay)).toBeLessThan(1e-9);
  });
  it('altitude maps to SGP4 mean motion n = √(μ/a³): 500 km → 15.2195 rev/day', () => {
    const b = buildSatellite({
      source: 'elements',
      elements: { altitudeKm: 500, eccentricity: 0, inclinationDeg: 51.6, raanDeg: 0, argPerigeeDeg: 0, meanAnomalyDeg: 0, epoch: '2026-12-21T00:00:00Z' },
      analysis: an,
    });
    const n = (Math.sqrt(398600.4418 / 6878.137 ** 3) * 86400) / (2 * Math.PI);
    expect(Math.abs(b.meanMotionRevPerDay - n)).toBeLessThan(1e-12);
    expect(Math.abs(n - 15.2195)).toBeLessThan(1e-3);
  });
});
