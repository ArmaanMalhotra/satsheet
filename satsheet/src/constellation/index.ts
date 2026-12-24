/**
 * Revisit and coverage of a Walker constellation. Every satellite is propagated with SGP4 on the project's orbit, shifted
 * in node and along the orbit (notation i: T/P/F, J. G. Walker, "Satellite constellations", JBIS 37, 559, 1984; SMAD 3rd ed. §7.6), its access windows come from the same finder
 * as single-satellite targets (src/orbit/targets.ts), and the windows of all satellites are merged per ground point.
 *
 * Per point, over the window of `days`:
 *  - longest gap: includes the time before the first and after the last access, so it is a lower bound on the true worst gap;
 *  - mean gap: between consecutive accesses;
 *  - mean response time Σ gap² / (2·T): average wait of a request that arrives at a random moment (SMAD §7.2);
 *  - coverage: share of time with at least one satellite in view.
 *
 * No number of satellites can close a gap caused by night (when daylight is required) or reach a latitude the orbit never
 * sees. Both are found first: points that are never lit or never reachable are named and left out of the worst gap, and
 * the longest night is reported as the floor for every other point.
 */
import type { ConstellationConfig, ImagingTarget, OrbitSpec } from '../model/types';
import { buildSatellite } from '../orbit/elements';
import { mergeIntervals } from '../orbit/compute';
import { sampleTimes } from '../orbit/events';
import { Observer, Propagator } from '../orbit/propagator';
import { toElementsSpec } from '../orbit/sweep';
import { sunPositionKm } from '../orbit/sun';
import { accessWindows, reachRad, type AccessPoint, type SampleCache } from '../orbit/targets';
import { isoToJd } from '../orbit/time';
import { R_EARTH_KM } from '../orbit/constants';
import { gstime } from 'satellite.js';

export const MAX_SATELLITES = 72;
const STEP_SEC = 30;
const TOL_SEC = 0.5;
const LATITUDES = [0, 15, 30, 45, 60, 75];
const LONGITUDES = [0, 90, 180, 270];

export interface Slot {
  plane: number;
  index: number;
  nodeOffsetDeg: number;
  /** Position along the orbit from the reference satellite, deg. */
  phaseDeg: number;
}

export function patternProblem(c: Pick<ConstellationConfig, 'total' | 'planes' | 'phasing'>): string | null {
  const whole = [c.total, c.planes, c.phasing].every(Number.isInteger);
  if (!whole || c.total < 1 || c.planes < 1) return 'Satellites, planes and phasing must be whole numbers';
  if (c.total > MAX_SATELLITES) return `At most ${MAX_SATELLITES} satellites`;
  if (c.total % c.planes) return `${c.total} satellites cannot be shared equally between ${c.planes} planes`;
  if (c.phasing < 0 || c.phasing >= c.planes) return `Phasing must be between 0 and ${c.planes - 1} for ${c.planes} plane${c.planes > 1 ? 's' : ''}`;
  return null;
}

export function walkerSlots(c: Pick<ConstellationConfig, 'total' | 'planes' | 'phasing' | 'spread'>): Slot[] {
  const problem = patternProblem(c);
  if (problem) throw new Error(problem);
  const perPlane = c.total / c.planes;
  const span = c.spread === 'star' ? 180 : 360;
  const out: Slot[] = [];
  for (let p = 0; p < c.planes; p++)
    for (let s = 0; s < perPlane; s++) out.push({ plane: p, index: s, nodeOffsetDeg: (p * span) / c.planes, phaseDeg: ((s * 360) / perPlane + (p * c.phasing * 360) / c.total) % 360 });
  return out;
}

export interface PointResult {
  id: string;
  name: string;
  latDeg: number;
  /** Points averaged into this row (latitude rows use several longitudes; the longest gap is the worst of them). */
  samples: number;
  accessesPerDay: number;
  meanGapHours: number;
  maxGapHours: number;
  responseHours: number;
  coverage: number;
  /** Longest unbroken stretch without enough daylight, h (0 when daylight is not required). */
  darkHours: number;
  /** Set when no number of satellites on this orbit can serve the point in this window. */
  never: 'dark' | 'reach' | null;
}

export interface ConstellationResult {
  total: number;
  planes: number;
  phasing: number;
  rows: PointResult[];
  /** Largest of the longest gaps, over the points that can be served at all. */
  worstGapHours: number;
}

interface Win {
  start: number;
  end: number;
}

/** Statistics of merged access windows over [0, T] seconds. */
export function gapStats(wins: Win[], T: number): { meanGapHours: number; maxGapHours: number; responseHours: number; coverage: number; gaps: number } {
  const m = mergeIntervals(wins);
  if (!m.length) return { meanGapHours: T / 3600, maxGapHours: T / 3600, responseHours: T / 7200, coverage: 0, gaps: 1 };
  const edges = [m[0].start, T - m[m.length - 1].end];
  const inner = m.slice(1).map((w, i) => w.start - m[i].end);
  const all = [...inner, ...edges];
  const max = Math.max(...all);
  return {
    maxGapHours: max / 3600,
    meanGapHours: (inner.length ? inner.reduce((a, b) => a + b, 0) / inner.length : max) / 3600,
    responseHours: all.reduce((a, g) => a + g * g, 0) / (2 * T) / 3600,
    coverage: m.reduce((a, w) => a + w.end - w.start, 0) / T,
    gaps: Math.max(1, inner.length),
  };
}

export type ConstellationSetup = Pick<ConstellationConfig, 'view' | 'minSunElevationDeg' | 'points' | 'days'>;

/** Computes patterns on one orbit; satellites shared between patterns are propagated once. */
export class ConstellationStudy {
  readonly warnings: string[] = [];
  readonly inclinationDeg: number;
  private readonly base: OrbitSpec;
  private readonly jd0: number;
  private readonly T: number;
  private readonly rows: { id: string; name: string; latDeg: number; points: AccessPoint[]; darkHours: number; never: 'dark' | 'reach' | null }[];
  private readonly cache = new Map<string, Win[][][]>();

  constructor(orbit: OrbitSpec, targets: ImagingTarget[], private readonly cfg: ConstellationSetup) {
    if (!(cfg.days > 0 && cfg.days <= 31)) throw new Error('The window must be between 1 and 31 days');
    if (!(cfg.view.deg >= 0 && cfg.view.deg < 90)) throw new Error('The view angle must be between 0 and 90 degrees');
    const spec = toElementsSpec(orbit);
    const sat = buildSatellite(spec); // resolves a Sun-synchronous orbit into inclination and node
    this.inclinationDeg = sat.inclinationDeg;
    this.base = { ...spec, elements: { ...spec.elements!, inclinationDeg: sat.inclinationDeg, raanDeg: sat.raanDeg, ssoLtanHours: undefined } };
    if (spec.elements!.eccentricity > 0.01) this.warnings.push('Walker patterns assume a circular orbit; this one is eccentric.');
    this.jd0 = isoToJd(orbit.analysis.startUtc);
    this.T = cfg.days * 86400;
    const view = { maxOffNadirDeg: cfg.view.kind === 'offNadir' ? cfg.view.deg : 90, minElevationDeg: cfg.view.kind === 'elevation' ? cfg.view.deg : 0, minSunElevationDeg: cfg.minSunElevationDeg ?? null };
    const limits = (points: AccessPoint[]) => this.limits(points, sat.inclinationDeg);
    if (cfg.points === 'targets') {
      if (!targets.length) throw new Error('This project has no imaging targets. Add some on the Orbit page, or measure by latitude.');
      this.rows = targets.map((t) => {
        const points = [{ latDeg: t.latDeg, lonDeg: t.lonDeg, ...view }];
        return { id: t.id, name: t.name, latDeg: t.latDeg, points, ...limits(points) };
      });
    } else {
      this.rows = LATITUDES.map((lat) => {
        const points = LONGITUDES.map((lonDeg) => ({ latDeg: lat, lonDeg, ...view }));
        return { id: `lat${lat}`, name: lat ? `${lat}° N` : 'the Equator', latDeg: lat, points, ...limits(points) };
      });
    }
    if (this.rows.every((r) => r.never)) throw new Error(`No point can be served: ${this.rows.map((r) => `${r.name} ${r.never === 'dark' ? 'has too little daylight throughout the window' : 'is outside the latitudes this orbit can see'}`).join('; ')}.`);
  }

  get days(): number {
    return this.cfg.days;
  }

  /** The shortest worst gap any number of satellites could reach: the longest night among the points that can be served. */
  get floorHours(): number {
    return Math.max(...this.rows.filter((r) => !r.never).map((r) => r.darkHours));
  }

  private limits(points: AccessPoint[], inclinationDeg: number): { darkHours: number; never: 'dark' | 'reach' | null } {
    const el = this.base.elements!;
    const apogee = (R_EARTH_KM + el.altitudeKm) * (1 + el.eccentricity);
    const p = points[0];
    const highest = Math.min(inclinationDeg, 180 - inclinationDeg) + (reachRad(apogee * 1.005, p.maxOffNadirDeg, p.minElevationDeg ?? 0) * 180) / Math.PI + 0.3;
    if (Math.abs(p.latDeg) > highest) return { darkHours: 0, never: 'reach' };
    const min = p.minSunElevationDeg ?? null;
    if (min === null) return { darkHours: 0, never: null };
    const STEP = 60;
    const longest = points.map((q) => {
      const obs = new Observer(q.latDeg, q.lonDeg, 0);
      let run = 0;
      let best = 0;
      for (let t = 0; t < this.T; t += STEP) {
        const jd = this.jd0 + t / 86400;
        run = obs.elevationDeg(sunPositionKm(jd), gstime(jd)) > min ? 0 : run + STEP;
        best = Math.max(best, run);
      }
      return best;
    });
    if (longest.every((x) => x >= this.T)) return { darkHours: this.T / 3600, never: 'dark' };
    return { darkHours: Math.max(...longest) / 3600, never: null };
  }

  private windows(slot: Slot): Win[][][] {
    const key = `${slot.nodeOffsetDeg.toFixed(5)}/${slot.phaseDeg.toFixed(5)}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const el = this.base.elements!;
    const spec: OrbitSpec = { ...this.base, elements: { ...el, raanDeg: (el.raanDeg + slot.nodeOffsetDeg) % 360, meanAnomalyDeg: (el.meanAnomalyDeg + slot.phaseDeg) % 360 } };
    const prop = new Propagator(buildSatellite(spec), this.jd0);
    const ts = sampleTimes(0, this.T, STEP_SEC);
    const n = ts.length;
    const c: SampleCache = { ts, px: new Float64Array(n), py: new Float64Array(n), pz: new Float64Array(n), gm: new Float64Array(n) };
    for (let k = 0; k < n; k++) {
      const r = prop.pos(ts[k]);
      c.px[k] = r.x;
      c.py[k] = r.y;
      c.pz[k] = r.z;
      c.gm[k] = prop.gmst(ts[k]);
    }
    const out = this.rows.map((row) => row.points.map((p) => accessWindows(prop, c, sunPositionKm, p, TOL_SEC).map((w) => ({ start: w.start, end: w.end }))));
    this.cache.set(key, out);
    return out;
  }

  run(pattern: Pick<ConstellationConfig, 'total' | 'planes' | 'phasing' | 'spread'>): ConstellationResult {
    const sats = walkerSlots(pattern).map((s) => this.windows(s));
    const rows = this.rows.map((row, i): PointResult => {
      const per = row.points.map((_, j) => {
        const wins = sats.flatMap((s) => s[i][j]);
        return { ...gapStats(wins, this.T), n: wins.length };
      });
      const mean = (f: (x: (typeof per)[number]) => number) => per.reduce((a, x) => a + f(x), 0) / per.length;
      return {
        id: row.id, name: row.name, latDeg: row.latDeg, samples: per.length,
        accessesPerDay: mean((x) => x.n) / this.cfg.days,
        // All gaps of all points together, so a point with few visits does not count as much as a busy one.
        meanGapHours: per.reduce((a, x) => a + x.meanGapHours * x.gaps, 0) / per.reduce((a, x) => a + x.gaps, 0),
        maxGapHours: Math.max(...per.map((x) => x.maxGapHours)),
        responseHours: mean((x) => x.responseHours),
        coverage: mean((x) => x.coverage),
        darkHours: row.darkHours,
        never: row.never,
      };
    });
    return { total: pattern.total, planes: pattern.planes, phasing: pattern.phasing, rows, worstGapHours: Math.max(...rows.filter((r) => !r.never).map((r) => r.maxGapHours)) };
  }
}

/**
 * Does the result meet the need? "unchecked" when the window is no longer than the need: a place that is never seen would
 * then look fine. "warn" when it is met only because a place that cannot be served at all is left out.
 */
export function revisitVerdict(r: ConstellationResult, needHours: number, days: number): 'pass' | 'warn' | 'fail' | 'unchecked' {
  if (needHours >= days * 24) return 'unchecked';
  if (r.worstGapHours > needHours) return 'fail';
  return r.rows.some((x) => x.never) ? 'warn' : 'pass';
}

/** Patterns tried when sizing: every equal split of T over at most `maxPlanes` planes, with phasing 1 (0 for one plane). */
export function sizingPatterns(maxTotal: number, maxPlanes: number): { total: number; planes: number; phasing: number }[] {
  const out: { total: number; planes: number; phasing: number }[] = [];
  for (const total of [1, 2, 3, 4, 5, 6, 8, 9, 10, 12, 15, 16, 18, 20, 24, 30, 36]) {
    if (total > maxTotal) break;
    for (let planes = 1; planes <= Math.min(maxPlanes, total); planes++) if (total % planes === 0) out.push({ total, planes, phasing: planes > 1 ? 1 : 0 });
  }
  return out;
}

/** Best pattern per satellite count, smallest count first; stops at the first count that meets `needHours` at every point that can be served. */
export function* sizeConstellation(study: ConstellationStudy, opts: { needHours: number; maxTotal: number; maxPlanes: number; spread: 'delta' | 'star' }): Generator<{ best: ConstellationResult; meets: boolean }> {
  if (opts.needHours >= study.days * 24) throw new Error(`Simulate more days than the ${opts.needHours} h gap you accept, or a place that is never seen would look fine.`);
  const all = sizingPatterns(opts.maxTotal, opts.maxPlanes);
  for (const total of new Set(all.map((p) => p.total))) {
    let best: ConstellationResult | null = null;
    for (const p of all.filter((x) => x.total === total)) {
      const r = study.run({ ...p, spread: opts.spread });
      if (!best || r.worstGapHours < best.worstGapHours - 1e-9) best = r; // ties: fewer planes, so fewer launches
    }
    const meets = best!.worstGapHours <= opts.needHours;
    yield { best: best!, meets };
    if (meets) return;
  }
}

/** One line per satellite: where to put it, relative to this project's orbit at its epoch. */
export function satelliteRows(orbit: OrbitSpec, pattern: Pick<ConstellationConfig, 'total' | 'planes' | 'phasing' | 'spread'>): string[][] {
  const spec = toElementsSpec(orbit);
  const sat = buildSatellite(spec);
  const el = spec.elements!;
  const deg = (x: number) => (((x % 360) + 360) % 360).toFixed(4);
  return [
    ['Satellite', 'Plane', 'Epoch (UTC)', 'Mean altitude (km)', 'Eccentricity', 'Inclination (deg)', 'RAAN (deg)', 'Argument of perigee (deg)', 'Mean anomaly (deg)'],
    ...walkerSlots(pattern).map((s, i) => [
      `S${i + 1}`, `P${s.plane + 1}`, el.epoch, String(el.altitudeKm), String(el.eccentricity), sat.inclinationDeg.toFixed(4),
      deg(sat.raanDeg + s.nodeOffsetDeg), deg(el.argPerigeeDeg), deg(el.meanAnomalyDeg + s.phaseDeg),
    ]),
  ];
}
