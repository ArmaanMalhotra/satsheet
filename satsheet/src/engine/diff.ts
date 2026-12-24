/**
 * Baselines (frozen snapshots), project diffs with human-readable labels, and
 * before/after comparison of evaluations (impact reports).
 */
import type {
  Baseline,
  CheckStatus,
  Component,
  Evaluation,
  FieldChange,
  ImpactReport,
  MetricDelta,
  OrbitSummary,
  Project,
  ProjectDiff,
  RefInfo,
} from '../model/types';
import { slugify } from './slug';

/* ------------------------------------------------------------------ */
/* Baselines                                                           */
/* ------------------------------------------------------------------ */

function clone<T>(x: T): T {
  return typeof structuredClone === 'function' ? structuredClone(x) : JSON.parse(JSON.stringify(x));
}

/** Deep copy of a project without its own baselines/trade studies. */
export function snapshotProject(project: Project): Project {
  const { baselines: _b, tradeStudies: _t, ...rest } = project;
  void _b;
  void _t;
  return clone(rest) as Project;
}

export interface BaselineOptions {
  /** ISO timestamp; the engine never reads the clock. Default: project.updatedAt. */
  createdAt?: string;
  id?: string;
  /** Event times of the orbit analysis, so sim.* values of the baseline can be compared later. */
  timeline?: Baseline['timeline'];
}

/** Freeze the current project as a baseline (e.g. "PDR"). Does not modify the project. */
export function createBaseline(project: Project, name: string, note?: string, orbitSummary?: OrbitSummary | null, opts: BaselineOptions = {}): Baseline {
  const taken = new Set((project.baselines ?? []).map((b) => b.id));
  let id = opts.id;
  if (!id) {
    const base = `b_${slugify(name || 'baseline', [])}`;
    id = base;
    let n = 2;
    while (taken.has(id)) id = `${base}_${n++}`;
  }
  const b: Baseline = { id, name: name || 'Baseline', createdAt: opts.createdAt ?? project.updatedAt, snapshot: snapshotProject(project) };
  if (note) b.note = note;
  if (orbitSummary !== undefined) b.orbitSummary = orbitSummary ? clone(orbitSummary) : null;
  if (opts.timeline) b.timeline = clone(opts.timeline);
  return b;
}

/** Return a copy of the project with the baseline appended. */
export function addBaseline(project: Project, baseline: Baseline): Project {
  return { ...project, baselines: [...(project.baselines ?? []), baseline] };
}

/* ------------------------------------------------------------------ */
/* Project diff                                                        */
/* ------------------------------------------------------------------ */

function show(v: unknown): string {
  if (v === undefined || v === null || v === '') return '—';
  if (typeof v === 'number') return Number.isFinite(v) ? String(Number(v.toPrecision(10))) : String(v);
  if (typeof v === 'string') return v;
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  return JSON.stringify(v);
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function change(out: FieldChange[], path: string, label: string, a: unknown, b: unknown) {
  if (!same(a, b)) out.push({ path, label, before: show(a), after: show(b) });
}

const ELEMENT_LABELS: Record<string, [string, string]> = {
  altitudeKm: ['Orbit altitude', 'km'],
  eccentricity: ['Orbit eccentricity', ''],
  inclinationDeg: ['Orbit inclination', '°'],
  raanDeg: ['Orbit RAAN', '°'],
  argPerigeeDeg: ['Orbit argument of perigee', '°'],
  meanAnomalyDeg: ['Orbit mean anomaly', '°'],
  epoch: ['Orbit epoch', ''],
  ssoLtanHours: ['Orbit LTAN', 'h'],
};

function withUnit(v: unknown, unit: string): unknown {
  if (v === undefined || v === null) return v;
  return unit ? `${show(v)}${unit === '°' ? '°' : ' ' + unit}` : v;
}

const xyz = (v: { x?: string; y?: string; z?: string } | undefined) => (v && (v.x || v.y || v.z) ? [v.x, v.y, v.z].map((s) => s || '?').join(' × ') : undefined);
const at = (v: { x?: string; y?: string; z?: string } | undefined) => (v && (v.x || v.y || v.z) ? `(${[v.x, v.y, v.z].map((s) => s || '?').join(', ')})` : undefined);

function diffLayout(out: FieldChange[], nm: string, a: Component['layout'], b: Component['layout']) {
  if (same(a, b)) return;
  change(out, 'layout.scope', `${nm} · placed as assembly`, a?.scope === 'assembly', b?.scope === 'assembly');
  change(out, 'layout.arrangement', `${nm} · units placed`, a?.arrangement === 'together' ? 'together' : 'one by one', b?.arrangement === 'together' ? 'together' : 'one by one');
  for (const [state, suffix, x, y] of [['', '', a, b], ['deployed.', ' (deployed)', a?.deployed, b?.deployed]] as const) {
    change(out, `layout.${state}shape`, `${nm} · shape${suffix}`, x?.shape, y?.shape);
    change(out, `layout.${state}size`, `${nm} · size${suffix}`, xyz(x?.size), xyz(y?.size));
    for (const k of ['xx', 'yy', 'zz', 'xy', 'xz', 'yz'] as const) change(out, `layout.${state}inertia.${k}`, `${nm} · I${k}${suffix}`, x?.inertia?.[k], y?.inertia?.[k]);
    const n = Math.max(x?.placements?.length ?? 0, y?.placements?.length ?? 0);
    for (let i = 0; i < n; i++) change(out, `layout.${state}placements.${i}`, `${nm} · position${n > 1 ? ` #${i + 1}` : ''}${suffix}`, at(x?.placements?.[i]), at(y?.placements?.[i]));
  }
}

function diffComponent(a: Component, b: Component, pa: Project, pb: Project): FieldChange[] {
  const out: FieldChange[] = [];
  const nm = b.name || a.name;
  const compName = (p: Project, id: string | null) => (id === null ? '(root)' : p.components.find((c) => c.id === id)?.name ?? id);
  change(out, 'name', `${a.name} · name`, a.name, b.name);
  change(out, 'slug', `${nm} · identifier`, a.slug, b.slug);
  if (!same(a.parentId, b.parentId)) out.push({ path: 'parentId', label: `${nm} · moved`, before: compName(pa, a.parentId), after: compName(pb, b.parentId) });
  change(out, 'quantity', `${nm} · quantity`, a.quantity, b.quantity);
  change(out, 'maturity', `${nm} · maturity`, a.maturity, b.maturity);
  change(out, 'kind', `${nm} · kind`, a.kind, b.kind);
  change(out, 'partNumber', `${nm} · part number`, a.partNumber, b.partNumber);
  change(out, 'supplier', `${nm} · supplier`, a.supplier, b.supplier);
  change(out, 'notes', `${nm} · notes`, a.notes, b.notes);
  change(out, 'catalogId', `${nm} · catalogue item`, a.catalogId, b.catalogId);
  change(out, 'thermal.opMinC', `${nm} · min operating temperature`, withUnit(a.thermal?.opMinC, '°C'), withUnit(b.thermal?.opMinC, '°C'));
  change(out, 'thermal.opMaxC', `${nm} · max operating temperature`, withUnit(a.thermal?.opMaxC, '°C'), withUnit(b.thermal?.opMaxC, '°C'));
  diffLayout(out, nm, a.layout, b.layout);
  const modeName = (id: string) => pb.modes.find((m) => m.id === id)?.name ?? pa.modes.find((m) => m.id === id)?.name ?? id;
  const keys = new Set([...Object.keys(a.values ?? {}), ...Object.keys(b.values ?? {})]);
  for (const k of keys) {
    const va = a.values?.[k];
    const vb = b.values?.[k];
    const label = pb.properties.find((p) => p.key === k)?.label.toLowerCase() ?? k;
    change(out, `values.${k}.expr`, `${nm} · ${label}`, va?.expr, vb?.expr);
    const modes = new Set([...Object.keys(va?.byMode ?? {}), ...Object.keys(vb?.byMode ?? {})]);
    for (const m of modes) change(out, `values.${k}.byMode.${m}`, `${nm} · ${label} (${modeName(m)})`, va?.byMode?.[m], vb?.byMode?.[m]);
    change(out, `values.${k}.marginPct`, `${nm} · ${label} margin override`, withUnit(va?.marginPct, '%'), withUnit(vb?.marginPct, '%'));
  }
  return out;
}

function diffById<T extends { id: string }>(
  a: T[] | undefined,
  b: T[] | undefined,
  name: (x: T) => string,
  fields: (x: T, y: T, out: FieldChange[], n: string) => void,
  kind: string,
  out: FieldChange[],
) {
  const ma = new Map((a ?? []).map((x) => [x.id, x]));
  const mb = new Map((b ?? []).map((x) => [x.id, x]));
  for (const [id, x] of ma) if (!mb.has(id)) out.push({ path: `${kind}.${id}`, label: `${kind} removed: ${name(x)}`, before: name(x), after: '—' });
  for (const [id, y] of mb) if (!ma.has(id)) out.push({ path: `${kind}.${id}`, label: `${kind} added: ${name(y)}`, before: '—', after: name(y) });
  for (const [id, x] of ma) {
    const y = mb.get(id);
    if (y) fields(x, y, out, name(y));
  }
}

function genericFields<T extends object>(prefix: string, keys: (keyof T)[] | null) {
  return (x: T, y: T, out: FieldChange[], n: string) => {
    const ks = keys ?? (Array.from(new Set([...Object.keys(x), ...Object.keys(y)])) as (keyof T)[]);
    for (const k of ks) {
      if (k === 'id') continue;
      change(out, `${prefix}.${String(k)}`, `${n} · ${String(k)}`, x[k], y[k]);
    }
  };
}

/** Field-by-field differences between two projects, with human labels ("Battery · mass: 310 g → 350 g"). */
export function diffProjects(a: Project, b: Project): ProjectDiff {
  const d: ProjectDiff = {
    components: { added: [], removed: [], changed: [] },
    parameters: [],
    modes: [],
    orbit: [],
    links: [],
    requirements: [],
    other: [],
  };
  const ca = new Map(a.components.map((c) => [c.id, c]));
  const cb = new Map(b.components.map((c) => [c.id, c]));
  for (const [id, c] of ca) if (!cb.has(id)) d.components.removed.push({ id, name: c.name });
  for (const [id, c] of cb) if (!ca.has(id)) d.components.added.push({ id, name: c.name });
  for (const [id, c] of ca) {
    const c2 = cb.get(id);
    if (!c2) continue;
    const changes = diffComponent(c, c2, a, b);
    if (changes.length) d.components.changed.push({ id, name: c2.name, changes });
  }

  diffById(a.parameters, b.parameters, (p) => p.slug, (x, y, out, n) => {
    change(out, `parameters.${y.id}.expr`, n, x.expr, y.expr);
    change(out, `parameters.${y.id}.name`, `${n} · name`, x.name, y.name);
    change(out, `parameters.${y.id}.slug`, `${x.slug} · identifier`, x.slug, y.slug);
    change(out, `parameters.${y.id}.notes`, `${n} · notes`, x.notes, y.notes);
  }, 'Parameter', d.parameters);

  diffById(a.modes, b.modes, (m) => m.name, (x, y, out, n) => {
    change(out, `modes.${y.id}.name`, `Mode ${x.name} · name`, x.name, y.name);
    change(out, `modes.${y.id}.slug`, `Mode ${n} · identifier`, x.slug, y.slug);
    const duty = (m: typeof x) => (m.duty ? `${m.duty.kind}${m.duty.value !== undefined ? ' ' + m.duty.value : ''}${m.duty.duringTargets ? ' (simulated during target access)' : ''}` : '—');
    change(out, `modes.${y.id}.duty`, `Mode ${n} · duty`, duty(x), duty(y));
    change(out, `modes.${y.id}.description`, `Mode ${n} · description`, x.description, y.description);
  }, 'Mode', d.modes);

  // Orbit
  const oa = a.orbit;
  const ob = b.orbit;
  change(d.orbit, 'orbit.source', 'Orbit source', oa?.source, ob?.source);
  const ea = oa?.elements;
  const eb = ob?.elements;
  for (const [k, [label, unit]] of Object.entries(ELEMENT_LABELS)) {
    change(d.orbit, `orbit.elements.${k}`, label, withUnit((ea as Record<string, unknown> | undefined)?.[k], unit), withUnit((eb as Record<string, unknown> | undefined)?.[k], unit));
  }
  change(d.orbit, 'orbit.tle', 'Orbit TLE', oa?.tle ? `${oa.tle.line1} / ${oa.tle.line2}` : undefined, ob?.tle ? `${ob.tle.line1} / ${ob.tle.line2}` : undefined);
  for (const k of new Set([...Object.keys(oa?.omm ?? {}), ...Object.keys(ob?.omm ?? {})])) change(d.orbit, `orbit.omm.${k}`, `Orbit data ${k}`, (oa?.omm as Record<string, unknown> | undefined)?.[k], (ob?.omm as Record<string, unknown> | undefined)?.[k]);
  change(d.orbit, 'orbit.noradId', 'NORAD id', oa?.noradId, ob?.noradId);
  for (const k of ['startUtc', 'durationDays', 'missionDays', 'shadowModel'] as const) {
    change(d.orbit, `orbit.analysis.${k}`, `Orbit analysis ${k}`, oa?.analysis?.[k], ob?.analysis?.[k]);
  }
  diffById(a.groundStations, b.groundStations, (g) => g.name, genericFields('groundStations', ['name', 'latDeg', 'lonDeg', 'altM', 'minElevationDeg', 'useForData']), 'Ground station', d.orbit);
  diffById(a.targets, b.targets, (t) => t.name, genericFields('targets', null), 'Target', d.orbit);

  diffById(a.links, b.links, (l) => l.name, genericFields('links', null), 'Link', d.links);

  diffById(a.requirements, b.requirements, (r) => r.identifier, (x, y, out, n) => {
    change(out, `requirements.${y.id}.title`, `${n} · title`, x.title, y.title);
    change(out, `requirements.${y.id}.text`, `${n} · text`, x.text, y.text);
    change(out, `requirements.${y.id}.status`, `${n} · status`, x.status, y.status);
    const chk = (r: typeof x) => (r.check ? `${r.check.left} ${r.check.op} ${r.check.right}` : undefined);
    change(out, `requirements.${y.id}.check`, `${n} · check`, chk(x), chk(y));
    change(out, `requirements.${y.id}.identifier`, `${x.identifier} · identifier`, x.identifier, y.identifier);
    change(out, `requirements.${y.id}.verification`, `${n} · methods`, x.verification.join(', '), y.verification.join(', '));
    const recs = (r: typeof x) => (r.records ?? []).map((q) => [q.method, q.result, q.measured, q.evidence, q.date].filter(Boolean).join(' ')).join('; ');
    change(out, `requirements.${y.id}.records`, `${n} · results`, recs(x), recs(y));
    change(out, `requirements.${y.id}.waiver`, `${n} · waiver`, x.waiver && `${x.waiver.reference}, ${x.waiver.approvedBy}`, y.waiver && `${y.waiver.reference}, ${y.waiver.approvedBy}`);
    change(out, `requirements.${y.id}.source`, `${n} · source`, x.source && [x.source.document, x.source.clause].filter(Boolean).join(', '), y.source && [y.source.document, y.source.clause].filter(Boolean).join(', '));
  }, 'Requirement', d.requirements);

  // Other settings
  const o = d.other;
  change(o, 'name', 'Project name', a.name, b.name);
  change(o, 'marginPolicy', 'Margin policy', a.marginPolicy, b.marginPolicy);
  change(o, 'systemMarginPct', 'System margin', withUnit(a.systemMarginPct, '%'), withUnit(b.systemMarginPct, '%'));
  diffById(
    a.properties.map((p) => ({ ...p, id: p.key })),
    b.properties.map((p) => ({ ...p, id: p.key })),
    (p) => p.label,
    genericFields('properties', null),
    'Property',
    o,
  );
  const flat = (prefix: string, label: string, x: Record<string, unknown> | undefined, y: Record<string, unknown> | undefined) => {
    const keys = new Set([...Object.keys(x ?? {}), ...Object.keys(y ?? {})]);
    for (const k of keys) {
      const vx = x?.[k];
      const vy = y?.[k];
      if ((vx && typeof vx === 'object') || (vy && typeof vy === 'object')) flat(`${prefix}.${k}`, `${label} ${k}`, vx as Record<string, unknown>, vy as Record<string, unknown>);
      else change(o, `${prefix}.${k}`, `${label} ${k}`, vx, vy);
    }
  };
  flat('power', 'Power ·', a.power as unknown as Record<string, unknown>, b.power as unknown as Record<string, unknown>);
  flat('data', 'Data ·', a.data as unknown as Record<string, unknown>, b.data as unknown as Record<string, unknown>);
  flat('thermal', 'Thermal ·', a.thermal as unknown as Record<string, unknown>, b.thermal as unknown as Record<string, unknown>);
  flat('lifetime', 'Lifetime ·', a.lifetime as unknown as Record<string, unknown>, b.lifetime as unknown as Record<string, unknown>);
  flat('payload', 'Imaging payload ·', a.payload as unknown as Record<string, unknown>, b.payload as unknown as Record<string, unknown>);
  flat('propulsion', 'Propulsion ·', a.propulsion as unknown as Record<string, unknown>, b.propulsion as unknown as Record<string, unknown>);
  flat('adcs', 'Mass & pointing ·', a.adcs as unknown as Record<string, unknown>, b.adcs as unknown as Record<string, unknown>);
  flat('regulatory', 'Licensing ·', a.regulatory as unknown as Record<string, unknown>, b.regulatory as unknown as Record<string, unknown>);
  flat('launch', 'Launch ·', a.launch as unknown as Record<string, unknown>, b.launch as unknown as Record<string, unknown>);
  flat('constellation', 'Constellation ·', a.constellation as unknown as Record<string, unknown>, b.constellation as unknown as Record<string, unknown>);
  return d;
}

/** Total number of changes in a diff. */
export function countChanges(d: ProjectDiff): number {
  return (
    d.components.added.length +
    d.components.removed.length +
    d.components.changed.reduce((s, c) => s + c.changes.length, 0) +
    d.parameters.length +
    d.modes.length +
    d.orbit.length +
    d.links.length +
    d.requirements.length +
    d.other.length
  );
}

/* ------------------------------------------------------------------ */
/* Evaluation comparison                                               */
/* ------------------------------------------------------------------ */

const KEY_METRIC_REFS = [
  'system.mass',
  'system.mass.mev',
  'system.mass.total',
  'power.margin',
  'power.energy_balance',
  'power.dod',
  'power.avg_load',
  'power.required_generation',
  'data.margin',
  'data.generated_per_day',
  'data.capacity_per_day',
  'sim.min_soc',
  'sim.data_latency_max',
  'thermal.hot_case',
  'thermal.cold_case',
  'thermal.heater_required',
  'orbit.lifetime',
  'deltav.total_with_margin',
  'deltav.propellant_margin',
  'payload.gsd',
  'payload.swath',
  'payload.rate',
  'cg.offset',
  'cg.mass_without_position',
  'inertia.max',
  'adcs.wheel_momentum_margin',
  'adcs.torquer_dipole_margin',
  'adcs.pointing_error',
];

const REL_TOL = 1e-9;

function delta(a: RefInfo, b: RefInfo): MetricDelta {
  const d = b.si - a.si;
  const m: MetricDelta = {
    ref: b.ref,
    label: b.label,
    unit: b.unit,
    before: a.si,
    after: b.si,
    delta: d,
    // Temperatures: % of kelvin is meaningless, so deltaPct is 0 and `delta` (K) is the change.
    deltaPct: b.unit === 'K' ? 0 : a.si !== 0 ? (d / Math.abs(a.si)) * 100 : 0,
  };
  if (b.displayUnit) m.displayUnit = b.displayUnit;
  return m;
}

function changed(a: number, b: number): boolean {
  return Math.abs(b - a) > REL_TOL * Math.max(Math.abs(a), Math.abs(b)) && Math.abs(b - a) > 1e-15;
}

/**
 * Compare two evaluations of (versions of) the same project.
 * `project` (the "after" project, optional) supplies requirement identifiers/titles.
 */
export function compareEvaluations(before: Evaluation, after: Evaluation, project?: Project, beforeProject?: Project): ImpactReport {
  const ra = new Map(before.references.filter((r) => Number.isFinite(r.si)).map((r) => [r.ref, r]));
  const rb = new Map(after.references.filter((r) => Number.isFinite(r.si)).map((r) => [r.ref, r]));
  const metrics: MetricDelta[] = [];
  const metricRefs = [...KEY_METRIC_REFS];
  for (const r of rb.keys()) if (/^link\.[a-z0-9_]+\.margin$/.test(r)) metricRefs.push(r);
  for (const ref of metricRefs) {
    const a = ra.get(ref);
    const b = rb.get(ref);
    if (a && b) metrics.push(delta(a, b));
  }
  const changedRefs: MetricDelta[] = [];
  for (const [ref, b] of rb) {
    const a = ra.get(ref);
    if (a && changed(a.si, b.si)) changedRefs.push(delta(a, b));
  }
  const reqInfo = new Map<string, { identifier: string; title: string }>();
  for (const p of [beforeProject, project]) for (const r of p?.requirements ?? []) reqInfo.set(r.id, { identifier: r.identifier, title: r.title });
  const requirementChanges: ImpactReport['requirementChanges'] = [];
  const ids = new Set([...Object.keys(before.requirements), ...Object.keys(after.requirements)]);
  for (const id of ids) {
    const a = before.requirements[id];
    const b = after.requirements[id];
    const sa: CheckStatus = a?.status ?? 'unchecked';
    const sb: CheckStatus = b?.status ?? 'unchecked';
    if (sa === sb) continue;
    const info = reqInfo.get(id) ?? { identifier: id, title: '' };
    const rc: ImpactReport['requirementChanges'][number] = { requirementId: id, identifier: info.identifier, title: info.title, before: sa, after: sb };
    if (a?.marginPct !== undefined && Number.isFinite(a.marginPct)) rc.beforeMarginPct = a.marginPct;
    if (b?.marginPct !== undefined && Number.isFinite(b.marginPct)) rc.afterMarginPct = b.marginPct;
    requirementChanges.push(rc);
  }
  return { metrics, changedRefs, requirementChanges };
}
