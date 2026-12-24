/** MISSION SIMULATION PUBLIC API. Pure TS: no React, DOM, clock or randomness. Model and limits: docs/SIMULATION.md. */
export { buildTimeline, simTimeIso } from './timeline';
export { simInputs } from './inputs';
export { buildSchedule } from './schedule';
export { simulate, checkInputs } from './simulate';
export { reconcile, type Reconciliation, type ReconcileRow } from './reconcile';
export { describe as describeSimulation, worstEclipse, type Finding, type WorstEclipse } from './findings';
export { SIM_REFS } from './refs';
export type * from './types';
