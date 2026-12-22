/**
 * Imaging-target access. An access is an interval where ALL of:
 *   1. off-nadir angle η ≤ maxOffNadirDeg, where η is the angle at the satellite between the geocentric
 *      nadir (−r_sat) and the line of sight to the target (geodetic WGS-84 point on the surface);
 *   2. the satellite is above the target's horizon (elevation > 0°);
 *   3. if minSunElevationDeg is set: Sun elevation at the target > minSunElevationDeg (geometric, analytic Sun).
 * Implemented as windows of g(t) = min(maxOffNadir − η, elevation, sunElevation − minSun) > 0 (degrees) with the
 * same scan/bisection/golden-section finder as passes (events.ts).
 * Revisit = gap between consecutive accesses (end → next start); with < 2 accesses the longest uncovered
 * stretch of the window is reported for both mean and max.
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

export function computeTargetAccess(prop: Propagator, cache: SampleCache, sunFn: SunFunction, targets: ImagingTarget[], tol: number, T: number, days: number): TargetAccessResult[] {
  const out: TargetAccessResult[] = [];
  const n = cache.ts.length;
  for (const tg of targets) {
    const obs = new Observer(tg.latDeg, tg.lonDeg, 0);
    const minSun = tg.minSunElevationDeg ?? null;
    const maxOff = Math.max(0, Math.min(90, tg.maxOffNadirDeg));
    const gAt = (r: Vec3, gmst: number, jd: number): number => {
      const ecf = toEcf(r, gmst);
      let g = Math.min(maxOff - offNadirDeg(ecf, obs.ecf), obs.elevationDegEcf(ecf.x, ecf.y, ecf.z));
      if (minSun !== null) g = Math.min(g, obs.elevationDeg(sunFn(jd), gmst) - minSun);
      return g;
    };
    const vs = new Float64Array(n);
    for (let k = 0; k < n; k++) vs[k] = gAt({ x: cache.px[k], y: cache.py[k], z: cache.pz[k] }, cache.gm[k], prop.jd(cache.ts[k]));
    const f = (t: number) => gAt(prop.pos(t), prop.gmst(t), prop.jd(t));
    const wins: Window[] = findWindows(f, cache.ts, vs, tol);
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
      maxGap = Math.max(...gaps);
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
