/// <reference lib="webworker" />
/** Runs computeOrbit off the main thread. Message in: {id, spec, stations}. Out: {id, ok, result|error, ms}. */
import { computeOrbit } from '../../orbit';
import type { GroundStation, ImagingTarget, OrbitSpec } from '../../model/types';

self.onmessage = (ev: MessageEvent<{ id: number; spec: OrbitSpec; stations: GroundStation[]; targets?: ImagingTarget[]; nowIso?: string }>) => {
  const { id, spec, stations, targets, nowIso } = ev.data;
  const t0 = performance.now();
  try {
    const result = computeOrbit(spec, stations, { targets: targets?.length ? targets : undefined, nowIso });
    (self as unknown as Worker).postMessage({ id, ok: true, result, ms: performance.now() - t0 });
  } catch (e) {
    (self as unknown as Worker).postMessage({ id, ok: false, error: e instanceof Error ? e.message : String(e), ms: performance.now() - t0 });
  }
};
