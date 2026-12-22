/// <reference lib="webworker" />
/** Altitude sweep off the main thread. In: {id, spec, stations, altitudes, opts}. Out: {id, ok, rows|error, ms}. */
import { sweepAltitude, type SweepOptions } from '../../orbit';
import type { GroundStation, OrbitSpec } from '../../model/types';

self.onmessage = (ev: MessageEvent<{ id: number; spec: OrbitSpec; stations: GroundStation[]; altitudes: number[]; opts: SweepOptions }>) => {
  const { id, spec, stations, altitudes, opts } = ev.data;
  const t0 = performance.now();
  try {
    const rows = sweepAltitude(spec, stations, altitudes, opts);
    (self as unknown as Worker).postMessage({ id, ok: true, rows, ms: performance.now() - t0 });
  } catch (e) {
    (self as unknown as Worker).postMessage({ id, ok: false, error: e instanceof Error ? e.message : String(e), ms: performance.now() - t0 });
  }
};
