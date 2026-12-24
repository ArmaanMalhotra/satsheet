/// <reference lib="webworker" />
/** Constellation runs off the main thread. In: a job. Out: one result, or sizing steps as they finish, then done; or an error. */
import { ConstellationStudy, sizeConstellation, type ConstellationResult, type ConstellationSetup } from '../../constellation';
import type { ConstellationConfig, ImagingTarget, OrbitSpec } from '../../model/types';

export interface ConstellationJob {
  orbit: OrbitSpec;
  targets: ImagingTarget[];
  setup: ConstellationSetup;
  pattern?: Pick<ConstellationConfig, 'total' | 'planes' | 'phasing' | 'spread'>;
  size?: Parameters<typeof sizeConstellation>[1];
}
export type ConstellationMessage =
  | { kind: 'result'; result: ConstellationResult; warnings: string[]; floorHours: number; inclinationDeg: number }
  | { kind: 'step'; best: ConstellationResult; meets: boolean }
  | { kind: 'done'; floorHours: number; impossible?: boolean }
  | { kind: 'error'; message: string };

self.onmessage = (ev: MessageEvent<ConstellationJob>) => {
  const post = (m: ConstellationMessage) => (self as unknown as Worker).postMessage(m);
  try {
    const { orbit, targets, setup, pattern, size } = ev.data;
    const study = new ConstellationStudy(orbit, targets, setup);
    const { floorHours, warnings, inclinationDeg } = study;
    if (pattern) post({ kind: 'result', result: study.run(pattern), warnings, floorHours, inclinationDeg });
    if (size) {
      if (floorHours > size.needHours) return post({ kind: 'done', floorHours, impossible: true });
      for (const s of sizeConstellation(study, size)) post({ kind: 'step', ...s });
      post({ kind: 'done', floorHours });
    }
  } catch (e) {
    post({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
