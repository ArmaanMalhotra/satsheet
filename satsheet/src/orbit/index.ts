/**
 * ORBIT PUBLIC API (contract). Pure TS, no DOM, no wall clock; safe to run in a Web Worker.
 * Models, assumptions and measured accuracy: docs/ORBIT.md.
 */
import type { GoldenResult, GroundStation, OrbitResults, OrbitSpec, OrbitSummary } from '../model/types';
import { computeOrbitImpl, type ComputeOrbitOptions } from './compute';
import { validateOrbitSpecImpl } from './validate';
import { fetchCelestrakOmmImpl, type FetchOmmOptions } from './celestrak';
import { runOrbitGoldenCasesImpl } from './golden';
import { runMissionGoldenCasesImpl } from './missions';
import { R_EARTH_KM } from './constants';

export type { ComputeOrbitOptions } from './compute';
export type { FetchOmmOptions } from './celestrak';

/* ---- Phase 2b: lifetime, Δv, imaging targets (via computeOrbit options.targets), altitude sweep ---- */
export { estimateLifetime, lifetimeRange, REENTRY_ALTITUDE_KM, MAX_LIFETIME_YEARS, type LifetimeInput } from './lifetime';
export { atmosphereDensity, valladoExponentialDensity, type SolarActivity } from './atmosphere';
export {
  hohmannDv,
  hohmannDvAlt,
  deorbitDv,
  planeChangeDv,
  dragAccelerationMs2,
  dragMakeupDvPerYear,
  propellantMass,
  availableDv,
  circularSpeedMs,
  computeDeltaVBudget,
  G0,
  type ResolvedManeuver,
  type DeltaVBudgetInput,
} from './deltav';
export { offNadirDeg } from './targets';
export { sweepAltitude, toElementsSpec, type SweepOptions, type SweepRow } from './sweep';
export { slantRangeKm, eclipseFractionAnalytic, betaStarDeg, keplerPeriodSec, raanRateDegPerDay, ssoInclinationDeg } from './analytic';

/** Full orbit analysis (envelope, eclipse events, ground track, passes). Pure & deterministic; ~0.1–0.5 s for 7 days; UI runs it in a Web Worker.
 *  Throws an Error with readable text if the spec is invalid (call validateOrbitSpec first to show problems inline). */
export function computeOrbit(spec: OrbitSpec, stations: GroundStation[], options?: ComputeOrbitOptions): OrbitResults {
  return computeOrbitImpl(spec, stations, options);
}

/** Reduce OrbitResults to the numbers the engine needs. */
export function summarizeOrbit(r: OrbitResults): OrbitSummary {
  return {
    periodMin: r.periodMin,
    altitudeKm: r.meanAltitudeKm,
    eccentricity: Math.max(0, (r.apogeeAltitudeKm - r.perigeeAltitudeKm) / (r.apogeeAltitudeKm + r.perigeeAltitudeKm + 2 * R_EARTH_KM)),
    inclinationDeg: r.inclinationDeg,
    eclipseFractionMax: r.envelope.eclipseFractionMax,
    eclipseFractionMean: r.envelope.eclipseFractionMean,
    eclipseFractionMin: r.envelope.eclipseFractionMin,
    eclipseDurationMaxMin: r.envelope.eclipseDurationMaxMin,
    betaMinDeg: r.envelope.betaMinDeg,
    betaMaxDeg: r.envelope.betaMaxDeg,
    noEclipseDays: r.envelope.noEclipseDays,
    contactMinPerDay: r.contactMinPerDay,
    ...(r.longestEclipseContactMin !== undefined ? { longestEclipseContactMin: r.longestEclipseContactMin } : {}),
    passesPerDay: r.passesPerDay,
    maxGapHours: r.maxGapHours,
    model: r.model,
    ...(r.targets?.length ? { targetAccessesPerDay: r.targets.reduce((n, t) => n + t.accessesPerDay, 0) } : {}),
  };
}

/** Validate an orbit spec; returns human-readable problems (empty = ok). */
export function validateOrbitSpec(spec: OrbitSpec): string[] {
  return validateOrbitSpecImpl(spec);
}

/** Fetch latest GP data (OMM JSON) for a NORAD id from CelesTrak, with a 2-hour localStorage cache when available. */
export async function fetchCelestrakOmm(noradId: number, options?: FetchOmmOptions): Promise<Record<string, unknown>> {
  return fetchCelestrakOmmImpl(noradId, options);
}

/** Run the orbit golden validation cases (computed live; ~0.2 s, run in a worker). */
export function runOrbitGoldenCases(): GoldenResult[] {
  return runOrbitGoldenCasesImpl();
}

/** Real-mission validation cases (published small-satellite eclipse, contact and decay numbers). ~0.2 s. */
export function runMissionGoldenCases(): GoldenResult[] {
  return runMissionGoldenCasesImpl();
}
