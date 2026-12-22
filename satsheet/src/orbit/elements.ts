/**
 * OrbitSpec → SGP4 satellite record (satellite.js), with input validation.
 *
 * 'elements': the user's elements are treated as SGP4 MEAN elements (as in a TLE). The mean
 *   motion comes from the altitude: a = R + h, n = √(μ/a³) (μ = 398600.4418 km³/s², R = 6378.137 km),
 *   passed to SGP4 as the (Kozai) mean motion with B* = 0 (no drag). After SGP4 initialisation the
 *   time-averaged altitude differs from the typed altitude by ≲ 2 km (research 06 §A1.4 pitfall 5).
 *   With ssoLtanHours: i from the J2 sun-synchronous condition and RAAN = RA(mean Sun at epoch) + (LTAN − 12 h)·15°.
 * 'tle':  twoline2satrec after checksum/format validation.
 * 'omm':  json2satrec (CCSDS OMM, CelesTrak JSON keys). Works for 6-digit NORAD ids (≥ 100000).
 */
import { json2satrec, twoline2satrec, alpha5ToNumber, type SatRec, type OMMJsonObject } from 'satellite.js';
import type { OrbitSpec } from '../model/types';
import { DEG, MU_EARTH, R_EARTH_KM, RAD, SEC_PER_DAY } from './constants';
import { ssoInclinationDeg } from './analytic';
import { meanSunRaDeg } from './sun';
import { isoToJd, jdToIso } from './time';

export interface BuiltSatellite {
  satrec: SatRec;
  /** Epoch of the elements, Julian date UTC. */
  epochJd: number;
  /** Mean elements actually used (degrees). */
  inclinationDeg: number;
  raanDeg: number;
  eccentricity: number;
  argPerigeeDeg: number;
  /** Kozai mean motion, rev/day. */
  meanMotionRevPerDay: number;
  /** Catalogue number if known. */
  noradId?: number;
  /** True if elements come from a measured element set (TLE/OMM) rather than user design elements. */
  measured: boolean;
  /** Human-readable source description. */
  sourceLabel: string;
  notes: string[];
}

/** TLE checksum: sum of digits, '-' counts 1, everything else 0, modulo 10 (Spacetrack Report #3 / CelesTrak FAQ). */
export function tleChecksum(line: string): number {
  let s = 0;
  for (let i = 0; i < 68 && i < line.length; i++) {
    const ch = line[i];
    if (ch >= '0' && ch <= '9') s += ch.charCodeAt(0) - 48;
    else if (ch === '-') s += 1;
  }
  return s % 10;
}

/** Validate a TLE pair; returns problems (empty = ok). */
export function validateTle(line1: string, line2: string): string[] {
  const p: string[] = [];
  const l1 = (line1 ?? '').replace(/\s+$/, '');
  const l2 = (line2 ?? '').replace(/\s+$/, '');
  if (l1.length !== 69) p.push(`TLE line 1 must be exactly 69 characters (got ${l1.length}).`);
  if (l2.length !== 69) p.push(`TLE line 2 must be exactly 69 characters (got ${l2.length}).`);
  if (!l1.startsWith('1 ')) p.push('TLE line 1 must start with "1 ".');
  if (!l2.startsWith('2 ')) p.push('TLE line 2 must start with "2 ".');
  if (p.length) return p;
  const c1 = Number(l1[68]);
  const c2 = Number(l2[68]);
  if (tleChecksum(l1) !== c1) p.push(`TLE line 1 checksum mismatch: last digit is ${l1[68]}, computed ${tleChecksum(l1)}. The line was probably mistyped or truncated.`);
  if (tleChecksum(l2) !== c2) p.push(`TLE line 2 checksum mismatch: last digit is ${l2[68]}, computed ${tleChecksum(l2)}. The line was probably mistyped or truncated.`);
  if (l1.substring(2, 7) !== l2.substring(2, 7)) p.push(`TLE lines have different catalogue numbers (${l1.substring(2, 7)} vs ${l2.substring(2, 7)}).`);
  const n = Number(l2.substring(52, 63));
  if (!(n > 0)) p.push('TLE mean motion (line 2, columns 53–63) is not a positive number.');
  const ecc = Number(`.${l2.substring(26, 33).replace(/\s/g, '0')}`);
  if (!(ecc >= 0 && ecc < 1)) p.push('TLE eccentricity is invalid.');
  return p;
}

const OMM_REQUIRED = ['EPOCH', 'MEAN_MOTION', 'ECCENTRICITY', 'INCLINATION', 'RA_OF_ASC_NODE', 'ARG_OF_PERICENTER', 'MEAN_ANOMALY'] as const;

/** Validate an OMM object; returns problems (empty = ok). */
export function validateOmm(omm: Record<string, unknown> | undefined): string[] {
  if (!omm || typeof omm !== 'object') return ['OMM data is missing.'];
  const p: string[] = [];
  for (const k of OMM_REQUIRED) {
    if (omm[k] === undefined || omm[k] === null || omm[k] === '') p.push(`OMM is missing ${k}.`);
  }
  if (p.length) return p;
  for (const k of OMM_REQUIRED) {
    if (k === 'EPOCH') continue;
    if (!Number.isFinite(Number(omm[k]))) p.push(`OMM ${k} is not a number (${String(omm[k])}).`);
  }
  try {
    isoToJd(String(omm.EPOCH));
  } catch {
    p.push(`OMM EPOCH "${String(omm.EPOCH)}" is not a valid ISO date.`);
  }
  const e = Number(omm.ECCENTRICITY);
  if (!(e >= 0 && e < 1)) p.push(`OMM ECCENTRICITY must be in [0, 1) (got ${String(omm.ECCENTRICITY)}).`);
  if (!(Number(omm.MEAN_MOTION) > 0)) p.push('OMM MEAN_MOTION must be positive (rev/day).');
  const ty = omm.MEAN_ELEMENT_THEORY;
  if (ty !== undefined && String(ty).toUpperCase() !== 'SGP4' && String(ty).toUpperCase() !== 'SGP/SGP4') {
    p.push(`OMM MEAN_ELEMENT_THEORY is "${String(ty)}"; only SGP4 element sets are supported.`);
  }
  return p;
}

/** Fill optional OMM fields with neutral defaults so json2satrec never sees undefined. */
function normalizeOmm(omm: Record<string, unknown>, notes: string[]): OMMJsonObject {
  const o: Record<string, unknown> = { ...omm };
  if (o.NORAD_CAT_ID === undefined || o.NORAD_CAT_ID === null || o.NORAD_CAT_ID === '') o.NORAD_CAT_ID = 0;
  if (o.BSTAR === undefined || o.BSTAR === null || o.BSTAR === '') {
    o.BSTAR = 0;
    notes.push('OMM has no BSTAR; drag is ignored (B* = 0).');
  }
  if (o.MEAN_MOTION_DOT === undefined || o.MEAN_MOTION_DOT === null) o.MEAN_MOTION_DOT = 0;
  if (o.MEAN_MOTION_DDOT === undefined || o.MEAN_MOTION_DDOT === null) o.MEAN_MOTION_DDOT = 0;
  for (const k of [...OMM_REQUIRED, 'BSTAR', 'MEAN_MOTION_DOT', 'MEAN_MOTION_DDOT', 'NORAD_CAT_ID'] as const) {
    if (k !== 'EPOCH' && typeof o[k] === 'string') o[k] = Number(o[k]);
  }
  let ep = String(o.EPOCH).trim();
  if (/[+-]\d\d:?\d\d$/.test(ep)) ep = jdToIso(isoToJd(ep)); // normalise offsets to Z
  o.EPOCH = ep;
  return o as unknown as OMMJsonObject;
}

/** Validate the elements block; returns problems. */
export function validateElements(el: NonNullable<OrbitSpec['elements']> | undefined): string[] {
  if (!el) return ['Orbital elements are missing.'];
  const p: string[] = [];
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  if (!num(el.altitudeKm)) p.push('Altitude must be a number (km).');
  else if (el.altitudeKm < 150) p.push(`Altitude ${el.altitudeKm} km is below 150 km — the orbit would decay within days; SGP4 results are not meaningful.`);
  else if (el.altitudeKm > 40000) p.push(`Altitude ${el.altitudeKm} km is above 40 000 km — beyond the range this tool is validated for (LEO–GEO).`);
  if (!num(el.eccentricity)) p.push('Eccentricity must be a number.');
  else if (el.eccentricity < 0 || el.eccentricity >= 1) p.push(`Eccentricity must be in [0, 1) (got ${el.eccentricity}); e ≥ 1 is not a closed orbit.`);
  else if (num(el.altitudeKm)) {
    const a = R_EARTH_KM + el.altitudeKm;
    const perigeeAlt = a * (1 - el.eccentricity) - R_EARTH_KM;
    if (perigeeAlt < 100) p.push(`Perigee altitude would be ${perigeeAlt.toFixed(0)} km (below 100 km): reduce eccentricity or raise the altitude.`);
  }
  if (el.ssoLtanHours === undefined || el.ssoLtanHours === null) {
    if (!num(el.inclinationDeg)) p.push('Inclination must be a number (deg).');
    else if (el.inclinationDeg < 0 || el.inclinationDeg > 180) p.push(`Inclination must be between 0° and 180° (got ${el.inclinationDeg}°).`);
    if (!num(el.raanDeg)) p.push('RAAN must be a number (deg).');
  } else {
    if (!num(el.ssoLtanHours) || el.ssoLtanHours < 0 || el.ssoLtanHours >= 24) p.push('Sun-synchronous LTAN must be between 0 and 24 hours.');
    else if (num(el.altitudeKm) && num(el.eccentricity) && el.eccentricity < 1) {
      const inc = ssoInclinationDeg(R_EARTH_KM + el.altitudeKm, el.eccentricity);
      if (!Number.isFinite(inc)) p.push(`No sun-synchronous orbit exists at ${el.altitudeKm} km (J2 precession is too weak above ≈ 5 900 km).`);
    }
  }
  if (!num(el.argPerigeeDeg)) p.push('Argument of perigee must be a number (deg).');
  if (!num(el.meanAnomalyDeg)) p.push('Mean anomaly must be a number (deg).');
  try {
    isoToJd(el.epoch);
  } catch {
    p.push(`Epoch "${el.epoch}" is not a valid ISO 8601 date (e.g. 2026-12-21T00:00:00Z).`);
  }
  return p;
}

const norm360 = (x: number) => ((x % 360) + 360) % 360;

/** Build the SGP4 record from a spec (assumes the spec has been validated; throws with a helpful message otherwise). */
export function buildSatellite(spec: OrbitSpec): BuiltSatellite {
  const notes: string[] = [];
  if (spec.source === 'elements') {
    const el = spec.elements;
    const probs = validateElements(el);
    if (probs.length || !el) throw new Error(probs.join(' '));
    const a = R_EARTH_KM + el.altitudeKm;
    const nRadS = Math.sqrt(MU_EARTH / (a * a * a));
    const nRevDay = (nRadS * SEC_PER_DAY) / (2 * Math.PI);
    const epochJd = isoToJd(el.epoch);
    let inc = el.inclinationDeg;
    let raan = el.raanDeg;
    if (el.ssoLtanHours !== undefined && el.ssoLtanHours !== null) {
      inc = ssoInclinationDeg(a, el.eccentricity);
      raan = norm360(meanSunRaDeg(epochJd) + (el.ssoLtanHours - 12) * 15);
      notes.push(
        `Sun-synchronous: inclination ${inc.toFixed(3)}° (J2 condition) and RAAN ${raan.toFixed(3)}° from LTAN ${el.ssoLtanHours} h (mean Sun at epoch).`,
      );
    }
    const omm: OMMJsonObject = {
      OBJECT_NAME: 'USER ELEMENTS',
      OBJECT_ID: 'USER',
      EPOCH: jdToIso(epochJd),
      MEAN_MOTION: nRevDay,
      ECCENTRICITY: el.eccentricity,
      INCLINATION: inc,
      RA_OF_ASC_NODE: norm360(raan),
      ARG_OF_PERICENTER: norm360(el.argPerigeeDeg),
      MEAN_ANOMALY: norm360(el.meanAnomalyDeg),
      EPHEMERIS_TYPE: 0,
      CLASSIFICATION_TYPE: 'U',
      NORAD_CAT_ID: 0,
      ELEMENT_SET_NO: 999,
      REV_AT_EPOCH: 0,
      BSTAR: 0,
      MEAN_MOTION_DOT: 0,
      MEAN_MOTION_DDOT: 0,
    } as OMMJsonObject;
    const satrec = json2satrec(omm);
    checkInit(satrec);
    return {
      satrec,
      epochJd: satrec.jdsatepoch,
      inclinationDeg: inc,
      raanDeg: norm360(raan),
      eccentricity: el.eccentricity,
      argPerigeeDeg: norm360(el.argPerigeeDeg),
      meanMotionRevPerDay: nRevDay,
      measured: false,
      sourceLabel: 'user mean elements (SGP4, B* = 0)',
      notes,
    };
  }
  if (spec.source === 'tle') {
    const t = spec.tle;
    if (!t) throw new Error('TLE is missing.');
    const probs = validateTle(t.line1, t.line2);
    if (probs.length) throw new Error(probs.join(' '));
    const satrec = twoline2satrec(t.line1.trimEnd(), t.line2.trimEnd());
    checkInit(satrec);
    const id = alpha5ToNumber(t.line1.substring(2, 7));
    return fromSatrec(satrec, Number.isFinite(id) ? id : spec.noradId, true, `TLE${t.name ? ` "${t.name.trim()}"` : ''}`, notes);
  }
  if (spec.source === 'omm') {
    const probs = validateOmm(spec.omm);
    if (probs.length || !spec.omm) throw new Error(probs.join(' '));
    const omm = normalizeOmm(spec.omm, notes);
    const satrec = json2satrec(omm);
    checkInit(satrec);
    const id = Number(omm.NORAD_CAT_ID);
    const name = typeof spec.omm.OBJECT_NAME === 'string' ? ` "${spec.omm.OBJECT_NAME}"` : '';
    return fromSatrec(satrec, id > 0 ? id : spec.noradId, true, `OMM${name}`, notes);
  }
  throw new Error(`Unknown orbit source "${String((spec as { source: unknown }).source)}".`);
}

function fromSatrec(satrec: SatRec, noradId: number | undefined, measured: boolean, label: string, notes: string[]): BuiltSatellite {
  return {
    satrec,
    epochJd: satrec.jdsatepoch,
    inclinationDeg: satrec.inclo * RAD,
    raanDeg: norm360(satrec.nodeo * RAD),
    eccentricity: satrec.ecco,
    argPerigeeDeg: norm360(satrec.argpo * RAD),
    meanMotionRevPerDay: satrec.nokozai * (1440 / (2 * Math.PI)),
    noradId,
    measured,
    sourceLabel: label,
    notes,
  };
}

function checkInit(satrec: SatRec): void {
  if (satrec.error) {
    const msg: Record<number, string> = {
      1: 'mean eccentricity out of range',
      2: 'mean motion below zero',
      3: 'perturbed eccentricity out of range',
      4: 'semi-latus rectum below zero',
      6: 'orbit has decayed',
    };
    throw new Error(`SGP4 could not initialise these elements: ${msg[satrec.error] ?? `error ${satrec.error}`}.`);
  }
  if (!Number.isFinite(satrec.no) || satrec.no <= 0) throw new Error('SGP4 could not initialise these elements (invalid mean motion).');
}

