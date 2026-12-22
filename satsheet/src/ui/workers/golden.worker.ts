/// <reference lib="webworker" />
/** Runs all golden validation cases off the main thread. In: {id}. Out: {id, areas: GoldenRun[]}. */
import { runAllGolden } from './goldenRunners';

self.onmessage = (ev: MessageEvent<{ id: number }>) => {
  (self as unknown as Worker).postMessage({ id: ev.data.id, areas: runAllGolden() });
};
