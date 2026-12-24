/// <reference lib="webworker" />
/** Mission simulation over several starting positions, off the main thread. Out: {id, ok, rows|error}. */
import { sweepPhases } from '../../sim/phases';

self.onmessage = (ev: MessageEvent<{ id: number; args: Parameters<typeof sweepPhases> }>) => {
  const { id, args } = ev.data;
  try {
    (self as unknown as Worker).postMessage({ id, ok: true, rows: sweepPhases(...args) });
  } catch (e) {
    (self as unknown as Worker).postMessage({ id, ok: false, error: e instanceof Error ? e.message : String(e) });
  }
};
