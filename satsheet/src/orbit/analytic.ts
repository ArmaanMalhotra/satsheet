/**
 * Closed-form orbit relations. References:
 *  [R] S. L. Rickman, "Introduction to On-Orbit Thermal Environments", NASA TFAWS 2014 (beta, β*, eclipse fraction, J2 nodal regression).
 *  [SMAD] Larson & Wertz, Space Mission Analysis and Design, 3rd ed. (1999) — eclipse fraction, slant range (§5.2).
 *  [V] D. Vallado, Fundamentals of Astrodynamics and Applications, 4th ed. (2013), §9.6 (J2 secular rates, sun-synchronous condition).
 * Golden values: research/06 §A1.1 table, §A2 slant ranges (validation/golden/orbit-analytic.json).
 */
import { DEG, J2, MU_EARTH, R_EARTH_KM, RAD, SEC_PER_DAY, TROPICAL_YEAR_DAYS } from './constants';
import type { Vec3 } from './sun';

/** Keplerian period, seconds, for semi-major axis a (km). T = 2π√(a³/μ). */
export function keplerPeriodSec(aKm: number): number {
  return 2 * Math.PI * Math.sqrt((aKm * aKm * aKm) / MU_EARTH);
}

/** Mean motion rad/s for semi-major axis a (km). */
export function meanMotionRadPerSec(aKm: number): number {
  return Math.sqrt(MU_EARTH / (aKm * aKm * aKm));
}

/** No-eclipse beta threshold β* = asin(R/(R+h)), degrees [R]. */
export function betaStarDeg(altKm: number): number {
  return Math.asin(R_EARTH_KM / (R_EARTH_KM + altKm)) * RAD;
}

/**
 * Eclipse fraction of a circular orbit, cylindrical shadow, spherical Earth [R][SMAD]:
 * f_e = acos( √(h² + 2Rh) / ((R+h) cos β) ) / π for |β| < β*, else 0.
 */
export function eclipseFractionAnalytic(altKm: number, betaDeg: number): number {
  const R = R_EARTH_KM;
  const h = altKm;
  const cb = Math.cos(betaDeg * DEG);
  if (cb <= 0) return 0;
  const x = Math.sqrt(h * h + 2 * R * h) / ((R + h) * cb);
  if (x >= 1) return 0;
  return Math.acos(x) / Math.PI;
}

/** J2 secular RAAN rate, rad/s: dΩ/dt = −(3/2) n J2 (R/p)² cos i, p = a(1−e²) [R][V eq. 9-41]. */
export function raanRateRadPerSec(aKm: number, ecc: number, incRad: number): number {
  const n = meanMotionRadPerSec(aKm);
  const p = aKm * (1 - ecc * ecc);
  return -1.5 * n * J2 * (R_EARTH_KM / p) ** 2 * Math.cos(incRad);
}

/** J2 secular RAAN rate in deg/day. */
export function raanRateDegPerDay(aKm: number, ecc: number, incDeg: number): number {
  return raanRateRadPerSec(aKm, ecc, incDeg * DEG) * SEC_PER_DAY * RAD;
}

/** J2 secular argument-of-perigee rate, rad/s: dω/dt = (3/4) n J2 (R/p)² (5cos²i − 1) [V eq. 9-41]. */
export function argPerigeeRateRadPerSec(aKm: number, ecc: number, incRad: number): number {
  const n = meanMotionRadPerSec(aKm);
  const p = aKm * (1 - ecc * ecc);
  const ci = Math.cos(incRad);
  return 0.75 * n * J2 * (R_EARTH_KM / p) ** 2 * (5 * ci * ci - 1);
}

/** Sun-synchronous nodal rate: 360° per tropical year, rad/s. */
export const SSO_RAAN_RATE_RAD_PER_SEC = (2 * Math.PI) / (TROPICAL_YEAR_DAYS * SEC_PER_DAY);

/**
 * Sun-synchronous inclination (deg) for semi-major axis a and eccentricity e from the J2 condition
 * dΩ/dt = 360°/tropical year [V §11]. Returns NaN if no SSO exists (a too large).
 */
export function ssoInclinationDeg(aKm: number, ecc: number): number {
  const n = meanMotionRadPerSec(aKm);
  const p = aKm * (1 - ecc * ecc);
  const cosi = -SSO_RAAN_RATE_RAD_PER_SEC / (1.5 * n * J2 * (R_EARTH_KM / p) ** 2);
  if (cosi < -1 || cosi > 1) return Number.NaN;
  return Math.acos(cosi) * RAD;
}

/** Orbit unit normal ĥ for RAAN Ω and inclination i (radians), in the equatorial frame of the elements. */
export function orbitNormal(raanRad: number, incRad: number): Vec3 {
  return { x: Math.sin(raanRad) * Math.sin(incRad), y: -Math.cos(raanRad) * Math.sin(incRad), z: Math.cos(incRad) };
}

/** Solar beta angle (deg) = asin(ĥ · ŝ) [R]. `sun` need not be normalised. */
export function betaAngleDeg(raanRad: number, incRad: number, sun: Vec3): number {
  const h = orbitNormal(raanRad, incRad);
  const sn = Math.sqrt(sun.x * sun.x + sun.y * sun.y + sun.z * sun.z);
  const s = (h.x * sun.x + h.y * sun.y + h.z * sun.z) / sn;
  return Math.asin(Math.max(-1, Math.min(1, s))) * RAD;
}

/** Slant range (km) from a ground station to a satellite at altitude h seen at elevation ε [SMAD §5.2]:
 *  d = R [ √(((R+h)/R)² − cos²ε) − sin ε ]. */
export function slantRangeKm(altKm: number, elevDeg: number): number {
  const R = R_EARTH_KM;
  const e = elevDeg * DEG;
  const k = (R + altKm) / R;
  return R * (Math.sqrt(k * k - Math.cos(e) ** 2) - Math.sin(e));
}

/** Analytic maximum (overhead) pass duration, seconds, ignoring Earth rotation [SMAD §5.2]: T·λ/180°. */
export function maxPassDurationSec(altKm: number, elevMaskDeg: number): number {
  const R = R_EARTH_KM;
  const a = R + altKm;
  const eps = elevMaskDeg * DEG;
  const eta = Math.asin((R * Math.cos(eps)) / a);
  const lambda = Math.PI / 2 - eps - eta;
  return (keplerPeriodSec(a) * lambda) / Math.PI;
}
