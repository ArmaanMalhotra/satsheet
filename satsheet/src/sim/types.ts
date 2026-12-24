/** Types of the time-domain mission simulation. Times are seconds from the start of the analysis window; energy in J, data in bit. */
import type { Id, ModeDuty } from '../model/types';

export interface Interval {
  start: number;
  end: number;
}

/** Real events of the analysis window, extracted from OrbitResults (see timeline.ts). */
export interface SimTimeline {
  startUtc: string;
  durationSec: number;
  eclipses: Interval[];
  /** Every pass of every station, sorted by start. */
  passes: (Interval & { stationId: Id })[];
  /** Imaging target access windows, sorted by start. Absent when the project has no targets. */
  targets?: (Interval & { targetId: Id })[];
}

export interface SimMode {
  id: Id;
  name: string;
  slug: string;
  duty: ModeDuty;
  /** Load incl. equipment and system margins, W (PowerBudget.perMode.loadWithSystemMarginW). */
  loadW: number;
  /** Data generated in this mode, bit/s (DataBudget.perMode.rateBps). */
  dataBps: number;
}

/** Everything the simulation needs, taken from the evaluated budgets (see inputs.ts). */
export interface SimInputs {
  timeline: SimTimeline;
  modes: SimMode[];
  periodSec: number;
  /** End-of-life array output while sunlit, W. */
  arrayW: number;
  eclipsePathEfficiency: number;
  daylightPathEfficiency: number;
  /** Battery energy that can reach the loads: capacity × battery efficiency, J. */
  usableBatteryJ: number;
  /** Depth-of-discharge limit, fraction. */
  maxDod: number;
  /** Downlink rate × usable contact fraction, bit/s, applied over the whole pass. */
  downlinkBps: number;
  /** Onboard storage, bit. null = not set (treated as unlimited; overflow cannot be checked). */
  storageBits: number | null;
  /** Stations used for data ("use for data" on the Orbit page). */
  stations: { id: Id; name: string }[];
}

export interface WhatIf {
  /** Battery state of charge at the start, percent. Default 100. */
  initialSocPct?: number;
  /** A station that is out of service for a while. */
  outage?: { stationId: Id; fromHours: number; hours: number };
  /** Every Nth data pass fails (passes N, 2N, 3N… in time order, all data stations counted together). */
  failEveryN?: number;
  /** Loss of solar array output for the whole window, percent. */
  arrayLossPct?: number;
  /** Stay in this mode for a while (payload capture and payload downlink stop), then resume the schedule. */
  safeMode?: { modeId: Id; fromHours: number; hours: number };
}

export interface SimBlock extends Interval {
  /** '' = no mode scheduled (zero load, as in the per-orbit budget). */
  modeId: Id;
  sunlit: boolean;
  /** A working data pass is in progress and the spacecraft is not in the safe-mode what-if. */
  downlink: boolean;
}

export interface SimSchedule {
  blocks: SimBlock[];
  /** Data passes merged over stations, as scheduled (the contact mode runs in these even if the pass fails). */
  contacts: Interval[];
  /** Data passes merged over stations that actually receive data. */
  liveContacts: Interval[];
  failedPasses: (Interval & { stationId: Id })[];
  /** Time requested by the duty rules and time actually scheduled, per mode (s). */
  modeTime: Record<Id, { requestedSec: number; scheduledSec: number }>;
  warnings: string[];
}

export interface SimPoint {
  t: number;
  /** State of charge, fraction of the usable battery energy. */
  soc: number;
  storedBits: number;
  loadW: number;
  arrayW: number;
  modeId: Id;
  sunlit: boolean;
  downlink: boolean;
}

export interface SimDay {
  /** Seconds from window start. */
  start: number;
  end: number;
  minSoc: number;
  maxSoc: number;
  peakStorageBits: number;
  capturedBits: number;
  deliveredBits: number;
  lostBits: number;
  unmetJ: number;
}

/** Energy flows over the whole window (J). */
export interface EnergyLedger {
  /** Array output while sunlit. */
  arrayJ: number;
  /** Energy the loads asked for. */
  loadJ: number;
  /** Load energy supplied straight from the array. */
  directJ: number;
  /** Load energy supplied by the battery. */
  dischargedJ: number;
  /** Energy put into the battery, counted as energy the loads can get back out. */
  chargedJ: number;
  /** Array output not used because the battery was full. */
  curtailedJ: number;
  /** Load energy nobody could supply (battery empty). */
  unmetJ: number;
  startJ: number;
  endJ: number;
}

export interface DataLedger {
  capturedBits: number;
  deliveredBits: number;
  /** Captured but dropped because storage was full. */
  lostBits: number;
  /** Still on board at the end of the window. */
  onboardBits: number;
}

export interface SimResult {
  durationSec: number;
  minSoc: number;
  minSocAt: number;
  /** 1 − minSoc. */
  maxDod: number;
  startSoc: number;
  endSoc: number;
  /** The battery reaches full charge again on the last day, or its daily peak is not falling. */
  recovers: boolean;
  /** Highest charge in the first and last day (or half window if shorter than two days). */
  firstPeakSoc: number;
  lastPeakSoc: number;
  /** Longest stretch without reaching full charge, s. */
  longestBelowFullSec: number;
  /** Time spent deeper than the depth-of-discharge limit, s, and number of separate dips. */
  belowLimitSec: number;
  belowLimitCount: number;
  firstUnmetAt: number | null;
  energy: EnergyLedger;
  peakStorageBits: number;
  peakStorageAt: number;
  firstLossAt: number | null;
  data: DataLedger;
  deliveredBitsPerDay: number;
  /** Data the working passes could have carried, bit/day. */
  capacityBitsPerDay: number;
  /** Lowest stored volume in the first and last day: growing = the backlog never clears. */
  backlogGrowing: boolean;
  /** Age of data when it is received (weighted by volume), s. null if nothing was delivered. */
  latencyMedianSec: number | null;
  /**
   * Oldest data at reception, or still on board at the end of the window if that is older. null if nothing was delivered.
   */
  latencyMaxSec: number | null;
  /** True when latencyMaxSec comes from data still waiting at the end, so the real value is larger. */
  latencyMaxPending: boolean;
  /** Passes in the window that carry data / that failed. */
  contactCount: number;
  failedPassCount: number;
  longestEclipseSec: number;
  /** After a safe-mode or outage what-if ends: when the battery is full and the backlog is empty again. */
  recovery: { fromSec: number; batteryFullAt: number | null; backlogClearAt: number | null } | null;
  days: SimDay[];
  modeTime: SimSchedule['modeTime'];
  warnings: string[];
  /** Piecewise-linear time series (only with options.series). */
  series?: SimPoint[];
  contacts?: Interval[];
  failedPasses?: SimSchedule['failedPasses'];
}

/** Evaluation.sim: the reference case (fully charged, no failures) and the inputs needed to run what-ifs. */
export interface SimEvaluation {
  inputs: SimInputs;
  result: SimResult;
}
