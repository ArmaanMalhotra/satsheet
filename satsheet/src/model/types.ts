/**
 * SHARED CONTRACT — Satsheet data model.
 *
 * This file is the single source of truth for the shapes passed between the
 * engine (src/engine), orbit (src/orbit), link budget (src/link), export
 * (src/export) and UI (src/ui) modules. It is FROZEN for parallel work:
 * only additive, backwards-compatible changes (new optional fields) are allowed,
 * and they must be reported.
 *
 * Conventions
 * - All numbers in *results* are SI unless the field name says otherwise
 *   (…Km, …Min, …Deg, …Db, …Pct, …Wh are explicit exceptions for readability).
 * - All user-entered numbers in *inputs* are expression strings (see docs/SYNTAX.md),
 *   e.g. "0.31 kg", "2.5 W", "battery.mass * 2", "9600 bit/s".
 * - Ids are opaque strings (nanoid-like). Slugs are user-visible identifiers used
 *   in formulas: lowercase [a-z][a-z0-9_]*, unique within their namespace.
 */

import type { SimEvaluation, SimTimeline } from '../sim/types';
import type { AdcsConfig, AdcsResult, ComponentLayout, MassPropertiesResult } from '../adcs/types';

export type Id = string;

/* ------------------------------------------------------------------ */
/* Project (persisted input)                                           */
/* ------------------------------------------------------------------ */

export interface Project {
  schemaVersion: 1;
  id: Id;
  name: string;
  description?: string;
  createdAt: string; // ISO 8601
  updatedAt: string; // ISO 8601

  /** Margin policy used to turn a component's maturity class into a margin %. */
  marginPolicy: MarginPolicyId;
  /** System-level margin applied on top of the rolled-up MEV (mass and power), percent. e.g. 20 */
  systemMarginPct: number;

  /** Property definitions (columns of the product tree). */
  properties: PropertyDef[];
  /** Flat list of components; the tree is given by parentId. Exactly one root (parentId === null). */
  components: Component[];
  /** Spacecraft operating modes. */
  modes: Mode[];
  /** Free-standing named parameters (constants, limits, allocations). */
  parameters: Parameter[];

  orbit: OrbitSpec;
  groundStations: GroundStation[];
  links: LinkBudgetInput[];
  power: PowerConfig;
  data: DataConfig;
  requirements: Requirement[];

  /* ---- Phase 2 (optional, additive) ---- */
  /** Single-node thermal model inputs (hot/cold case). */
  thermal?: ThermalConfig;
  /** Frozen snapshots for design reviews (e.g. "PDR"), newest last. */
  baselines?: Baseline[];
  /** Saved trade studies. */
  tradeStudies?: TradeStudy[];
  /** Ground targets for imaging / revisit analysis. */
  targets?: ImagingTarget[];
  /** Orbital lifetime / deorbit inputs. */
  lifetime?: LifetimeConfig;
  /** Propulsion / delta-v budget. */
  propulsion?: PropulsionConfig;
  /** Mass properties, disturbance torques, actuators and pointing budget (src/adcs/types.ts). */
  adcs?: AdcsConfig;
  /** Optical imaging payload (one imager, one detector pitch). */
  payload?: PayloadConfig;
  /** Licensing & debris inputs that no other page holds (see src/regulatory). */
  regulatory?: RegulatoryConfig;
  /** Launch provider / deployer rules to check against. */
  launch?: LaunchConfig;
  /** Satellites flown together, for revisit and coverage (src/constellation). */
  constellation?: ConstellationConfig;
}

/** Walker pattern i: T/P/F on this project's orbit, and what counts as seeing a point on the ground. */
export interface ConstellationConfig {
  total: number;
  planes: number;
  /** Phasing F: satellites in neighbouring planes are offset by F·360°/T. */
  phasing: number;
  /** 'delta': planes spread over 360° of node; 'star': over 180° (polar constellations). */
  spread: 'delta' | 'star';
  view: { kind: 'offNadir' | 'elevation'; deg: number };
  /** Daylight only: Sun elevation at the point, deg. null = day and night. */
  minSunElevationDeg?: number | null;
  /** Where revisit is measured: this project's imaging targets, or a set of latitudes. */
  points: 'targets' | 'latitudes';
  days: number;
  /** Longest gap the customer accepts, hours. */
  needHours?: number;
}

export type LaunchGuideId = 'cds-14.1' | 'spacex-v11' | 'exopod-nova-1.2';
export type FormFactor = '1U' | '1.5U' | '2U' | '3U' | '4U' | '6U' | '6UXL' | '8U' | '12U' | '16U' | 'other';

/** Inputs for the launch compliance check (src/compliance). A missing value is reported as "not provided", never as a pass. */
export interface LaunchConfig {
  guides: LaunchGuideId[];
  formFactor: FormFactor;
  /** Separation speed from the launch vehicle or dispenser, m/s. */
  separationSpeedMps?: number;
  /** First transmission after separation, minutes. */
  transmitDelayMin?: number;
  /** First appendage deployment after separation, minutes. */
  deployDelayMin?: number;
  /** First attitude manoeuvre after separation, minutes. */
  attitudeDelayMin?: number;
  /** First propulsive manoeuvre after separation, days. */
  propulsionDelayDays?: number;
  /** Lowest elastic natural frequency (fixed base), Hz. */
  firstModeHz?: number;
  /** Items only the team can confirm, by rule id. */
  confirmed?: Record<string, { answer: 'yes' | 'no'; note?: string }>;
  /** Mass last reported to the launch provider; later values must stay inside its tolerance. */
  submittedMass?: { massKg: number; date: string };
}

/** Built-in property keys. Projects may add more (custom keys must be slugs). */
export type PropertyKey = 'mass' | 'power' | 'data_rate' | string;

export interface PropertyDef {
  key: PropertyKey;          // slug used in formulas: battery.mass
  label: string;             // "Mass"
  /** SI unit the property must be dimensionally compatible with: 'kg' | 'W' | 'bit/s' | 'm^3' | '' ... */
  unit: string;
  /** Unit used for display in the UI and exports: 'g', 'kg', 'mW', 'W', 'kbit/s' ... */
  displayUnit: string;
  /** If true, the value is entered per operating mode (e.g. power, data rate). */
  modeDependent: boolean;
  /** If true, maturity margins apply to this property (mass, power: yes; data rate: usually no). */
  applyMargin: boolean;
  /** How children roll up into a parent. v1 supports 'sum'. */
  aggregation: 'sum' | 'max';
}

/** Design maturity of a component's numbers, drives its margin via the project's margin policy. */
export type MaturityClass =
  | 'estimate'   // rough estimate / early guess
  | 'new'        // new design, being developed
  | 'modified'   // existing product with modifications
  | 'cots'       // off-the-shelf, datasheet value
  | 'measured';  // measured flight / flight-like hardware

export type MarginPolicyId = 'cubesat-simple' | 'esa-sre-pa' | 'aiaa-s120a-like' | 'none';

export interface Component {
  id: Id;
  /** null for the root (the spacecraft). */
  parentId: Id | null;
  /** Display name, e.g. "Battery Pack". */
  name: string;
  /** Formula identifier, e.g. "battery_pack". Unique across components AND parameters. */
  slug: string;
  kind?: 'system' | 'subsystem' | 'unit';
  partNumber?: string;
  supplier?: string;
  /** Number of identical units (multiplies own value + children). Default 1. */
  quantity: number;
  maturity: MaturityClass;
  notes?: string;
  /** Sort order among siblings. */
  sort: number;
  /** Own values per property key. Missing key = no own value (contributes 0; children still roll up). */
  values: Record<PropertyKey, ValueEntry>;
  /** Phase 2: allowable temperature ranges (°C). Used by the thermal budget. */
  thermal?: { opMinC?: number; opMaxC?: number; survMinC?: number; survMaxC?: number };
  /** Phase 2: catalogue item this component was created from / swapped to. */
  catalogId?: string;
  /** Position, shape and size for CG and inertia (src/adcs/types.ts). */
  layout?: ComponentLayout;
}

export interface ValueEntry {
  /** For non-mode-dependent properties: expression for ONE unit, e.g. "0.31 kg". */
  expr?: string;
  /**
   * For mode-dependent properties: expression per mode id, e.g. { m_safe: "0.4 W", m_nominal: "1.2 W" }.
   * A mode missing from the map falls back to `expr` if present, else 0.
   */
  byMode?: Record<Id, string>;
  /** Overrides the policy margin for this value (percent). */
  marginPct?: number;
}

export interface Mode {
  id: Id;
  slug: string;              // "nominal", "payload", "downlink", "safe"
  name: string;
  description?: string;
  color?: string;            // CSS colour for charts
  duty: ModeDuty;
}

/**
 * How much of each orbit the spacecraft spends in this mode (the "mission scenario").
 * - fraction:        value = percent of the orbit (0–100)
 * - minutesPerOrbit: value = minutes per orbit
 * - eclipse:         runs only in eclipse; value = percent of eclipse time (default 100)
 * - sunlit:          runs only in sunlight; value = percent of sunlit time (default 100)
 * - contact:         runs during ground-station contact; value = percent of contact time (default 100)
 * - remainder:       fills whatever time is left (at most one mode should be 'remainder')
 * - none:            not part of the nominal scenario (e.g. safe mode) — still analysed as "continuous"
 */
export interface ModeDuty {
  kind: 'fraction' | 'minutesPerOrbit' | 'eclipse' | 'sunlit' | 'contact' | 'remainder' | 'none';
  value?: number;
  /**
   * (additive, mission simulation) For 'fraction' and 'minutesPerOrbit': run during every imaging-target access
   * window instead of a fixed share of each orbit. The per-orbit budgets still use kind and value.
   */
  duringTargets?: boolean;
}

export interface Parameter {
  id: Id;
  slug: string;              // "max_mass"
  name: string;              // "Maximum launch mass (CDS)"
  expr: string;              // "4 kg"
  notes?: string;
}

/* ------------------------------------------------------------------ */
/* Orbit inputs                                                        */
/* ------------------------------------------------------------------ */

export interface OrbitSpec {
  source: 'elements' | 'tle' | 'omm';
  /** Mean (SGP4) Keplerian elements, used when source === 'elements'. */
  elements?: {
    altitudeKm: number;          // mean altitude above equatorial radius (circular if e = 0)
    eccentricity: number;
    inclinationDeg: number;
    raanDeg: number;
    argPerigeeDeg: number;
    meanAnomalyDeg: number;
    epoch: string;               // ISO 8601 UTC
    /** If set, inclination is computed for a sun-synchronous orbit and RAAN from this LTAN (hours, 0–24). */
    ssoLtanHours?: number;
  };
  tle?: { line1: string; line2: string; name?: string };
  /** CCSDS OMM in CelesTrak JSON form (single object). */
  omm?: Record<string, unknown>;
  /** NORAD catalogue number, if fetched from CelesTrak. */
  noradId?: number;
  analysis: {
    /** Start of the short-term analysis window (passes, eclipse events). ISO 8601 UTC. */
    startUtc: string;
    /** Length of the short-term window (passes, eclipse events), days. e.g. 7 */
    durationDays: number;
    /** Length of the long-term beta/eclipse envelope, days. e.g. 365 */
    missionDays: number;
    shadowModel: ShadowModel;
  };
}

export type ShadowModel = 'cylindrical' | 'conical-umbra' | 'conical-penumbra';

export interface GroundStation {
  id: Id;
  name: string;
  latDeg: number;
  lonDeg: number;
  altM: number;
  minElevationDeg: number;
  /** Include this station when computing contact time for the data budget. Default true. */
  useForData?: boolean;
  /** Coordinates of a station added by hand that nobody has entered yet. */
  toPlace?: ('latDeg' | 'lonDeg')[];
}

/* ------------------------------------------------------------------ */
/* Orbit results (produced by src/orbit, consumed by UI/export/engine) */
/* ------------------------------------------------------------------ */

export interface OrbitResults {
  computedAt: string;
  /** Human-readable description of models used, e.g. "SGP4 (satellite.js 7.2.0), conical umbra, spherical Earth, analytic Sun". */
  model: string;
  epoch: string;
  periodMin: number;
  meanAltitudeKm: number;
  perigeeAltitudeKm: number;
  apogeeAltitudeKm: number;
  inclinationDeg: number;
  raanDeg: number;
  raanRateDegPerDay: number;
  /** Long-term envelope over analysis.missionDays (one sample per day). */
  envelope: {
    samples: { t: string; betaDeg: number; eclipseFraction: number; eclipseMin: number }[];
    eclipseFractionMin: number;
    eclipseFractionMean: number;
    eclipseFractionMax: number;
    eclipseDurationMaxMin: number;
    eclipseDurationMeanMin: number;
    betaMinDeg: number;
    betaMaxDeg: number;
    noEclipseDays: number;
  };
  /** Numerically propagated eclipse events in the short-term window. */
  eclipseEvents: { start: string; end: string; durationSec: number; kind: 'umbra' | 'penumbra' | 'shadow' }[];
  /** Ground track samples for the first ~3 orbits of the window (for a map). */
  groundTrack: { t: string; latDeg: number; lonDeg: number; sunlit: boolean }[];
  stations: StationResults[];
  /** Aggregate over stations with useForData !== false (time when at least one is in view). */
  contactMinPerDay: number;
  /** (additive) Longest time in one pass over a data station with the satellite in eclipse, minutes. */
  longestEclipseContactMin?: number;
  passesPerDay: number;
  maxGapHours: number;
  warnings: string[];
  /** (additive) The window that eclipseEvents, passes and accesses cover. */
  window?: { startUtc: string; durationDays: number };
  /** Phase 2b: imaging target access/revisit (when targets given). */
  targets?: TargetAccessResult[];
}

export interface StationResults {
  stationId: Id;
  passesPerDay: number;
  meanPassMin: number;
  contactMinPerDay: number;
  maxGapHours: number;
  passes: Pass[];
}

export interface Pass {
  aos: string;           // ISO UTC
  los: string;
  tca: string;           // time of max elevation
  maxElevationDeg: number;
  durationSec: number;
  /** Fraction of the pass with the satellite in sunlight (0..1). */
  sunlitFraction: number;
  /** True if the station's Sun elevation < −12° at TCA (dark sky, relevant for optical). */
  stationDark: boolean;
}

/** The numbers from orbit that feed the budgets (engine input). */
export interface OrbitSummary {
  periodMin: number;
  altitudeKm: number;
  /** (additive) Mean eccentricity. altitudeKm is the TIME-AVERAGED altitude, so a = (R + altitudeKm)/(1 + e²/2). */
  eccentricity?: number;
  inclinationDeg: number;
  eclipseFractionMax: number;
  eclipseFractionMean: number;
  eclipseFractionMin: number;
  eclipseDurationMaxMin: number;
  betaMinDeg: number;
  betaMaxDeg: number;
  noEclipseDays: number;
  contactMinPerDay: number;
  /** (additive) Longest time in one pass over a data station with the satellite in eclipse, minutes. */
  longestEclipseContactMin?: number;
  passesPerDay: number;
  maxGapHours: number;
  model: string;
  /** Sum of accesses per day over all imaging targets (absent when the project has none). */
  targetAccessesPerDay?: number;
}

/* ------------------------------------------------------------------ */
/* Link budget                                                         */
/* ------------------------------------------------------------------ */

export interface LinkBudgetInput {
  id: Id;
  slug: string;                      // "uhf_downlink" → link.uhf_downlink.margin
  name: string;
  direction: 'downlink' | 'uplink';
  frequencyMHz: number;
  dataRateBps: number;
  txPowerW: number;
  txLineLossDb: number;
  txAntennaGainDbi: number;
  txPointingLossDb: number;
  polarizationLossDb: number;
  /** If null/undefined, atmospheric loss is estimated from elevation & frequency. */
  atmosphericLossDb?: number | null;
  ionosphericLossDb: number;
  rainLossDb: number;
  rxAntennaGainDbi: number;
  rxLineLossDb: number;
  rxPointingLossDb: number;
  systemNoiseTempK: number;
  requiredEbN0Db: number;
  implementationLossDb: number;
  /** Elevation at which the link is evaluated (worst case = station mask). */
  elevationDeg: number;
  /** Override slant range; if null, computed from orbit altitude and elevation. */
  slantRangeKmOverride?: number | null;
  /** Override altitude; if null, uses orbit altitude. */
  altitudeKmOverride?: number | null;
  notes?: string;
}

export interface LinkLineItem {
  key: string;
  label: string;
  value: number;
  unit: string;       // 'dBW' | 'dB' | 'dBi' | 'dB/K' | 'dBHz' | 'K' | 'km' | 'MHz' | 'bit/s' | 'W'
  /** '+' adds to the chain, '-' subtracts, '=' is a subtotal/result, '' is informational. */
  sign: '+' | '-' | '=' | '';
  note?: string;
}

export interface LinkResult {
  linkId: Id;
  slug: string;
  slantRangeKm: number;
  fsplDb: number;
  eirpDbw: number;
  gOverTDbK: number;
  cn0DbHz: number;
  ebn0Db: number;
  marginDb: number;
  items: LinkLineItem[];
  warnings: string[];
}

/* ------------------------------------------------------------------ */
/* Power & data configuration                                          */
/* ------------------------------------------------------------------ */

export interface PowerConfig {
  /** 'direct': user gives sunlit generation. 'panels': computed from array geometry. */
  arrayMode: 'direct' | 'panels';
  /** Orbit-average array output while in sunlight, end of life (expression, W). */
  sunlitGenerationW?: string;
  panels?: {
    areaM2: string;              // total PANEL (substrate) area, m^2; packingFactor is applied on top
    cellEfficiency: string;      // e.g. "29.5 %"
    packingFactor: string;       // fraction of panel area covered by cells, e.g. "85 %"
    avgCosineFactor: string;     // orbit-average projection factor for the attitude mode, e.g. "0.35"
    degradationPerYearPct: string; // e.g. "2.75 %"
    missionYears: string;        // e.g. "2"
    solarFluxWm2: string;        // e.g. "1361 W/m^2"
  };
  batteryCapacityWh: string;     // e.g. "38.5 Wh"  (expression; may reference parameters)
  maxDodPct: string;             // e.g. "30 %"
  /** Battery-to-load (discharge) efficiency n, e.g. "0.9" (SMAD). DoD = Ee/(C·n). Optional; default 0.9. */
  batteryEfficiency?: string;
  eclipsePathEfficiency: string; // Xe, e.g. "0.6"
  daylightPathEfficiency: string;// Xd, e.g. "0.8"
  /** Which eclipse fraction to size against. */
  eclipseCase: 'max' | 'mean';
}

export interface DataConfig {
  /** Link whose data rate is used for downlink capacity (if any). */
  downlinkLinkId?: Id;
  /** Alternatively an expression for downlink rate, e.g. "9600 bit/s". Used if no link chosen. */
  downlinkRateExpr?: string;
  /** Fraction of contact time usable for data (acquisition, overheads), e.g. "0.7". */
  usableContactFraction: string;
  /** Onboard storage capacity expression, e.g. "8 GB" — optional. */
  storageExpr?: string;
}

/* ------------------------------------------------------------------ */
/* Requirements                                                        */
/* ------------------------------------------------------------------ */

export type ComparisonOp = '<=' | '<' | '>=' | '>' | '==';

export interface Requirement {
  id: Id;
  identifier: string;        // "SYS-001"
  title: string;             // "Launch mass"
  text: string;              // "The spacecraft wet mass shall not exceed {{max_mass}}." ({{expr}} renders live)
  rationale?: string;
  status: 'draft' | 'in-review' | 'approved';
  parentId?: Id | null;
  verification: Array<'analysis' | 'test' | 'demonstration' | 'inspection' | 'review' | 'auto'>;
  /** Machine-checkable part. If absent, the requirement shows as "unchecked". */
  check?: {
    left: string;            // expression, e.g. "spacecraft.mass.mev"
    op: ComparisonOp;
    right: string;           // expression, e.g. "max_mass" or "4 kg"
    /** Show "warn" when within this percent of the limit (but passing). Default 5. */
    warnBandPct?: number;
  };
  tags?: string[];
  /** (additive) Where the requirement comes from, e.g. "Launch agreement" / "3.3.4". */
  source?: { document: string; clause?: string };
  /** (additive) Results of verification activities, oldest first. The last one per method counts. */
  records?: VerificationRecord[];
  /** (additive) Accepted non-compliance. Counts only with a reference and an approver. */
  /** `covers`: value and limit of the live check (SI) and the failed results when it was granted. A larger shortfall or a new failure needs a new decision. */
  waiver?: { reference: string; approvedBy: string; reason?: string; date?: string; covers?: { left?: number; right?: number; unit?: string; failed?: Id[] } };
}

export type VerificationMethod = Requirement['verification'][number];

export interface VerificationRecord {
  id: Id;
  method: Exclude<VerificationMethod, 'auto'>;
  result: 'pass' | 'fail';
  /** Measured value with its unit, e.g. "3.86 kg". Compared with the live limit, so a changed limit is noticed. */
  measured?: string;
  /** Report, run or drawing number, or a link. A pass without evidence does not close the requirement. */
  evidence?: string;
  /** ISO date. */
  date?: string;
  /** Full UTC time when it comes from a test run, to order results of the same day. */
  recordedAt?: string;
  by?: string;
  note?: string;
  /** Limit when the result was recorded (SI, and its unit): without a measured value, a changed limit needs a recheck. */
  limitAtRecord?: { si: number; unit: string };
}

/* ------------------------------------------------------------------ */
/* Evaluation (output of src/engine)                                   */
/* ------------------------------------------------------------------ */

/** Everything the engine needs from outside the project itself. */
export interface ExternalInputs {
  orbit?: OrbitSummary | null;
  links?: LinkResult[];
  /** (additive) Event times for the mission simulation (buildTimeline in src/sim); without it sim.* values are errors. */
  timeline?: SimTimeline | null;
}

export interface PropEval {
  /** SI unit of this property, e.g. 'kg'. */
  unit: string;
  modeDependent: boolean;
  /** Own value for ONE unit (before quantity), CBE. null = no own value. Non-mode properties only. */
  ownCbe: number | null;
  /** Own value per mode (mode-dependent properties). */
  ownCbeByMode?: Record<Id, number | null>;
  /** Margin percent applied to the own value. */
  marginPct: number;
  /** Totals = quantity × (own + Σ children totals). Non-mode properties. */
  totalCbe: number;
  totalMev: number;
  /** Mode-dependent totals. */
  totalCbeByMode?: Record<Id, number>;
  totalMevByMode?: Record<Id, number>;
  error?: string;
}

export interface ComponentEval {
  componentId: Id;
  props: Record<PropertyKey, PropEval>;
}

export interface MassBudgetRow {
  componentId: Id;
  depth: number;
  name: string;
  quantity: number;
  cbe: number;          // kg, total incl. quantity & children
  marginPct: number;    // effective margin = mev/cbe − 1, percent
  mev: number;          // kg
  percentOfTotal: number;
}

export interface MassBudget {
  rows: MassBudgetRow[];      // depth-first order
  totalCbe: number;           // kg
  totalMev: number;           // kg (with equipment margins)
  systemMarginPct: number;
  totalWithSystemMargin: number; // kg
  effectiveMarginPct: number; // (totalWithSystemMargin / totalCbe − 1) × 100
  /** Parts with no mass entered (an entered 0 is a mass). Totals are too low while this is not empty. */
  missing?: string[];
}

export interface ModePowerContinuous {
  /** If the spacecraft stayed in this mode for a whole orbit. */
  loadW: number;              // MEV load incl. system margin
  avgGenerationW: number;     // orbit-average generation
  marginW: number;            // avgGeneration·(path eff.) − load, see engine docs
  marginPct: number;
  eclipseEnergyWh: number;
  dodPct: number;
  positive: boolean;
}

export interface ModePowerEval {
  modeId: Id;
  name: string;
  loadCbeW: number;
  loadMevW: number;           // with equipment margins
  loadWithSystemMarginW: number;
  /** Fraction of an orbit spent in this mode in the nominal scenario (0..1). */
  orbitFraction: number;
  eclipseFraction: number;    // portion of this mode's time in eclipse (0..1)
  continuous: ModePowerContinuous;
}

export interface PowerBudget {
  periodMin: number;
  eclipseFractionUsed: number;
  eclipseMin: number;
  sunlitMin: number;
  sunlitGenerationW: number;   // EOL array output while sunlit (orbit-average over sunlit arc)
  perMode: ModePowerEval[];
  scenario: {
    avgLoadW: number;
    avgGenerationW: number;
    energyGeneratedWh: number;   // per orbit, delivered to loads/battery after path efficiency
    energyConsumedWh: number;    // per orbit
    energyBalanceWh: number;     // per orbit, positive = power-positive
    marginPct: number;
    eclipseEnergyWh: number;
    dodPct: number;
    positive: boolean;
    /** Required array output (SMAD): (Pe·Te/Xe + Pd·Td/Xd)/Td. */
    requiredSunlitGenerationW: number;
    /** (additive, engine) Array energy needed per orbit incl. path losses: Es/Xd + Ee/Xe (Wh). energyBalanceWh = energyGeneratedWh − this. */
    requiredArrayEnergyWh?: number;
  };
  battery: { capacityWh: number; maxDodPct: number };
  /** (additive, engine) Efficiencies used, fractions. */
  efficiency?: { eclipsePath: number; daylightPath: number; battery: number };
  /** Piecewise-constant load/generation profile over one orbit for charting. */
  profile: { tMin: number; loadW: number; generationW: number; socPct: number; modeId: Id; sunlit: boolean }[];
  warnings: string[];
}

export interface DataBudget {
  generatedBitsPerDay: number;
  downlinkRateBps: number;
  contactMinPerDay: number;
  usableContactFraction: number;
  downlinkCapacityBitsPerDay: number;
  marginPct: number;           // (capacity − generated)/generated × 100
  storageBits?: number;
  daysOfStorage?: number;
  perMode: { modeId: Id; rateBps: number; orbitFraction: number; bitsPerDay: number }[];
  warnings: string[];
}

export type CheckStatus = 'pass' | 'warn' | 'fail' | 'error' | 'unchecked';

export interface RequirementEval {
  requirementId: Id;
  status: CheckStatus;
  left?: number;               // SI
  right?: number;              // SI
  unit?: string;               // SI unit of both sides
  /** Unit the check is written in ("%", "dB", "kg"), when known: dimensionless values are unreadable without it. */
  displayUnit?: string;
  /** Positive = headroom. For <=: (right − left)/|right|·100. */
  marginPct?: number;
  /** Requirement text with {{…}} replaced by formatted live values. */
  renderedText: string;
  message?: string;
}

export interface ParamEval {
  si: number;
  unit: string;
  error?: string;
  /** (additive, engine) Suggested display unit (the unit the user typed, e.g. '%', 'U', 'dB'). */
  displayUnit?: string;
}

export interface RefInfo {
  ref: string;                 // "battery_pack.mass.mev"
  label: string;               // "Battery Pack · Mass (MEV)"
  si: number;
  unit: string;
  group: 'component' | 'parameter' | 'orbit' | 'power' | 'data' | 'link' | 'mass' | 'thermal' | 'lifetime' | 'deltav' | 'sim' | 'payload' | 'adcs';
  /** (additive, engine) Suggested display unit, e.g. 'g', '%', 'deg'. */
  displayUnit?: string;
}

export interface Evaluation {
  components: Record<Id, ComponentEval>;
  params: Record<Id, ParamEval>;
  mass: MassBudget;
  power: PowerBudget;
  data: DataBudget;
  requirements: Record<Id, RequirementEval>;
  references: RefInfo[];
  errors: { where: string; message: string }[];
  durationMs: number;
  /** Phase 2: thermal budget (present when project.thermal is set). */
  thermal?: ThermalBudget;
  /** Phase 2b: delta-v budget (present when project.propulsion is set). */
  deltaV?: DeltaVBudget;
  /** Phase 2b: orbital lifetime (present when project.lifetime is set). */
  lifetime?: LifetimeResult;
  /** Present when project.adcs is set or any component has a layout. */
  massProperties?: MassPropertiesResult;
  /** Present when project.adcs is set. */
  adcs?: AdcsResult;
  /** Imaging payload (present when project.payload is set). */
  payload?: PayloadBudget;
  /** Mission simulation, reference case (present when ExternalInputs.timeline is given and the budgets have no errors). */
  sim?: SimEvaluation;
}

/* ------------------------------------------------------------------ */
/* Licensing & debris (inputs for src/regulatory)                      */
/* ------------------------------------------------------------------ */

/** Service a downlink is licensed in (ITU Radio Regulations Art. 1 / Art. 5 allocation). Never guessed. */
export type RadioService =
  | 'eess' // Earth exploration-satellite (imagery, sensing data)
  | 'metsat' // Meteorological-satellite
  | 'space-operation' // TT&C
  | 'space-research'
  | 'fss' // Fixed-satellite
  | 'mss' // Mobile-satellite
  | 'bss' // Broadcasting-satellite
  | 'amateur' // Amateur-satellite
  | 'other';

/** Everything here is optional: a missing value is reported as "needs your input", never assumed. */
export interface RegulatoryConfig {
  /** Country whose administration licenses the spacecraft. */
  administration?: 'us' | 'uk' | 'other';
  administrationName?: string;
  /** Answers to the filing questions. */
  answers?: {
    usMarketAccess?: boolean;
    experimental?: boolean;
    amateur?: boolean;
    /** Any commercial interest in the amateur communications. */
    pecuniary?: boolean;
    imagesEarth?: 'yes' | 'assurance-only' | 'no';
    /** Remote-sensing system operated from the US or by a US person. */
    usRemoteSensing?: boolean;
  };
  /** Post-mission disposal rule to check against; default follows the administration. */
  disposalRule?: 'fcc-5' | 'esa-5' | 'uk-25' | 'nasa-25' | 'custom';
  customDisposalYears?: number;
  customDisposalSource?: string;
  /** Planned operating life (years from deployment to end of mission). */
  missionYears?: number;
  /** Number of satellites in the application / constellation. */
  satelliteCount?: number;
  smallestDimensionCm?: number;
  /** 'natural' = altitude decays during the mission; 'maintained' = held until end of mission. */
  altitudeControl?: 'natural' | 'maintained';
  /** Can make collision-avoidance and de-orbit manoeuvres. */
  canManeuver?: boolean;
  /** Perigee after the end-of-mission disposal burn (km). Unset = drag only from the mission orbit. */
  disposalPerigeeKm?: number;
  /** Lowest altitude at which the downlinks still transmit (km). Unset = perigee of today's orbit. */
  lowestTransmitAltitudeKm?: number;
  /** Year the spacecraft re-enters (sets the population density). */
  reentryYear?: number;
  /** Objects predicted to survive re-entry with more than 15 J each. */
  survivingDebris?: { id: Id; name: string; areaM2: number; count: number }[];
  /** User states that a re-entry analysis found no surviving object above 15 J. */
  noSurvivingDebris?: boolean;
  /** Overrides the built-in population density under the orbit (people per km²). */
  populationDensityKm2?: number;
  /** Results copied from NASA DAS or a higher-fidelity tool. */
  das?: { version?: string; largeObjectProbability?: number; smallObjectProbability?: number; casualtyRisk?: number };
  /** Probability that the disposal plan succeeds (0–1). */
  disposalSuccess?: number;
  /** Yes/no statements only the team can make, by checklist key. */
  attestations?: Record<string, boolean>;
  /** Emission data per downlink, by link id. */
  downlinks?: Record<Id, { service?: RadioService; emissionBandwidthHz?: number; spectralPeakDb?: number }>;
}

/* ------------------------------------------------------------------ */
/* Validation (golden cases shown in the app)                          */
/* ------------------------------------------------------------------ */

export interface GoldenResult {
  id: string;
  area: 'engine' | 'orbit' | 'link' | 'power' | 'payload' | 'adcs';
  title: string;
  source: string;              // citation
  quantity: string;            // what is compared, e.g. "Eclipse fraction"
  expected: number;
  actual: number;
  unit: string;
  tolerance: number;           // absolute, same unit
  pass: boolean;
  notes?: string;
}

/* ------------------------------------------------------------------ */
/* Export                                                               */
/* ------------------------------------------------------------------ */

export interface ReportContext {
  project: Project;
  evaluation: Evaluation;
  orbit?: OrbitResults | null;
  links: LinkResult[];
  generatedAt: string;
  appVersion: string;
  /** Phase 2: optional comparison against a baseline (adds a "Changes since <baseline>" section). */
  comparison?: { baselineName: string; baselineCreatedAt: string; diff: ProjectDiff; impact: ImpactReport } | null;
  /** Phase 2: trade study results to include. */
  tradeStudies?: { study: TradeStudy; result: TradeStudyResult }[];
  /** Phase 2: document metadata for the review pack. */
  review?: { phase?: 'SRR' | 'PDR' | 'CDR' | 'FRR' | 'other'; documentId?: string; revision?: string; author?: string; organisation?: string };
  /** Phase 2 (additive, export): golden validation results to list in a "Verification summary" appendix. */
  validation?: GoldenResult[];
  /** (additive) What the evaluation was computed with; the verification matrix needs it to test measured values. */
  ext?: ExternalInputs;
}

/* ------------------------------------------------------------------ */
/* Phase 2: thermal, baselines, impact, trade studies, catalogue       */
/* ------------------------------------------------------------------ */

/**
 * Single-node (whole-spacecraft) orbit-average thermal balance, hot and cold cases.
 * T = ( (α·S·A_sun + α·S·a·F·A_earth + ε·q_IR·A_earth) · f_sun_terms + Q_int ) / (ε·σ·A_rad) ) ^ 1/4
 * (the engine documents the exact orbit-averaging it uses). All fields are expressions.
 */
export interface ThermalConfig {
  absorptivity: string;          // α, e.g. "0.6"
  emissivity: string;            // ε, e.g. "0.8"
  sunAreaM2: string;             // projected area facing the Sun, e.g. "0.03 m^2"
  earthAreaM2: string;           // projected area facing Earth
  radiatingAreaM2: string;       // total external radiating area
  solarFluxHot: string;          // "1414 W/m^2"
  solarFluxCold: string;         // "1322 W/m^2"
  albedoHot: string;             // "0.35"
  albedoCold: string;            // "0.25"
  earthIrHot: string;            // "258 W/m^2"
  earthIrCold: string;           // "216 W/m^2"
  /** Force this mode's margined load as continuous hot-case dissipation (default: orbit-average scenario load incl. margins). */
  hotModeId?: Id;
  /** Mode whose CBE load (no margins) is the cold-case internal dissipation (default: lowest-CBE-load mode, e.g. safe). */
  coldModeId?: Id;
  /** Fraction of electrical load dissipated as heat inside the spacecraft (rest radiated by antennas etc.), e.g. "0.9". */
  dissipationFraction: string;
  /** Uncertainty margin added to predictions (°C), e.g. 10 (ECSS-E-ST-31C style). */
  uncertaintyC: number;
  /** Heater power available in cold case (expression, W). */
  heaterPowerW?: string;
}

export interface ThermalBudget {
  hotCaseC: number;
  coldCaseC: number;
  /** Cold case evaluated at the end of the longest eclipse (simple lumped transient) if heat capacity known; else = coldCaseC. */
  coldEclipseC?: number;
  uncertaintyC: number;
  hotDissipationW: number;
  coldDissipationW: number;
  /** Heater power needed so cold case (incl. uncertainty) ≥ highest component op-min. 0 if none. */
  heaterRequiredW: number;
  perComponent: {
    componentId: Id;
    name: string;
    opMinC?: number;
    opMaxC?: number;
    predictedMinC: number;   // cold case − uncertainty
    predictedMaxC: number;   // hot case + uncertainty
    marginColdC?: number;    // predictedMin − opMin
    marginHotC?: number;     // opMax − predictedMax
    status: CheckStatus;
  }[];
  model: string;
  warnings: string[];
}

export interface Baseline {
  id: Id;
  name: string;               // "PDR", "CDR", "Option B – bigger battery"
  createdAt: string;
  note?: string;
  /** Deep copy of the project at the time (its own baselines/tradeStudies stripped). */
  snapshot: Project;
  /** Key results at the time, so comparisons work without recomputing the orbit. */
  orbitSummary?: OrbitSummary | null;
  /** (additive) Event times at the time, so sim.* values can be compared too. */
  timeline?: SimTimeline | null;
}

export interface FieldChange { path: string; label: string; before: string; after: string }

export interface ProjectDiff {
  components: { added: { id: Id; name: string }[]; removed: { id: Id; name: string }[]; changed: { id: Id; name: string; changes: FieldChange[] }[] };
  parameters: FieldChange[];
  modes: FieldChange[];
  orbit: FieldChange[];
  links: FieldChange[];
  requirements: FieldChange[];
  other: FieldChange[];
}

export interface MetricDelta {
  ref: string;
  label: string;
  unit: string;
  displayUnit?: string;
  before: number;
  after: number;
  delta: number;
  deltaPct: number;
}

export interface ImpactReport {
  /** Key budget metrics before/after (mass, power margin, DoD, data margin, link margins, thermal). */
  metrics: MetricDelta[];
  /** Every reference whose value changed by more than a tiny tolerance. */
  changedRefs: MetricDelta[];
  /** Requirements whose status changed. */
  requirementChanges: { requirementId: Id; identifier: string; title: string; before: CheckStatus; after: CheckStatus; beforeMarginPct?: number; afterMarginPct?: number }[];
}

export interface TradeStudy {
  id: Id;
  name: string;
  /** What is varied: a parameter slug, a component value, or a power/thermal config field. */
  variable: { kind: 'parameter'; slug: string } | { kind: 'componentValue'; componentId: Id; property: PropertyKey; modeId?: Id } | { kind: 'config'; path: string };
  /** Values to try, as expressions with units ("20 Wh", "30 Wh", …) or a range. */
  range: { from: string; to: string; steps: number };
  /** References to record for each point (e.g. "power.dod", "system.mass.total"). */
  outputs: string[];
}

export interface TradeStudyResult {
  studyId: Id;
  points: { input: number; inputUnit: string; outputs: Record<string, number>; pass: number; warn: number; fail: number; /** Checks without a final result, such as a mass limit while parts have no mass. */ open?: number }[];
  outputUnits: Record<string, string>;
  /** Smallest/largest input for which all checked requirements pass, if any. */
  feasibleMin?: number;
  feasibleMax?: number;
}

export interface CatalogItem {
  id: string;                 // "eps-battery-2s2p-38wh"
  category: 'structure' | 'power' | 'adcs' | 'cdh' | 'comms' | 'payload' | 'propulsion' | 'thermal' | 'harness' | 'other';
  name: string;               // generic name, e.g. "2S2P Li-ion battery pack, 38 Wh"
  vendorClass?: string;       // e.g. "typical COTS (EnduroSat/GomSpace/ISISPACE class)"
  massKg: number;
  /** Typical power by generic state; mapped onto project modes by slug heuristics. */
  power: { off?: number; standby?: number; nominal: number; peak?: number };
  dataRateBps?: number;
  thermal?: { opMinC?: number; opMaxC?: number };
  specs?: Record<string, string | number>;   // e.g. { capacityWh: 38.5, gainDbi: 2 }
  source: string;             // where the typical numbers come from (generic/public datasheet ranges)
}

/* ---- Phase 2b: lifetime, delta-v, imaging targets ---- */

export interface LifetimeConfig {
  /** Average drag area (m^2), expression, e.g. "0.03 m^2" (3U tumbling ≈ 0.03). */
  dragAreaM2: string;
  /** Drag coefficient, e.g. "2.2". */
  cd: string;
  /** Mass used for ballistic coefficient; default = system.mass.total. */
  massExpr?: string;
  solarActivity: 'low' | 'moderate' | 'high';
  /** Regulatory limit to check against, years (FCC 2022 rule: 5; older guideline: 25). */
  limitYears: number;
}

export interface LifetimeResult {
  lifetimeYears: number;
  /** The same orbit near solar minimum, years. Present when the selected activity is higher and the lifetime is within 5 years or the limit. */
  lowActivityYears?: number;
  /** Altitude vs time samples for a decay chart. */
  samples: { tYears: number; altitudeKm: number }[];
  ballisticCoefficientKgM2: number;
  model: string;
  compliant: boolean;
  warnings: string[];
  /** Parts without a mass that make this lifetime too short. Absent when none do. */
  missingMass?: string[];
}

export interface Maneuver {
  id: Id;
  name: string;               // "Orbit raising", "Drag make-up", "Deorbit"
  kind: 'custom' | 'hohmann' | 'deorbit' | 'dragMakeup' | 'planeChange' | 'attitude';
  /** For custom: delta-v expression ("12 m/s"). For computed kinds, parameters below. */
  dvExpr?: string;
  targetAltitudeKm?: number;       // hohmann target / deorbit target perigee
  planeChangeDeg?: number;
  years?: number;                  // drag make-up duration
  /** Margin applied to this maneuver's Δv, percent. */
  marginPct?: number;
}

export interface PropulsionConfig {
  ispS: string;                // "220 s"
  propellantMassExpr?: string; // loaded propellant ("0.3 kg"); if absent only required propellant is reported
  maneuvers: Maneuver[];
}

export interface DeltaVBudget {
  maneuvers: { id: Id; name: string; dvMs: number; dvWithMarginMs: number; propellantKg: number }[];
  totalDvMs: number;
  totalDvWithMarginMs: number;
  requiredPropellantKg: number;
  availableDvMs?: number;
  propellantMarginPct?: number;
  warnings: string[];
}

export interface ImagingTarget {
  id: Id;
  name: string;
  latDeg: number;
  lonDeg: number;
  /** Max off-nadir angle the payload can point, deg (0 = nadir only). */
  maxOffNadirDeg: number;
  /** Require target in daylight (Sun elevation > this, deg), e.g. 10. null = any. */
  minSunElevationDeg?: number | null;
}

export interface TargetAccessResult {
  targetId: Id;
  accesses: { start: string; end: string; minOffNadirDeg: number; sunElevationDeg: number }[];
  accessesPerDay: number;
  meanRevisitHours: number;
  maxRevisitHours: number;
}

/* ------------------------------------------------------------------ */
/* Imaging payload (optical, UV to SWIR)                               */
/* ------------------------------------------------------------------ */

export interface PayloadBand {
  id: Id;
  name: string;
  /** Expression strings; an empty or absent one leaves the results that need it uncomputed. */
  wavelength?: string;        // "560 nm"
  bandwidth?: string;         // FWHM, "35 nm"
  transmittance?: string;     // optics + filter, "54 %"
  quantumEfficiency?: string; // "50 %"
  atmTransmittance?: string;  // upward atmospheric transmittance, for NESR only
  /** At-aperture spectral radiance for SNR, e.g. "100 W/m^2/um" (per steradian understood). */
  radiance?: string;
}

/** How imaging time per day is found: an operating mode's share of the orbit, a time per orbit, or target accesses. */
export type PayloadCollection = 'mode' | 'duty' | 'targets';

export interface PayloadConfig {
  name?: string;
  kind: 'linescan' | 'framing';
  /** Expression strings. */
  pixelPitch?: string;
  focalLength?: string;
  aperture?: string;
  obscuration?: string;
  pixelsAcross?: string;
  /** Framing imagers only: rows along track. */
  pixelsAlong?: string;
  /** Framing imagers only: frames per second. */
  frameRate?: string;
  /** Highest line rate (or frame rate) the sensor supports; only used for a warning. */
  maxImagingRate?: string;
  bitDepth?: string;
  /** Samples stored per pixel; empty = number of bands. Use 1 for a Bayer colour mosaic. */
  channels?: string;
  compression?: string;
  lowestAltitude?: string;
  offNadir?: string;
  integrationTime?: string;
  smearLimit?: string;
  readNoise?: string;
  coadds?: string;
  bands: PayloadBand[];
  collection: PayloadCollection;
  collectionModeId?: Id;
  imagingTimePerOrbit?: string;
  /** Strip length imaged on each target access. */
  stripLength?: string;
}

export interface PayloadBandResult {
  id: Id;
  name: string;
  /** SI values by name; a missing one has its reason in `why`. */
  values: Record<string, number>;
  why: Record<string, string>;
}

export interface PayloadBudget {
  name: string;
  kind: 'linescan' | 'framing';
  /** Resolved inputs, SI. */
  inputs: Record<string, number>;
  /** Results, SI, keyed like the payload.* references. "_low" = at the lowest operable altitude. */
  values: Record<string, number>;
  /** Why a result is absent, e.g. "Pixel pitch is not set". */
  why: Record<string, string>;
  bands: PayloadBandResult[];
  /** Invalid (not merely missing) inputs. */
  errors: string[];
  warnings: string[];
  model: string;
}
