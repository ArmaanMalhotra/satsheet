/**
 * Altitude sweep: re-run the orbit analysis at several circular/mean altitudes keeping the other elements
 * (inclination, RAAN, epoch — or the SSO LTAN, re-deriving the SSO inclination per altitude).
 * Speed settings (stated in each row's model string): short-term window capped at sweep.durationDays
 * (default 3 days) with a 30 s scan, envelope capped at 365 days, no ground track, no targets.
 * TLE/OMM specs are converted to design elements from their SGP4 mean elements (drag ignored).
 */
import type { GroundStation, OrbitSpec } from '../model/types';
import { R_EARTH_KM } from './constants';
import { computeOrbitImpl, type ComputeOrbitOptions } from './compute';
import { buildSatellite } from './elements';
import { estimateLifetime } from './lifetime';
import type { SolarActivity } from './atmosphere';
import { jdToIso } from './time';

export interface SweepOptions {
  /** Short-term window per altitude (days). Default 3. */
  durationDays?: number;
  /** Envelope length (days). Default min(spec.missionDays, 365). */
  missionDays?: number;
  /** If given, a lifetime is estimated per altitude. */
  lifetime?: { massKg: number; dragAreaM2: number; cd: number; solarActivity: SolarActivity; limitYears?: number };
  compute?: ComputeOrbitOptions;
}

export interface SweepRow {
  altitudeKm: number;
  periodMin: number;
  meanAltitudeKm: number;
  inclinationDeg: number;
  raanRateDegPerDay: number;
  eclipseFractionMax: number;
  eclipseFractionMean: number;
  eclipseDurationMaxMin: number;
  noEclipseDays: number;
  betaMinDeg: number;
  betaMaxDeg: number;
  contactMinPerDay: number;
  passesPerDay: number;
  maxGapHours: number;
  lifetimeYears?: number;
  lifetimeCompliant?: boolean;
  error?: string;
  model: string;
}

/** Turn any spec into an 'elements' spec (TLE/OMM → their SGP4 mean elements). */
export function toElementsSpec(spec: OrbitSpec): OrbitSpec {
  if (spec.source === 'elements') return spec;
  const sat = buildSatellite(spec);
  const aKm = Math.cbrt(398600.4418 / ((sat.meanMotionRevPerDay * 2 * Math.PI) / 86400) ** 2);
  return {
    source: 'elements',
    elements: {
      altitudeKm: aKm - R_EARTH_KM,
      eccentricity: sat.eccentricity,
      inclinationDeg: sat.inclinationDeg,
      raanDeg: sat.raanDeg,
      argPerigeeDeg: sat.argPerigeeDeg,
      meanAnomalyDeg: (sat.satrec.mo * 180) / Math.PI,
      epoch: jdToIso(sat.epochJd),
    },
    analysis: spec.analysis,
  };
}

export function sweepAltitude(spec: OrbitSpec, stations: GroundStation[], altitudesKm: number[], opts: SweepOptions = {}): SweepRow[] {
  const base = toElementsSpec(spec);
  const dur = Math.min(opts.durationDays ?? 3, spec.analysis.durationDays || 3);
  const mission = Math.min(opts.missionDays ?? spec.analysis.missionDays ?? 365, 365);
  return altitudesKm.map((h) => {
    const s: OrbitSpec = {
      ...base,
      elements: { ...base.elements!, altitudeKm: h },
      analysis: { ...base.analysis, durationDays: dur, missionDays: Math.max(1, mission) },
    };
    try {
      const r = computeOrbitImpl(s, stations, { ...opts.compute, skipGroundTrack: true, targets: undefined });
      const row: SweepRow = {
        altitudeKm: h,
        periodMin: r.periodMin,
        meanAltitudeKm: r.meanAltitudeKm,
        inclinationDeg: r.inclinationDeg,
        raanRateDegPerDay: r.raanRateDegPerDay,
        eclipseFractionMax: r.envelope.eclipseFractionMax,
        eclipseFractionMean: r.envelope.eclipseFractionMean,
        eclipseDurationMaxMin: r.envelope.eclipseDurationMaxMin,
        noEclipseDays: r.envelope.noEclipseDays,
        betaMinDeg: r.envelope.betaMinDeg,
        betaMaxDeg: r.envelope.betaMaxDeg,
        contactMinPerDay: r.contactMinPerDay,
        passesPerDay: r.passesPerDay,
        maxGapHours: r.maxGapHours,
        model: `${r.model} · sweep: ${dur}-day pass window, ${Math.max(1, mission)}-day envelope`,
      };
      if (opts.lifetime) {
        const lt = estimateLifetime({ altitudeKm: h, eccentricity: base.elements!.eccentricity, ...opts.lifetime });
        row.lifetimeYears = lt.lifetimeYears;
        row.lifetimeCompliant = lt.compliant;
      }
      return row;
    } catch (e) {
      const nan = Number.NaN;
      return {
        altitudeKm: h, periodMin: nan, meanAltitudeKm: nan, inclinationDeg: nan, raanRateDegPerDay: nan, eclipseFractionMax: nan, eclipseFractionMean: nan,
        eclipseDurationMaxMin: nan, noEclipseDays: nan, betaMinDeg: nan, betaMaxDeg: nan, contactMinPerDay: nan, passesPerDay: nan, maxGapHours: nan,
        error: (e as Error).message, model: '',
      };
    }
  });
}
