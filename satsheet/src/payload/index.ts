/**
 * PAYLOAD PUBLIC API: optical imager sizing (UV to SWIR) and the NOAA CRSRA B.2.A workings.
 *  computePayload(config, scope) → PayloadBudget   (called by the engine)
 *  noaaWorkings(budget)          → each NOAA figure with formula, variables, units
 *  runPayloadGoldenCases()       → GoldenResult[] for the Validation page
 */
export { computePayload, PAYLOAD_MODEL, type PayloadScope } from './compute';
export { PAYLOAD_REFS } from './refs';
export { noaaWorkings, noaaText, fmtSig, netRequired, NOAA_FORM_TITLE, NOAA_FORM_URL, NOAA_SCOPE, NOAA_CONTROLLED, NOT_LEGAL, NOT_VALIDATED, type NoaaItem } from './noaa';
export { runPayloadGoldenCases } from './golden';
export { emptyPayload, examplePayload } from './templates';
export * from './maths';
