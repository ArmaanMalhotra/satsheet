/**
 * ENGINE PUBLIC API (contract). The UI only imports from here.
 */
import type { Evaluation, ExternalInputs, GoldenResult, Project } from '../model/types';
import { evaluateExpressionImpl, evaluateProjectImpl } from './evaluate';
import { runEngineGoldenCasesImpl } from './golden';
import { listMarginPolicies as listPolicies, type MarginPolicyInfo as PolicyInfo } from './margins';
import { convertFromSI as convert, formatQuantity as format } from './units';

/** Evaluate the whole project: roll-ups, margins, power/data budgets, requirement checks. Pure & deterministic. Must be fast (<20 ms for ~500 components). */
export function evaluateProject(project: Project, ext: ExternalInputs): Evaluation {
  return evaluateProjectImpl(project, ext);
}

/** Parse + evaluate a standalone expression in the context of a project evaluation (used by UI previews). */
export function evaluateExpression(expr: string, project: Project, ext: ExternalInputs): { si: number; unit: string; displayUnit?: string } | { error: string } {
  return evaluateExpressionImpl(expr, project, ext);
}

/** Convert an SI value to a display unit, e.g. (0.31, 'kg', 'g') → 310. Throws on incompatible units. */
export function convertFromSI(si: number, siUnit: string, displayUnit: string): number {
  return convert(si, siUnit, displayUnit);
}

/** Format an SI value for display: picks a sensible unit/precision if displayUnit omitted. e.g. "310 g", "1.25 W", "9.6 kbit/s". */
export function formatQuantity(si: number, siUnit: string, displayUnit?: string, digits?: number): string {
  return format(si, siUnit, displayUnit, digits);
}

export { slugify, RESERVED_SLUGS } from './slug';

export type MarginPolicyInfo = PolicyInfo;
/** Margin policies available in the UI (with citations). */
export function listMarginPolicies(): MarginPolicyInfo[] {
  return listPolicies();
}

/** Run the engine/power golden validation cases. */
export function runEngineGoldenCases(): GoldenResult[] {
  return runEngineGoldenCasesImpl();
}

// Extra helpers (pure) for the UI/export.
export { requiredBatteryCapacityWh, requiredArrayPowerW, solarArrayOutputW } from './power';
export { parseUnit, isUnitAtom, unitStringOf, describeDim, formatNumber, autoUnit, CUBESAT_U_M3 } from './units';
export { parseExpression, collectRefs, refPositions, FUNCTIONS } from './expr';

// ---- Phase 2 ----
export { computeThermal, equilibriumTempK, radiatedPowerW, earthViewFactor, STEFAN_BOLTZMANN, THERMAL_WARN_BAND_C } from './thermal';
export { createBaseline, addBaseline, snapshotProject, diffProjects, countChanges, compareEvaluations, type BaselineOptions } from './diff';
export { dependentsOf, dependenciesOf, impactedComponentIds, previewChange, type DependencyInfo, type DependencyKind, type DepOptions } from './deps';
export { nameList } from './evaluate';
export { runTradeStudy, isFeasible, solveMinimum, setVariable, parseLiteral, type TradeVariable, type TradeResultExt, type SolveOptions, type SolveResult, type ParsedLiteral } from './trade';
export { importComponentsFromRows, exportImportTemplateRows, type Cell, type ImportOptions, type ImportResult } from './import';
export { listCatalog, findCatalogItem, applyCatalogItem, catalogStateForMode, type ApplyCatalogOptions, type CatalogState } from '../samples/catalog';
export { convertToSI, ZERO_CELSIUS_K, OFFSET_UNITS } from './units';
