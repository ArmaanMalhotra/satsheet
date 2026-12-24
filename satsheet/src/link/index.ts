/**
 * LINK BUDGET PUBLIC API (contract).
 *
 * computeLink(input, { altitudeKm })  → LinkResult (Eb/N0 method, AMSAT/IARU ordering)
 * defaultLink(id, slug)               → a UHF 435 MHz 9600 bit/s starting point
 * runLinkGoldenCases()                → GoldenResult[] (NEUTRON-1, slant range, FSPL, polarization)
 *
 * Helpers for the UI (pure): slantRangeKm, fsplDb, polarizationLossDb, pointingLossDb,
 * atmosphericLossEstimateDb, ionosphericLossEstimateDb, linkMarginStatus.
 */
import type { GoldenResult, LinkBudgetInput, LinkResult } from '../model/types';
import { computeLink as computeLinkImpl, defaultLink as defaultLinkImpl } from './compute';
import { runLinkGoldenCases as runGolden } from './golden';

/** Compute a link budget. altitudeKm comes from the orbit unless overridden in the input. */
export function computeLink(input: LinkBudgetInput, ctx: { altitudeKm?: number | null; eccentricity?: number | null }): LinkResult {
  return computeLinkImpl(input, ctx);
}

/** A sensible default UHF downlink (AMSAT-style) to start from. */
export function defaultLink(id: string, slug: string): LinkBudgetInput {
  return defaultLinkImpl(id, slug);
}

/** Run the link golden validation cases. */
export function runLinkGoldenCases(): GoldenResult[] {
  return runGolden();
}

export { linkMarginStatus } from './compute';
export {
  ATMOSPHERIC_LOSS_TABLE,
  BOLTZMANN_DBW_PER_K_HZ,
  EARTH_RADIUS_KM,
  IONOSPHERIC_LOSS_TABLE,
  RECOMMENDED_MARGIN_DB,
  atmosphericLossEstimateDb,
  fsplDb,
  ionosphericLossEstimateDb,
  pointingLossDb,
  polarizationLossDb,
  slantRangeKm,
  wavelengthM,
} from './maths';
