/**
 * The position along the orbit at the start is not known before launch, and it decides which passes fall in eclipse
 * and how passes cluster. Repeat the simulation for evenly spaced starting positions (mean anomaly) and keep the worst.
 * Only the event times change: period, loads and rates stay those of the project.
 */
import { computeOrbit } from '../orbit';
import type { GroundStation, ImagingTarget, OrbitSpec } from '../model/types';
import { simulate } from './simulate';
import { buildTimeline } from './timeline';
import type { SimInputs, WhatIf } from './types';

export interface PhaseRow {
  /** Added to the project's mean anomaly, degrees. */
  shiftDeg: number;
  minSoc: number;
  recovers: boolean;
  unmetJ: number;
  peakStorageBits: number;
  lostBits: number;
  deliveredBitsPerDay: number;
  latencyMaxSec: number | null;
}

export function sweepPhases(spec: OrbitSpec, stations: GroundStation[], targets: ImagingTarget[] | undefined, inputs: SimInputs, whatIf: WhatIf, count = 12): PhaseRow[] {
  if (spec.source !== 'elements' || !spec.elements) throw new Error('The starting position is already known for a TLE or OMM orbit.');
  const rows: PhaseRow[] = [];
  for (let k = 0; k < count; k++) {
    const shiftDeg = (360 * k) / count;
    const s: OrbitSpec = { ...spec, elements: { ...spec.elements, meanAnomalyDeg: (spec.elements.meanAnomalyDeg + shiftDeg) % 360 } };
    const timeline = buildTimeline(computeOrbit(s, stations, { targets: targets?.length ? targets : undefined, skipEnvelope: true, skipGroundTrack: true }));
    if (!timeline) throw new Error('Orbit results do not say which window they cover.');
    const r = simulate({ ...inputs, timeline }, whatIf);
    rows.push({ shiftDeg, minSoc: r.minSoc, recovers: r.recovers, unmetJ: r.energy.unmetJ, peakStorageBits: r.peakStorageBits, lostBits: r.data.lostBits, deliveredBitsPerDay: r.deliveredBitsPerDay, latencyMaxSec: r.latencyMaxSec });
  }
  return rows;
}
