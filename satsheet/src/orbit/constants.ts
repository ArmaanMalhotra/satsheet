/**
 * Physical constants used by the orbit module. Every number states its source.
 *
 * Note: SGP4 itself (inside satellite.js) uses the WGS-72 constants it was fitted with
 * (mu = 398600.8 km^3/s^2, R = 6378.135 km, J2 = 1.082616e-3). Those are used ONLY for
 * propagation; all geometry (shadow, altitude, analytic formulas) uses the values below.
 */

/** WGS-84 equatorial radius, km (NIMA TR8350.2). Spherical-Earth radius for all shadow tests. */
export const R_EARTH_KM = 6378.137;
/** WGS-84 flattening (NIMA TR8350.2). Only used for documentation / geodetic conversions. */
export const EARTH_FLATTENING = 1 / 298.257223563;
/** Earth gravitational parameter, km^3/s^2 (EGM96 / WGS-84 value, as in research 06 §A1.1). */
export const MU_EARTH = 398600.4418;
/** Earth J2 zonal harmonic (EGM96 normalised→unnormalised, 1.08262668e-3, as in research 06 repro scripts). */
export const J2 = 1.08262668e-3;
/** Nominal solar radius, km (IAU 2015 Resolution B3). */
export const R_SUN_KM = 695700;
/** Astronomical unit, km (IAU 2012 Resolution B2). */
export const AU_KM = 149597870.7;
/** TT − UTC = 32.184 s + 37 leap seconds (valid since 2017-01-01; no leap second announced through 2026). */
export const TT_MINUS_UTC_S = 69.184;
/** Tropical year, days (mean, J2000). Sun-synchronous nodal rate = 360°/this. */
export const TROPICAL_YEAR_DAYS = 365.2421897;
/** Julian date of the Unix epoch 1970-01-01T00:00:00Z. */
export const JD_UNIX_EPOCH = 2440587.5;
/** J2000.0 epoch as a Julian date. */
export const JD_J2000 = 2451545.0;

export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;
export const SEC_PER_DAY = 86400;

/** satellite.js version pinned in package.json; used in model strings and provenance. */
export const SATELLITE_JS_VERSION = '7.2.0';
