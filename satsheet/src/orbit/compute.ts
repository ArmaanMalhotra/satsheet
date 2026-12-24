/**
 * Full orbit analysis: SGP4 propagation, numerical eclipse events, J2 beta/eclipse envelope,
 * ground track and ground-station passes. Pure and deterministic (time is an explicit input).
 * See docs/ORBIT.md for the models, assumptions and measured accuracy.
 */
import { eciToGeodetic, degreesLat, degreesLong, constants as sjsConst } from 'satellite.js';
import { Observer, Propagator } from './propagator';
import { computeTargetAccess } from './targets';
import type { GroundStation, ImagingTarget, OrbitResults, OrbitSpec, Pass, ShadowModel, StationResults } from '../model/types';
export { Observer, Propagator } from './propagator';
import { DEG, R_EARTH_KM, RAD, SATELLITE_JS_VERSION, SEC_PER_DAY } from './constants';
import { argPerigeeRateRadPerSec, betaAngleDeg, eclipseFractionAnalytic, eclipseFractionEccentric, keplerPeriodSec, raanRateRadPerSec } from './analytic';
import { buildSatellite, type BuiltSatellite } from './elements';
import { findWindows, goldenMax, sampleTimes, type Window } from './events';
import { eventKind, shadowG, shadowModelLabel } from './shadow';
import { sunPositionKm, type SunFunction, type Vec3 } from './sun';
import { isoToJd, jdToIso } from './time';
import { validateOrbitSpecImpl as validateOrbitSpec } from './validate';

export interface ComputeOrbitOptions {
  /** Replace the Sun model (used by canary tests). Default: USNO analytic Sun. */
  sunFn?: SunFunction;
  /** Value for OrbitResults.computedAt (wall clock is not read by this module). Default: analysis start. */
  nowIso?: string;
  /** Coarse search step, seconds (default 30, max 30). */
  stepSec?: number;
  /** Bisection / golden-section tolerance, seconds (default 0.001). */
  tolSec?: number;
  /** Skip the long-term envelope (faster; used by golden cases). */
  skipEnvelope?: boolean;
  /** Imaging targets: fills OrbitResults.targets (access windows, revisit). */
  targets?: ImagingTarget[];
  /** Skip the ground track (sweeps). */
  skipGroundTrack?: boolean;
}

export const MODEL_ENVELOPE = 'J2 secular RAAN drift + analytic cylindrical eclipse formula (mean altitude)';
export const MODEL_ENVELOPE_ECCENTRIC = 'J2 secular RAAN and perigee drift + cylindrical eclipse integrated around the ellipse';
/** Above this eccentricity the circular-orbit eclipse formula is replaced by integration around the ellipse. */
export const ECCENTRIC_ENVELOPE_MIN_E = 0.01;

/** Time-averaged geocentric radius minus R over one SGP4 orbit from t0 (km). */
function meanAltitudeOverOrbit(p: Propagator, t0: number, periodSec: number): { mean: number; min: number; max: number } {
  const N = 360;
  let sum = 0;
  let mn = Number.POSITIVE_INFINITY;
  let mx = Number.NEGATIVE_INFINITY;
  for (let k = 0; k < N; k++) {
    const r = p.pos(t0 + (k * periodSec) / N);
    const h = Math.sqrt(r.x * r.x + r.y * r.y + r.z * r.z) - R_EARTH_KM;
    sum += h;
    if (h < mn) mn = h;
    if (h > mx) mx = h;
  }
  return { mean: sum / N, min: mn, max: mx };
}

/** Merge overlapping [start, end] intervals. */
export function mergeIntervals(iv: { start: number; end: number }[]): { start: number; end: number }[] {
  const s = [...iv].sort((a, b) => a.start - b.start);
  const out: { start: number; end: number }[] = [];
  for (const x of s) {
    const last = out[out.length - 1];
    if (last && x.start <= last.end) last.end = Math.max(last.end, x.end);
    else out.push({ start: x.start, end: x.end });
  }
  return out;
}

/**
 * Longest stretch (s) of [t0, t1] not covered by any interval, INCLUDING the stretches before the first and after
 * the last one: they are observed time without contact, so the true gap is at least that long.
 */
export function maxGapSec(iv: { start: number; end: number }[], t0: number, t1: number): number {
  const m = mergeIntervals(iv);
  if (m.length === 0) return t1 - t0;
  let g = Math.max(m[0].start - t0, t1 - m[m.length - 1].end);
  for (let k = 1; k < m.length; k++) g = Math.max(g, m[k].start - m[k - 1].end);
  return g;
}

function overlapSec(a0: number, a1: number, wins: Window[]): number {
  let s = 0;
  for (const w of wins) {
    const lo = Math.max(a0, w.start);
    const hi = Math.min(a1, w.end);
    if (hi > lo) s += hi - lo;
  }
  return s;
}

export function computeOrbitImpl(spec: OrbitSpec, stations: GroundStation[], opts: ComputeOrbitOptions = {}): OrbitResults {
  const problems = validateOrbitSpec(spec);
  if (problems.length) throw new Error(`Invalid orbit: ${problems.join(' ')}`);
  const sunFn = opts.sunFn ?? sunPositionKm;
  const step = Math.min(30, Math.max(1, opts.stepSec ?? 30));
  const tol = opts.tolSec ?? 1e-3;
  const model: ShadowModel = spec.analysis.shadowModel;
  const warnings: string[] = [];

  const sat = buildSatellite(spec);
  warnings.push(...sat.notes);
  const jd0 = isoToJd(spec.analysis.startUtc);
  const prop = new Propagator(sat, jd0);
  const T = spec.analysis.durationDays * SEC_PER_DAY;
  const satrec = sat.satrec;

  // --- Orbit geometry --------------------------------------------------------------------
  // Draconic (node-to-node) period from SGP4 secular rates: 2π / (dM/dt + dω/dt).
  const draconicRate = satrec.mdot + satrec.argpdot; // rad/min
  const nodalPeriodMin = (2 * Math.PI) / draconicRate;
  const alt = meanAltitudeOverOrbit(prop, 0, nodalPeriodMin * 60);
  // Reported period: Keplerian period at the time-averaged radius. This is the period that makes the
  // closed-form eclipse duration f_e·T agree with numerical SGP4 eclipses to ≲ 1 s (research 06 §A1.3,
  // reproduced in analytic-vs-numerical tests); it differs from the SGP4 nodal period by < 0.1 %.
  // The time-averaged radius of an ellipse is ⟨r⟩ = (1/2π)∫a(1 − e·cos E)² dE = a(1 + e²/2), so that factor is removed first;
  // without it a GTO's period came out 40 % too long. For near-circular orbits it is 1 to within 1e-5.
  const periodMin = keplerPeriodSec((R_EARTH_KM + alt.mean) / (1 + (satrec.ecco * satrec.ecco) / 2)) / 60;
  const aMeanKm = satrec.a * sjsConst.earthRadius; // Brouwer mean semi-major axis (SGP4)
  const perigeeAltitudeKm = aMeanKm * (1 - satrec.ecco) - R_EARTH_KM;
  const apogeeAltitudeKm = aMeanKm * (1 + satrec.ecco) - R_EARTH_KM;
  const raanRate = raanRateRadPerSec(aMeanKm, satrec.ecco, satrec.inclo);
  const raanRateDegPerDay = raanRate * SEC_PER_DAY * RAD;

  // --- Element age warnings ---------------------------------------------------------------
  const ageDays = jd0 - sat.epochJd;
  const epochIso = jdToIso(sat.epochJd);
  if (sat.measured) {
    const absAge = Math.abs(ageDays);
    const when = ageDays >= 0 ? 'before' : 'after';
    if (absAge > 10) {
      warnings.push(
        `Element set epoch ${epochIso} is ${absAge.toFixed(1)} days ${when} the analysis start: SGP4 position error grows ~1–3 km/day, so pass and eclipse TIMES are unreliable (> 10 days). Statistics (contact min/day, eclipse fraction) remain budget-grade. Fetch fresh elements.`,
      );
    } else if (absAge > 3) {
      warnings.push(
        `Element set epoch ${epochIso} is ${absAge.toFixed(1)} days ${when} the analysis start: predictions are budget-grade only (> 3 days); refresh elements before using pass times operationally.`,
      );
    }
    const farEnd = Math.abs(ageDays + spec.analysis.durationDays);
    if (farEnd > 10 && absAge <= 10) {
      warnings.push(`The analysis window extends to ${farEnd.toFixed(1)} days from the element epoch; pass times late in the window are budget-grade only.`);
    }
  } else {
    warnings.push('Design elements are propagated with SGP4 and B* = 0: atmospheric drag (altitude decay) is not modelled.');
  }
  if (perigeeAltitudeKm < 250) {
    warnings.push(`Perigee altitude ≈ ${perigeeAltitudeKm.toFixed(0)} km: orbital lifetime may be weeks or less; results assume the orbit survives the analysis window.`);
  }

  // --- Coarse sampling of the short-term window ---------------------------------------------
  const ts = sampleTimes(0, T, step);
  const n = ts.length;
  const px = new Float64Array(n);
  const py = new Float64Array(n);
  const pz = new Float64Array(n);
  const gm = new Float64Array(n);
  const gShadow = new Float64Array(n);
  const posCache = (k: number): Vec3 => ({ x: px[k], y: py[k], z: pz[k] });
  for (let k = 0; k < n; k++) {
    const r = prop.pos(ts[k]);
    px[k] = r.x;
    py[k] = r.y;
    pz[k] = r.z;
    gm[k] = prop.gmst(ts[k]);
    gShadow[k] = shadowG(model, r, sunFn(prop.jd(ts[k])));
  }

  // --- Eclipse events --------------------------------------------------------------------
  const fShadow = (t: number) => shadowG(model, prop.pos(t), sunFn(prop.jd(t)));
  const eclWins = findWindows(fShadow, ts, gShadow, tol);
  const kind = eventKind(model);
  const eclipseEvents = eclWins.map((w) => ({
    start: jdToIso(prop.jd(w.start)),
    end: jdToIso(prop.jd(w.end)),
    durationSec: w.end - w.start,
    kind,
  }));
  if (eclWins.some((w) => w.startClipped || w.endClipped)) {
    warnings.push('The first and/or last eclipse event is cut by the analysis window edges (its duration is partial).');
  }

  // --- Long-term envelope ----------------------------------------------------------------
  const samples: OrbitResults['envelope']['samples'] = [];
  const eccentric = satrec.ecco > ECCENTRIC_ENVELOPE_MIN_E;
  const argpRate = argPerigeeRateRadPerSec(aMeanKm, satrec.ecco, satrec.inclo);
  if (!opts.skipEnvelope) {
    const nDays = Math.max(1, Math.floor(spec.analysis.missionDays));
    for (let k = 0; k < nDays; k++) {
      const jd = jd0 + k;
      const dt = (jd - sat.epochJd) * SEC_PER_DAY;
      const raan = satrec.nodeo + raanRate * dt;
      const beta = betaAngleDeg(raan, satrec.inclo, sunFn(jd));
      const fe = eccentric
        ? eclipseFractionEccentric(aMeanKm, satrec.ecco, satrec.inclo, raan, satrec.argpo + argpRate * dt, sunFn(jd))
        : eclipseFractionAnalytic(alt.mean, beta);
      samples.push({ t: jdToIso(jd), betaDeg: beta, eclipseFraction: fe, eclipseMin: fe * periodMin });
    }
  }
  const fes = samples.map((s) => s.eclipseFraction);
  const betas = samples.map((s) => s.betaDeg);
  const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const envelope: OrbitResults['envelope'] = {
    samples,
    eclipseFractionMin: fes.length ? Math.min(...fes) : 0,
    eclipseFractionMean: mean(fes),
    eclipseFractionMax: fes.length ? Math.max(...fes) : 0,
    eclipseDurationMaxMin: fes.length ? Math.max(...fes) * periodMin : 0,
    eclipseDurationMeanMin: mean(fes) * periodMin,
    betaMinDeg: betas.length ? Math.min(...betas) : 0,
    betaMaxDeg: betas.length ? Math.max(...betas) : 0,
    noEclipseDays: fes.filter((f) => f === 0).length,
  };
  if (eccentric) {
    warnings.push(
      `Eccentric orbit (e = ${satrec.ecco.toFixed(4)}): eclipse length depends on where perigee lies, so the long-term envelope follows the J2 drift of perigee. Link distance and drag also vary around the orbit; the altitude shown is a time average.`,
    );
  }
  if (satrec.method === 'd') warnings.push('Deep-space orbit (period ≥ 225 min): SGP4 uses its SDP4 branch; the long-term envelope ignores lunar and solar perturbations of the orbit plane.');

  // --- Ground track (first ~3 orbits, 60 s) ---------------------------------------------------
  const groundTrack: OrbitResults['groundTrack'] = [];
  const gtEnd = opts.skipGroundTrack ? -1 : Math.min(T, 3 * periodMin * 60);
  for (let t = 0; t <= gtEnd + 1e-9; t += 60) {
    const r = prop.pos(t);
    const g = eciToGeodetic(r, prop.gmst(t));
    groundTrack.push({
      t: jdToIso(prop.jd(t)),
      latDeg: degreesLat(g.latitude),
      lonDeg: degreesLong(g.longitude),
      sunlit: shadowG(model, r, sunFn(prop.jd(t))) <= 0,
    });
  }

  // --- Ground-station passes -----------------------------------------------------------------
  const days = spec.analysis.durationDays;
  const stationResults: StationResults[] = [];
  const dataIntervals: { start: number; end: number }[] = [];
  let longestEclipseContactSec = 0;
  const vs = new Float64Array(n);
  for (const st of stations) {
    const obs = new Observer(st.latDeg, st.lonDeg, st.altM ?? 0);
    const mask = st.minElevationDeg ?? 0;
    for (let k = 0; k < n; k++) vs[k] = obs.elevationDeg(posCache(k), gm[k]) - mask;
    const elev = (t: number) => obs.elevationDeg(prop.pos(t), prop.gmst(t));
    const f = (t: number) => elev(t) - mask;
    const wins = findWindows(f, ts, vs, tol);
    const passes: Pass[] = wins.map((w) => {
      const pk = goldenMax(elev, w.start, w.end, Math.min(tol * 10, 0.01));
      const sunR = sunFn(prop.jd(pk.t));
      const sunElev = obs.elevationDeg(sunR, prop.gmst(pk.t));
      const dur = w.end - w.start;
      const ecl = overlapSec(w.start, w.end, eclWins);
      return {
        aos: jdToIso(prop.jd(w.start)),
        los: jdToIso(prop.jd(w.end)),
        tca: jdToIso(prop.jd(pk.t)),
        maxElevationDeg: pk.v,
        durationSec: dur,
        sunlitFraction: dur > 0 ? Math.max(0, Math.min(1, 1 - ecl / dur)) : 1,
        stationDark: sunElev < -12,
      };
    });
    const total = wins.reduce((s, w) => s + (w.end - w.start), 0);
    stationResults.push({
      stationId: st.id,
      passesPerDay: passes.length / days,
      meanPassMin: passes.length ? total / passes.length / 60 : 0,
      contactMinPerDay: total / 60 / days,
      maxGapHours: maxGapSec(wins, 0, T) / 3600,
      passes,
    });
    if (wins.some((w) => w.startClipped || w.endClipped)) {
      warnings.push(`Station "${st.name}": a pass is cut by the analysis window edge (counted with its partial duration).`);
    }
    if (st.useForData !== false) {
      dataIntervals.push(...wins);
      for (const w of wins) longestEclipseContactSec = Math.max(longestEclipseContactSec, overlapSec(w.start, w.end, eclWins));
    }
    if (!(st.latDeg >= -90 && st.latDeg <= 90) || !(st.lonDeg >= -180 && st.lonDeg <= 360)) {
      warnings.push(`Station "${st.name}" has an invalid latitude/longitude.`);
    }
  }
  let targets: OrbitResults['targets'];
  if (opts.targets && opts.targets.length) {
    targets = computeTargetAccess(prop, { ts, px, py, pz, gm }, sunFn, opts.targets, tol, T, days);
    for (const tg of opts.targets) {
      if (!(tg.latDeg >= -90 && tg.latDeg <= 90)) warnings.push(`Target "${tg.name}" has an invalid latitude.`);
    }
  }
  const merged = mergeIntervals(dataIntervals);
  const contactTotal = merged.reduce((s, w) => s + (w.end - w.start), 0);
  if (stations.length > 0 && stations.every((s) => s.useForData === false)) {
    warnings.push('No ground station is marked for data: contact time for the data budget is zero.');
  }

  const modelStr = [
    `SGP4 (satellite.js ${SATELLITE_JS_VERSION}, ${sat.sourceLabel})`,
    shadowModelLabel(model),
    `spherical Earth R=${R_EARTH_KM} km`,
    'analytic Sun (USNO, mean equinox of date ≈ TEME)',
    eccentric ? MODEL_ENVELOPE_ECCENTRIC : MODEL_ENVELOPE,
    'geometric elevation (no refraction), GMST IAU-82, UT1=UTC',
  ].join(' · ');

  return {
    computedAt: opts.nowIso ?? spec.analysis.startUtc,
    model: modelStr,
    epoch: epochIso,
    periodMin,
    meanAltitudeKm: alt.mean,
    perigeeAltitudeKm,
    apogeeAltitudeKm,
    inclinationDeg: satrec.inclo * RAD,
    raanDeg: ((satrec.nodeo * RAD) % 360 + 360) % 360,
    raanRateDegPerDay,
    envelope,
    eclipseEvents,
    groundTrack,
    stations: stationResults,
    window: { startUtc: spec.analysis.startUtc, durationDays: days },
    contactMinPerDay: contactTotal / 60 / days,
    longestEclipseContactMin: longestEclipseContactSec / 60,
    passesPerDay: merged.length / days,
    maxGapHours: maxGapSec(merged, 0, T) / 3600,
    ...(targets ? { targets } : {}),
    warnings,
  };
}
