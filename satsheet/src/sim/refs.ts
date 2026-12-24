/** sim.* references for formulas and requirement checks. A getter returns null when the value does not exist (→ error, never a pass). */
import { DIMLESS, DIMS, type Dim } from '../engine/units';
import type { SimInputs, SimResult } from './types';

export interface SimRef {
  get: (r: SimResult, i: SimInputs) => number | null;
  dim: Dim;
  displayUnit: string;
  label: string;
  /** Why the value can be missing. */
  missing?: string;
}

const NO_STORAGE = 'set the onboard storage in the data budget';
const NO_DATA = 'no data was downlinked in the window';
/** Without a storage size nothing can overflow, so "no data lost" would be an empty statement. */
const withStorage = (f: (r: SimResult, cap: number) => number) => (r: SimResult, i: SimInputs) => (i.storageBits !== null && i.storageBits > 0 ? f(r, i.storageBits) : null);

export const SIM_REFS: Record<string, SimRef> = {
  min_soc: { get: (r) => r.minSoc, dim: DIMLESS, displayUnit: '%', label: 'Lowest state of charge' },
  max_dod: { get: (r) => r.maxDod, dim: DIMLESS, displayUnit: '%', label: 'Deepest depth of discharge' },
  end_soc: { get: (r) => r.endSoc, dim: DIMLESS, displayUnit: '%', label: 'State of charge at the end' },
  recovers: { get: (r) => (r.recovers ? 1 : 0), dim: DIMLESS, displayUnit: '', label: 'Battery recovers (1/0)' },
  unmet_load: { get: (r) => r.energy.unmetJ, dim: DIMS.energy, displayUnit: 'Wh', label: 'Load energy not supplied' },
  time_below_dod_limit: { get: (r) => r.belowLimitSec, dim: DIMS.time, displayUnit: 'h', label: 'Time beyond the DoD limit' },
  longest_below_full: { get: (r) => r.longestBelowFullSec, dim: DIMS.time, displayUnit: 'h', label: 'Longest time without full charge' },
  peak_storage: { get: (r) => r.peakStorageBits, dim: DIMS.data, displayUnit: '', label: 'Peak stored data' },
  peak_storage_fraction: { get: withStorage((r, cap) => r.peakStorageBits / cap), dim: DIMLESS, displayUnit: '%', label: 'Peak storage used', missing: NO_STORAGE },
  data_lost: { get: withStorage((r) => r.data.lostBits), dim: DIMS.data, displayUnit: '', label: 'Data lost to full storage', missing: NO_STORAGE },
  delivered_per_day: { get: (r) => r.deliveredBitsPerDay, dim: DIMS.data, displayUnit: '', label: 'Data delivered per day' },
  data_latency_median: { get: (r) => r.latencyMedianSec, dim: DIMS.time, displayUnit: 'h', label: 'Data age at downlink (median)', missing: NO_DATA },
  data_latency_max: { get: (r) => r.latencyMaxSec, dim: DIMS.time, displayUnit: 'h', label: 'Data age at downlink (worst)', missing: NO_DATA },
  max_eclipse: { get: (r) => r.longestEclipseSec, dim: DIMS.time, displayUnit: 'min', label: 'Longest eclipse in the window' },
};
