/** Golden cases for mass properties and pointing (validation/golden/adcs.json), shown on the Validation page. */
import type { GoldenResult } from '../model/types';
import cases from '../../validation/golden/adcs.json';
import { CDS } from './cds';
import * as D from './disturbance';
import { boxInertia, combineBodies } from './massprops';
import { combinePointing, groundErrorM } from './pointing';
import type { Tensor, Vec3 } from './types';

export interface AdcsGoldenCase { id: string; title: string; fn: string; inputs: Record<string, any>; quantity: string; expected: number; unit: string; tolerance: number; source: string; notes?: string }
export const ADCS_GOLDEN_CASES = cases as AdcsGoldenCase[];
const DEG = Math.PI / 180;

const RUN: Record<string, (i: Record<string, any>) => number> = {
  cdsCgLimitMm: (i) => CDS[i.formFactor as keyof typeof CDS].cgLimitMm[i.axis],
  inertia: (i) =>
    combineBodies(i.bodies.map((b: { m: number; p: Vec3; box?: Vec3 }) => ({ massKg: b.m, position: b.p, own: b.box ? boxInertia(b.m, b.box) : null })))!.inertia[i.component as keyof Tensor],
  solarTorque: (i) => D.solarTorque(i.area, i.q, i.arm, i.flux, i.c),
  aeroTorque: (i) => D.aeroTorque(i.rho, i.cd, i.area, i.v, i.arm),
  gravityTorque: (i) => D.gravityGradientTorque(i.radiusM, i.dI, i.thetaDeg * DEG),
  dipoleField: (i) => D.dipoleField(i.radiusM, i.factor),
  latitudeFactor: (i) => D.latitudeFactor(D.maxMagneticLatitudeDeg(i.inclinationDeg) * DEG),
  magneticTorque: (i) => i.dipole * D.orbitField(D.orbitRadiusM(i.altitudeKm), i.inclinationDeg).maxT,
  slewTorque: (i) => D.slewTorque(i.angleDeg * DEG, i.inertia, i.timeS),
  slewMomentum: (i) => D.slewMomentum(i.angleDeg * DEG, i.inertia, i.timeS),
  cyclicMomentum: (i) => D.cyclicMomentum(i.torque, i.periodS),
  torquerDipole: (i) => D.torquerDipole(i.torque, i.field),
  bdotGain: (i) => D.bdotGain(D.meanMotion(D.orbitRadiusM(i.altitudeKm)), (180 - i.inclinationDeg) * DEG, i.iMin),
  pointingTotal: (i) => combinePointing(i.terms, i.n).total,
  groundError: (i) => groundErrorM(i.errorDeg * DEG, i.altitudeKm, i.lookDeg * DEG) ?? NaN,
};

export function runAdcsGoldenCases(): GoldenResult[] {
  return ADCS_GOLDEN_CASES.map(({ fn, inputs, ...c }) => {
    const actual = RUN[fn] ? RUN[fn](inputs) : NaN;
    return { ...c, area: 'adcs', actual, pass: Math.abs(actual - c.expected) <= c.tolerance };
  });
}
