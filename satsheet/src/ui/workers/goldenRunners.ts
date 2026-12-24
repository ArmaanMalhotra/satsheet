/** Shared by the golden worker and the main-thread fallback. Each runner is isolated in try/catch. */
import type { GoldenResult } from '../../model/types';
import { runEngineGoldenCases } from '../../engine';
import { runOrbitGoldenCases, runMissionGoldenCases } from '../../orbit';
import { runLinkGoldenCases } from '../../link';
import { runPayloadGoldenCases } from '../../payload';

import { runAdcsGoldenCases } from '../../adcs/golden';

export type GoldenArea = 'engine' | 'orbit' | 'link' | 'payload' | 'missions' | 'adcs';

export interface GoldenRun {
  area: GoldenArea;
  ok: boolean;
  results: GoldenResult[];
  error?: string;
  ms: number;
}

const RUNNERS: Record<GoldenArea, () => GoldenResult[]> = {
  engine: runEngineGoldenCases,
  orbit: runOrbitGoldenCases,
  link: runLinkGoldenCases,
  payload: runPayloadGoldenCases,
  missions: runMissionGoldenCases,
  adcs: runAdcsGoldenCases,
};

export function runAllGolden(): GoldenRun[] {
  return (Object.keys(RUNNERS) as GoldenArea[]).map((area) => {
    const t0 = performance.now();
    try {
      const results = RUNNERS[area]();
      return { area, ok: true, results, ms: performance.now() - t0 };
    } catch (e) {
      return { area, ok: false, results: [], error: e instanceof Error ? e.message : String(e), ms: performance.now() - t0 };
    }
  });
}
