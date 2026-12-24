/** Mass properties and pointing: what other modules may use. */
import type { Evaluation } from '../model/types';
import type { Vec3 } from './types';

export * from './types';
export { CDS, CDS_CG_SOURCE, CDS_MASS_SOURCE, FORM_FACTORS } from './cds';
export { ADCS_GOLDEN_CASES, runAdcsGoldenCases } from './golden';
export { basisLabel } from './node';

export type Matrix3 = [Vec3, Vec3, Vec3];

export interface MassPropertiesSummary {
  /** CG minus geometric centre along body X, Y, Z (mm). Provisional while `cgFinal` is false; null when nothing is placed. */
  cgOffsetMm: { x: number; y: number; z: number } | null;
  /** CG in the frame positions are entered in (m). */
  cgM: Vec3 | null;
  cgFinal: boolean;
  /** Share of the mass without a position, percent. */
  unplacedPct: number;
  /** Symmetric matrix about the CG, in kg·m², along `frame`. Off-diagonals are tensor elements, −∫x·y dm. */
  inertiaKgM2: Matrix3 | null;
  inertiaFinal: boolean;
  massKg: number;
  massBasis: 'cbe' | 'mev' | 'total';
  configuration: 'stowed' | 'deployed';
  frame: string;
}

export const BODY_FRAME = 'Spacecraft body axes: right-handed, fixed to the structure, +Z along the rails for CubeSats (CDS Rev. 14.1 §2.2.1). Inertia is taken about the CG, along these axes.';

/**
 * Mass properties for launch checks and exports. 'stowed' is the launch configuration; 'deployed' falls back to stowed
 * when nothing deploys. Returns null when there is no layout or the inputs have errors. Check cgFinal / inertiaFinal before use.
 */
export function massPropertiesSummary(ev: Evaluation, configuration: 'stowed' | 'deployed' = 'stowed'): MassPropertiesSummary | null {
  const r = ev.massProperties;
  if (!r || r.errors.length) return null;
  const s = configuration === 'deployed' ? r.deployed ?? r.stowed : r.stowed;
  const o = s.cgOffset;
  const I = s.inertia;
  return {
    cgOffsetMm: o ? { x: o[0] * 1000, y: o[1] * 1000, z: o[2] * 1000 } : null,
    cgM: s.cg,
    cgFinal: s.cgFinal,
    unplacedPct: s.unplacedFraction * 100,
    inertiaKgM2: I ? [[I.xx, I.xy, I.xz], [I.xy, I.yy, I.yz], [I.xz, I.yz, I.zz]] : null,
    inertiaFinal: s.inertiaFinal,
    massKg: s.totalMassKg,
    massBasis: s.basis,
    configuration: s.configuration,
    frame: BODY_FRAME,
  };
}
