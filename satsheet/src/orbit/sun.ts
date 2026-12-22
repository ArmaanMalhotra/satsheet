/**
 * Low-precision analytic Sun position.
 *
 * Source: US Naval Observatory, "Computing Approximate Solar Coordinates"
 * (https://aa.usno.navy.mil/faq/sun_approx), identical to the Astronomical Almanac
 * "low-precision formulas for the Sun" (section C). Stated accuracy ≈ 1 arcminute
 * (0.01°) for 1800–2200 (USNO).
 *
 * FRAME CHOICE: the formula gives the Sun's ecliptic longitude referred to the
 * MEAN EQUINOX OF DATE, rotated to the equator by the mean obliquity of date. That is
 * the "mean equator & mean equinox of date" frame. SGP4 outputs TEME (true equator,
 * mean equinox of date); the two differ only by nutation in obliquity (≲ 10″), far below
 * the formula's own 1′ accuracy. We therefore use this Sun vector directly with SGP4 TEME
 * positions. Mixing TEME with a J2000/GCRS Sun would introduce ≈ 0.36° of precession
 * (year 2026) — the 5–7 s eclipse-entry shift documented in research 06 §A1.3.
 *
 * Time argument: n = JD(TT) − 2451545.0; TT = UTC + 69.184 s.
 * The returned vector is the apparent (aberrated) geocentric direction, as given by the
 * Almanac constants; light-time/aberration differ from the geometric direction by ~20″
 * (~0.1 s of eclipse timing) and are ignored.
 */
import { AU_KM, DEG, JD_J2000, SEC_PER_DAY, TT_MINUS_UTC_S } from './constants';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Signature of a Sun-position function: Julian date (UTC) → geocentric Sun vector in km (TEME-compatible frame). */
export type SunFunction = (jdUtc: number) => Vec3;

/** Geocentric Sun position, km, mean-equator/mean-equinox-of-date (≈ TEME). */
export function sunPositionKm(jdUtc: number): Vec3 {
  const n = jdUtc + TT_MINUS_UTC_S / SEC_PER_DAY - JD_J2000;
  const g = (357.529 + 0.98560028 * n) * DEG; // mean anomaly
  const q = 280.459 + 0.98564736 * n; // mean longitude (deg)
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG; // apparent ecliptic longitude
  const e = (23.439 - 0.00000036 * n) * DEG; // mean obliquity
  const rAu = 1.00014 - 0.01671 * Math.cos(g) - 0.00014 * Math.cos(2 * g);
  const r = rAu * AU_KM;
  return { x: r * Math.cos(L), y: r * Math.cos(e) * Math.sin(L), z: r * Math.sin(e) * Math.sin(L) };
}

/** Right ascension of the MEAN Sun (deg, 0..360) = mean longitude, used for LTAN → RAAN. USNO/Almanac. */
export function meanSunRaDeg(jdUtc: number): number {
  const n = jdUtc + TT_MINUS_UTC_S / SEC_PER_DAY - JD_J2000;
  const q = (280.459 + 0.98564736 * n) % 360;
  return q < 0 ? q + 360 : q;
}

/** Wrap a Sun function with a rotation error about the ecliptic pole (used by canary tests). */
export function withSunLongitudeError(fn: SunFunction, errDeg: number): SunFunction {
  const eps = 23.439 * DEG;
  const c = Math.cos(errDeg * DEG);
  const s = Math.sin(errDeg * DEG);
  return (jd) => {
    const v = fn(jd);
    // equatorial → ecliptic
    const xe = v.x;
    const ye = Math.cos(eps) * v.y + Math.sin(eps) * v.z;
    const ze = -Math.sin(eps) * v.y + Math.cos(eps) * v.z;
    // rotate in ecliptic longitude
    const xr = c * xe - s * ye;
    const yr = s * xe + c * ye;
    // back to equatorial
    return { x: xr, y: Math.cos(eps) * yr - Math.sin(eps) * ze, z: Math.sin(eps) * yr + Math.cos(eps) * ze };
  };
}
