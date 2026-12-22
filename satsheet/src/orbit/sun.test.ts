import { describe, expect, it } from 'vitest';
import { sunPos, jday } from 'satellite.js';
import { AU_KM, RAD } from './constants';
import { meanSunRaDeg, sunPositionKm, withSunLongitudeError } from './sun';
import { isoToJd } from './time';

const ang = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => {
  const d = (a.x * b.x + a.y * b.y + a.z * b.z) / (Math.hypot(a.x, a.y, a.z) * Math.hypot(b.x, b.y, b.z));
  return Math.acos(Math.min(1, d)) * RAD;
};

describe('analytic Sun (USNO approximate solar coordinates)', () => {
  it('agrees with satellite.js 7.2 sunPos (Vallado low-precision Sun, post-v7.1 fix) to < 0.02° over 2000–2040', () => {
    for (let y = 2000; y <= 2040; y += 2) {
      for (const m of [1, 4, 7, 10]) {
        const jd = jday(y, m, 15, 6, 0, 0);
        const ours = sunPositionKm(jd);
        const r = sunPos(jd).rsun;
        expect(ang(ours, r)).toBeLessThan(0.02);
        expect(Math.abs(Math.hypot(ours.x, ours.y, ours.z) / AU_KM - Math.hypot(r.x, r.y, r.z))).toBeLessThan(1e-4);
      }
    }
  });
  it('declination ≈ 0 at the March 2026 equinox (2026-03-20 14:46 UTC, USNO) and ≈ +23.44° at the June solstice (2026-06-21 08:24 UTC)', () => {
    const e = sunPositionKm(isoToJd('2026-03-20T14:46:00Z'));
    expect(Math.abs(Math.asin(e.z / Math.hypot(e.x, e.y, e.z)) * RAD)).toBeLessThan(0.02);
    const s = sunPositionKm(isoToJd('2026-06-21T08:24:00Z'));
    expect(Math.abs(Math.asin(s.z / Math.hypot(s.x, s.y, s.z)) * RAD - 23.436)).toBeLessThan(0.02);
  });
  it('distance between perihelion (~0.9833 AU, early Jan) and aphelion (~1.0167 AU, early Jul)', () => {
    const p = sunPositionKm(isoToJd('2026-01-03T17:00:00Z'));
    const a = sunPositionKm(isoToJd('2026-07-06T18:00:00Z'));
    expect(Math.abs(Math.hypot(p.x, p.y, p.z) / AU_KM - 0.98329)).toBeLessThan(3e-4);
    expect(Math.abs(Math.hypot(a.x, a.y, a.z) / AU_KM - 1.01665)).toBeLessThan(3e-4);
  });
  it('mean-Sun RA is the mean longitude, within the equation of time (< 4.5°) of the true Sun RA', () => {
    for (let d = 0; d < 365; d += 7) {
      const jd = isoToJd('2026-01-01T00:00:00Z') + d;
      const s = sunPositionKm(jd);
      const ra = (Math.atan2(s.y, s.x) * RAD + 360) % 360;
      let diff = meanSunRaDeg(jd) - ra;
      diff = ((diff + 540) % 360) - 180;
      expect(Math.abs(diff)).toBeLessThan(4.5);
    }
  });
  it('withSunLongitudeError rotates by exactly the requested angle', () => {
    const jd = isoToJd('2026-12-21T00:00:00Z');
    expect(Math.abs(ang(sunPositionKm(jd), withSunLongitudeError(sunPositionKm, 1)(jd)) - 1)).toBeLessThan(1e-6);
  });
});
