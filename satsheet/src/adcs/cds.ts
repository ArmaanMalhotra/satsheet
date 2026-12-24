/**
 * CubeSat Design Specification Rev. 14.1 (CP-CDS-R14.1, Cal Poly, February 2022).
 * Read from the NASA-hosted copy (cubesatdesignspecificationrev14_12022-02-09.pdf):
 * - §2.2.1: origin at the geometric centre, axes per Appendix B (+Z along the rails; the 6U is wide in X).
 * - §2.2.3: nothing may stick out more than 6.5 mm from the rail plane on the side faces.
 * - §2.2.10, Table 1: typical maximum mass. §2.2.11, Table 2: CG range from the geometric centre.
 * - Appendix B drawings and change log: outer dimensions. "U+" extra volume is not included.
 */
import type { FormFactor, Vec3 } from './types';

export interface CdsEntry { envelopeMm: Vec3; cgLimitMm: Vec3; maxMassKg: number }

export const CDS_SOURCE = 'CubeSat Design Specification Rev. 14.1 (CP-CDS-R14.1, Feb 2022)';
export const CDS_CG_SOURCE = `${CDS_SOURCE}, §2.2.11, Table 2`;
export const CDS_MASS_SOURCE = `${CDS_SOURCE}, §2.2.10, Table 1`;
export const CDS_PROTRUSION_MM = 6.5;

export const CDS: Record<Exclude<FormFactor, 'custom'>, CdsEntry> = {
  '1U': { envelopeMm: [100, 100, 113.5], cgLimitMm: [20, 20, 20], maxMassKg: 2 },
  '1.5U': { envelopeMm: [100, 100, 170.2], cgLimitMm: [20, 20, 30], maxMassKg: 3 },
  '2U': { envelopeMm: [100, 100, 227], cgLimitMm: [20, 20, 45], maxMassKg: 4 },
  '3U': { envelopeMm: [100, 100, 340.5], cgLimitMm: [20, 20, 70], maxMassKg: 6 },
  '6U': { envelopeMm: [226.3, 100, 366], cgLimitMm: [45, 20, 70], maxMassKg: 12 },
  '12U': { envelopeMm: [226.3, 226.3, 366], cgLimitMm: [45, 45, 70], maxMassKg: 24 },
};

export const FORM_FACTORS = Object.keys(CDS) as Exclude<FormFactor, 'custom'>[];
