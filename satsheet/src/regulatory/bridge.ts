/**
 * Bridge between the engine and the regulatory checks: collects resolved values once, and serves the
 * `link.<slug>.pfd_margin`, `orbit.disposal_time`, `orbit.time_in_orbit`, `orbit.casualty_risk` and
 * `orbit.collision_risk` references. Missing inputs throw a RegulatoryMissing with the reason, so a requirement
 * that uses them shows an error and can never pass. Only type imports from the engine (no import cycle).
 */
import type { EngineContext } from '../engine/evaluate';
import type { RegulatoryConfig } from '../model/types';
import type { SolarActivity } from '../orbit/atmosphere';
import { R_EARTH_KM } from '../orbit/constants';
import { analyseCasualty, analyseDisposal, analyseLargeObject, disposalTimes, type CasualtyResult, type DisposalResult, type OrbitShape } from './debris';
import { fccApplies } from './filings';
import { analyseDownlink, type DownlinkPfd } from './pfd';

export class RegulatoryMissing extends Error {}

const YEAR_S = 365.25 * 86400; // same year as src/orbit/lifetime

export interface RegulatoryInputs {
  cfg: RegulatoryConfig;
  orbit?: OrbitShape;
  ballisticKgM2?: number;
  ballisticMissing?: string;
  activity: SolarActivity;
}

function eccentricityOf(ctx: EngineContext): number {
  const spec = ctx.project.orbit;
  if (spec?.source === 'tle' && spec.tle) {
    const e = Number(`0.${spec.tle.line2.slice(26, 33).trim()}`); // TLE line 2, columns 27–33
    return Number.isFinite(e) ? e : 0;
  }
  if (spec?.source === 'omm' && spec.omm) {
    const e = Number(spec.omm.ECCENTRICITY);
    return Number.isFinite(e) ? e : 0;
  }
  return spec?.elements?.eccentricity ?? 0;
}

function epochYearOf(ctx: EngineContext): number | undefined {
  const spec = ctx.project.orbit;
  const iso = spec?.source === 'elements' ? spec.elements?.epoch : spec?.analysis?.startUtc;
  const y = Number(iso?.slice(0, 4));
  return y > 1950 && y < 2200 ? y : undefined;
}

function shapeOf(ctx: EngineContext): OrbitShape | undefined {
  const o = ctx.ext.orbit;
  const el = ctx.project.orbit?.source === 'elements' ? ctx.project.orbit.elements : undefined;
  const alt = o && Number.isFinite(o.altitudeKm) ? o.altitudeKm : el?.altitudeKm;
  const inc = o && Number.isFinite(o.inclinationDeg) ? o.inclinationDeg : el?.inclinationDeg;
  if (alt === undefined || inc === undefined || !Number.isFinite(alt) || !Number.isFinite(inc)) return undefined;
  const e = eccentricityOf(ctx);
  const a = R_EARTH_KM + alt;
  const epochYear = epochYearOf(ctx);
  return { meanAltitudeKm: alt, eccentricity: e, perigeeKm: a * (1 - e) - R_EARTH_KM, apogeeKm: a * (1 + e) - R_EARTH_KM, inclinationDeg: inc, ...(epochYear ? { epochYear } : {}) };
}

const inputCache = new WeakMap<EngineContext, RegulatoryInputs>();

export function gatherInputs(ctx: EngineContext): RegulatoryInputs {
  const hit = inputCache.get(ctx);
  if (hit) return hit;
  const out: RegulatoryInputs = { cfg: ctx.project.regulatory ?? {}, activity: ctx.project.lifetime?.solarActivity ?? 'moderate' };
  const orbit = shapeOf(ctx);
  if (orbit) out.orbit = orbit;
  const life = ctx.lifetime();
  if (!life) out.ballisticMissing = 'Enable the lifetime analysis (drag area and Cd) on the Propulsion & lifetime page.';
  else if (life.errors.length || !(life.result.ballisticCoefficientKgM2 > 0)) out.ballisticMissing = `Lifetime analysis is incomplete: ${life.errors[0] ?? 'no ballistic coefficient'}`;
  else out.ballisticKgM2 = life.result.ballisticCoefficientKgM2;
  inputCache.set(ctx, out);
  return out;
}

export function downlinkPfd(ctx: EngineContext, linkId: string): DownlinkPfd | undefined {
  const link = (ctx.project.links ?? []).find((l) => l.id === linkId && l.direction === 'downlink');
  if (!link) return undefined;
  const { cfg, orbit } = gatherInputs(ctx);
  const d = cfg.downlinks?.[link.id] ?? {};
  const eirp = ctx.linkResultBySlug.get(link.slug)?.eirpDbw;
  const altitude = link.altitudeKmOverride ?? cfg.lowestTransmitAltitudeKm ?? orbit?.perigeeKm;
  return analyseDownlink({
    linkId: link.id, slug: link.slug, name: link.name, frequencyMHz: link.frequencyMHz, includeFcc: fccApplies(cfg),
    ...(d.service ? { service: d.service } : {}),
    ...(d.emissionBandwidthHz !== undefined ? { emissionBandwidthHz: d.emissionBandwidthHz } : {}),
    ...(d.spectralPeakDb !== undefined ? { spectralPeakDb: d.spectralPeakDb } : {}),
    ...(eirp !== undefined ? { eirpDbw: eirp } : {}),
    ...(altitude !== undefined && altitude !== null ? { altitudeKm: altitude } : {}),
    ...(orbit ? { apogeeKm: orbit.apogeeKm } : {}),
    ...(cfg.satelliteCount !== undefined ? { satelliteCount: cfg.satelliteCount } : {}),
  });
}

export function disposalAndCasualty(ctx: EngineContext): { disposal: DisposalResult; casualty: CasualtyResult } {
  const i = gatherInputs(ctx);
  const disposal = analyseDisposal(i);
  return { disposal, casualty: analyseCasualty(i, disposal) };
}

export function pfdMarginDb(ctx: EngineContext, linkId: string): number {
  const r = downlinkPfd(ctx, linkId);
  if (!r) throw new RegulatoryMissing('PFD margin exists only for downlinks');
  if (r.marginDb === undefined) throw new RegulatoryMissing(`PFD margin of "${r.name}" is not available: ${r.messages[0] ?? 'inputs are missing'}`);
  return r.marginDb;
}

/** `orbit.*` references served here: name → [getter (SI), unit kind, display unit, label]. */
export const REGULATORY_ORBIT_REFS: Record<string, { get: (ctx: EngineContext) => number; time: boolean; displayUnit: string; label: string }> = {
  disposal_time: {
    label: 'Time from end of mission to re-entry', time: true, displayUnit: 'yr',
    get: (ctx) => {
      const t = timesNow(ctx);
      return t.postMission * YEAR_S; // an upper bound when inputs are missing, so a "≤" check cannot pass wrongly
    },
  },
  time_in_orbit: {
    label: 'Time from deployment to re-entry', time: true, displayUnit: 'yr',
    get: (ctx) => {
      const t = timesNow(ctx);
      if (t.inOrbit === undefined) throw new RegulatoryMissing('Time in orbit needs the mission length (Licensing & debris page)');
      return t.inOrbit * YEAR_S;
    },
  },
  casualty_risk: {
    label: 'Re-entry casualty expectation', time: false, displayUnit: '',
    get: (ctx) => {
      const { casualty } = disposalAndCasualty(ctx);
      if (casualty.risk === undefined) throw new RegulatoryMissing(`Casualty risk is not available: ${casualty.messages[0] ?? 'inputs are missing'}`);
      return casualty.risk;
    },
  },
  collision_risk: {
    label: 'Large-object collision probability (from DAS)', time: false, displayUnit: '',
    get: (ctx) => {
      const r = analyseLargeObject(gatherInputs(ctx).cfg);
      if (r.value === undefined) throw new RegulatoryMissing(`Collision risk is not available: ${r.message}`);
      return r.value;
    },
  },
};

function timesNow(ctx: EngineContext) {
  const i = gatherInputs(ctx);
  if (!i.orbit) throw new RegulatoryMissing('Disposal time needs an orbit');
  if (i.ballisticKgM2 === undefined) throw new RegulatoryMissing(i.ballisticMissing ?? 'Disposal time needs the lifetime analysis');
  return disposalTimes(i.orbit, i.ballisticKgM2, i.cfg, i.activity);
}
