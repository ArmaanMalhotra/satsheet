/**
 * Mass properties & pointing: persisted inputs and results.
 *
 * Inputs are expression strings with units (docs/SYNTAX.md), like the rest of the project file.
 * Results are SI (m, kg, kg·m², N·m, N·m·s, A·m², s, rad).
 *
 * Frame: spacecraft body axes, right-handed, fixed to the structure. Every position is absolute in this
 * frame (not relative to the parent component). For CubeSats use the CDS axes: +Z along the rails.
 */
import type { CheckStatus, Id } from '../model/types';

/* ------------------------------------------------------------------ */
/* Component layout (Component.layout)                                 */
/* ------------------------------------------------------------------ */

/** Cylinders are described by their bounding box: length along the named axis, diameter on the other two. */
export type LayoutShape = 'box' | 'cyl-x' | 'cyl-y' | 'cyl-z' | 'point';

export interface XyzExpr { x?: string; y?: string; z?: string }

/**
 * Inertia of one body about its OWN centre of gravity, along spacecraft axes. Products use the TENSOR sign
 * convention: xy = −∫x·y dm. (Some CAD tools print +∫x·y dm; flip the sign of the products in that case.)
 */
export interface InertiaExpr { xx?: string; yy?: string; zz?: string; xy?: string; xz?: string; yz?: string }

export interface LayoutState {
  shape?: LayoutShape;
  /** Outer dimensions along spacecraft X, Y, Z. */
  size?: XyzExpr;
  /** Overrides the inertia computed from shape and size. */
  inertia?: InertiaExpr;
  /** Position of the centre of gravity of each unit. One entry per physical unit ('each') or exactly one ('together'). */
  placements?: XyzExpr[];
}

export interface ComponentLayout extends LayoutState {
  /** 'own' (default): this component's own mass; children are placed separately. 'assembly': own mass and all children as one body. */
  scope?: 'own' | 'assembly';
  /**
   * How several identical units are placed. 'each' (default): one position per unit; units without a position are
   * reported as unplaced, never stacked. 'together': all units form ONE body with one position and overall size.
   */
  arrangement?: 'each' | 'together';
  /** Only what differs after deployment (solar wings, antennas). Missing fields keep the stowed value. */
  deployed?: LayoutState;
}

/* ------------------------------------------------------------------ */
/* Project configuration (Project.adcs)                                */
/* ------------------------------------------------------------------ */

export type FormFactor = '1U' | '1.5U' | '2U' | '3U' | '6U' | '12U' | 'custom';
export type MassBasis = 'cbe' | 'mev' | 'total';

/** User-entered limit for a deployer or separation system. Blank fields are not checked. */
export interface CgLimitInput {
  id: Id;
  name: string;
  /** Document and section the numbers come from. */
  source?: string;
  /** 'centre': measured from the geometric centre. 'datum': measured in the frame positions are entered in. */
  from?: 'centre' | 'datum';
  xMin?: string; xMax?: string;
  yMin?: string; yMax?: string;
  zMin?: string; zMax?: string;
  /** Maximum distance from the Z axis (separation rings usually limit lateral offset). */
  radialMax?: string;
}

export interface DisturbanceConfig {
  /** Attitude kept most of the time; decides which torques build up momentum steadily. */
  attitude: 'earth' | 'inertial';
  /** Largest angle between a principal axis and the local vertical (gravity gradient). */
  maxOffNadir?: string;
  ramArea?: string;
  sunArea?: string;
  cd?: string;
  /** Reflectance factor q: 0 = absorbs everything, 1 = mirror. */
  reflectance?: string;
  /** Distance between centre of pressure and CG. Blank = CG offset from the geometric centre. */
  aeroArm?: string;
  solarArm?: string;
  residualDipole?: string;
  solarActivity?: 'low' | 'moderate' | 'high';
}

export interface ActuatorConfig {
  /** Margin factor on disturbance torque, e.g. "2". */
  marginFactor?: string;
  slewAngle?: string;
  slewTime?: string;
  /** Orbits between momentum dumps. */
  orbitsBetweenDumps?: string;
  /** Installed hardware, per spacecraft axis. */
  wheelMomentum?: string;
  wheelTorque?: string;
  torquerDipole?: string;
  /** Fraction of the time the torquers are on (they are off while the magnetometer is read). */
  torquerDuty?: string;
  detumbleFrom?: string;
  detumbleTo?: string;
}

export type PointingGroup = 'knowledge' | 'control' | 'thermal' | 'alignment' | 'other';

export interface PointingSource {
  id: Id;
  name: string;
  group: PointingGroup;
  /** bias: constant worst case. random: zero-mean noise. harmonic: sine of the given amplitude (orbital, wheel). */
  kind: 'bias' | 'random' | 'harmonic';
  /** Angle about one axis, with unit, e.g. "30 arcsec". */
  value?: string;
  /** For random sources: the value is quoted at this many sigma. Default 1. */
  sigma?: 1 | 2 | 3;
}

export interface PointingConfig {
  requirement?: string;
  /** Confidence of the requirement in sigma. Default 3. */
  sigmaLevel: 1 | 2 | 3;
  /** Off-nadir look angle at which ground error is evaluated. Blank = nadir. */
  lookAngle?: string;
  sources: PointingSource[];
}

export interface AdcsConfig {
  formFactor?: FormFactor;
  /** Outer dimensions when formFactor is 'custom'. */
  envelope?: XyzExpr;
  /** Position of the geometric centre in the entry frame. Blank = 0 (CDS convention). */
  centre?: XyzExpr;
  massBasis: MassBasis;
  /** Shown next to the results, e.g. "Illustrative positions, not a real layout". */
  layoutNote?: string;
  limits?: CgLimitInput[];
  disturbance?: DisturbanceConfig;
  actuators?: ActuatorConfig;
  pointing?: PointingConfig;
}

/* ------------------------------------------------------------------ */
/* Results                                                             */
/* ------------------------------------------------------------------ */

export type Vec3 = [number, number, number];
/** Symmetric inertia tensor; products are tensor elements (xy = −∫x·y dm). */
export interface Tensor { xx: number; yy: number; zz: number; xy: number; xz: number; yz: number }

export interface PlacedBody {
  componentId: Id;
  name: string;
  /** 1-based unit number; 0 when all units are placed together. */
  unit: number;
  units: number;
  /** All units form one body, usually spread through a volume (harness, fasteners). */
  together: boolean;
  massKg: number;
  position: Vec3;
  /** null = position known but size missing. */
  own: Tensor | null;
  shape: LayoutShape | null;
  size: Vec3 | null;
}

export interface MassSummary { massKg: number; cg: Vec3 | null; inertia: Tensor | null }

export interface MissingItem { componentId: Id; name: string; units: number; massKg: number }

export interface MassPropertiesState {
  configuration: 'stowed' | 'deployed';
  basis: MassBasis;
  totalMassKg: number;
  /** Mass without a position. CG and inertia are not final while this is above zero. */
  unplacedMassKg: number;
  unplacedFraction: number;
  /** Mass with a position but no size, shape or inertia. Inertia is not final while this is above zero. */
  unsizedMassKg: number;
  /** CG of the placed mass in the entry frame; null when nothing is placed. */
  cg: Vec3 | null;
  /** CG relative to the geometric centre. */
  cgOffset: Vec3 | null;
  cgFinal: boolean;
  /** Parts with no mass entered, so left out of everything here. */
  noMass?: string[];
  inertia: Tensor | null;
  inertiaFinal: boolean;
  /** Ascending. */
  principalMoments: Vec3 | null;
  /** Unit vectors matching principalMoments. */
  principalAxes: [Vec3, Vec3, Vec3] | null;
  byBasis: Record<MassBasis, MassSummary>;
  bodies: PlacedBody[];
  unplaced: MissingItem[];
  unsized: MissingItem[];
}

export interface Finding {
  id: string;
  title: string;
  status: CheckStatus;
  detail: string;
  source?: string;
}

export interface CgAxisCheck { label: string; valueM: number | null; minM: number | null; maxM: number | null; status: CheckStatus }
export interface CgLimitResult { id: string; name: string; source: string; status: CheckStatus; axes: CgAxisCheck[]; note?: string }

export interface MassPropertiesResult {
  formFactor: FormFactor | null;
  envelopeM: Vec3 | null;
  /** Everything with mass, in tree order: what needs a position. Mass per unit in the chosen basis. */
  items: { componentId: Id; name: string; units: number; unitMassKg: number }[];
  centreM: Vec3;
  stowed: MassPropertiesState;
  /** Present when any component has a deployed layout. */
  deployed: MassPropertiesState | null;
  limits: CgLimitResult[];
  findings: Finding[];
  /** Input errors. While present, nothing is reported as final. */
  errors: string[];
  warnings: string[];
}

export type TorqueKey = 'gravity' | 'aero' | 'solar' | 'magnetic';

export interface TorqueRow {
  key: TorqueKey;
  label: string;
  torqueNm: number | null;
  /** Builds up momentum steadily in the chosen attitude (true) or averages out over an orbit (false). */
  constant: boolean;
  formula: string;
  /** Inputs that are missing or wrong. */
  missing: string[];
}

export interface GroupTotal { group: PointingGroup; bias: number; sigma: number; total: number }

export interface PointingResult {
  biasRad: number;
  sigmaRad: number;
  sigmaLevel: 1 | 2 | 3;
  totalRad: number | null;
  requirementRad: number | null;
  /** Positive = headroom, fraction of the requirement. */
  margin: number | null;
  status: CheckStatus;
  groundErrorM: number | null;
  requirementGroundM: number | null;
  groups: GroupTotal[];
  rows: { id: Id; name: string; group: PointingGroup; kind: PointingSource['kind']; meanRad: number | null; sigmaRad: number | null; error?: string }[];
  missing: string[];
}

export interface AdcsResult {
  altitudeKm: number | null;
  perigeeKm: number | null;
  periodS: number | null;
  densityKgM3: number | null;
  /** Dipole field at the highest and lowest magnetic latitude of the orbit, and the orbit average (T). */
  field: { maxT: number; minT: number; meanT: number } | null;
  configuration: 'stowed' | 'deployed';
  torques: TorqueRow[];
  totalTorqueNm: number | null;
  wheel: {
    cyclicNms: number | null;
    secularNms: number | null;
    slewNms: number | null;
    requiredNms: number | null;
    slewTorqueNm: number | null;
    requiredTorqueNm: number | null;
    momentumMargin: number | null;
    torqueMargin: number | null;
  };
  torquer: { requiredAm2: number | null; margin: number | null; desaturationS: number | null };
  detumble: { timeS: number | null; gainNms: number | null };
  pointing: PointingResult | null;
  /** What each empty result is waiting for, keyed by reference name. */
  missing: Record<string, string[]>;
  findings: Finding[];
  errors: string[];
  warnings: string[];
}
