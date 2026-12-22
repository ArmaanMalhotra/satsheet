import { describe, expect, it } from 'vitest';
import type { OrbitSpec } from '../model/types';
import { validateOrbitSpec } from './index';

const an = { startUtc: '2026-12-21T00:00:00Z', durationDays: 7, missionDays: 365, shadowModel: 'conical-umbra' as const };
const el = (o: Partial<NonNullable<OrbitSpec['elements']>> = {}): OrbitSpec => ({
  source: 'elements',
  elements: { altitudeKm: 500, eccentricity: 0, inclinationDeg: 51.6, raanDeg: 0, argPerigeeDeg: 0, meanAnomalyDeg: 0, epoch: '2026-12-21T00:00:00Z', ...o },
  analysis: an,
});
const L1 = '1 25544U 98067A   26355.57619859  .00004169  00000+0  81143-4 0  9991';
const L2 = '2 25544  51.6323  92.6251 0006942 152.4222 207.7137 15.49941858600801';

describe('validateOrbitSpec', () => {
  it('accepts good specs', () => {
    expect(validateOrbitSpec(el())).toEqual([]);
    expect(validateOrbitSpec({ source: 'tle', tle: { line1: L1, line2: L2 }, analysis: an })).toEqual([]);
    expect(validateOrbitSpec(el({ ssoLtanHours: 10.5 }))).toEqual([]);
  });
  it('explains bad altitude, eccentricity, perigee, epoch, LTAN', () => {
    expect(validateOrbitSpec(el({ altitudeKm: 120 })).join(' ')).toMatch(/below 150 km/);
    expect(validateOrbitSpec(el({ altitudeKm: 50000 })).join(' ')).toMatch(/above 40 000 km/);
    expect(validateOrbitSpec(el({ eccentricity: 1.2 })).join(' ')).toMatch(/e ≥ 1/);
    expect(validateOrbitSpec(el({ altitudeKm: 600, eccentricity: 0.1 })).join(' ')).toMatch(/Perigee/);
    expect(validateOrbitSpec(el({ epoch: 'yesterday' })).join(' ')).toMatch(/Epoch/);
    expect(validateOrbitSpec(el({ ssoLtanHours: 25 })).join(' ')).toMatch(/LTAN/);
    expect(validateOrbitSpec(el({ altitudeKm: 9000, ssoLtanHours: 10 })).join(' ')).toMatch(/No sun-synchronous/);
  });
  it('explains bad TLEs and OMMs', () => {
    expect(validateOrbitSpec({ source: 'tle', tle: { line1: L1, line2: L2.replace('15.499', '15.599') }, analysis: an }).join(' ')).toMatch(/checksum/);
    expect(validateOrbitSpec({ source: 'tle', analysis: an }).join(' ')).toMatch(/Paste both TLE lines/);
    expect(validateOrbitSpec({ source: 'omm', omm: { EPOCH: '2026-12-21T00:00:00' }, analysis: an }).join(' ')).toMatch(/missing MEAN_MOTION/);
  });
  it('explains bad analysis settings', () => {
    expect(validateOrbitSpec({ ...el(), analysis: { ...an, durationDays: 0 } }).join(' ')).toMatch(/positive/);
    expect(validateOrbitSpec({ ...el(), analysis: { ...an, durationDays: 90 } }).join(' ')).toMatch(/limited to 60/);
    expect(validateOrbitSpec({ ...el(), analysis: { ...an, startUtc: 'x' } }).join(' ')).toMatch(/Analysis start/);
    expect(validateOrbitSpec({ ...el(), analysis: { ...an, shadowModel: 'oblate' as never } }).join(' ')).toMatch(/Shadow model/);
  });
});
