/** REGULATORY PUBLIC API. Pure and deterministic; dates come from the caller. */
import { EngineContext } from '../engine/evaluate';
import type { ExternalInputs, Project } from '../model/types';
import { disposalAndCasualty, downlinkPfd, gatherInputs, type RegulatoryInputs } from './bridge';
import { part100Checklist, streamlinedChecklist, type Checklist } from './checklist';
import { analyseLargeObject, analyseSmallObject, type CasualtyResult, type DisposalResult, type ProbabilityResult } from './debris';
import { fccApplies, filings, type Filing } from './filings';
import type { DownlinkPfd } from './pfd';
import { RULES_CHECKED, RULES_STALE_AFTER_DAYS } from './sources';

export interface RegulatoryReport {
  inputs: RegulatoryInputs;
  /** Launch mass incl. margins (system.mass.total), kg. */
  massKg?: number;
  massMissing?: string;
  /** Loaded propellant from the Propulsion page, kg. */
  propellantKg?: number;
  downlinks: DownlinkPfd[];
  disposal: DisposalResult;
  casualty: CasualtyResult;
  largeObject: ProbabilityResult;
  smallObject: ProbabilityResult;
  /** Present only when FCC rules have a say (US licence or US market access). */
  checklists: Checklist[];
  filings: Filing[];
  fcc: boolean;
}

/** Run every licensing and debris check on the current design. */
export function evaluateRegulatory(project: Project, ext: ExternalInputs): RegulatoryReport {
  const ctx = new EngineContext(project, ext ?? {});
  const inputs = gatherInputs(ctx);
  const { disposal, casualty } = disposalAndCasualty(ctx);
  const fcc = fccApplies(inputs.cfg);
  let mass: { massKg: number } | { massMissing: string };
  try {
    mass = { massKg: ctx.systemMassTotal() };
  } catch (e) {
    mass = { massMissing: e instanceof Error ? e.message : String(e) };
  }
  const propExpr = project.propulsion?.propellantMassExpr?.trim();
  let propellantKg: number | undefined;
  if (propExpr) {
    try {
      propellantKg = ctx.evalExpr(propExpr, '__regulatory__').v;
    } catch {
      /* reported on the Propulsion page; the annex leaves it blank */
    }
  }
  const ci = { ...inputs, ...(project.constellation ? { plannedSatellites: project.constellation.total } : {}), ...mass, ...(propellantKg !== undefined ? { propellantKg } : {}), disposal, casualty };
  return {
    inputs, ...mass, ...(propellantKg !== undefined ? { propellantKg } : {}), disposal, casualty, fcc,
    downlinks: (project.links ?? []).filter((l) => l.direction === 'downlink').map((l) => downlinkPfd(ctx, l.id)!),
    largeObject: analyseLargeObject(inputs.cfg),
    smallObject: analyseSmallObject(inputs.cfg),
    checklists: fcc ? [streamlinedChecklist(ci), part100Checklist(ci)] : [],
    filings: filings(inputs.cfg, project.links ?? []),
  };
}

/** True when the encoded rules were read long enough ago that they should be checked again. */
export function rulesAreStale(todayIso: string): boolean {
  const days = (Date.parse(todayIso.slice(0, 10)) - Date.parse(RULES_CHECKED)) / 86400e3;
  return !(days <= RULES_STALE_AFTER_DAYS);
}

export * from './sources';
export * from './pfd';
export * from './casualty';
export * from './debris';
export * from './checklist';
export * from './filings';
export { buildAnnexModel, fmtBw, FILING_LABEL, SERVICE_LABEL, STATE_LABEL, STATE_STATUS } from './annex';
