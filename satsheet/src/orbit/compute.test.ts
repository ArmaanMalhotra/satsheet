import { describe, expect, it } from 'vitest';
import { ecfToLookAngles, eciToEcf, gstime, constants as sjs } from 'satellite.js';
import type { GroundStation, OrbitSpec } from '../model/types';
import { computeOrbit, summarizeOrbit } from './index';
import { Observer, maxGapSec, mergeIntervals } from './compute';
import { betaAngleDeg, eclipseFractionAnalytic, keplerPeriodSec, raanRateRadPerSec } from './analytic';
import { buildSatellite } from './elements';
import { sunPositionKm } from './sun';
import { isoToJd } from './time';
import { R_EARTH_KM, DEG } from './constants';

const EPOCH = '2026-12-21T00:00:00Z';
const elem = (h: number, inc: number, raan: number, extra: Partial<OrbitSpec['analysis']> = {}, e = 0): OrbitSpec => ({
  source: 'elements',
  elements: { altitudeKm: h, eccentricity: e, inclinationDeg: inc, raanDeg: raan, argPerigeeDeg: 0, meanAnomalyDeg: 0, epoch: EPOCH },
  analysis: { startUtc: EPOCH, durationDays: 1, missionDays: 365, shadowModel: 'cylindrical', ...extra },
});
const CHI: GroundStation = { id: 'chi', name: 'Chicago', latDeg: 41.79, lonDeg: -87.6, altM: 200, minElevationDeg: 10 };

describe('analytic vs numerical eclipse (research 06 §A1.3 self-consistency)', () => {
  // Research 06 §A1.3 numerical (SGP4 + DE421) durations, cylindrical: 2046, 2120, 2144, 2148 s.
  const cases: [number, number, number, number][] = [
    [500, 51.6, 0, 2046],
    [500, 51.6, 90, 2120],
    [500, 97.4, 270, 2144],
    [400, 51.6, 270, 2148],
  ];
  for (const [h, inc, raan, research] of cases) {
    it(`${h} km ${inc}° RAAN ${raan}: closed form within 2 s of each numerical event; first full event within 2 s of research value ${research} s`, () => {
      const spec = elem(h, inc, raan, { missionDays: 1 });
      const r = computeOrbit(spec, []);
      const sat = buildSatellite(spec);
      const rate = raanRateRadPerSec(sat.satrec.a * sjs.earthRadius, 0, sat.satrec.inclo);
      const full = r.eclipseEvents.filter((e) => isoToJd(e.start) > isoToJd(EPOCH) + 1e-6 && isoToJd(e.end) < isoToJd(EPOCH) + 1 - 1e-6);
      expect(full.length).toBeGreaterThan(10);
      for (const e of full) {
        const jm = (isoToJd(e.start) + isoToJd(e.end)) / 2;
        const beta = betaAngleDeg(sat.satrec.nodeo + rate * (jm - sat.epochJd) * 86400, sat.satrec.inclo, sunPositionKm(jm));
        const an = eclipseFractionAnalytic(r.meanAltitudeKm, beta) * r.periodMin * 60;
        expect(Math.abs(an - e.durationSec)).toBeLessThan(2);
      }
      expect(Math.abs(full[0].durationSec - research)).toBeLessThan(2);
    });
  }
  it('β at epoch matches research 06 §A1.3 (28.2°, −15.0°, 3.8°, −13.6°) to 0.1°', () => {
    const exp: [number, number, number, number][] = [
      [500, 51.6, 0, 28.2],
      [500, 51.6, 90, -15.0],
      [500, 97.4, 270, 3.8],
      [400, 51.6, 270, -13.6],
    ];
    for (const [h, i, raan, b] of exp) {
      const r = computeOrbit(elem(h, i, raan, { missionDays: 1 }), []);
      expect(Math.abs(r.envelope.samples[0].betaDeg - b)).toBeLessThan(0.1);
    }
  });
});

describe('long-term envelope (research 06 §A1.4: analytic Sun + J2, one year from 2026-12-21)', () => {
  it('500 km 51.6° RAAN 0: β −73.4…+74.9°, f_e 0.000/0.322/0.378, max 35.8 min, ~17 no-eclipse days', () => {
    const r = computeOrbit(elem(500, 51.6, 0, { durationDays: 0.2 }), []);
    const e = r.envelope;
    expect(e.samples.length).toBe(365);
    expect(Math.abs(e.betaMinDeg - -73.4)).toBeLessThan(0.6);
    expect(Math.abs(e.betaMaxDeg - 74.9)).toBeLessThan(0.6);
    expect(e.eclipseFractionMin).toBe(0);
    expect(Math.abs(e.eclipseFractionMean - 0.322)).toBeLessThan(0.003);
    expect(Math.abs(e.eclipseFractionMax - 0.378)).toBeLessThan(0.0015);
    expect(Math.abs(e.eclipseDurationMaxMin - 35.8)).toBeLessThan(0.15);
    expect(Math.abs(e.noEclipseDays - 17)).toBeLessThanOrEqual(3);
  });
  it('450 km 45°: f_e 0.089/0.347/0.384, no full-sun days', () => {
    const r = computeOrbit(elem(450, 45, 0, { durationDays: 0.2 }), []);
    const e = r.envelope;
    expect(Math.abs(e.eclipseFractionMin - 0.089)).toBeLessThan(0.01);
    expect(Math.abs(e.eclipseFractionMean - 0.347)).toBeLessThan(0.003);
    expect(Math.abs(e.eclipseFractionMax - 0.384)).toBeLessThan(0.0015);
    expect(e.noEclipseDays).toBe(0);
  });
  it('dawn–dusk SSO (550 km, LTAN 06:00) has a long no-eclipse season; 10:30 SSO always eclipses', () => {
    const dd = computeOrbit({ ...elem(550, 0, 0, { durationDays: 0.2 }), elements: { ...elem(550, 0, 0).elements!, ssoLtanHours: 6 } }, []);
    expect(dd.envelope.noEclipseDays).toBeGreaterThan(200);
    expect(Math.abs(dd.inclinationDeg - 97.59)).toBeLessThan(0.02);
    expect(Math.abs(dd.raanRateDegPerDay - 0.9856)).toBeLessThan(0.002);
    const mid = computeOrbit({ ...elem(550, 0, 0, { durationDays: 0.2 }), elements: { ...elem(550, 0, 0).elements!, ssoLtanHours: 10.5 } }, []);
    expect(mid.envelope.noEclipseDays).toBe(0);
    expect(Math.abs(mid.envelope.eclipseFractionMean - 0.362)).toBeLessThan(0.005);
  });
  it('ISS-like RAAN rate in results is −4.75 °/day at 500 km (J2), close to SGP4 secular nodedot', () => {
    const spec = elem(500, 51.6, 0, { durationDays: 0.2, missionDays: 2 });
    const r = computeOrbit(spec, []);
    expect(Math.abs(r.raanRateDegPerDay - -4.75)).toBeLessThan(0.02);
    const sgp4Rate = (buildSatellite(spec).satrec.nodedot * 1440) / DEG;
    expect(Math.abs(r.raanRateDegPerDay - sgp4Rate) / Math.abs(sgp4Rate)).toBeLessThan(0.01);
  });
});

describe('results structure and passes', () => {
  const r = computeOrbit(elem(500, 51.6, 0, { durationDays: 7, shadowModel: 'conical-umbra' }), [CHI, { ...CHI, id: 'sval', name: 'Svalbard', latDeg: 78.23, lonDeg: 15.4, altM: 500, minElevationDeg: 5, useForData: false }]);
  it('periods, altitudes, model string', () => {
    expect(Math.abs(r.periodMin - 94.6)).toBeLessThan(0.1);
    expect(Math.abs(r.meanAltitudeKm - 500)).toBeLessThan(2);
    expect(r.perigeeAltitudeKm).toBeLessThanOrEqual(r.apogeeAltitudeKm);
    expect(r.model).toMatch(/SGP4 \(satellite\.js 7\.2\.0/);
    expect(r.model).toMatch(/conical umbra/);
    expect(r.model).toMatch(/R=6378\.137 km/);
    expect(r.computedAt).toBe(EPOCH);
    expect(r.eclipseEvents.every((e) => e.kind === 'umbra')).toBe(true);
  });
  it('Chicago 10° mask: ~6.1 passes/day, ~40 min/day (research 06 §A2 table, 500 km 51.6°)', () => {
    const s = r.stations[0];
    expect(Math.abs(s.passesPerDay - 6.1)).toBeLessThan(0.3);
    expect(Math.abs(s.contactMinPerDay - 40)).toBeLessThan(3);
    for (const p of s.passes) {
      expect(p.maxElevationDeg).toBeGreaterThanOrEqual(10);
      expect(p.durationSec).toBeLessThan(8 * 60);
      expect(p.sunlitFraction).toBeGreaterThanOrEqual(0);
      expect(p.sunlitFraction).toBeLessThanOrEqual(1);
      expect(isoToJd(p.aos)).toBeLessThan(isoToJd(p.tca));
      expect(isoToJd(p.tca)).toBeLessThan(isoToJd(p.los));
    }
    expect(s.passes.some((p) => p.stationDark)).toBe(true);
  });
  it('aggregate contact counts only stations with useForData !== false', () => {
    expect(Math.abs(r.contactMinPerDay - r.stations[0].contactMinPerDay)).toBeLessThan(1e-9);
    expect(r.passesPerDay).toBeCloseTo(r.stations[0].passesPerDay, 9);
  });
  it('ground track covers ~3 orbits at 60 s; geodetic lat within inclination + 0.2° (geodetic vs geocentric)', () => {
    expect(r.groundTrack.length).toBeGreaterThan(280);
    expect(r.groundTrack.every((g) => Math.abs(g.latDeg) <= 51.6 + 0.2)).toBe(true);
    expect(Math.max(...r.groundTrack.map((g) => Math.abs(g.latDeg)))).toBeGreaterThan(51.4);
    expect(r.groundTrack.some((g) => !g.sunlit)).toBe(true);
  });
  it('summarizeOrbit passes the envelope and contact numbers through', () => {
    const s = summarizeOrbit(r);
    expect(s.eclipseFractionMax).toBe(r.envelope.eclipseFractionMax);
    expect(s.contactMinPerDay).toBe(r.contactMinPerDay);
    expect(s.model).toBe(r.model);
  });
});

describe('helpers', () => {
  it('Observer elevation equals satellite.js ecfToLookAngles', () => {
    const obs = new Observer(41.79, -87.6, 200);
    const jd = isoToJd(EPOCH);
    const gmst = gstime(jd);
    for (const r of [{ x: 300, y: -5000, z: 4700 }, { x: -2000, y: -4000, z: 5200 }]) {
      const la = ecfToLookAngles({ latitude: 41.79 * DEG, longitude: -87.6 * DEG, height: 0.2 }, eciToEcf(r, gmst));
      expect(Math.abs(obs.elevationDeg(r, gmst) - la.elevation / DEG)).toBeLessThan(1e-9);
    }
  });
  it('mergeIntervals / maxGapSec', () => {
    expect(mergeIntervals([{ start: 5, end: 8 }, { start: 0, end: 2 }, { start: 1, end: 3 }])).toEqual([{ start: 0, end: 3 }, { start: 5, end: 8 }]);
    expect(maxGapSec([{ start: 0, end: 3 }, { start: 5, end: 8 }, { start: 20, end: 21 }], 0, 30)).toBe(12);
    expect(maxGapSec([], 0, 30)).toBe(30);
  });
  it('Keplerian period at the reported mean altitude is the reported period', () => {
    const r = computeOrbit(elem(600, 30, 10, { durationDays: 0.2, missionDays: 1 }), []);
    expect(Math.abs(keplerPeriodSec(R_EARTH_KM + r.meanAltitudeKm) / 60 - r.periodMin)).toBeLessThan(1e-12);
  });
});

describe('warnings', () => {
  const L1 = '1 25544U 98067A   26355.57619859  .00004169  00000+0  81143-4 0  9991';
  const L2 = '2 25544  51.6323  92.6251 0006942 152.4222 207.7137 15.49941858600801';
  const tle = (start: string): OrbitSpec => ({ source: 'tle', tle: { line1: L1, line2: L2 }, analysis: { startUtc: start, durationDays: 1, missionDays: 10, shadowModel: 'cylindrical' } });
  it('fresh TLE: no age warning; 5 days old: budget-grade; 15 days old: unreliable', () => {
    expect(computeOrbit(tle('2026-12-22T00:00:00Z'), []).warnings.join(' ')).not.toMatch(/budget-grade only \(> 3|unreliable/);
    expect(computeOrbit(tle('2026-12-26T14:00:00Z'), []).warnings.join(' ')).toMatch(/budget-grade only \(> 3 days\)/);
    expect(computeOrbit(tle('2027-01-05T14:00:00Z'), []).warnings.join(' ')).toMatch(/unreliable \(> 10 days\)/);
  });
  it('eccentric orbit warns that eclipse, range and drag vary around the orbit', () => {
    const w = computeOrbit(elem(1200, 63.4, 30, { durationDays: 0.3, missionDays: 5 }, 0.05), []).warnings.join(' ');
    expect(w).toMatch(/Eccentric orbit/);
  });
  it('invalid spec throws with readable text', () => {
    expect(() => computeOrbit(elem(100, 51.6, 0), [])).toThrow(/below 150 km/);
  });
});

describe('performance', () => {
  it('7 days, 3 stations, 365-day envelope in < 1.5 s (7.5 s on CI)', () => {
    const st = [CHI, { ...CHI, id: 'b', latDeg: 52.2, lonDeg: 0.1 }, { ...CHI, id: 'c', latDeg: -33.9, lonDeg: 18.4 }];
    const t0 = performance.now();
    const r = computeOrbit(elem(500, 51.6, 0, { durationDays: 7, missionDays: 365, shadowModel: 'conical-penumbra' }), st);
    const ms = performance.now() - t0;
    expect(r.stations.length).toBe(3);
    expect(ms).toBeLessThan(1500 * (process.env.CI ? 5 : 1)); // CI runners are ~2× slower; relaxed to avoid flakes
  });
});
