/**
 * Trade studies: sweep one variable, chart outputs with the feasible region shaded,
 * and find the smallest value that meets every requirement (solveMinimum). Studies are
 * saved in project.tradeStudies; results are recomputed on the fly (never stored).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Evaluation, ExternalInputs, Project, TradeStudy } from '../../model/types';
import {
  autoUnit, evaluateExpression, parseLiteral, runTradeStudy, setVariable, solveMinimum, type SolveResult, type TradeResultExt, type TradeVariable,
  isFeasible,
} from '../../engine';
import {
  SlidersHorizontal, Plus, Copy, Trash2, Play, WandSparkles, Check, X, Sparkles, Loader2, AlertTriangle, CircleCheck, CircleX, TrendingUp,
} from '../components/icons';
import { useDerived } from '../state/derived';
import { useProjectStore } from '../state/store';
import { useUi } from '../state/ui';
import { uid } from '../lib/ids';
import { fmtNum, fmtQ, toDisplay } from '../lib/format';
import { FormulaInput } from '../components/FormulaInput';
import { confirmDialog } from '../components/Dialogs';
import { EmptyState } from '../components/EmptyState';
import { NotReady } from '../components/NotReady';
import { InfoTip } from '../components/Tooltip';
import { TradeChart, type TradeSeries } from '../charts/TradeChart';
import './Trades.css';

const update = (fn: (p: Project) => void, coalesce?: string) => useProjectStore.getState().update(fn, coalesce ? { coalesce } : undefined);

/* ---------------- variable helpers ---------------- */

interface ConfigOption {
  path: string;
  label: string;
  group: string;
}

const CONFIG_CANDIDATES: ConfigOption[] = [
  { path: 'power.batteryCapacityWh', label: 'Battery capacity', group: 'Power' },
  { path: 'power.maxDodPct', label: 'Max depth of discharge', group: 'Power' },
  { path: 'power.sunlitGenerationW', label: 'Sunlit array output', group: 'Power' },
  { path: 'power.panels.areaM2', label: 'Solar panel area', group: 'Power' },
  { path: 'power.panels.cellEfficiency', label: 'Cell efficiency', group: 'Power' },
  { path: 'power.panels.avgCosineFactor', label: 'Average cosine factor', group: 'Power' },
  { path: 'power.eclipsePathEfficiency', label: 'Eclipse path efficiency', group: 'Power' },
  { path: 'power.daylightPathEfficiency', label: 'Daylight path efficiency', group: 'Power' },
  { path: 'systemMarginPct', label: 'System margin', group: 'Margins' },
  { path: 'data.usableContactFraction', label: 'Usable contact fraction', group: 'Data' },
  { path: 'data.downlinkRateExpr', label: 'Downlink rate', group: 'Data' },
  { path: 'data.storageExpr', label: 'Onboard storage', group: 'Data' },
  { path: 'thermal.emissivity', label: 'Emissivity ε', group: 'Thermal' },
  { path: 'thermal.absorptivity', label: 'Absorptivity α', group: 'Thermal' },
  { path: 'thermal.radiatingAreaM2', label: 'Radiating area', group: 'Thermal' },
  { path: 'thermal.heaterPowerW', label: 'Heater power', group: 'Thermal' },
  { path: 'lifetime.dragAreaM2', label: 'Drag area', group: 'Lifetime' },
  { path: 'lifetime.cd', label: 'Drag coefficient', group: 'Lifetime' },
  { path: 'propulsion.ispS', label: 'Specific impulse', group: 'Propulsion' },
  { path: 'propulsion.propellantMassExpr', label: 'Propellant loaded', group: 'Propulsion' },
];

function getPath(p: Project, path: string): unknown {
  let o: unknown = p;
  for (const k of path.split('.')) {
    if (o === null || typeof o !== 'object') return undefined;
    o = (o as Record<string, unknown>)[k];
  }
  return o;
}

function availableConfig(p: Project): ConfigOption[] {
  return CONFIG_CANDIDATES.filter((c) => {
    const v = getPath(p, c.path);
    return (typeof v === 'string' && v.trim() !== '') || typeof v === 'number';
  });
}

/** The expression (or number) currently stored for the variable. */
function currentExpr(p: Project, v: TradeVariable): string | null {
  if (v.kind === 'parameter') return p.parameters.find((x) => x.slug === v.slug)?.expr ?? null;
  if (v.kind === 'componentValue') {
    const e = p.components.find((c) => c.id === v.componentId)?.values[v.property];
    if (!e) return null;
    return (v.modeId ? e.byMode?.[v.modeId] : undefined) ?? e.expr ?? null;
  }
  const raw = getPath(p, v.path);
  if (typeof raw === 'number') return v.path === 'systemMarginPct' ? `${raw} %` : String(raw);
  return typeof raw === 'string' ? raw : null;
}

function variableLabel(p: Project, v: TradeVariable): string {
  if (v.kind === 'parameter') return p.parameters.find((x) => x.slug === v.slug)?.name ?? v.slug;
  if (v.kind === 'componentValue') {
    const c = p.components.find((x) => x.id === v.componentId);
    const prop = p.properties.find((x) => x.key === v.property);
    const m = v.modeId ? p.modes.find((x) => x.id === v.modeId) : null;
    return `${c?.name ?? '?'} · ${prop?.label ?? v.property}${m ? ` (${m.name})` : ''}`;
  }
  return CONFIG_CANDIDATES.find((c) => c.path === v.path)?.label ?? v.path;
}

/** Current value expressed in `unit` (the unit of range.from), for the chart's "current" marker. */
function currentInUnit(p: Project, ext: ExternalInputs, v: TradeVariable, unit: string): number | null {
  const expr = currentExpr(p, v);
  if (!expr) return null;
  try {
    const lit = parseLiteral(expr);
    if (lit.unit === unit) return lit.value;
  } catch {
    /* formula: evaluate below */
  }
  try {
    const r = evaluateExpression(expr, p, ext);
    if ('error' in r) return null;
    if (v.kind === 'config' && v.path === 'systemMarginPct') return r.si;
    return unit ? toDisplay(r.si, r.unit, unit) : r.si;
  } catch {
    return null;
  }
}

/** A sensible default sweep: 0.5× to 1.5× the current value, in the unit it was written in. */
function defaultRange(p: Project, ext: ExternalInputs, v: TradeVariable): { from: string; to: string } {
  const expr = currentExpr(p, v);
  let value: number | null = null;
  let unit = '';
  if (expr) {
    try {
      const lit = parseLiteral(expr);
      value = lit.value;
      unit = lit.unit;
    } catch {
      try {
        const r = evaluateExpression(expr, p, ext);
        if (!('error' in r)) {
          unit = r.displayUnit ?? (r.unit ? autoUnit(r.si, r.unit) : '');
          value = unit ? toDisplay(r.si, r.unit, unit) : r.si;
        }
      } catch {
        /* ignore */
      }
    }
  }
  if (value === null || value === 0) return { from: `1${unit ? ' ' + unit : ''}`, to: `10${unit ? ' ' + unit : ''}` };
  const r3 = (x: number) => Number(x.toPrecision(3));
  const u = unit ? ' ' + unit : '';
  return { from: `${r3(value * 0.5)}${u}`, to: `${r3(value * 1.5)}${u}` };
}

function rangeUnit(study: TradeStudy): string {
  try {
    return parseLiteral(study.range.from).unit || parseLiteral(study.range.to).unit;
  } catch {
    return '';
  }
}

function seriesFor(study: TradeStudy, result: TradeResultExt | null, ev: Evaluation | null): TradeSeries[] {
  return study.outputs.map((ref) => {
    const info = ev?.references.find((r) => r.ref === ref);
    const unit = result?.outputUnits[ref] ?? info?.unit ?? '';
    const vals = (result?.points ?? []).map((pt) => pt.outputs[ref]).filter((v) => v !== undefined && Number.isFinite(v));
    const maxAbs = vals.length ? Math.max(...vals.map(Math.abs)) : 0;
    let displayUnit: string | undefined;
    if (unit) {
      try {
        displayUnit = autoUnit(maxAbs, unit) || undefined;
      } catch {
        displayUnit = undefined;
      }
    } else if (/(dod|margin|fraction)/.test(ref) && maxAbs <= 2) displayUnit = '%';
    return { ref, label: info?.label ?? ref, unit, displayUnit };
  });
}

/* ---------------- result hook ---------------- */

function useTradeResult(study: TradeStudy | null, project: Project, ext: ExternalInputs, nonce: number) {
  const [state, setState] = useState<{ result: TradeResultExt | null; running: boolean; ms: number | null; error: string | null }>({
    result: null,
    running: false,
    ms: null,
    error: null,
  });
  const seq = useRef(0);
  useEffect(() => {
    if (!study) return setState({ result: null, running: false, ms: null, error: null });
    const id = ++seq.current;
    setState((s) => ({ ...s, running: true }));
    const t = setTimeout(() => {
      const t0 = performance.now();
      try {
        const result = runTradeStudy(project, ext, study);
        if (id === seq.current) setState({ result, running: false, ms: performance.now() - t0, error: null });
      } catch (e) {
        if (id === seq.current) setState({ result: null, running: false, ms: null, error: e instanceof Error ? e.message : String(e) });
      }
    }, 250);
    return () => clearTimeout(t);
  }, [study, project, ext, nonce]);
  return state;
}

/* ---------------- page ---------------- */

export function TradesPage() {
  const { project, evaluation, ext, evalError } = useDerived();
  const studies = project.tradeStudies ?? [];
  const [selId, setSelId] = useState<string | null>(studies[0]?.id ?? null);
  const [nonce, setNonce] = useState(0);
  const study = studies.find((s) => s.id === selId) ?? studies[0] ?? null;

  // project without trade studies, so editing a study doesn't re-run itself through the project dependency
  const evalProject = useMemo(() => ({ ...project, tradeStudies: undefined }), [project]);
  const stableProject = useStableProject(evalProject);
  const { result, running, ms, error } = useTradeResult(study, stableProject, ext, nonce);

  if (!evaluation) {
    return (
      <div className="page">
        <div className="page-header">
          <h1>Trade studies</h1>
        </div>
        <NotReady what="Project evaluation" error={evalError} />
      </div>
    );
  }

  function addStudy(s: TradeStudy) {
    update((p) => void (p.tradeStudies = [...(p.tradeStudies ?? []), s]));
    setSelId(s.id);
  }
  function newStudy() {
    const variable: TradeVariable = project.power.batteryCapacityWh ? { kind: 'config', path: 'power.batteryCapacityWh' } : project.parameters[0] ? { kind: 'parameter', slug: project.parameters[0].slug } : { kind: 'config', path: 'systemMarginPct' };
    addStudy({ id: uid('ts'), name: `Study ${studies.length + 1}`, variable, range: { ...defaultRange(project, ext, variable), steps: 21 }, outputs: ['power.dod', 'system.mass.total'] });
  }
  function exampleStudy() {
    addStudy({
      id: uid('ts'),
      name: 'Battery capacity sizing',
      variable: { kind: 'config', path: 'power.batteryCapacityWh' },
      range: { from: '10 Wh', to: '60 Wh', steps: 26 },
      outputs: ['power.dod', 'system.mass.total'],
    });
  }

  return (
    <div className="page trades">
      <div className="page-header">
        <div className="grow">
          <h1>Trade studies</h1>
          <div className="subtitle">Sweep one design variable and watch every budget and requirement respond. The green band is where all requirements pass.</div>
        </div>
        <button className="btn btn-primary" onClick={newStudy} data-testid="new-study">
          <Plus size={14} /> New study
        </button>
      </div>

      {studies.length === 0 ? (
        <div className="card">
          <EmptyState icon={<SlidersHorizontal size={20} />} title="No trade studies yet" action={
            <div className="row">
              <button className="btn btn-primary" onClick={exampleStudy} data-testid="example-study">
                <Sparkles size={14} /> Create example study
              </button>
              <button className="btn" onClick={newStudy}>
                <Plus size={14} /> Blank study
              </button>
            </div>
          }>
            A trade study varies one input — battery capacity, panel area, a parameter — over a range and records the outputs you pick, with every requirement re-checked at each point.
          </EmptyState>
        </div>
      ) : (
        <div className="ts-layout">
          <aside className="card ts-list">
            <div className="card-header">
              <h3>Studies</h3>
              <span className="muted small">{studies.length}</span>
            </div>
            <div className="ts-list-body">
              {studies.map((s) => (
                <button key={s.id} className={`ts-item ${study?.id === s.id ? 'active' : ''}`} onClick={() => setSelId(s.id)} data-testid="study-item">
                  <div className="ts-item-name">{s.name}</div>
                  <div className="ts-item-sub">
                    {variableLabel(project, s.variable)} · {s.range.from} → {s.range.to}
                  </div>
                </button>
              ))}
            </div>
            <div className="ts-list-foot">
              <button className="btn btn-sm btn-ghost" onClick={exampleStudy} data-testid="example-study">
                <Sparkles size={13} /> Example
              </button>
            </div>
          </aside>
          {study && (
            <div className="ts-main">
              <StudyEditor
                key={study.id}
                study={study}
                running={running}
                onRun={() => setNonce((n) => n + 1)}
                onDuplicate={() => addStudy({ ...structuredClone(study), id: uid('ts'), name: `${study.name} (copy)` })}
                onDelete={async () => {
                  if (!(await confirmDialog({ title: `Delete “${study.name}”?`, body: 'The study definition is removed. You can undo with ⌘Z.', confirmLabel: 'Delete', danger: true }))) return;
                  update((p) => void (p.tradeStudies = (p.tradeStudies ?? []).filter((x) => x.id !== study.id)));
                  setSelId(null);
                }}
              />
              <StudyResults study={study} result={result} running={running} ms={ms} error={error} project={stableProject} ext={ext} evaluation={evaluation} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Keep the same object while nothing but updatedAt changed (avoids re-running on no-op edits). */
function useStableProject(p: Project): Project {
  const ref = useRef(p);
  const { updatedAt: _a, ...rest } = p;
  const { updatedAt: _b, ...prevRest } = ref.current;
  const key = JSON.stringify(rest);
  const prevKey = useRef(JSON.stringify(prevRest));
  if (key !== prevKey.current) {
    prevKey.current = key;
    ref.current = p;
  }
  return ref.current;
}

/* ---------------- editor ---------------- */

function StudyEditor({ study, running, onRun, onDuplicate, onDelete }: { study: TradeStudy; running: boolean; onRun: () => void; onDuplicate: () => void; onDelete: () => void }) {
  const { project, ext } = useDerived();
  const setStudy = (fn: (s: TradeStudy) => void, key?: string) =>
    update((p) => {
      const s = p.tradeStudies?.find((x) => x.id === study.id);
      if (s) fn(s);
    }, key);
  const v = study.variable;
  const configs = availableConfig(project);
  const nonRoot = project.components.filter((c) => c.parentId !== null);
  const setVar = (nv: TradeVariable) =>
    setStudy((s) => {
      s.variable = nv;
      s.range = { ...defaultRange(project, ext, nv), steps: s.range.steps };
    });
  const cur = currentExpr(project, v);
  const [name, setName] = useState(study.name);
  useEffect(() => setName(study.name), [study.name]);

  return (
    <div className="card ts-editor">
      <div className="card-header">
        <input className="ts-name" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== study.name && setStudy((s) => void (s.name = name.trim()))} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} aria-label="Study name" data-testid="study-name" />
        <span className="spacer" />
        <button className="btn btn-sm btn-ghost btn-icon" onClick={onDuplicate} title="Duplicate" aria-label="Duplicate">
          <Copy size={14} />
        </button>
        <button className="btn btn-sm btn-ghost btn-icon btn-danger" onClick={onDelete} title="Delete" aria-label="Delete">
          <Trash2 size={14} />
        </button>
        <button className="btn btn-sm btn-primary" onClick={onRun} disabled={running} data-testid="run-study">
          {running ? <Loader2 size={13} className="spin" /> : <Play size={13} />} Run
        </button>
      </div>
      <div className="ts-editor-body">
        <div className="ts-col">
          <div className="ts-step">
            <span className="ts-step-n">1</span> Vary
          </div>
          <div className="btn-group ts-kinds">
            {(['config', 'parameter', 'componentValue'] as const).map((k) => (
              <button
                key={k}
                className={`btn btn-sm ${v.kind === k ? 'on' : ''}`}
                disabled={k === 'parameter' && project.parameters.length === 0}
                onClick={() => {
                  if (k === v.kind) return;
                  if (k === 'parameter' && project.parameters[0]) setVar({ kind: 'parameter', slug: project.parameters[0].slug });
                  else if (k === 'config' && configs[0]) setVar({ kind: 'config', path: configs[0].path });
                  else if (k === 'componentValue') {
                    const c = nonRoot.find((x) => x.values.mass?.expr) ?? nonRoot[0];
                    if (c) setVar({ kind: 'componentValue', componentId: c.id, property: 'mass' });
                  }
                }}
              >
                {k === 'config' ? 'Setting' : k === 'parameter' ? 'Parameter' : 'Component'}
              </button>
            ))}
          </div>
          {v.kind === 'config' && (
            <select className="select" value={v.path} onChange={(e) => setVar({ kind: 'config', path: e.target.value })} data-testid="study-variable" aria-label="Variable">
              {[...new Set(configs.map((c) => c.group))].map((g) => (
                <optgroup key={g} label={g}>
                  {configs
                    .filter((c) => c.group === g)
                    .map((c) => (
                      <option key={c.path} value={c.path}>
                        {c.label}
                      </option>
                    ))}
                </optgroup>
              ))}
              {!configs.some((c) => c.path === v.path) && <option value={v.path}>{v.path}</option>}
            </select>
          )}
          {v.kind === 'parameter' && (
            <select className="select" value={v.slug} onChange={(e) => setVar({ kind: 'parameter', slug: e.target.value })} data-testid="study-variable" aria-label="Parameter">
              {project.parameters.map((p) => (
                <option key={p.id} value={p.slug}>
                  {p.name} ({p.slug})
                </option>
              ))}
            </select>
          )}
          {v.kind === 'componentValue' && (
            <div className="ts-comp">
              <select className="select" value={v.componentId} onChange={(e) => setVar({ ...v, componentId: e.target.value })} aria-label="Component" data-testid="study-variable">
                {nonRoot.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <div className="row">
                <select className="select" value={v.property} onChange={(e) => setVar({ kind: 'componentValue', componentId: v.componentId, property: e.target.value })} aria-label="Property">
                  {project.properties.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                </select>
                {project.properties.find((p) => p.key === v.property)?.modeDependent && (
                  <select className="select" value={v.modeId ?? ''} onChange={(e) => setVar({ ...v, modeId: e.target.value || undefined })} aria-label="Mode">
                    <option value="">All modes</option>
                    {project.modes.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
          )}
          <div className="ts-current muted small">
            Current value: <code>{cur ?? '—'}</code>
          </div>
        </div>

        <div className="ts-col">
          <div className="ts-step">
            <span className="ts-step-n">2</span> Over the range
          </div>
          <div className="ts-range">
            <FormulaInput value={study.range.from} onCommit={(x) => setStudy((s) => void (s.range.from = x))} ariaLabel="Range from" testId="range-from" showResult={false} />
            <span className="muted">to</span>
            <FormulaInput value={study.range.to} onCommit={(x) => setStudy((s) => void (s.range.to = x))} ariaLabel="Range to" testId="range-to" showResult={false} />
          </div>
          <div className="row small">
            <label className="muted" htmlFor="ts-steps">
              Points
            </label>
            <input
              id="ts-steps"
              className="input mono ts-steps"
              type="number"
              min={2}
              max={200}
              defaultValue={study.range.steps}
              key={study.range.steps}
              onBlur={(e) => {
                const n = Math.round(Number(e.target.value));
                if (Number.isFinite(n) && n >= 2 && n <= 200 && n !== study.range.steps) setStudy((s) => void (s.range.steps = n));
              }}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
            />
            <InfoTip text="Points are spread evenly from the first to the last value. Each point re-evaluates the whole project and every requirement." />
          </div>
        </div>

        <div className="ts-col ts-col-wide">
          <div className="ts-step">
            <span className="ts-step-n">3</span> Record outputs
          </div>
          <div className="ts-chips">
            {study.outputs.map((o) => (
              <span key={o} className="ts-chip" data-testid="output-chip">
                <code>{o}</code>
                <button aria-label={`Remove ${o}`} onClick={() => setStudy((s) => void (s.outputs = s.outputs.filter((x) => x !== o)))}>
                  <X size={11} />
                </button>
              </span>
            ))}
            {study.outputs.length === 0 && <span className="muted small">No outputs yet — add a reference below.</span>}
          </div>
          <AddOutput onAdd={(ref) => !study.outputs.includes(ref) && setStudy((s) => void s.outputs.push(ref))} />
        </div>
      </div>
    </div>
  );
}

function AddOutput({ onAdd }: { onAdd: (ref: string) => void }) {
  const [k, setK] = useState(0);
  return (
    <div className="ts-add-output">
      <FormulaInput
        key={k}
        value=""
        placeholder="Type a reference, e.g. power.margin, data.margin, system.mass.total…"
        onCommit={(x) => {
          if (x.trim()) onAdd(x.trim());
          setK((n) => n + 1);
        }}
        ariaLabel="Add output"
        testId="add-output"
      />
    </div>
  );
}

/* ---------------- results ---------------- */

function StudyResults({
  study,
  result,
  running,
  ms,
  error,
  project,
  ext,
  evaluation,
}: {
  study: TradeStudy;
  result: TradeResultExt | null;
  running: boolean;
  ms: number | null;
  error: string | null;
  project: Project;
  ext: ExternalInputs;
  evaluation: Evaluation;
}) {
  const unit = rangeUnit(study);
  const label = variableLabel(project, study.variable);
  const series = useMemo(() => seriesFor(study, result, evaluation), [study, result, evaluation]);
  const current = useMemo(() => currentInUnit(project, ext, study.variable, unit), [project, ext, study.variable, unit]);
  const [solve, setSolve] = useState<{ res: SolveResult; key: string } | null>(null);
  const solveKey = JSON.stringify([study.variable, study.range]);
  const sol = solve && solve.key === solveKey ? solve.res : null;
  const pts = result?.points ?? [];
  const nFeasible = pts.filter(isFeasible).length;
  const fmtX = (x: number) => `${fmtNum(x, 4)}${unit ? ' ' + unit : ''}`;

  return (
    <>
      {error && <NotReady what="Trade study" error={error} />}
      {result && result.warnings.length > 0 && (
        <div className="callout warn">
          <AlertTriangle size={14} />
          <div>
            {result.warnings.map((w) => (
              <div key={w}>{w}</div>
            ))}
          </div>
        </div>
      )}

      <div className="ts-summary">
        <div className={`card card-pad ts-sum ${result?.feasibleMin !== undefined ? 'ok' : pts.length ? 'bad' : ''}`}>
          <div className="kpi-label">
            {result?.feasibleMin !== undefined ? <CircleCheck size={14} /> : <CircleX size={14} />} Feasible range
          </div>
          <div className="ts-sum-val num" data-testid="feasible-range">
            {result?.feasibleMin !== undefined ? (result.feasibleMin === result.feasibleMax ? fmtX(result.feasibleMin) : `${fmtX(result.feasibleMin)} – ${fmtX(result.feasibleMax!)}`) : pts.length ? 'None in range' : '—'}
          </div>
          <div className="kpi-sub">
            {nFeasible} of {pts.length} points pass every checked requirement
          </div>
        </div>
        <div className="card card-pad ts-sum">
          <div className="kpi-label">
            <TrendingUp size={14} /> Current design
          </div>
          <div className="ts-sum-val num">{current !== null ? fmtX(current) : '—'}</div>
          <div className="kpi-sub">{label}</div>
        </div>
        <div className="card card-pad ts-opt">
          <div className="kpi-label">
            <WandSparkles size={14} /> Optimise
          </div>
          <div className="small text-2">
            Find the smallest <strong>{label.toLowerCase()}</strong> in {study.range.from} – {study.range.to} that meets all requirements.
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            <button
              className="btn btn-sm"
              data-testid="optimise"
              onClick={() => {
                try {
                  setSolve({ res: solveMinimum(project, ext, study.variable, study.range), key: solveKey });
                } catch (e) {
                  setSolve({ res: { feasible: false, unit, iterations: 0, message: e instanceof Error ? e.message : String(e) }, key: solveKey });
                }
              }}
            >
              <WandSparkles size={13} /> Find minimum
            </button>
            {sol && (
              <div className={`ts-opt-res ${sol.feasible ? 'ok' : 'bad'}`} data-testid="optimise-result">
                {sol.feasible && sol.value !== undefined ? (
                  <>
                    <strong className="num">{fmtX(roundUp(sol.value))}</strong>
                    <button
                      className="btn btn-sm btn-primary"
                      data-testid="apply-optimum"
                      onClick={() => {
                        const lit = `${roundUp(sol.value!)}${sol.unit ? ' ' + sol.unit : ''}`;
                        try {
                          setVariable(useProjectStore.getState().project, study.variable, lit); // throws if it can't be set
                          useProjectStore.getState().update((p) => void Object.assign(p, setVariable(p, study.variable, lit)));
                          useUi.getState().toast(`Applied ${label} = ${lit}`);
                        } catch (e) {
                          useUi.getState().toast(`Could not apply: ${e instanceof Error ? e.message : String(e)}`, 'error');
                        }
                      }}
                    >
                      <Check size={13} /> Apply
                    </button>
                  </>
                ) : (
                  <span>{sol.message}</span>
                )}
              </div>
            )}
          </div>
          {sol?.feasible && <div className="tiny muted" style={{ marginTop: 4 }}>{sol.message} Rounded up to 3 significant figures.</div>}
        </div>
      </div>

      <div className="card ts-chart-card">
        <div className="card-header">
          <h3>Outputs vs {label.toLowerCase()}</h3>
          <span className="spacer" />
          <div className="chart-legend">
            <span>
              <span className="swatch tc-swatch-feasible" /> All requirements pass
            </span>
            <span>
              <span className="tc-swatch-bad" /> A requirement fails
            </span>
            <span>
              <span className="tc-swatch-current" /> Current
            </span>
          </div>
          <span className="muted tiny ts-ms">{running ? 'computing…' : ms !== null ? `${pts.length} points in ${Math.round(ms)} ms` : ''}</span>
        </div>
        <div className="card-body">
          {pts.length > 0 && series.length > 0 ? (
            <TradeChart result={result!} series={series} inputLabel={label} inputUnit={unit} currentInput={current} optimum={sol?.feasible ? (sol.value ?? null) : null} />
          ) : running ? (
            <div className="notready">
              <Loader2 size={15} className="spin" /> Running…
            </div>
          ) : (
            <div className="muted small">{series.length === 0 ? 'Add at least one output to chart.' : 'No points — check the range.'}</div>
          )}
        </div>
      </div>

      {pts.length > 0 && (
        <div className="card">
          <div className="card-header">
            <h3>Results</h3>
            <span className="muted small">{pts.length} points</span>
          </div>
          <div className="ts-table-wrap">
            <table className="tbl ts-table">
              <thead>
                <tr>
                  <th className="r">
                    {label}
                    {unit ? ` [${unit}]` : ''}
                  </th>
                  {series.map((s) => (
                    <th key={s.ref} className="r" title={s.ref}>
                      {s.label}
                    </th>
                  ))}
                  <th className="r">Pass</th>
                  <th className="r">Warn</th>
                  <th className="r">Fail</th>
                  <th className="c">Feasible</th>
                </tr>
              </thead>
              <tbody>
                {pts.map((p, i) => (
                  <tr key={i} data-testid="trade-row" className={isFeasible(p) ? 'ts-ok' : 'ts-bad'}>
                    <td className="r num">{fmtNum(p.input, 4)}</td>
                    {series.map((s) => (
                      <td key={s.ref} className="r num">
                        {p.outputs[s.ref] === undefined ? '—' : fmtQ(p.outputs[s.ref], s.unit, s.displayUnit)}
                      </td>
                    ))}
                    <td className="r num txt-pass">{p.pass}</td>
                    <td className={`r num ${p.warn ? 'txt-warn' : 'muted'}`}>{p.warn}</td>
                    <td className={`r num ${p.fail ? 'txt-fail' : 'muted'}`}>{p.fail}</td>
                    <td className="c">{isFeasible(p) ? <Check size={14} className="txt-pass" /> : p.fail ? <X size={14} className="txt-fail" /> : <span className="txt-warn" title="Some checks have no final result">open</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}

/** Round a solved minimum up to 3 significant figures so the applied value stays on the feasible side. */
function roundUp(v: number): number {
  if (v === 0 || !Number.isFinite(v)) return v;
  const mag = Math.pow(10, Math.floor(Math.log10(Math.abs(v))) - 2);
  return Number((Math.ceil(v / mag - 1e-9) * mag).toPrecision(3));
}
