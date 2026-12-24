/** Payload golden cases, computed live from validation/golden/payload.json (browser-safe: bundled JSON). */
import type { GoldenResult } from '../model/types';
import golden from '../../validation/golden/payload.json';
import { diffractionOnGround, fieldOfView, groundSpeed, lookGeometry, nadirGsd, offNadirGsd, opticalQ, smearPixels, swathOnSphere } from './maths';

type In = Record<string, number>;
const DEG = Math.PI / 180;
const gsd = (i: In) => nadirGsd(i.pitchUm * 1e-6, i.focalMm * 1e-3, i.altKm * 1e3);
const fov = (i: In) => fieldOfView(i.pixels, i.pitchUm * 1e-6, i.focalMm * 1e-3);

const FUNCTIONS: Record<string, (i: In) => number> = {
  gsd,
  gsdTimesPixels: (i) => (gsd(i) * i.pixels) / 1000,
  fov: (i) => fov(i) / DEG,
  swath: (i) => (swathOnSphere(fov(i), i.altKm * 1e3) ?? NaN) / 1000,
  fNumber: (i) => i.focalMm / i.apertureMm,
  lineRate: (i) => groundSpeed(i.altKm * 1e3) / gsd(i),
  diffraction: (i) => diffractionOnGround(i.wavelengthNm * 1e-9, i.apertureMm * 1e-3, i.altKm * 1e3),
  q: (i) => opticalQ(i.wavelengthNm * 1e-9, i.fNumber, i.pitchUm * 1e-6),
  smear: (i) => smearPixels(groundSpeed(i.altKm * 1e3), i.exposureMs * 1e-3, gsd(i)),
  groundOffset: (i) => (lookGeometry(i.offNadirDeg * DEG, i.altKm * 1e3, i.radiusKm * 1e3)?.groundOffset ?? NaN) / 1000,
  // Any pitch and focal length giving the published nadir GSD: only their ratio matters.
  offNadirMean: (i) => {
    const g = offNadirGsd(i.nadirGsdM, i.altKm * 1e3, i.altKm * 1e3, i.offNadirDeg * DEG);
    return g ? Math.sqrt(g.along * g.across) : NaN;
  },
};

export function runPayloadGoldenCases(): GoldenResult[] {
  const sources = golden.sources as Record<string, string>;
  return golden.cases.map((c) => {
    const actual = FUNCTIONS[c.fn](c.in as unknown as In);
    const r: GoldenResult = {
      id: `payload-${c.id}`, area: 'payload', title: c.title, source: `${sources[c.source]}, ${c.where}`, quantity: c.quantity,
      expected: c.expected, actual, unit: c.unit, tolerance: c.tolerance, pass: Number.isFinite(actual) && Math.abs(actual - c.expected) <= c.tolerance + 1e-12,
    };
    if ('notes' in c && c.notes) r.notes = c.notes;
    return r;
  });
}
