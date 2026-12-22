/**
 * Earth-shadow geometry, spherical Earth of radius R = 6378.137 km (WGS-84 equatorial radius).
 *
 * Models (research 06 §A1.2; Montenbruck & Gill, "Satellite Orbits" (2000) §3.4.2):
 *  - cylindrical:      in shadow if behind Earth (r·ŝ < 0) and within R of the Sun–Earth axis.
 *  - conical umbra:    the Sun's disk is fully hidden: c < b − a.
 *  - conical penumbra: any part of the Sun's disk hidden: c < a + b (penumbra + umbra).
 * where, seen from the satellite, a = apparent Sun radius = asin(R_sun/|s − r|),
 * b = apparent Earth radius = asin(R/|r|), c = angle between Earth centre and Sun centre.
 *
 * Each model exposes a continuous "shadow function" g: g > 0 ⇔ in shadow (per that model).
 * Event finding uses sign changes and local maxima of g.
 *
 * Oblateness is NOT modelled: an ellipsoidal Earth shortens eclipses by up to ≈12 s in
 * near-polar orbits (research 06 §A1.3). Atmospheric refraction/absorption is not modelled.
 */
import type { ShadowModel } from '../model/types';
import { R_EARTH_KM, R_SUN_KM } from './constants';
import type { Vec3 } from './sun';

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
const norm = (a: Vec3) => Math.sqrt(dot(a, a));

/** Cylindrical shadow function (km): positive inside the shadow cylinder behind Earth. */
export function cylindricalShadowG(r: Vec3, sun: Vec3, earthRadiusKm = R_EARTH_KM): number {
  const sn = norm(sun);
  const p = dot(r, sun) / sn; // projection of r on the Sun direction
  const rr = dot(r, r);
  const perp = Math.sqrt(Math.max(0, rr - p * p));
  // For p >= 0 (sunward hemisphere), R − perp − p < 0 always (perp + p ≥ |r| > R); continuous at p = 0.
  return p < 0 ? earthRadiusKm - perp : earthRadiusKm - perp - p;
}

/** Apparent angles a (Sun radius), b (Earth radius), c (separation), radians, seen from the satellite. */
export function shadowAngles(r: Vec3, sun: Vec3, earthRadiusKm = R_EARTH_KM): { a: number; b: number; c: number } {
  const d = { x: sun.x - r.x, y: sun.y - r.y, z: sun.z - r.z };
  const dn = norm(d);
  const rn = norm(r);
  const a = Math.asin(Math.min(1, R_SUN_KM / dn));
  const b = Math.asin(Math.min(1, earthRadiusKm / rn));
  const cosc = -dot(r, d) / (rn * dn);
  const c = Math.acos(Math.max(-1, Math.min(1, cosc)));
  return { a, b, c };
}

/** Conical umbra function (rad): positive when the whole solar disk is hidden. */
export function umbraG(r: Vec3, sun: Vec3, earthRadiusKm = R_EARTH_KM): number {
  const { a, b, c } = shadowAngles(r, sun, earthRadiusKm);
  return b - a - c;
}

/** Conical penumbra function (rad): positive when any part of the solar disk is hidden. */
export function penumbraG(r: Vec3, sun: Vec3, earthRadiusKm = R_EARTH_KM): number {
  const { a, b, c } = shadowAngles(r, sun, earthRadiusKm);
  return a + b - c;
}

/**
 * Fraction of the solar disk hidden by Earth (0 = full Sun, 1 = umbra), from the area of
 * overlap of two disks of angular radii a and b separated by c (Montenbruck & Gill eq. 3.87–3.89).
 */
export function shadowFraction(r: Vec3, sun: Vec3, earthRadiusKm = R_EARTH_KM): number {
  const { a, b, c } = shadowAngles(r, sun, earthRadiusKm);
  if (c >= a + b) return 0;
  if (c <= b - a) return 1;
  if (c <= a - b) return (b * b) / (a * a); // Earth disk inside Sun disk (annular; not reached in LEO)
  const x = (c * c + a * a - b * b) / (2 * c);
  const y = Math.sqrt(Math.max(0, a * a - x * x));
  const area = a * a * Math.acos(Math.max(-1, Math.min(1, x / a))) + b * b * Math.acos(Math.max(-1, Math.min(1, (c - x) / b))) - c * y;
  return Math.max(0, Math.min(1, area / (Math.PI * a * a)));
}

/** The shadow function for a model (g > 0 ⇔ in eclipse under that model). */
export function shadowG(model: ShadowModel, r: Vec3, sun: Vec3): number {
  switch (model) {
    case 'cylindrical':
      return cylindricalShadowG(r, sun);
    case 'conical-umbra':
      return umbraG(r, sun);
    case 'conical-penumbra':
      return penumbraG(r, sun);
  }
}

/** Event kind reported for a model. */
export function eventKind(model: ShadowModel): 'umbra' | 'penumbra' | 'shadow' {
  return model === 'cylindrical' ? 'shadow' : model === 'conical-umbra' ? 'umbra' : 'penumbra';
}

/** Human-readable description of a model. */
export function shadowModelLabel(model: ShadowModel): string {
  return model === 'cylindrical'
    ? 'cylindrical shadow'
    : model === 'conical-umbra'
      ? 'conical umbra'
      : 'conical penumbra (any part of Sun hidden counts as eclipse)';
}
