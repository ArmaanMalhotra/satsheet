/**
 * Collector for scripts/validation-report.mjs. Only does work when SATSHEET_VALIDATION_OUT is set
 * (path of a JSON file to write); otherwise it is skipped, so normal `vitest run` is unaffected.
 */
import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import type { GoldenResult } from '../model/types';
import { runOrbitGoldenCases, runMissionGoldenCases } from './index';
import { runEngineGoldenCases } from '../engine/index';
import { runLinkGoldenCases } from '../link/index';
import { runPayloadGoldenCases } from '../payload/index';
import { runAdcsGoldenCases } from '../adcs/golden';

const OUT = process.env.SATSHEET_VALIDATION_OUT;

it.skipIf(!OUT)('collect golden cases for docs/VALIDATION.md', () => {
  const areas: Record<string, () => GoldenResult[]> = {
    engine: runEngineGoldenCases,
    orbit: runOrbitGoldenCases,
    link: runLinkGoldenCases,
    payload: runPayloadGoldenCases,
    missions: runMissionGoldenCases,
    adcs: runAdcsGoldenCases,
  };
  const out: Record<string, { cases: GoldenResult[]; error?: string; ms: number }> = {};
  for (const [k, fn] of Object.entries(areas)) {
    const t0 = performance.now();
    try {
      out[k] = { cases: fn(), ms: performance.now() - t0 };
    } catch (e) {
      out[k] = { cases: [], error: String((e as Error).stack ?? e), ms: performance.now() - t0 };
    }
  }
  writeFileSync(OUT!, JSON.stringify(out, null, 1));
});
