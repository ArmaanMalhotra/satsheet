/**
 * Trade studies (parameter sweeps) and a bisection sizer ("size the battery for me").
 * Orbit-dependent variables (altitude, inclination…) are NOT recomputed here; the UI
 * re-runs the orbit worker and calls evaluateProject itself (it can reuse setVariable).
 */
import type { Evaluation, ExternalInputs, Project, TradeStudy, TradeStudyResult } from '../model/types';
import { evaluateProjectWithContext } from './evaluate';
import { parseExpression } from './expr';
import { dimEq, formatNumber, parseUnit, unitStringOf, type Dim } from './units';

export type TradeVariable = TradeStudy['variable'];

function clone<T>(x: T): T {
  return typeof structuredClone === 'function' ? structuredClone(x) : JSON.parse(JSON.stringify(x));
}

export interface ParsedLiteral {
  /** Number as written, in `unit`. */
  value: number;
  unit: string;
  si: number;
  dim: Dim;
}

/** Parse a constant literal such as "20 Wh", "-20 degC", "0.8", "29.5 %". Throws on anything else. */
export function parseLiteral(src: string): ParsedLiteral {
  const ast = parseExpression(String(src));
  let node = ast;
  let sign = 1;
  if (node.type === 'unary' && node.arg.type === 'num') {
    sign = node.op === '-' ? -1 : 1;
    node = node.arg;
  }
  if (node.type !== 'num') throw new Error(`"${src}" must be a number with an optional unit (e.g. "20 Wh")`);
  const pu = parseUnit(node.unit);
  const value = sign * ((node.value - (pu.offset ?? 0)) / pu.factor);
  return { value, unit: node.unit, si: value * pu.factor + (pu.offset ?? 0), dim: pu.dim };
}

function literal(value: number, unit: string): string {
  const n = formatNumber(value, 12);
  return unit ? `${n} ${unit}` : n;
}

function describeVariable(v: TradeVariable): string {
  if (v.kind === 'parameter') return `parameter ${v.slug}`;
  if (v.kind === 'componentValue') return `component ${v.componentId} ${v.property}${v.modeId ? ' (' + v.modeId + ')' : ''}`;
  return v.path;
}

/**
 * Return a copy of the project with the variable set to `lit` (an expression string with unit).
 * - parameter: sets its expression
 * - componentValue: sets the value (per mode if modeId; without modeId on a mode-dependent
 *   property the value applies to all modes and per-mode entries are removed)
 * - config: dotted path into the project, e.g. "power.batteryCapacityWh", "power.panels.areaM2",
 *   "thermal.emissivity", "systemMarginPct". Numeric fields receive the number as written.
 */
export function setVariable(project: Project, variable: TradeVariable, lit: string): Project {
  const p = clone(project);
  if (variable.kind === 'parameter') {
    const prm = p.parameters.find((x) => x.slug === variable.slug);
    if (!prm) throw new Error(`Unknown parameter "${variable.slug}"`);
    prm.expr = lit;
    return p;
  }
  if (variable.kind === 'componentValue') {
    const c = p.components.find((x) => x.id === variable.componentId);
    if (!c) throw new Error(`Unknown component "${variable.componentId}"`);
    const prop = p.properties.find((x) => x.key === variable.property);
    if (!prop) throw new Error(`Unknown property "${variable.property}"`);
    c.values = c.values ?? {};
    const entry = { ...(c.values[variable.property] ?? {}) };
    if (variable.modeId) {
      if (!p.modes.some((m) => m.id === variable.modeId)) throw new Error(`Unknown mode "${variable.modeId}"`);
      entry.byMode = { ...(entry.byMode ?? {}), [variable.modeId]: lit };
    } else {
      entry.expr = lit;
      if (prop.modeDependent) delete entry.byMode;
    }
    c.values[variable.property] = entry;
    return p;
  }
  const segs = variable.path.split('.').filter(Boolean);
  if (segs.length === 0) throw new Error('Empty config path');
  if (['components', 'requirements', 'parameters', 'modes', 'baselines', 'tradeStudies', 'id', 'schemaVersion'].includes(segs[0])) {
    throw new Error(`"${variable.path}" cannot be varied as a config path`);
  }
  let obj = p as unknown as Record<string, unknown>;
  for (let i = 0; i < segs.length - 1; i++) {
    const k = segs[i];
    if (obj[k] === undefined || obj[k] === null) obj[k] = {};
    if (typeof obj[k] !== 'object') throw new Error(`"${segs.slice(0, i + 1).join('.')}" is not an object`);
    obj = obj[k] as Record<string, unknown>;
  }
  const last = segs[segs.length - 1];
  if (typeof obj[last] === 'number') obj[last] = parseLiteral(lit).value;
  else obj[last] = lit;
  return p;
}

function counts(ev: Evaluation, only?: Set<string>) {
  let pass = 0;
  let warn = 0;
  let fail = 0;
  for (const [id, r] of Object.entries(ev.requirements)) {
    if (only && !only.has(id)) continue;
    if (r.status === 'pass') pass++;
    else if (r.status === 'warn') warn++;
    else if (r.status === 'fail' || r.status === 'error') fail++;
  }
  return { pass, warn, fail };
}

export interface TradeResultExt extends TradeStudyResult {
  warnings: string[];
}

/** Sweep a variable over a range and record outputs and requirement pass/warn/fail counts. */
export function runTradeStudy(project: Project, ext: ExternalInputs, study: TradeStudy): TradeResultExt {
  const warnings: string[] = [];
  const res: TradeResultExt = { studyId: study.id, points: [], outputUnits: {}, warnings };
  let from: ParsedLiteral;
  let to: ParsedLiteral;
  try {
    from = parseLiteral(study.range.from);
    to = parseLiteral(study.range.to);
  } catch (e) {
    warnings.push(`Invalid range: ${e instanceof Error ? e.message : String(e)}`);
    return res;
  }
  if (!dimEq(from.dim, to.dim)) {
    warnings.push(`Range ends have different units ("${study.range.from}" vs "${study.range.to}")`);
    return res;
  }
  if (study.variable.kind === 'config' && /^orbit\./.test(study.variable.path)) {
    warnings.push('Orbit variables are not recomputed by the engine; orbit results stay as given.');
  }
  const unit = from.unit || to.unit;
  // express "to" in the unit of "from"
  const toVal = from.unit === to.unit ? to.value : (to.si - (parseUnit(unit).offset ?? 0)) / parseUnit(unit).factor;
  const n = Math.max(2, Math.min(500, Math.round(study.range.steps || 2)));
  const seenWarn = new Set<string>();
  const warnOnce = (m: string) => {
    if (!seenWarn.has(m)) {
      seenWarn.add(m);
      warnings.push(m);
    }
  };
  let feasibleMin: number | undefined;
  let feasibleMax: number | undefined;
  for (let i = 0; i < n; i++) {
    const x = from.value + ((toVal - from.value) * i) / (n - 1);
    let p: Project;
    try {
      p = setVariable(project, study.variable, literal(x, unit));
    } catch (e) {
      warnings.push(`Cannot set ${describeVariable(study.variable)}: ${e instanceof Error ? e.message : String(e)}`);
      return res;
    }
    const { evaluation, ctx } = evaluateProjectWithContext(p, ext);
    const outputs: Record<string, number> = {};
    for (const o of study.outputs) {
      try {
        const q = ctx.evalExpr(o, '__trade__');
        if (Number.isFinite(q.v)) {
          outputs[o] = q.v;
          if (!(o in res.outputUnits)) res.outputUnits[o] = unitStringOf(q.d);
        } else warnOnce(`Output "${o}" is not finite at some points`);
      } catch (e) {
        warnOnce(`Output "${o}": ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    const c = counts(evaluation);
    res.points.push({ input: x, inputUnit: unit, outputs, ...c });
    if (c.fail === 0) {
      feasibleMin = feasibleMin === undefined ? x : Math.min(feasibleMin, x);
      feasibleMax = feasibleMax === undefined ? x : Math.max(feasibleMax, x);
    }
  }
  if (feasibleMin !== undefined) res.feasibleMin = feasibleMin;
  if (feasibleMax !== undefined) res.feasibleMax = feasibleMax;
  return res;
}

export interface SolveOptions {
  /** 'min' (default): smallest feasible value; 'max': largest feasible value. */
  direction?: 'min' | 'max';
  /** Relative tolerance on the result (default 1e-4). */
  tolerance?: number;
  maxIterations?: number;
}

export interface SolveResult {
  feasible: boolean;
  /** Result in `unit` (the unit of range.from). */
  value?: number;
  unit: string;
  /** The value as an expression string, ready to write into the project. */
  literal?: string;
  iterations: number;
  message: string;
  /** Evaluation at the solution. */
  evaluation?: Evaluation;
}

/**
 * Bisection for the smallest (or largest) value of `variable` within `range` for which all
 * checked requirements pass (pass or warn), or only the given requirement(s).
 * Assumes feasibility changes once over the range (monotonic); this is checked at the ends.
 */
export function solveMinimum(
  project: Project,
  ext: ExternalInputs,
  variable: TradeVariable,
  range: { from: string; to: string },
  constraint?: { requirementId?: string; requirementIds?: string[] },
  opts: SolveOptions = {},
): SolveResult {
  let from: ParsedLiteral;
  let to: ParsedLiteral;
  try {
    from = parseLiteral(range.from);
    to = parseLiteral(range.to);
  } catch (e) {
    return { feasible: false, unit: '', iterations: 0, message: `Invalid range: ${e instanceof Error ? e.message : String(e)}` };
  }
  const unit = from.unit || to.unit;
  if (!dimEq(from.dim, to.dim)) return { feasible: false, unit, iterations: 0, message: 'Range ends have different units' };
  const pu = parseUnit(unit);
  const toVal = from.unit === to.unit ? to.value : (to.si - (pu.offset ?? 0)) / pu.factor;
  const ids = constraint?.requirementIds ?? (constraint?.requirementId ? [constraint.requirementId] : undefined);
  const only = ids ? new Set(ids) : undefined;
  if (only) for (const id of only) if (!project.requirements.some((r) => r.id === id)) return { feasible: false, unit, iterations: 0, message: `Unknown requirement "${id}"` };

  let iterations = 0;
  const test = (x: number): { ok: boolean; ev: Evaluation } => {
    iterations++;
    const p = setVariable(project, variable, literal(x, unit));
    const { evaluation } = evaluateProjectWithContext(p, ext);
    const c = counts(evaluation, only);
    const checked = c.pass + c.warn + c.fail;
    return { ok: checked > 0 && c.fail === 0, ev: evaluation };
  };
  const dir = opts.direction ?? 'min';
  // a = end expected infeasible, b = end expected feasible
  let a = dir === 'min' ? from.value : toVal;
  let b = dir === 'min' ? toVal : from.value;
  let fb: { ok: boolean; ev: Evaluation };
  try {
    fb = test(b);
  } catch (e) {
    return { feasible: false, unit, iterations, message: e instanceof Error ? e.message : String(e) };
  }
  if (!fb.ok) {
    return { feasible: false, unit, iterations, message: `Not feasible anywhere in the range: requirements still fail at ${literal(b, unit)}.`, evaluation: fb.ev };
  }
  const fa = test(a);
  if (fa.ok) return { feasible: true, value: a, unit, literal: literal(a, unit), iterations, message: `Already feasible at ${literal(a, unit)} (the range end).`, evaluation: fa.ev };
  const tol = opts.tolerance ?? 1e-4;
  const maxIt = opts.maxIterations ?? 60;
  let best = fb;
  while (iterations < maxIt && Math.abs(b - a) > tol * Math.max(Math.abs(a), Math.abs(b), 1e-12)) {
    const m = (a + b) / 2;
    const fm = test(m);
    if (fm.ok) {
      b = m;
      best = fm;
    } else a = m;
  }
  return {
    feasible: true,
    value: b,
    unit,
    literal: literal(b, unit),
    iterations,
    message: `${dir === 'min' ? 'Smallest' : 'Largest'} feasible value ≈ ${literal(Number(b.toPrecision(4)), unit)} (bisection, ${iterations} evaluations).`,
    evaluation: best.ev,
  };
}
