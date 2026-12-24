/**
 * Imaging-target access. An access is an interval where ALL of:
 *   1. off-nadir angle η ≤ maxOffNadirDeg, where η is the angle at the satellite between the geocentric
 *      nadir (−r_sat) and the line of sight to the target (geodetic WGS-84 point on the surface);
 *   2. the satellite is above the target's horizon (elevation > 0°);
 *   3. if minSunElevationDeg is set: Sun elevation at the target > minSunElevationDeg (geometric, analytic Sun).
 * Implemented as windows of g(t) = min(maxOffNadir − η, elevation, sunElevation − minSun) > 0 (degrees) with the
 * same scan/bisection/golden-section finder as passes (events.ts).
 * Mean revisit = mean gap between consecutive accesses (end → next start). Max revisit = longest stretch of the
 * window without access, including before the first and after the last one (the true gap is at least that long).
 * With < 2 accesses the longest uncovered stretch is reported for both.
 */
import type { ImagingTarget, TargetAccessResult } from '../model/types';
import { RAD } from './constants';
import { findWindows, goldenMax, type Window } from './events';
import { Observer, type Propagator } from './propagator';
import type { SunFunction, Vec3 } from './sun';
import { jdToIso } from './time';

/** Off-nadir angle (deg) from satellite ECF position s to ground point g (both km, ECF). */
export function offNadirDeg(s: Vec3, g: Vec3): number {
  const lx = g.x - s.x;
  const ly = g.y - s.y;
  const lz = g.z - s.z;
  const dot = -(s.x * lx + s.y * ly + s.z * lz);
  const n = Math.hypot(s.x, s.y, s.z) * Math.hypot(lx, ly, lz);
  return Math.acos(Math.max(-1, Math.min(1, dot / n))) * RAD;
}

function toEcf(r: Vec3, gmst: number): Vec3 {
  const c = Math.cos(gmst);
  const s = Math.sin(gmst);
  return { x: r.x * c + r.y * s, y: -r.x * s + r.y * c, z: r.z };
}

export interface SampleCache {
  ts: Float64Array;
  px: Float64Array;
  py: Float64Array;
  pz: Float64Array;
  gm: Float64Array;
}

/** What counts as access to a point: the target fields plus, for radio coverage, a minimum elevation (default 0°). */
export type AccessPoint = Pick<ImagingTarget, 'latDeg' | 'lonDeg' | 'maxOffNadirDeg' | 'minSunElevationDeg'> & { minElevationDeg?: number };

const R_POLAR_KM = 6356.7523;
const spans = new WeakMap<SampleCache, { rMax: number; stepRad: number }>();

/** Largest radius and largest angle moved between two samples, once per propagated orbit. */
function span(c: SampleCache): { rMax: number; stepRad: number } {
  const hit = spans.get(c);
  if (hit) return hit;
  let r2 = 0;
  let cosMin = 1;
  let prev = 0;
  for (let k = 0; k < c.ts.length; k++) {
    const q = c.px[k] ** 2 + c.py[k] ** 2 + c.pz[k] ** 2;
    r2 = Math.max(r2, q);
    if (k) cosMin = Math.min(cosMin, (c.px[k] * c.px[k - 1] + c.py[k] * c.py[k - 1] + c.pz[k] * c.pz[k - 1]) / Math.sqrt(q * prev));
    prev = q;
  }
  const out = { rMax: Math.sqrt(r2), stepRad: Math.acos(cosMin) };
  spans.set(c, out);
  return out;
}

/** Largest Earth-central angle (rad) between the sub-satellite point and a visible ground point, for satellites up to radius rKm. */
export function reachRad(rKm: number, maxOffNadirDeg: number, minElevationDeg: number): number {
  const el = minElevationDeg / RAD;
  const eta = maxOffNadirDeg / RAD;
  const byElevation = Math.acos(Math.min(1, (R_POLAR_KM * Math.cos(el)) / rKm)) - el;
  const s = (rKm * Math.sin(eta)) / R_POLAR_KM;
  return s < 1 ? Math.min(byElevation, Math.asin(s) - eta) : byElevation;
}

/**
 * Access windows (s from prop.jd0) of one satellite to one ground point. Samples where the satellite is further away than
 * its reach plus everything it can move in 1.5 steps are skipped: no window can hide there, so results are unchanged.
 */
export function accessWindows(prop: Propagator, cache: SampleCache, sunFn: SunFunction, tg: AccessPoint, tol: number, skipFar = true): Window[] {
  const n = cache.ts.length;
  const obs = new Observer(tg.latDeg, tg.lonDeg, 0);
  const minSun = tg.minSunElevationDeg ?? null;
  const minEl = tg.minElevationDeg ?? 0;
  const maxOff = Math.max(0, Math.min(90, tg.maxOffNadirDeg));
  const gAt = (r: Vec3, gmst: number, jd: number): number => {
    const ecf = toEcf(r, gmst);
    let g = Math.min(maxOff - offNadirDeg(ecf, obs.ecf), obs.elevationDegEcf(ecf.x, ecf.y, ecf.z) - minEl);
    if (minSun !== null) g = Math.min(g, obs.elevationDeg(sunFn(jd), gmst) - minSun);
    return g;
  };
  const vs = new Float64Array(n);
  const { rMax, stepRad } = span(cache);
  // 1.5 steps of motion (satellite + Earth rotation) and 0.5° for the difference between geodetic and geocentric angles.
  const limit = reachRad(rMax, maxOff, minEl) + 1.5 * (stepRad + (7.3e-5 * (cache.ts[n - 1] - cache.ts[0])) / (n - 1)) + 0.5 / RAD;
  const far = skipFar && limit < Math.PI ? Math.cos(limit) : -2;
  const gn = Math.hypot(obs.ecf.x, obs.ecf.y, obs.ecf.z);
  for (let k = 0; k < n; k++) {
    if (far > -1) {
      const c = Math.cos(cache.gm[k]);
      const s = Math.sin(cache.gm[k]);
      const [x, y, z] = [cache.px[k], cache.py[k], cache.pz[k]];
      const dot = x * (obs.ecf.x * c - obs.ecf.y * s) + y * (obs.ecf.x * s + obs.ecf.y * c) + z * obs.ecf.z;
      if (dot < far * gn * Math.sqrt(x * x + y * y + z * z)) {
        vs[k] = Number.NEGATIVE_INFINITY;
        continue;
      }
    }
    vs[k] = gAt({ x: cache.px[k], y: cache.py[k], z: cache.pz[k] }, cache.gm[k], prop.jd(cache.ts[k]));
  }
  const f = (t: number) => gAt(prop.pos(t), prop.gmst(t), prop.jd(t));
  return findWindows(f, cache.ts, vs, tol);
}

export function computeTargetAccess(prop: Propagator, cache: SampleCache, sunFn: SunFunction, targets: ImagingTarget[], tol: number, T: number, days: number): TargetAccessResult[] {
  const out: TargetAccessResult[] = [];
  for (const tg of targets) {
    const obs = new Observer(tg.latDeg, tg.lonDeg, 0);
    const wins = accessWindows(prop, cache, sunFn, tg, tol);
    const accesses = wins.map((w) => {
      const offAt = (t: number) => -offNadirDeg(toEcf(prop.pos(t), prop.gmst(t)), obs.ecf);
      const m = w.end - w.start > 2 * tol ? goldenMax(offAt, w.start, w.end, Math.min(0.01, tol * 10)) : { t: w.start, v: offAt(w.start) };
      return {
        start: isoOf(prop, w.start),
        end: isoOf(prop, w.end),
        minOffNadirDeg: -m.v,
        sunElevationDeg: obs.elevationDeg(sunFn(prop.jd(m.t)), prop.gmst(m.t)),
      };
    });
    const gaps: number[] = [];
    for (let k = 1; k < wins.length; k++) gaps.push(wins[k].start - wins[k - 1].end);
    let meanGap: number;
    let maxGap: number;
    if (gaps.length) {
      meanGap = gaps.reduce((s, g) => s + g, 0) / gaps.length;
      maxGap = Math.max(...gaps, wins[0].start, T - wins[wins.length - 1].end);
    } else if (wins.length === 1) {
      maxGap = meanGap = Math.max(wins[0].start, T - wins[0].end);
    } else {
      maxGap = meanGap = T;
    }
    out.push({ targetId: tg.id, accesses, accessesPerDay: wins.length / days, meanRevisitHours: meanGap / 3600, maxRevisitHours: maxGap / 3600 });
  }
  return out;
}

function isoOf(prop: Propagator, t: number): string {
  return jdToIso(prop.jd(t));
}
