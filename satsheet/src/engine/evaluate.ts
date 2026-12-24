/**
 * Project evaluation: dependency-graph resolution of parameters, component values,
 * roll-ups with maturity margins, power & data budgets and requirement checks.
 *
 * Implementation: a lazy, memoised resolver. Every value is a node with a string key;
 * nodes are computed on first use and cached. An "in progress" stack detects cycles,
 * which are reported with their full path (a → b → a). This evaluates everything in a
 * valid topological order without building the graph explicitly.
 *
 * Error policy (numbers must be trustworthy):
 *  - An expression error (syntax, unknown unit/reference, dimension mismatch) is an
 *    "origin" error and is listed in Evaluation.errors.
 *  - A roll-up whose subtree contains an error still shows the partial sum, but any
 *    formula or requirement that REFERENCES it gets an error ("… is incomplete").
 *  - Requirements depending on erroneous values show status 'error', never pass/fail.
 */
import type {
  Component,
  ComponentEval,
  DataBudget,
  Evaluation,
  ExternalInputs,
  LinkBudgetInput,
  LinkResult,
  MassBudget,
  MassBudgetRow,
  Mode,
  OrbitSummary,
  ParamEval,
  PowerBudget,
  Project,
  PropEval,
  PropertyDef,
  RefInfo,
  ThermalBudget,
  DeltaVBudget,
  LifetimeResult,
  PayloadBudget,
  Requirement,
  RequirementEval,
} from '../model/types';
import { evalNode, ExprError, collectRefs, parseExpression, type Node, type Quantity } from './expr';
import { policyTable } from './margins';
import { allocateModes, computePowerBudget, solarArrayOutputW, type Allocation, type ModeLoad } from './power';
import { computeThermal } from './thermal';
import { SIM_REFS, simInputs, simulate, type SimEvaluation } from '../sim';
import { estimateLifetime } from '../orbit/lifetime';
import { computeDeltaVBudget, type ResolvedManeuver } from '../orbit/deltav';
import { pfdMarginDb, REGULATORY_ORBIT_REFS } from '../regulatory/bridge';
import { computePayload } from '../payload/compute';
import { PAYLOAD_REFS } from '../payload/refs';
import { adcsNode, adcsReferences, isAdcsPath, lookupAdcs, massPropsNode } from '../adcs/node';
import {
  describeDim,
  dimEq,
  DIMLESS,
  DIMS,
  formatQuantity,
  isDimless,
  JULIAN_YEAR_S,
  parseUnit,
  unitStringOf,
  type Dim,
} from './units';

/* ------------------------------------------------------------------ */
/* Errors                                                              */
/* ------------------------------------------------------------------ */

export class EngineError extends Error {}
/** The referenced value has an error (not this expression's fault). */
export class DepError extends EngineError {
  constructor(message: string, public rootMsg: string) {
    super(message);
  }
}
/** The reference itself is invalid (unknown name, malformed path). Origin error. */
export class RefError extends EngineError {}
export class CycleError extends EngineError {
  constructor(message: string, public keys: string[]) {
    super(message);
  }
}

/** Message shown next to the item itself (includes which reference failed). */
/** What a new blank project starts with (src/samples). */
const STARTER_ARRAY = '10 W';
const STARTER_BATTERY = '20 Wh';

function itemMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function rootMessage(e: unknown): string {
  if (e instanceof DepError) return e.rootMsg;
  if (e instanceof Error) return e.message;
  return String(e);
}

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

export const RESERVED_FIRST_SEGMENTS = ['system', 'orbit', 'power', 'data', 'link', 'thermal', 'lifetime', 'deltav', 'sim'];
const FIELDS = new Set(['cbe', 'mev', 'own', 'margin']);
const SYSTEM_FIELDS = new Set(['cbe', 'mev', 'total', 'margin']);
const SLUG_RE = /^[a-z][a-z0-9_]*$/;
const SYSTEM_MARGIN_PROPS = new Set(['mass', 'power']);

/** Default orbit used for the power budget when no orbit results are available. */
const MU_EARTH_KM3S2 = 398600.4418;
const R_EARTH_KM = 6378.137;
function defaultOrbit(): OrbitSummary {
  const a = R_EARTH_KM + 500;
  const T = (2 * Math.PI * Math.sqrt((a * a * a) / MU_EARTH_KM3S2)) / 60;
  const fe = Math.asin(R_EARTH_KM / a) / Math.PI; // β = 0, cylindrical shadow
  return {
    periodMin: T,
    altitudeKm: 500,
    inclinationDeg: 51.6,
    eclipseFractionMax: fe,
    eclipseFractionMean: fe,
    eclipseFractionMin: fe,
    eclipseDurationMaxMin: fe * T,
    betaMinDeg: 0,
    betaMaxDeg: 0,
    noEclipseDays: 0,
    contactMinPerDay: 0,
    passesPerDay: 0,
    maxGapHours: 0,
    model: 'Default 500 km circular orbit, β = 0°, cylindrical shadow (no orbit results available)',
  };
}

const DEG = Math.PI / 180;

/** Orbit references: name → [getter (SI), dimension, display unit, label]. */
const ORBIT_REFS: Record<string, [(o: OrbitSummary) => number, Dim, string, string]> = {
  period: [(o) => o.periodMin * 60, DIMS.time, 'min', 'Orbital period'],
  altitude: [(o) => o.altitudeKm * 1000, DIMS.length, 'km', 'Mean altitude'],
  inclination: [(o) => o.inclinationDeg * DEG, DIMLESS, 'deg', 'Inclination'],
  eclipse_fraction_max: [(o) => o.eclipseFractionMax, DIMLESS, '%', 'Eclipse fraction (max)'],
  eclipse_fraction_mean: [(o) => o.eclipseFractionMean, DIMLESS, '%', 'Eclipse fraction (mean)'],
  eclipse_fraction_min: [(o) => o.eclipseFractionMin, DIMLESS, '%', 'Eclipse fraction (min)'],
  eclipse_duration_max: [(o) => o.eclipseDurationMaxMin * 60, DIMS.time, 'min', 'Longest eclipse'],
  beta_max: [(o) => o.betaMaxDeg * DEG, DIMLESS, 'deg', 'Beta angle (max)'],
  beta_min: [(o) => o.betaMinDeg * DEG, DIMLESS, 'deg', 'Beta angle (min)'],
  no_eclipse_days: [(o) => o.noEclipseDays, DIMLESS, '', 'Days without eclipse'],
  contact_per_day: [(o) => o.contactMinPerDay * 60, DIMS.time, 'min', 'Contact time per day'],
  passes_per_day: [(o) => o.passesPerDay, DIMLESS, '', 'Passes per day'],
  max_gap: [(o) => o.maxGapHours * 3600, DIMS.time, 'h', 'Longest gap between contacts'],
};

const LINK_REFS: Record<string, [(r: LinkResult, i: LinkBudgetInput | undefined) => number, Dim, string, string]> = {
  margin: [(r) => r.marginDb, DIMLESS, 'dB', 'Link margin'],
  ebn0: [(r) => r.ebn0Db, DIMLESS, 'dB', 'Eb/N0'],
  eirp: [(r) => r.eirpDbw, DIMLESS, 'dB', 'EIRP (dBW)'],
  cn0: [(r) => r.cn0DbHz, DIMLESS, 'dB', 'C/N0 (dBHz)'],
  fspl: [(r) => r.fsplDb, DIMLESS, 'dB', 'Free-space path loss'],
  g_over_t: [(r) => r.gOverTDbK, DIMLESS, 'dB', 'G/T (dB/K)'],
  slant_range: [(r) => r.slantRangeKm * 1000, DIMS.length, 'km', 'Slant range'],
  data_rate: [(r, i) => i?.dataRateBps ?? NaN, DIMS.dataRate, 'kbit/s', 'Data rate'],
};

/* ------------------------------------------------------------------ */
/* Context                                                             */
/* ------------------------------------------------------------------ */

interface Total {
  cbe: number;
  mev: number;
  error?: string; // subtree contains errors (partial sum)
}

type CacheEntry = { ok: true; val: unknown } | { ok: false; err: EngineError };

interface PowerNode {
  budget: PowerBudget;
  errors: string[];
}
interface DataNode {
  budget: DataBudget;
  errors: string[];
}
interface ThermalNode {
  budget: ThermalBudget;
  errors: string[];
}
interface LifetimeNode {
  result: LifetimeResult;
  errors: string[];
}
interface DeltaVNode {
  budget: DeltaVBudget;
  errors: string[];
}
const VELOCITY: Dim = Object.freeze([0, 1, -1, 0, 0, 0, 0, 0]);
const AREAL_DENSITY: Dim = Object.freeze([1, -2, 0, 0, 0, 0, 0, 0]);

interface ResolvedRef {
  q: Quantity;
  displayUnit?: string;
}

/** Built-in component values where a negative number is always a mistake. */
const NON_NEGATIVE = new Set(['mass', 'power', 'data_rate', 'volume']);

export class EngineContext {
  readonly project: Project;
  readonly ext: ExternalInputs;
  readonly props = new Map<string, PropertyDef>();
  readonly propDims = new Map<string, Dim>();
  readonly compById = new Map<string, Component>();
  readonly compBySlug = new Map<string, Component>();
  readonly children = new Map<string, Component[]>();
  readonly paramBySlug = new Map<string, Project['parameters'][number]>();
  readonly modeBySlug = new Map<string, Mode>();
  readonly linkResultBySlug = new Map<string, LinkResult>();
  readonly linkInputBySlug = new Map<string, LinkBudgetInput>();
  readonly root: Component | null = null;
  readonly reachable: Component[] = []; // depth-first from root
  readonly depth = new Map<string, number>();
  readonly structuralErrors: { where: string; message: string }[] = [];
  readonly sysMargin: number;
  private cache = new Map<string, CacheEntry>();
  private stack: string[] = [];
  private labels = new Map<string, string>();
  private policy: Record<string, number>;

  constructor(project: Project, ext: ExternalInputs) {
    this.project = project;
    this.ext = ext ?? {};
    this.sysMargin = Number.isFinite(project.systemMarginPct) ? project.systemMarginPct / 100 : 0;
    this.policy = policyTable(project.marginPolicy);
    const se = this.structuralErrors;

    for (const p of project.properties ?? []) {
      if (this.props.has(p.key)) se.push({ where: `Property ${p.key}`, message: `Duplicate property key "${p.key}"` });
      this.props.set(p.key, p);
      try {
        this.propDims.set(p.key, parseUnit(p.unit ?? '').dim);
      } catch (e) {
        se.push({ where: `Property ${p.label}`, message: `Invalid unit "${p.unit}": ${rootMessage(e)}` });
        this.propDims.set(p.key, DIMLESS);
      }
    }

    // Namespaces
    const nsTaken = new Map<string, string>();
    const claim = (slug: string, what: string) => {
      if (!SLUG_RE.test(slug)) se.push({ where: what, message: `Invalid identifier "${slug}" (use lowercase letters, digits and _; start with a letter)` });
      if (RESERVED_FIRST_SEGMENTS.includes(slug)) se.push({ where: what, message: `"${slug}" is a reserved word and cannot be used as an identifier` });
      const prev = nsTaken.get(slug);
      if (prev) se.push({ where: what, message: `Identifier "${slug}" is already used by ${prev}` });
      else nsTaken.set(slug, what);
    };
    for (const c of project.components ?? []) {
      this.compById.set(c.id, c);
      claim(c.slug, `Component "${c.name}"`);
      if (!this.compBySlug.has(c.slug)) this.compBySlug.set(c.slug, c);
    }
    for (const p of project.parameters ?? []) {
      claim(p.slug, `Parameter "${p.name}"`);
      if (!this.paramBySlug.has(p.slug)) this.paramBySlug.set(p.slug, p);
    }
    const reservedModeSlugs = new Set([...FIELDS, ...SYSTEM_FIELDS, ...POWER_SCENARIO_KEYS, 'load', 'dod', 'fraction']);
    for (const m of project.modes ?? []) {
      if (!SLUG_RE.test(m.slug)) se.push({ where: `Mode "${m.name}"`, message: `Invalid identifier "${m.slug}"` });
      if (reservedModeSlugs.has(m.slug)) se.push({ where: `Mode "${m.name}"`, message: `"${m.slug}" is a reserved word and cannot be a mode identifier` });
      if (this.modeBySlug.has(m.slug)) se.push({ where: `Mode "${m.name}"`, message: `Duplicate mode identifier "${m.slug}"` });
      else this.modeBySlug.set(m.slug, m);
    }
    for (const l of project.links ?? []) {
      if (this.linkInputBySlug.has(l.slug)) se.push({ where: `Link "${l.name}"`, message: `Duplicate link identifier "${l.slug}"` });
      else this.linkInputBySlug.set(l.slug, l);
    }
    for (const r of this.ext.links ?? []) this.linkResultBySlug.set(r.slug, r);

    // Tree
    const roots = (project.components ?? []).filter((c) => c.parentId === null || c.parentId === undefined);
    if (roots.length === 0) se.push({ where: 'Product tree', message: 'The product tree has no root component' });
    if (roots.length > 1) se.push({ where: 'Product tree', message: `The product tree has ${roots.length} root components; only "${roots[0].name}" is used` });
    this.root = roots[0] ?? null;
    for (const c of project.components ?? []) {
      if (c.parentId === null || c.parentId === undefined) continue;
      const arr = this.children.get(c.parentId);
      if (arr) arr.push(c);
      else this.children.set(c.parentId, [c]);
    }
    for (const arr of this.children.values()) arr.sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
    if (this.root) {
      const seen = new Set<string>();
      const visit = (c: Component, dep: number) => {
        if (seen.has(c.id)) return;
        seen.add(c.id);
        this.reachable.push(c);
        this.depth.set(c.id, dep);
        for (const k of this.children.get(c.id) ?? []) visit(k, dep + 1);
      };
      visit(this.root, 0);
      for (const c of project.components ?? []) {
        if (!seen.has(c.id) && c !== this.root && roots.indexOf(c) < 0) {
          se.push({ where: `Component "${c.name}"`, message: 'Not connected to the root (missing parent or circular parent chain); excluded from roll-ups' });
        }
      }
    }
  }

  /* ---------------- memo ---------------- */

  memo<T>(key: string, label: string, fn: () => T): T {
    const c = this.cache.get(key);
    if (c) {
      if (c.ok) return c.val as T;
      throw c.err;
    }
    const idx = this.stack.indexOf(key);
    if (idx >= 0) {
      const keys = this.stack.slice(idx);
      const path = keys.map((k) => this.labels.get(k) ?? k).concat(label);
      throw new CycleError(`Circular reference: ${path.join(' → ')}`, keys);
    }
    this.stack.push(key);
    this.labels.set(key, label);
    try {
      const v = fn();
      this.cache.set(key, { ok: true, val: v });
      return v;
    } catch (e) {
      const err = e instanceof EngineError ? e : new EngineError(rootMessage(e));
      this.cache.set(key, { ok: false, err });
      throw err;
    } finally {
      this.stack.pop();
    }
  }

  /* ---------------- expressions ---------------- */

  /** Parse & evaluate `src` as part of node `ownerKey`. Throws EngineError subclasses. */
  evalExpr(src: string | undefined, ownerKey: string): Quantity {
    if (src === undefined || src === null || String(src).trim() === '') throw new EngineError('Empty expression');
    let ast: Node;
    try {
      ast = parseExpression(String(src));
    } catch (e) {
      if (e instanceof ExprError) throw new EngineError(`${e.message} (col ${e.pos + 1})`);
      throw e;
    }
    return this.evalAst(ast, ownerKey);
  }

  evalAst(ast: Node, ownerKey: string): Quantity {
    try {
      return evalNode(ast, (name) => this.resolveFor(name, ownerKey).q);
    } catch (e) {
      if (e instanceof ExprError) throw new EngineError(`${e.message} (col ${e.pos + 1})`);
      throw e;
    }
  }

  resolveFor(name: string, ownerKey: string): ResolvedRef {
    try {
      return this.lookup(name);
    } catch (e) {
      if (e instanceof CycleError) {
        if (e.keys.includes(ownerKey)) throw e;
        throw new DepError(`"${name}" is part of a circular reference`, e.message);
      }
      if (e instanceof RefError) throw e;
      if (e instanceof DepError) {
        if (e.message.startsWith(`"${name}"`)) throw e;
        throw new DepError(`"${name}" has an error: ${e.rootMsg}`, e.rootMsg);
      }
      if (e instanceof EngineError) throw new DepError(`"${name}" has an error: ${e.message}`, e.message);
      throw e;
    }
  }

  /* ---------------- nodes ---------------- */

  param(slug: string): Quantity {
    const p = this.paramBySlug.get(slug)!;
    const key = `p:${slug}`;
    return this.memo(key, slug, () => this.evalExpr(p.expr, key));
  }

  marginPct(c: Component, pk: string, mode?: string | null): number {
    void mode;
    const prop = this.props.get(pk);
    if (!prop || !prop.applyMargin) return 0;
    const entry = c.values?.[pk];
    if (entry && typeof entry.marginPct === 'number' && Number.isFinite(entry.marginPct)) return entry.marginPct;
    return this.policy[c.maturity] ?? 0;
  }

  /** Own value of ONE unit (SI) or null when absent. */
  /** Is this property written down for every part, for this mode or for all modes? Only then does a total of 0 mean zero; an entered 0 counts. */
  complete(pk: string, modeId?: string): boolean {
    const text = (v: unknown) => v !== undefined && v !== null && String(v).trim() !== '';
    const modes = modeId ? [modeId] : (this.project.modes ?? []).map((m) => m.id);
    const filled = (c: Component) => {
      const e = c.values?.[pk];
      return !!e && (modes.length ? modes.every((m) => text(e.byMode?.[m] ?? e.expr)) : text(e.expr));
    };
    const visit = (c: Component): boolean => {
      const kids = this.children.get(c.id) ?? [];
      return c.quantity === 0 || (filled(c) && (c !== this.root || !kids.length)) || (kids.length > 0 && kids.every(visit));
    };
    return !!this.root && visit(this.root);
  }

  /** Parts at or below `c` with no mass of their own and none in the assemblies above them. An entered 0 counts as a mass. */
  missingMass(c: Component): string[] {
    if (!this.props.has('mass')) return [];
    const has = (x: Component) => {
      const v = x.values?.mass?.expr;
      return v !== undefined && v !== null && String(v).trim() !== '';
    };
    for (let p = this.compById.get(c.parentId ?? ''), i = 0; p && p !== this.root && i < 100; p = this.compById.get(p.parentId ?? ''), i++) if (has(p)) return [];
    // One mass for the whole spacecraft and none below it, such as an as-weighed total.
    if (this.root && has(this.root) && !this.reachable.some((x) => x !== this.root && has(x))) return [];
    const out: string[] = [];
    const visit = (x: Component) => {
      if (x.quantity === 0 || (x !== this.root && has(x))) return;
      const kids = this.children.get(x.id) ?? [];
      if (!kids.length && x !== this.root) out.push(x.name);
      kids.forEach(visit);
    };
    visit(c);
    return out;
  }

  own(c: Component, pk: string, modeId: string | null): Quantity | null {
    const entry = c.values?.[pk];
    if (!entry) return null;
    const src = modeId !== null ? (entry.byMode?.[modeId] ?? entry.expr) : entry.expr;
    if (src === undefined || src === null || String(src).trim() === '') return null;
    const key = `o:${c.id}:${pk}:${modeId ?? ''}`;
    const modeSlug = modeId !== null ? this.modeById(modeId)?.slug ?? modeId : null;
    const label = `${c.slug}.${pk}${modeSlug ? '.' + modeSlug : ''}.own`;
    return this.memo(key, label, () => {
      const q = this.evalExpr(src, key);
      const want = this.propDims.get(pk) ?? DIMLESS;
      if (!dimEq(q.d, want)) {
        if (q.v === 0 && isDimless(q.d)) return { v: 0, d: want };
        const prop = this.props.get(pk)!;
        if (isDimless(q.d)) throw new EngineError(`Missing unit: ${prop.label} needs ${describeDim(want)} (e.g. "${q.v} ${prop.displayUnit || unitStringOf(want)}")`);
        throw new EngineError(`${prop.label} must be ${describeDim(want)} (${unitStringOf(want) || 'dimensionless'}), got ${describeDim(q.d)} (${unitStringOf(q.d) || 'dimensionless'})`);
      }
      // A negative part would silently cancel real ones and let a mass or power limit pass.
      if (q.v < 0 && NON_NEGATIVE.has(pk)) {
        throw new EngineError(`${this.props.get(pk)!.label} cannot be negative${pk === 'power' ? ': enter solar generation on the Modes & power page, not as a load' : ''}`);
      }
      return q;
    });
  }

  private modeByIdMap: Map<string, Mode> | null = null;
  modeById(id: string): Mode | undefined {
    if (!this.modeByIdMap) this.modeByIdMap = new Map((this.project.modes ?? []).map((m) => [m.id, m]));
    return this.modeByIdMap.get(id);
  }

  total(c: Component, pk: string, modeId: string | null): Total {
    const key = `t:${c.id}:${pk}:${modeId ?? ''}`;
    const modeSlug = modeId !== null ? this.modeById(modeId)?.slug ?? modeId : null;
    const label = `${c.slug}.${pk}${modeSlug ? '.' + modeSlug : ''}`;
    return this.memo(key, label, () => {
      const prop = this.props.get(pk);
      let own: number | null = null;
      let err: string | undefined;
      try {
        const q = this.own(c, pk, modeId);
        own = q ? q.v : null;
      } catch (e) {
        if (e instanceof CycleError) throw e;
        err = `${c.name}: ${rootMessage(e)}`;
      }
      const m = this.marginPct(c, pk) / 100;
      const qty = Number.isFinite(c.quantity) && c.quantity >= 0 ? c.quantity : 1;
      if (!(Number.isFinite(c.quantity) && c.quantity >= 0) && !err) err = `${c.name}: invalid quantity ${c.quantity}`;
      const kids = this.children.get(c.id) ?? [];
      let cbe: number;
      let mev: number;
      if (prop?.aggregation === 'max') {
        cbe = own ?? -Infinity;
        mev = own !== null ? own * (1 + m) : -Infinity;
        for (const k of kids) {
          const t = this.total(k, pk, modeId);
          if (t.cbe > cbe) cbe = t.cbe;
          if (t.mev > mev) mev = t.mev;
          if (t.error && !err) err = t.error;
        }
        if (cbe === -Infinity) cbe = 0;
        if (mev === -Infinity) mev = 0;
      } else {
        let sc = own ?? 0;
        let sm = (own ?? 0) * (1 + m);
        for (const k of kids) {
          const t = this.total(k, pk, modeId);
          sc += t.cbe;
          sm += t.mev;
          if (t.error && !err) err = t.error;
        }
        cbe = qty * sc;
        mev = qty * sm;
      }
      return err ? { cbe, mev, error: err } : { cbe, mev };
    });
  }

  /* ---------------- orbit / config ---------------- */

  orbit(): { o: OrbitSummary; isDefault: boolean } {
    const o = this.ext.orbit;
    if (o && Number.isFinite(o.periodMin) && o.periodMin > 0) return { o, isDefault: false };
    return { o: defaultOrbit(), isDefault: true };
  }

  cfg(name: string, src: string | undefined, want: Dim, label: string): Quantity {
    const key = `cfg:${name}`;
    return this.memo(key, label, () => {
      if (src === undefined || src === null || String(src).trim() === '') throw new EngineError(`${label} is not set`);
      const q = this.evalExpr(src, key);
      if (!dimEq(q.d, want)) {
        if (q.v === 0 && isDimless(q.d)) return { v: 0, d: want };
        throw new EngineError(`${label} must be ${describeDim(want)} (${unitStringOf(want) || 'dimensionless'}), got ${describeDim(q.d)} (${unitStringOf(q.d) || 'dimensionless'})`);
      }
      return q;
    });
  }

  /** A dimensionless fraction in [0,1]. Values in (1,100] are read as percent with a warning. */
  fractionCfg(name: string, src: string | undefined, label: string, warnings: string[], max = 1): number {
    const q = this.cfg(name, src, DIMLESS, label);
    let v = q.v;
    if (v < 0) throw new EngineError(`${label} cannot be negative (got ${v})`);
    if (v > max) {
      // "110 %" is a typo, not 1.1 %: only a number written without % is re-read as percent.
      if (max === 1 && String(src).includes('%')) throw new EngineError(`${label} must be between 0 and 100 % (got "${src}")`);
      if (max === 1 && v <= 100) {
        warnings.push(`${label}: "${src}" was read as ${v} %. Write "${v} %" to make this explicit.`);
        v = v / 100;
      } else throw new EngineError(`${label} must be between 0 and ${max} (got ${v})`);
    }
    return v;
  }

  /**
   * Solar-cell degradation per year as a fraction. Values above 0.2 (i.e. > 20 %/yr, never realistic)
   * are taken as a bare percentage ("1" → 1 %/yr) with a warning, so "1" cannot silently zero the array.
   */
  degradationCfg(src: string | undefined, warnings: string[]): number {
    const q = this.cfg('panels.deg', src, DIMLESS, 'Degradation per year');
    let v = q.v;
    if (v < 0) throw new EngineError(`Degradation per year cannot be negative (got ${v})`);
    if (v > 0.2) {
      if (v >= 100) throw new EngineError(`Degradation per year must be below 100 % (got "${src}")`);
      warnings.push(`Degradation per year: "${src}" was read as ${v} %/yr. Write "${v} %" to make this explicit.`);
      v = v / 100;
    }
    if (v > 0.1) warnings.push(`Degradation per year ${+(v * 100).toFixed(2)} %/yr is unusually high (typical 0.5–3 %/yr).`);
    return v;
  }

  allocation(): Allocation {
    return this.memo('alloc', 'mode time allocation', () => {
      const { o } = this.orbit();
      const fe = this.project.power?.eclipseCase === 'mean' ? o.eclipseFractionMean : o.eclipseFractionMax;
      return allocateModes(this.project.modes ?? [], o.periodMin, fe, o.contactMinPerDay ?? 0);
    });
  }

  rootTotal(pk: string, modeId: string | null): Total {
    if (!this.root || !this.props.has(pk)) return { cbe: 0, mev: 0 };
    return this.total(this.root, pk, modeId);
  }

  power(): PowerNode {
    return this.memo('power', 'power budget', () => {
      const P = this.project.power;
      const warnings: string[] = [];
      const errors: string[] = [];
      const { o, isDefault } = this.orbit();
      if (isDefault) warnings.push('No orbit results yet: using a default 500 km circular orbit at β = 0° (cylindrical shadow).');
      const fe = P?.eclipseCase === 'mean' ? o.eclipseFractionMean : o.eclipseFractionMax;
      const alloc = this.allocation();
      warnings.push(...alloc.warnings);

      const tryNum = (f: () => number, fallback = NaN): number => {
        try {
          return f();
        } catch (e) {
          if (e instanceof CycleError) throw e;
          errors.push(rootMessage(e));
          return fallback;
        }
      };

      // Array output
      let Psa = NaN;
      if (!P) errors.push('Power configuration missing');
      else if (P.arrayMode === 'panels') {
        const pn = P.panels;
        if (!pn) errors.push('Solar panel parameters are missing');
        else {
          const flux = tryNum(() => this.cfg('panels.flux', pn.solarFluxWm2, DIMS.irradiance, 'Solar flux').v);
          const area = tryNum(() => this.cfg('panels.area', pn.areaM2, DIMS.area, 'Panel area').v);
          const eff = tryNum(() => this.fractionCfg('panels.eff', pn.cellEfficiency, 'Cell efficiency', warnings));
          const pack = tryNum(() => this.fractionCfg('panels.packing', pn.packingFactor, 'Packing factor', warnings));
          const cosf = tryNum(() => this.fractionCfg('panels.cos', pn.avgCosineFactor, 'Average cosine factor', warnings));
          const deg = tryNum(() => this.degradationCfg(pn.degradationPerYearPct, warnings));
          const years = tryNum(() => {
            const key = 'cfg:panels.years';
            const q = this.memo(key, 'Mission years', () => this.evalExpr(pn.missionYears, key));
            if (isDimless(q.d)) return q.v;
            if (dimEq(q.d, DIMS.time)) return q.v / JULIAN_YEAR_S;
            throw new EngineError(`Mission years must be a number of years or a time, got ${describeDim(q.d)}`);
          });
          Psa = solarArrayOutputW({ fluxWm2: flux, areaM2: area, efficiency: eff, packingFactor: pack, cosineFactor: cosf, degradationPerYear: deg, years });
        }
      } else {
        Psa = tryNum(() => this.cfg('power.sunlit', P.sunlitGenerationW, DIMS.power, 'Sunlit generation').v);
      }
      const capJ = P ? tryNum(() => this.cfg('power.battery', P.batteryCapacityWh, DIMS.energy, 'Battery capacity').v) : NaN;
      const maxDod = P ? tryNum(() => this.fractionCfg('power.dod', P.maxDodPct, 'Max depth of discharge', warnings)) : NaN;
      const Xe = P ? tryNum(() => this.fractionCfg('power.xe', P.eclipsePathEfficiency, 'Eclipse path efficiency', warnings)) : NaN;
      const Xd = P ? tryNum(() => this.fractionCfg('power.xd', P.daylightPathEfficiency, 'Daylight path efficiency', warnings)) : NaN;
      const nBat = P ? tryNum(() => (P.batteryEfficiency && P.batteryEfficiency.trim() !== '' ? this.fractionCfg('power.nbat', P.batteryEfficiency, 'Battery efficiency', warnings) : 0.9)) : NaN;
      if (nBat === 0) errors.push('Battery efficiency cannot be 0');
      if (Xe === 0) errors.push('Eclipse path efficiency cannot be 0');
      if (Xd === 0) errors.push('Daylight path efficiency cannot be 0');

      // Loads
      const loads: ModeLoad[] = [];
      if (!this.props.has('power')) warnings.push('No "power" property defined: all loads are 0.');
      for (const m of this.project.modes ?? []) {
        const t = this.rootTotal('power', m.id);
        if (t.error) errors.push(`Load in mode "${m.name}" is incomplete: ${t.error}`);
        loads.push({ modeId: m.id, name: m.name, loadCbeW: t.cbe, loadMevW: t.mev, loadW: t.mev * (1 + this.sysMargin) });
      }
      if ((this.project.modes ?? []).length === 0) warnings.push('No operating modes defined.');

      const budget = computePowerBudget({
        periodMin: o.periodMin,
        eclipseFraction: fe,
        sunlitGenerationW: Psa,
        capacityWh: capJ / 3600,
        maxDodPct: maxDod * 100,
        batteryEfficiency: nBat,
        Xe,
        Xd,
        modes: this.project.modes ?? [],
        loads,
        alloc,
        longestEclipseContactMin: o.longestEclipseContactMin,
        warnings,
      });
      if (P?.arrayMode === 'direct' && P.sunlitGenerationW?.trim() === STARTER_ARRAY && P.batteryCapacityWh?.trim() === STARTER_BATTERY && budget.scenario.energyConsumedWh > 0)
        budget.warnings.push(`The ${STARTER_ARRAY} of array power and the ${STARTER_BATTERY} battery are the starting values of a new project, not yours. Enter your own in Modes & power.`);
      for (const e of errors) budget.warnings.unshift(`Error: ${e}`);
      return { budget, errors };
    });
  }

  data(): DataNode {
    return this.memo('data', 'data budget', () => {
      const D = this.project.data;
      const warnings: string[] = [];
      const errors: string[] = [];
      const { o, isDefault } = this.orbit();
      if (isDefault) warnings.push('No orbit results yet: contact time is 0.');
      const alloc = this.allocation();
      const tryNum = (f: () => number, fallback = NaN): number => {
        try {
          return f();
        } catch (e) {
          if (e instanceof CycleError) throw e;
          errors.push(rootMessage(e));
          return fallback;
        }
      };
      const perMode: DataBudget['perMode'] = [];
      let generated = 0;
      const T = o.periodMin;
      for (const m of this.project.modes ?? []) {
        const t = this.rootTotal('data_rate', m.id);
        if (t.error) errors.push(`Data rate in mode "${m.name}" is incomplete: ${t.error}`);
        const a = alloc.perMode[m.id] ?? { sunMin: 0, eclMin: 0 };
        const frac = T > 0 ? (a.sunMin + a.eclMin) / T : 0;
        const bits = t.cbe * frac * 86400;
        generated += bits;
        perMode.push({ modeId: m.id, rateBps: t.cbe, orbitFraction: frac, bitsPerDay: bits });
      }
      let rate = 0;
      let rateSet = false;
      if (D?.downlinkLinkId) {
        const li = (this.project.links ?? []).find((l) => l.id === D.downlinkLinkId);
        if (li) {
          rate = li.dataRateBps;
          rateSet = true;
          const m = this.linkResultBySlug.get(li.slug)?.marginDb;
          if (m !== undefined && m < 0) warnings.push(`Link "${li.name}" does not close at this data rate (margin ${m.toFixed(1)} dB), so the downlink capacity shown cannot be reached at that elevation.`);
          const low = (this.project.groundStations ?? []).filter((s) => s.useForData !== false && s.minElevationDeg < li.elevationDeg - 1e-9);
          if (low.length) warnings.push(`${low.map((s) => `"${s.name}"`).slice(0, 3).join(', ')}${low.length > 3 ? ` and ${low.length - 3} more` : ''} count${low.length === 1 ? 's' : ''} passes below ${li.elevationDeg}°, the elevation at which link "${li.name}" is worked out. Its margin is lower there, so part of this contact time may not carry the full data rate.`);
        } else warnings.push('The selected downlink link no longer exists; using the downlink rate expression.');
      }
      if (!rateSet) {
        if (D?.downlinkRateExpr && D.downlinkRateExpr.trim() !== '') {
          rate = tryNum(() => this.cfg('data.rate', D.downlinkRateExpr, DIMS.dataRate, 'Downlink rate').v);
        } else warnings.push('No downlink link or rate set: downlink capacity is 0.');
      }
      const usable = D ? tryNum(() => this.fractionCfg('data.usable', D.usableContactFraction, 'Usable contact fraction', warnings)) : NaN;
      const contact = o.contactMinPerDay ?? 0;
      const capacity = rate * contact * 60 * usable;
      let storageBits: number | undefined;
      let daysOfStorage: number | undefined;
      if (D?.storageExpr && D.storageExpr.trim() !== '') {
        storageBits = tryNum(() => this.cfg('data.storage', D.storageExpr, DIMS.data, 'Onboard storage').v);
        daysOfStorage = generated > 0 ? storageBits / generated : Infinity;
      }
      const marginPct = generated > 0 ? ((capacity - generated) / generated) * 100 : capacity > 0 ? Infinity : 0;
      if (generated > capacity) warnings.push('More data is generated per day than can be downlinked.');
      for (const e of errors) warnings.unshift(`Error: ${e}`);
      const budget: DataBudget = {
        generatedBitsPerDay: generated,
        downlinkRateBps: rate,
        contactMinPerDay: contact,
        usableContactFraction: usable,
        downlinkCapacityBitsPerDay: capacity,
        marginPct,
        perMode,
        warnings,
      };
      if (storageBits !== undefined) budget.storageBits = storageBits;
      if (daysOfStorage !== undefined) budget.daysOfStorage = daysOfStorage;
      return { budget, errors };
    });
  }

  thermal(): ThermalNode | null {
    const T = this.project.thermal;
    if (!T) return null;
    return this.memo('thermal', 'thermal budget', () => {
      const errors: string[] = [];
      const warnings: string[] = [];
      const tryNum = (f: () => number, fallback = NaN): number => {
        try {
          return f();
        } catch (e) {
          if (e instanceof CycleError) throw e;
          errors.push(rootMessage(e));
          return fallback;
        }
      };
      const frac = (name: string, src: string, label: string) => tryNum(() => this.fractionCfg(`thermal.${name}`, src, label, warnings));
      const num = (name: string, src: string, dim: Dim, label: string) => tryNum(() => this.cfg(`thermal.${name}`, src, dim, label).v);
      const alpha = frac('alpha', T.absorptivity, 'Absorptivity');
      const eps = frac('eps', T.emissivity, 'Emissivity');
      if (eps === 0) errors.push('Emissivity cannot be 0');
      const aSun = num('a_sun', T.sunAreaM2, DIMS.area, 'Sun-facing area');
      const aEarth = num('a_earth', T.earthAreaM2, DIMS.area, 'Earth-facing area');
      const aRad = num('a_rad', T.radiatingAreaM2, DIMS.area, 'Radiating area');
      if (aRad === 0) errors.push('Radiating area cannot be 0');
      const sHot = num('s_hot', T.solarFluxHot, DIMS.irradiance, 'Solar flux (hot)');
      const sCold = num('s_cold', T.solarFluxCold, DIMS.irradiance, 'Solar flux (cold)');
      const albHot = frac('alb_hot', T.albedoHot, 'Albedo (hot)');
      const albCold = frac('alb_cold', T.albedoCold, 'Albedo (cold)');
      const irHot = num('ir_hot', T.earthIrHot, DIMS.irradiance, 'Earth IR (hot)');
      const irCold = num('ir_cold', T.earthIrCold, DIMS.irradiance, 'Earth IR (cold)');
      const diss = frac('diss', T.dissipationFraction, 'Dissipation fraction');
      const heater = T.heaterPowerW && T.heaterPowerW.trim() !== '' ? num('heater', T.heaterPowerW, DIMS.power, 'Heater power') : 0;
      let unc = T.uncertaintyC;
      if (typeof unc !== 'number' || !Number.isFinite(unc) || unc < 0) {
        warnings.push('Thermal uncertainty is not a valid non-negative number; using 10 °C.');
        unc = 10;
      }

      // Orbit
      const { o, isDefault } = this.orbit();
      let altitudeKm = o.altitudeKm;
      if (isDefault) {
        const el = this.project.orbit?.elements;
        altitudeKm = el && Number.isFinite(el.altitudeKm) ? el.altitudeKm : 500;
        warnings.push(`No orbit results yet: thermal uses altitude ${altitudeKm} km and the default eclipse fraction.`);
      }

      // Internal dissipation from the power budget.
      // Hot: orbit-average scenario load WITH margins (or a forced hotModeId, continuous).
      // Cold: CBE load (no margins: margins would add heat and make the cold case optimistic).
      let hotW = NaN;
      let coldW = NaN;
      let hotName: string | undefined;
      let coldName: string | undefined;
      const pn = this.power();
      if (pn.errors.length) errors.push(`Power budget is incomplete: ${pn.errors[0]}`);
      const per = pn.budget.perMode;
      if (per.length === 0) {
        hotW = 0;
        coldW = 0;
        warnings.push('No operating modes: internal dissipation is 0.');
      } else {
        const hm = T.hotModeId ? per.find((x) => x.modeId === T.hotModeId) : undefined;
        if (T.hotModeId && !hm) warnings.push('Thermal hot-case mode not found; using the orbit-average scenario load.');
        if (hm) {
          hotW = hm.loadWithSystemMarginW * diss;
          hotName = `${hm.name} (continuous)`;
        } else {
          hotW = pn.budget.scenario.avgLoadW * diss;
          hotName = 'orbit-average scenario';
        }
        let cm = T.coldModeId ? per.find((x) => x.modeId === T.coldModeId) : undefined;
        if (T.coldModeId && !cm) warnings.push('Thermal cold-case mode not found; using the lowest-load mode.');
        if (!cm) cm = per.reduce((best, x) => (x.loadCbeW < best.loadCbeW ? x : best), per[0]);
        coldW = cm.loadCbeW * diss;
        coldName = `${cm.name}, CBE`;
      }

      // Lumped heat capacity for the end-of-eclipse transient: m_CBE × 900 J/(kg·K) (aluminium-dominated
      // spacecraft, Gilmore Vol. I); skipped when the mass roll-up is unavailable.
      let heatCapacityJK: number | undefined;
      try {
        if (this.root && this.props.has('mass')) {
          const t = this.total(this.root, 'mass', null);
          if (!t.error && t.cbe > 0) heatCapacityJK = t.cbe * 900;
        }
      } catch (e) {
        if (e instanceof CycleError) throw e;
      }
      const eclipseDurationS = Number.isFinite(o.eclipseFractionMax) && Number.isFinite(o.periodMin) ? o.eclipseFractionMax * o.periodMin * 60 : undefined;

      const comps = this.reachable
        .filter((c) => c.thermal && (typeof c.thermal.opMinC === 'number' || typeof c.thermal.opMaxC === 'number'))
        .map((c) => ({ componentId: c.id, name: c.name, opMinC: c.thermal!.opMinC, opMaxC: c.thermal!.opMaxC }));

      const budget = computeThermal({
        absorptivity: alpha,
        emissivity: eps,
        sunAreaM2: aSun,
        earthAreaM2: aEarth,
        radiatingAreaM2: aRad,
        altitudeKm,
        hot: { solarFlux: sHot, albedo: albHot, earthIr: irHot, eclipseFraction: o.eclipseFractionMin, internalW: hotW },
        cold: { solarFlux: sCold, albedo: albCold, earthIr: irCold, eclipseFraction: o.eclipseFractionMax, internalW: coldW },
        heaterAvailableW: heater,
        uncertaintyC: unc,
        components: comps,
        hotModeName: hotName,
        coldModeName: coldName,
        heatCapacityJK,
        eclipseDurationS,
      });
      budget.warnings.unshift(...warnings);
      if (!Number.isFinite(budget.hotCaseC) || !Number.isFinite(budget.coldCaseC)) {
        if (errors.length === 0) errors.push('Thermal balance could not be computed (check areas, emissivity and fluxes)');
      }
      if (errors.length) {
        for (const r of budget.perComponent) r.status = 'error';
        for (const e of errors) budget.warnings.unshift(`Error: ${e}`);
      }
      return { budget, errors };
    });
  }

  /** Total spacecraft mass incl. equipment and system margins (kg), or throws. */
  systemMassTotal(): number {
    if (!this.root || !this.props.has('mass')) throw new EngineError('No mass property / root component');
    const t = this.total(this.root, 'mass', null);
    if (t.error) throw new DepError(`System mass is incomplete: ${t.error}`, t.error);
    return t.mev * (1 + this.sysMargin);
  }

  /** Altitude a − R (km) and eccentricity from orbit results, else from the orbit elements. */
  orbitAltEcc(warnings: string[]): { altitudeKm: number; eccentricity: number } {
    const o = this.ext.orbit;
    const spec = this.project.orbit;
    const el = spec?.elements;
    if (o && Number.isFinite(o.altitudeKm)) {
      // Summaries saved before `eccentricity` existed: read it from the active source only. The elements block
      // stays in the project when a TLE/OMM is used and then describes a different orbit.
      const fromSource = spec?.source === 'tle' ? Number(`.${(spec.tle?.line2 ?? '').substring(26, 33).trim()}`) : spec?.source === 'omm' ? Number(spec.omm?.ECCENTRICITY) : el?.eccentricity;
      const e = o.eccentricity ?? fromSource ?? 0;
      const ecc = Number.isFinite(e) && e >= 0 && e < 1 ? e : 0;
      return { altitudeKm: (R_EARTH_KM + o.altitudeKm) / (1 + (ecc * ecc) / 2) - R_EARTH_KM, eccentricity: ecc };
    }
    if (el && Number.isFinite(el.altitudeKm)) {
      warnings.push('No orbit results yet: using the altitude from the orbit elements.');
      return { altitudeKm: el.altitudeKm, eccentricity: el.eccentricity ?? 0 };
    }
    warnings.push('No orbit results or elements: using 500 km circular.');
    return { altitudeKm: 500, eccentricity: 0 };
  }

  lifetime(): LifetimeNode | null {
    const L = this.project.lifetime;
    if (!L) return null;
    return this.memo('lifetime', 'orbital lifetime', () => {
      const errors: string[] = [];
      const warnings: string[] = [];
      const tryNum = (f: () => number): number => {
        try {
          return f();
        } catch (e) {
          if (e instanceof CycleError) throw e;
          errors.push(rootMessage(e));
          return NaN;
        }
      };
      const area = tryNum(() => this.cfg('lifetime.area', L.dragAreaM2, DIMS.area, 'Drag area').v);
      const cd = tryNum(() => this.cfg('lifetime.cd', L.cd, DIMLESS, 'Drag coefficient').v);
      const mass = L.massExpr && L.massExpr.trim() !== '' ? tryNum(() => this.cfg('lifetime.mass', L.massExpr, DIMS.mass, 'Lifetime mass').v) : tryNum(() => this.systemMassTotal());
      const { altitudeKm, eccentricity } = this.orbitAltEcc(warnings);
      const limitYears = Number.isFinite(L.limitYears) && L.limitYears > 0 ? L.limitYears : 5;
      let result: LifetimeResult;
      if (errors.length) {
        result = { lifetimeYears: NaN, samples: [], ballisticCoefficientKgM2: NaN, model: 'not computed', compliant: false, warnings: [] };
      } else {
        result = estimateLifetime({ altitudeKm, eccentricity, massKg: mass, dragAreaM2: area, cd, solarActivity: L.solarActivity ?? 'moderate', limitYears });
        if (L.solarActivity !== 'low' && result.lifetimeYears <= Math.max(5, limitYears)) {
          const low = estimateLifetime({ altitudeKm, eccentricity, massKg: mass, dragAreaM2: area, cd, solarActivity: 'low', limitYears });
          result.lowActivityYears = low.lifetimeYears;
          if (result.compliant && !low.compliant) warnings.push(`Compliant only at ${L.solarActivity ?? 'moderate'} solar activity or higher: near solar minimum the same orbit lasts ${low.lifetimeYears >= 200 ? 'more than 200' : low.lifetimeYears.toFixed(1)} yr, over the ${limitYears}-year limit. Use "low" for a conservative disposal case.`);
        }
        if (!Number.isFinite(result.lifetimeYears)) errors.push(result.warnings[0] ?? 'Lifetime could not be computed');
      }
      result.warnings.unshift(...warnings, ...errors.map((e) => `Error: ${e}`));
      return { result, errors };
    });
  }

  deltav(): DeltaVNode | null {
    const P = this.project.propulsion;
    if (!P) return null;
    return this.memo('deltav', 'delta-v budget', () => {
      const errors: string[] = [];
      const warnings: string[] = [];
      const tryNum = (f: () => number): number => {
        try {
          return f();
        } catch (e) {
          if (e instanceof CycleError) throw e;
          errors.push(rootMessage(e));
          return NaN;
        }
      };
      const isp = tryNum(() => this.cfg('prop.isp', P.ispS, DIMS.time, 'Specific impulse').v);
      const wet = tryNum(() => this.systemMassTotal());
      const propKg = P.propellantMassExpr && P.propellantMassExpr.trim() !== '' ? tryNum(() => this.cfg('prop.mass', P.propellantMassExpr, DIMS.mass, 'Loaded propellant').v) : undefined;
      const { altitudeKm, eccentricity } = this.orbitAltEcc(warnings);
      if (eccentricity > 0.01 && (P.maneuvers ?? []).some((m) => m.kind !== 'custom' && m.kind !== 'attitude')) {
        warnings.push(`Eccentric orbit (e = ${eccentricity.toFixed(3)}): computed manoeuvres assume a circular orbit at the semi-major axis. Drag make-up is underestimated (drag peaks at perigee); enter those Δv values yourself.`);
      }
      const maneuvers: ResolvedManeuver[] = (P.maneuvers ?? []).map((m) => {
        const r: ResolvedManeuver = { id: m.id, name: m.name, kind: m.kind };
        if (m.dvExpr && m.dvExpr.trim() !== '') r.dvMs = tryNum(() => this.cfg(`prop.dv.${m.id}`, m.dvExpr, VELOCITY, `Δv of "${m.name}"`).v);
        if (m.targetAltitudeKm !== undefined) r.targetAltitudeKm = m.targetAltitudeKm;
        if (m.planeChangeDeg !== undefined) r.planeChangeDeg = m.planeChangeDeg;
        if (m.years !== undefined) r.years = m.years;
        if (m.marginPct !== undefined) r.marginPct = m.marginPct;
        return r;
      });
      let bc: number | undefined;
      const lt = this.project.lifetime;
      if (lt) {
        try {
          const ln = this.lifetime();
          if (ln && Number.isFinite(ln.result.ballisticCoefficientKgM2)) bc = ln.result.ballisticCoefficientKgM2;
        } catch (e) {
          if (e instanceof CycleError) throw e;
        }
      }
      if (bc === undefined && maneuvers.some((m) => m.kind === 'dragMakeup')) warnings.push('Drag make-up needs a lifetime configuration (drag area, Cd) for the ballistic coefficient.');
      let budget: DeltaVBudget;
      if (errors.length) {
        budget = { maneuvers: [], totalDvMs: NaN, totalDvWithMarginMs: NaN, requiredPropellantKg: NaN, warnings: [] };
      } else {
        const inp: Parameters<typeof computeDeltaVBudget>[0] = { maneuvers, ispS: isp, wetMassKg: wet, altitudeKm, solarActivity: lt?.solarActivity ?? 'moderate' };
        if (propKg !== undefined) inp.propellantKg = propKg;
        if (bc !== undefined) inp.ballisticCoeffKgM2 = bc;
        budget = computeDeltaVBudget(inp);
        if (budget.availableDvMs !== undefined && !Number.isFinite(budget.availableDvMs)) {
          errors.push('Loaded propellant is not less than the wet mass');
        }
        // A manoeuvre without its input counts as 0 m/s: keep the partial sum, but let nothing pass on it.
        for (const m of maneuvers) {
          const missing =
            m.kind === 'hohmann' ? (m.targetAltitudeKm === undefined ? 'target altitude' : null)
            : m.kind === 'dragMakeup' ? (bc === undefined ? 'ballistic coefficient (set drag area and Cd under Lifetime)' : null)
            : m.kind === 'planeChange' ? (m.planeChangeDeg === undefined ? 'plane-change angle' : null)
            : m.kind === 'deorbit' ? null
            : m.dvMs === undefined ? 'Δv' : null;
          if (missing) errors.push(`"${m.name}" has no ${missing}, so it counts as 0 m/s`);
        }
        if (!(isp > 0)) errors.push('Specific impulse must be positive');
      }
      budget.warnings.unshift(...warnings, ...errors.map((e) => `Error: ${e}`));
      return { budget, errors };
    });
  }

  /** Mission simulation, reference case. Throws when an input is missing, so sim.* checks are errors, never a pass. */
  sim(): SimEvaluation {
    return this.memo('sim', 'mission simulation', () => {
      if (!this.ext.timeline || !this.ext.orbit) throw new EngineError('Mission simulation needs the eclipse and pass times from the orbit analysis, which are not available yet');
      const pn = this.power();
      if (pn.errors.length) throw new DepError(`Mission simulation is unavailable: power budget is incomplete (${pn.errors[0]})`, pn.errors[0]);
      const dn = this.data();
      if (dn.errors.length) throw new DepError(`Mission simulation is unavailable: data budget is incomplete (${dn.errors[0]})`, dn.errors[0]);
      const inputs = simInputs(this.project, pn.budget, dn.budget, this.ext.timeline);
      return { inputs, result: simulate(inputs) };
    });
  }

  private lookupSim(segs: string[], name: string): ResolvedRef {
    const def = SIM_REFS[segs[1] ?? ''];
    if (!def || segs.length !== 2) throw new RefError(`Unknown simulation value "${name}" (available: ${Object.keys(SIM_REFS).map((k) => 'sim.' + k).join(', ')})`);
    const s = this.sim();
    const v = def.get(s.result, s.inputs);
    if (v === null || !Number.isFinite(v)) throw new EngineError(`${name} is not available${def.missing ? ` (${def.missing})` : ''}`);
    return { q: { v, d: def.dim }, displayUnit: def.displayUnit };
  }

  payload(): PayloadBudget | null {
    const P = this.project.payload;
    if (!P) return null;
    return this.memo('payload', 'imaging payload', () => {
      const o = this.ext.orbit;
      const el = this.project.orbit?.source === 'elements' ? this.project.orbit.elements : undefined;
      const altKm = o && Number.isFinite(o.altitudeKm) ? o.altitudeKm : el?.altitudeKm;
      return computePayload(P, {
        num: (name, src, dim, label) => {
          try {
            return this.cfg(`payload.${name}`, src, dim, label).v;
          } catch (e) {
            if (e instanceof CycleError) throw e;
            return { error: rootMessage(e) };
          }
        },
        altitude: altKm === undefined ? undefined : altKm * 1000,
        period: o ? o.periodMin * 60 : undefined,
        modeFraction: (id) => {
          if (!o || !this.modeById(id)) return undefined;
          const a = this.allocation().perMode[id];
          return a ? (a.sunMin + a.eclMin) / o.periodMin : 0;
        },
        targetAccessesPerDay: o?.targetAccessesPerDay,
      });
    });
  }

  /** "payload" is not a reserved word (many projects have a Payload subsystem): payload.<property> still means that component. */
  isPayloadRef(segs: string[]): boolean {
    return segs[0] === 'payload' && segs.length > 1 && !(this.compBySlug.has('payload') && this.props.has(segs[1]));
  }

  private lookupPayload(segs: string[], name: string): ResolvedRef {
    const def = PAYLOAD_REFS[segs[1]];
    if (!def || segs.length !== 2) throw new RefError(`Unknown payload value "${name}" (available: ${Object.keys(PAYLOAD_REFS).map((k) => 'payload.' + k).join(', ')})`);
    const b = this.payload();
    if (!b) throw new EngineError(`${name} is not available: no imaging payload is set up (Imaging payload page)`);
    const v = b.values[segs[1]];
    if (v === undefined) throw new EngineError(`${name} is not available: ${b.why[segs[1]] ?? 'missing inputs'}`);
    return { q: { v, d: def[0] }, displayUnit: def[1] };
  }

  /* ---------------- reference lookup ---------------- */

  lookup(name: string): ResolvedRef {
    const segs = name.split('.');
    const first = segs[0];
    if (this.isPayloadRef(segs)) return this.lookupPayload(segs, name);
    switch (first) {
      case 'system':
        return this.lookupSystem(segs, name);
      case 'orbit':
        return this.lookupOrbit(segs, name);
      case 'power':
        return this.lookupPower(segs, name);
      case 'data':
        return this.lookupData(segs, name);
      case 'link':
        return this.lookupLink(segs, name);
      case 'thermal':
        return this.lookupThermal(segs, name);
      case 'lifetime':
        return this.lookupLifetime(segs, name);
      case 'deltav':
        return this.lookupDeltaV(segs, name);
      case 'sim':
        return this.lookupSim(segs, name);
    }
    if (segs.length === 1) {
      if (this.paramBySlug.has(first)) return { q: this.param(first), displayUnit: this.paramDisplayUnit(first) };
      if (this.compBySlug.has(first)) {
        const keys = [...this.props.keys()].join(', ');
        throw new RefError(`"${first}" is a component — add a property, e.g. ${first}.${this.props.keys().next().value ?? 'mass'} (properties: ${keys})`);
      }
      throw new RefError(`Unknown reference "${name}"`);
    }
    if (isAdcsPath(segs, (s) => this.compBySlug.has(s), (k) => this.props.has(k))) return lookupAdcs(this, segs, name);
    const c = this.compBySlug.get(first);
    if (!c) {
      if (this.paramBySlug.has(first)) throw new RefError(`"${first}" is a parameter and has no fields ("${name}")`);
      throw new RefError(`Unknown reference "${name}" (no component "${first}")`);
    }
    return this.lookupComponentProp(c, segs.slice(1), name, false);
  }

  private parsePropPath(rest: string[], name: string, allowed: Set<string>): { prop: PropertyDef; mode: Mode | null; field: string } {
    const pk = rest[0];
    const prop = this.props.get(pk);
    if (!prop) throw new RefError(`Unknown property "${pk}" in "${name}" (properties: ${[...this.props.keys()].join(', ')})`);
    let mode: Mode | null = null;
    let field = 'cbe';
    let i = 1;
    if (prop.modeDependent) {
      const ms = rest[i];
      if (ms === undefined || allowed.has(ms)) {
        const modes = [...this.modeBySlug.keys()];
        throw new RefError(`${prop.label} is mode-dependent: use ${rest.slice(0, 1).join('.')}.<mode> in "${name}" (modes: ${modes.join(', ') || 'none defined'})`);
      }
      mode = this.modeBySlug.get(ms) ?? null;
      if (!mode) throw new RefError(`Unknown mode "${ms}" in "${name}" (modes: ${[...this.modeBySlug.keys()].join(', ')})`);
      i++;
    }
    if (rest[i] !== undefined) {
      if (!allowed.has(rest[i])) throw new RefError(`Unknown field "${rest[i]}" in "${name}" (fields: ${[...allowed].join(', ')})`);
      field = rest[i];
      i++;
    }
    if (rest[i] !== undefined) throw new RefError(`Too many parts in "${name}"`);
    return { prop, mode, field };
  }

  private lookupComponentProp(c: Component, rest: string[], name: string, _sys: boolean): ResolvedRef {
    if (rest.length === 0) throw new RefError(`Missing property in "${name}"`);
    const { prop, mode, field } = this.parsePropPath(rest, name, FIELDS);
    const dim = this.propDims.get(prop.key) ?? DIMLESS;
    const modeId = mode ? mode.id : null;
    if (field === 'own') {
      const q = this.own(c, prop.key, modeId);
      return { q: q ?? { v: 0, d: dim }, displayUnit: prop.displayUnit };
    }
    const t = this.total(c, prop.key, modeId);
    if (t.error) throw new DepError(`"${name}" is incomplete: ${t.error}`, t.error);
    if (field === 'margin') return { q: { v: t.cbe !== 0 ? t.mev / t.cbe - 1 : 0, d: DIMLESS }, displayUnit: '%' };
    return { q: { v: field === 'mev' ? t.mev : t.cbe, d: dim }, displayUnit: prop.displayUnit };
  }

  private lookupSystem(segs: string[], name: string): ResolvedRef {
    if (!this.root) throw new RefError('No root component');
    if (segs.length < 2) throw new RefError(`Missing property in "${name}", e.g. system.mass`);
    const { prop, mode, field } = this.parsePropPath(segs.slice(1), name, SYSTEM_FIELDS);
    const dim = this.propDims.get(prop.key) ?? DIMLESS;
    const t = this.total(this.root, prop.key, mode ? mode.id : null);
    if (t.error) throw new DepError(`"${name}" is incomplete: ${t.error}`, t.error);
    const total = SYSTEM_MARGIN_PROPS.has(prop.key) ? t.mev * (1 + this.sysMargin) : t.mev;
    switch (field) {
      case 'mev':
        return { q: { v: t.mev, d: dim }, displayUnit: prop.displayUnit };
      case 'total':
        return { q: { v: total, d: dim }, displayUnit: prop.displayUnit };
      case 'margin':
        return { q: { v: t.cbe !== 0 ? total / t.cbe - 1 : 0, d: DIMLESS }, displayUnit: '%' };
      default:
        return { q: { v: t.cbe, d: dim }, displayUnit: prop.displayUnit };
    }
  }

  private lookupLifetime(segs: string[], name: string): ResolvedRef {
    const def = LIFETIME_REFS[segs[1] ?? ''];
    if (!def || segs.length !== 2) throw new RefError(`Unknown lifetime value "${name}" (available: orbit.lifetime, ${Object.keys(LIFETIME_REFS).map((k) => 'lifetime.' + k).join(', ')})`);
    return this.lifetimeRef(def, name);
  }

  private lifetimeRef(def: [(r: LifetimeResult, L: { limitYears: number }) => number, Dim, string, string], name: string): ResolvedRef {
    const ln = this.lifetime();
    if (!ln) throw new EngineError('No lifetime configuration (add drag area, Cd and solar activity)');
    if (ln.errors.length) throw new DepError(`"${name}" is unavailable: lifetime is incomplete (${ln.errors[0]})`, ln.errors[0]);
    const v = def[0](ln.result, this.project.lifetime!);
    if (!Number.isFinite(v)) throw new EngineError(`${name} is not available`);
    return { q: { v, d: def[1] }, displayUnit: def[2] };
  }

  private lookupDeltaV(segs: string[], name: string): ResolvedRef {
    const def = DELTAV_REFS[segs[1] ?? ''];
    if (!def || segs.length !== 2) throw new RefError(`Unknown delta-v value "${name}" (available: ${Object.keys(DELTAV_REFS).map((k) => 'deltav.' + k).join(', ')})`);
    const dn = this.deltav();
    if (!dn) throw new EngineError('No propulsion configuration');
    if (dn.errors.length) throw new DepError(`"${name}" is unavailable: delta-v budget is incomplete (${dn.errors[0]})`, dn.errors[0]);
    const v = def[0](dn.budget);
    if (v === undefined || !Number.isFinite(v)) throw new EngineError(`${name} is not available${segs[1] === 'propellant_margin' || segs[1] === 'available' ? ' (set the loaded propellant mass)' : ''}`);
    return { q: { v, d: def[1] }, displayUnit: def[2] };
  }

  /** Licensing & debris values: a missing input is an ordinary engine error, so a check on it cannot pass. */
  private regulatory(get: () => number): number {
    try {
      return get();
    } catch (e) {
      if (e instanceof EngineError || !(e instanceof Error)) throw e;
      throw new EngineError(e.message);
    }
  }

  private lookupOrbit(segs: string[], name: string): ResolvedRef {
    if (segs[1] === 'lifetime' && segs.length === 2) return this.lifetimeRef(LIFETIME_REFS.years, name);
    const reg = segs.length === 2 ? REGULATORY_ORBIT_REFS[segs[1]] : undefined;
    if (reg) return { q: { v: this.regulatory(() => reg.get(this)), d: reg.time ? DIMS.time : DIMLESS }, displayUnit: reg.displayUnit };
    const def = ORBIT_REFS[segs[1] ?? ''];
    if (!def || segs.length !== 2) throw new RefError(`Unknown orbit value "${name}" (available: ${[...Object.keys(ORBIT_REFS), 'lifetime', ...Object.keys(REGULATORY_ORBIT_REFS)].map((k) => 'orbit.' + k).join(', ')})`);
    const o = this.ext.orbit;
    if (!o) throw new EngineError('Orbit results are not available yet');
    const v = def[0](o);
    if (!Number.isFinite(v)) throw new EngineError(`${name} is not available`);
    return { q: { v, d: def[1] }, displayUnit: def[2] };
  }

  private lookupPower(segs: string[], name: string): ResolvedRef {
    const key = segs[1] ?? '';
    const scenario = POWER_REFS[key];
    if (scenario && segs.length === 2) {
      const pn = this.power();
      if (pn.errors.length) throw new DepError(`"${name}" is unavailable: power budget is incomplete (${pn.errors[0]})`, pn.errors[0]);
      if (NEEDS_LOADS.has(key) && noLoads(pn.budget) && !this.complete('power')) throw new EngineError(`${name} is not available: the loads add up to 0 W and some parts have none entered`);
      const v = scenario[0](pn.budget);
      if (Number.isNaN(v)) throw new EngineError(`${name} is not available`);
      return { q: { v, d: scenario[1] }, displayUnit: scenario[2] };
    }
    const mode = this.modeBySlug.get(key);
    if (mode && segs.length === 3 && POWER_MODE_REFS[segs[2]]) {
      const pn = this.power();
      if (pn.errors.length) throw new DepError(`"${name}" is unavailable: power budget is incomplete (${pn.errors[0]})`, pn.errors[0]);
      const pm = pn.budget.perMode.find((p) => p.modeId === mode.id);
      if (!pm) throw new EngineError(`No power result for mode "${key}"`);
      const def = POWER_MODE_REFS[segs[2]];
      if (segs[2] !== 'fraction' && pm.loadWithSystemMarginW === 0 && !this.complete('power', mode.id)) throw new EngineError(`${name} is not available: the loads of this mode add up to 0 W and some parts have none entered`);
      return { q: { v: def[0](pm), d: def[1] }, displayUnit: def[2] };
    }
    throw new RefError(
      `Unknown power value "${name}" (available: ${Object.keys(POWER_REFS).map((k) => 'power.' + k).join(', ')}, power.<mode>.${Object.keys(POWER_MODE_REFS).join('|')})`,
    );
  }

  private lookupData(segs: string[], name: string): ResolvedRef {
    const def = DATA_REFS[segs[1] ?? ''];
    if (!def || segs.length !== 2) throw new RefError(`Unknown data value "${name}" (available: ${Object.keys(DATA_REFS).map((k) => 'data.' + k).join(', ')})`);
    const dn = this.data();
    if (dn.errors.length) throw new DepError(`"${name}" is unavailable: data budget is incomplete (${dn.errors[0]})`, dn.errors[0]);
    if (segs[1] === 'generated_per_day' && dn.budget.generatedBitsPerDay === 0 && !this.complete('data_rate')) throw new EngineError(`${name} is not available: the data rates add up to 0 and some parts have none entered`);
    const v = def[0](dn.budget);
    if (v === undefined || Number.isNaN(v)) throw new EngineError(`${name} is not available`);
    return { q: { v, d: def[1] }, displayUnit: def[2] };
  }

  private lookupLink(segs: string[], name: string): ResolvedRef {
    const slug = segs[1];
    const field = segs[2];
    const input = slug ? this.linkInputBySlug.get(slug) : undefined;
    const res = slug ? this.linkResultBySlug.get(slug) : undefined;
    if (!input && !res) throw new RefError(`Unknown link "${slug ?? ''}" in "${name}" (links: ${[...this.linkInputBySlug.keys()].join(', ') || 'none'})`);
    if (field === 'pfd_margin' && segs.length === 3 && input) return { q: { v: this.regulatory(() => pfdMarginDb(this, input.id)), d: DIMLESS }, displayUnit: 'dB' };
    const def = field ? LINK_REFS[field] : undefined;
    if (!def || segs.length !== 3) throw new RefError(`Unknown link field in "${name}" (fields: ${[...Object.keys(LINK_REFS), 'pfd_margin'].join(', ')})`);
    if (!res) throw new EngineError(`Link budget "${slug}" has not been computed yet`);
    const v = def[0](res, input);
    if (!Number.isFinite(v)) throw new EngineError(`${name} is not available`);
    return { q: { v, d: def[1] }, displayUnit: def[2] };
  }

  private lookupThermal(segs: string[], name: string): ResolvedRef {
    const def = THERMAL_REFS[segs[1] ?? ''];
    if (!def || segs.length !== 2) throw new RefError(`Unknown thermal value "${name}" (available: ${Object.keys(THERMAL_REFS).map((k) => 'thermal.' + k).join(', ')})`);
    const tn = this.thermal();
    if (!tn) throw new EngineError('No thermal model configured (add a thermal configuration)');
    if (tn.errors.length) throw new DepError(`"${name}" is unavailable: thermal budget is incomplete (${tn.errors[0]})`, tn.errors[0]);
    const v = def[0](tn.budget);
    if (v === undefined || !Number.isFinite(v)) throw new EngineError(`${name} is not available (no component temperature ranges?)`);
    const q: Quantity = def[3] ? { v, d: def[1], abs: true } : { v, d: def[1] };
    return { q, displayUnit: def[2] };
  }

  paramDisplayUnit(slug: string): string | undefined {
    const p = this.paramBySlug.get(slug);
    if (!p) return undefined;
    return displayHintOfExpr(p.expr, this);
  }
}

const POWER_SCENARIO_KEYS = [
  'avg_load', 'avg_generation', 'margin', 'dod', 'energy_balance', 'sunlit_generation', 'required_generation',
  'battery_capacity', 'eclipse_energy', 'period', 'eclipse_time', 'sunlit_time',
];

/** Without consumption there is no margin or discharge to speak of. */
const noLoads = (b: PowerBudget) => b.scenario.energyConsumedWh === 0;
/** Values that say nothing while the loads add up to 0 and some part has none entered: unavailable, not perfect. */
const NEEDS_LOADS = new Set(['avg_load', 'margin', 'dod', 'energy_balance', 'required_generation', 'eclipse_energy']);

const POWER_REFS: Record<string, [(b: PowerBudget) => number, Dim, string, string]> = {
  avg_load: [(b) => b.scenario.avgLoadW, DIMS.power, 'W', 'Orbit-average load'],
  avg_generation: [(b) => b.scenario.avgGenerationW, DIMS.power, 'W', 'Orbit-average generation'],
  margin: [(b) => (noLoads(b) ? NaN : b.scenario.marginPct / 100), DIMLESS, '%', 'Energy margin (fraction)'],
  dod: [(b) => (noLoads(b) ? NaN : b.scenario.dodPct / 100), DIMLESS, '%', 'Depth of discharge (fraction)'],
  energy_balance: [(b) => b.scenario.energyBalanceWh * 3600, DIMS.energy, 'Wh', 'Energy balance per orbit'],
  sunlit_generation: [(b) => b.sunlitGenerationW, DIMS.power, 'W', 'Sunlit array output (EOL)'],
  required_generation: [(b) => b.scenario.requiredSunlitGenerationW, DIMS.power, 'W', 'Required sunlit array output'],
  battery_capacity: [(b) => b.battery.capacityWh * 3600, DIMS.energy, 'Wh', 'Battery capacity'],
  eclipse_energy: [(b) => b.scenario.eclipseEnergyWh * 3600, DIMS.energy, 'Wh', 'Energy drawn in eclipse'],
  period: [(b) => b.periodMin * 60, DIMS.time, 'min', 'Orbit period used'],
  eclipse_time: [(b) => b.eclipseMin * 60, DIMS.time, 'min', 'Eclipse time used'],
  sunlit_time: [(b) => b.sunlitMin * 60, DIMS.time, 'min', 'Sunlit time used'],
};

const POWER_MODE_REFS: Record<string, [(p: PowerBudget['perMode'][number]) => number, Dim, string, string]> = {
  load: [(p) => p.loadWithSystemMarginW, DIMS.power, 'W', 'load incl. margins'],
  margin: [(p) => p.continuous.marginPct / 100, DIMLESS, '%', 'continuous energy margin'],
  dod: [(p) => p.continuous.dodPct / 100, DIMLESS, '%', 'continuous depth of discharge'],
  fraction: [(p) => p.orbitFraction, DIMLESS, '%', 'fraction of orbit'],
};

const minOf = (xs: (number | undefined)[]): number | undefined => {
  const f = xs.filter((x): x is number => typeof x === 'number' && Number.isFinite(x));
  return f.length ? Math.min(...f) : undefined;
};
/** [getter (SI), dim, displayUnit, absolute temperature?, label] */
const THERMAL_REFS: Record<string, [(b: ThermalBudget) => number | undefined, Dim, string, boolean, string]> = {
  hot_case: [(b) => b.hotCaseC + 273.15, DIMS.temperature, 'degC', true, 'Hot case temperature'],
  cold_case: [(b) => b.coldCaseC + 273.15, DIMS.temperature, 'degC', true, 'Cold case temperature'],
  hot_case_max: [(b) => b.hotCaseC + b.uncertaintyC + 273.15, DIMS.temperature, 'degC', true, 'Hot case + uncertainty'],
  cold_case_min: [(b) => (b.coldEclipseC ?? b.coldCaseC) - b.uncertaintyC + 273.15, DIMS.temperature, 'degC', true, 'Cold minimum (end of eclipse) − uncertainty'],
  cold_eclipse: [(b) => (b.coldEclipseC ?? b.coldCaseC) + 273.15, DIMS.temperature, 'degC', true, 'Cold case at end of longest eclipse'],
  heater_required: [(b) => b.heaterRequiredW, DIMS.power, 'W', false, 'Heater power required'],
  margin_cold: [(b) => minOf(b.perComponent.map((r) => r.marginColdC)), DIMS.temperature, 'K', false, 'Worst cold margin'],
  margin_hot: [(b) => minOf(b.perComponent.map((r) => r.marginHotC)), DIMS.temperature, 'K', false, 'Worst hot margin'],
  uncertainty: [(b) => b.uncertaintyC, DIMS.temperature, 'K', false, 'Uncertainty margin'],
};

const LIFETIME_REFS: Record<string, [(r: LifetimeResult, L: { limitYears: number }) => number, Dim, string, string]> = {
  years: [(r) => r.lifetimeYears * JULIAN_YEAR_S, DIMS.time, 'yr', 'Orbital lifetime'],
  compliant: [(r) => (r.compliant ? 1 : 0), DIMLESS, '', 'Lifetime compliant (1/0)'],
  limit: [(_r, L) => (Number.isFinite(L.limitYears) && L.limitYears > 0 ? L.limitYears : 5) * JULIAN_YEAR_S, DIMS.time, 'yr', 'Lifetime limit'],
  ballistic_coefficient: [(r) => r.ballisticCoefficientKgM2, AREAL_DENSITY, 'kg/m^2', 'Ballistic coefficient'],
};

const DELTAV_REFS: Record<string, [(b: DeltaVBudget) => number | undefined, Dim, string, string]> = {
  total: [(b) => b.totalDvMs, VELOCITY, 'm/s', 'Total Δv'],
  total_with_margin: [(b) => b.totalDvWithMarginMs, VELOCITY, 'm/s', 'Total Δv incl. margins'],
  propellant_required: [(b) => b.requiredPropellantKg, DIMS.mass, 'g', 'Propellant required'],
  propellant_margin: [(b) => (b.propellantMarginPct === undefined ? undefined : b.propellantMarginPct / 100), DIMLESS, '%', 'Propellant margin (fraction)'],
  available: [(b) => b.availableDvMs, VELOCITY, 'm/s', 'Δv available'],
};

const DATA_REFS: Record<string, [(b: DataBudget) => number | undefined, Dim, string, string]> = {
  generated_per_day: [(b) => b.generatedBitsPerDay, DIMS.data, '', 'Data generated per day'],
  capacity_per_day: [(b) => b.downlinkCapacityBitsPerDay, DIMS.data, '', 'Downlink capacity per day'],
  margin: [(b) => (b.generatedBitsPerDay === 0 ? undefined : b.marginPct / 100), DIMLESS, '%', 'Data margin (fraction)'],
  downlink_rate: [(b) => b.downlinkRateBps, DIMS.dataRate, '', 'Downlink data rate'],
  storage: [(b) => b.storageBits, DIMS.data, '', 'Onboard storage'],
  storage_days: [(b) => (b.daysOfStorage === undefined ? undefined : b.daysOfStorage * 86400), DIMS.time, 'd', 'Days of data the storage holds'],
};

/** Display hint for an expression: to(x,"u") → u; single literal → its unit; single ref → the ref's hint. */
export function displayHintOfExpr(src: string, ctx: EngineContext): string | undefined {
  let ast: Node;
  try {
    ast = parseExpression(src);
  } catch {
    return undefined;
  }
  return displayHintOfAst(ast, ctx, 0);
}

function displayHintOfAst(ast: Node, ctx: EngineContext, depth: number): string | undefined {
  if (depth > 20) return undefined;
  if (ast.type === 'call' && ast.name === 'to' && ast.args[1]?.type === 'str') return ast.args[1].value;
  if (ast.type === 'num') return ast.unit || undefined;
  if (ast.type === 'unary') return displayHintOfAst(ast.arg, ctx, depth + 1);
  if (ast.type === 'ref') {
    try {
      const segs = ast.name.split('.');
      if (segs.length === 1 && ctx.paramBySlug.has(segs[0])) {
        const p = ctx.paramBySlug.get(segs[0])!;
        return displayHintOfAst(parseExpression(p.expr), ctx, depth + 1);
      }
      return ctx.lookup(ast.name).displayUnit;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/* ------------------------------------------------------------------ */
/* Formatting helpers                                                  */
/* ------------------------------------------------------------------ */

function safeFormat(q: Quantity, hint?: string): string {
  const unit = unitStringOf(q.d);
  if (hint !== undefined && hint !== '') {
    try {
      return formatQuantity(q.v, unit, hint);
    } catch {
      /* fall through to automatic */
    }
  }
  return formatQuantity(q.v, unit);
}

/* ------------------------------------------------------------------ */
/* Requirements                                                        */
/* ------------------------------------------------------------------ */

function renderText(text: string, ctx: EngineContext, key: string): string {
  return (text ?? '').replace(/\{\{([\s\S]*?)\}\}/g, (_m, inner: string) => {
    const src = inner.trim();
    try {
      const q = ctx.evalExpr(src, key);
      return safeFormat(q, displayHintOfExpr(src, ctx));
    } catch {
      return '⟨error⟩';
    }
  });
}

/** The value of an expression that is just a number without a unit ("30", "-5"), else null. */
function bareNumber(src: string): number | null {
  let n = parseExpression(src);
  let sign = 1;
  if (n.type === 'unary') {
    sign = n.op === '-' ? -1 : 1;
    n = n.arg;
  }
  return n.type === 'num' && n.unit === '' ? sign * n.value : null;
}

/**
 * "power.dod <= 30" compares the fraction 0.95 with 30 and passes at 95 % DoD; "orbit.inclination <= 90" compares
 * radians. When one side is shown in % or degrees and the other is a bare number that cannot be a fraction / radians,
 * the check is ambiguous: report it instead of a false pass.
 */
function unitTrap(valueSrc: string, numberSrc: string, ctx: EngineContext): string | null {
  const x = bareNumber(numberSrc);
  if (x === null) return null;
  const hint = displayHintOfExpr(valueSrc, ctx);
  if (hint === '%' && Math.abs(x) > 1) return `"${valueSrc.trim()}" is a fraction (1 = 100 %), but "${numberSrc.trim()}" has no unit. Write "${x} %" (or "${+(x * 100).toPrecision(12)} %" if you meant the ratio ${x}).`;
  if (hint === 'deg' && Math.abs(x) > Math.PI) return `"${valueSrc.trim()}" is an angle, but "${numberSrc.trim()}" has no unit and would be read as radians. Write "${x} deg".`;
  return null;
}

export const nameList = (names: string[], max = 4) => (names.length > max ? `${names.slice(0, max).join(', ')} and ${names.length - max} more` : names.join(', '));

/** Results that can only grow when the spacecraft gets heavier. */
const GROWS_WITH_MASS = /^([a-z]\w*\.mass(\.(total|mev))?|orbit\.(lifetime|disposal_time|time_in_orbit)|lifetime\.(years|ballistic_coefficient))$/i;
const ORBIT_FROM_MASS = new Set(['lifetime', 'disposal_time', 'time_in_orbit', 'casualty_risk']);

/**
 * Parts without a mass that this formula depends on, directly or through a parameter, the orbital lifetime or the Δv budget.
 * `moreHelps`: a larger value makes the check easier. Then a value that only grows with mass is already a safe estimate.
 */
function massGap(src: string, ctx: EngineContext, moreHelps = false, seen = new Set<string>()): string[] {
  let refs: string[];
  try {
    refs = collectRefs(parseExpression(src));
  } catch {
    return [];
  }
  const bare = refs.length === 1 && src.trim() === refs[0];
  if (moreHelps && bare && GROWS_WITH_MASS.test(src.trim())) return [];
  const out = new Set<string>();
  const add = (names: string[]) => names.forEach((n) => out.add(n));
  for (const ref of refs) {
    if (seen.has(ref)) continue;
    seen.add(ref);
    const segs = ref.split('.');
    const param = segs.length === 1 ? ctx.project.parameters?.find((p) => p.slug === ref) : undefined;
    if (param) add(massGap(param.expr, ctx, moreHelps && bare, seen));
    else if (segs[1] === 'mass' && segs[2] !== 'own') {
      const comp = segs[0] === 'system' ? ctx.root : ctx.compBySlug.get(segs[0]);
      if (comp) add(ctx.missingMass(comp));
    } else if (segs[0] === 'deltav' && /^total/.test(segs[1])) {
      // Δv itself depends on mass only through drag.
      if (ctx.project.propulsion?.maneuvers.some((m) => m.kind === 'dragMakeup')) add(massGap('lifetime.ballistic_coefficient', ctx, false, seen));
    } else if (segs[0] === 'deltav') {
      if (ctx.root) add(ctx.missingMass(ctx.root));
    } else if ((segs[0] === 'lifetime' && segs[1] !== 'limit') || (segs[0] === 'orbit' && ORBIT_FROM_MASS.has(segs[1]))) {
      const own = ctx.project.lifetime?.massExpr?.trim(); // a mass typed on the lifetime page replaces the budget
      if (own) add(massGap(own, ctx, false, seen));
      else if (ctx.root) add(ctx.missingMass(ctx.root));
    }
  }
  return [...out];
}

function evalRequirement(r: Requirement, ctx: EngineContext): { ev: RequirementEval; originError?: string } {
  const key = `req:${r.id}`;
  const renderedText = renderText(r.text, ctx, key);
  if (!r.check) return { ev: { requirementId: r.id, status: 'unchecked', renderedText } };
  const { left, op, right } = r.check;
  let L: Quantity;
  let Rq: Quantity;
  try {
    L = ctx.evalExpr(left, key);
  } catch (e) {
    return { ev: { requirementId: r.id, status: 'error', renderedText, message: `Left side: ${itemMessage(e)}` }, originError: e instanceof DepError ? undefined : `Left side: ${rootMessage(e)}` };
  }
  try {
    Rq = ctx.evalExpr(right, key);
  } catch (e) {
    return { ev: { requirementId: r.id, status: 'error', renderedText, message: `Right side: ${itemMessage(e)}` }, originError: e instanceof DepError ? undefined : `Right side: ${rootMessage(e)}` };
  }
  // A bare 0 adopts the other side's dimension ("power.energy_balance >= 0").
  if (!dimEq(L.d, Rq.d)) {
    if (Rq.v === 0 && isDimless(Rq.d)) Rq = { v: 0, d: L.d };
    else if (L.v === 0 && isDimless(L.d)) L = { v: 0, d: Rq.d };
  }
  if (!dimEq(L.d, Rq.d)) {
    const msg = `Cannot compare ${describeDim(L.d)} (${unitStringOf(L.d) || 'dimensionless'}) with ${describeDim(Rq.d)} (${unitStringOf(Rq.d) || 'dimensionless'})`;
    return { ev: { requirementId: r.id, status: 'error', renderedText, message: msg }, originError: msg };
  }
  const trap = isDimless(L.d) ? (unitTrap(left, right, ctx) ?? unitTrap(right, left, ctx)) : null;
  if (trap) return { ev: { requirementId: r.id, status: 'error', renderedText, message: trap }, originError: trap };
  const l = L.v;
  const rv = Rq.v;
  // An infinite side (DoD of a 0 Wh battery) must not make the tolerance infinite, or everything passes.
  const tol = Number.isFinite(l) && Number.isFinite(rv) ? 1e-9 * Math.max(Math.abs(l), Math.abs(rv), 1e-300) : 0;
  let pass: boolean;
  let marginPct: number | undefined;
  const rel = Math.abs(rv) > 1e-300 ? Math.abs(rv) : 0;
  switch (op) {
    case '<=':
      pass = l <= rv + tol;
      if (rel) marginPct = ((rv - l) / rel) * 100;
      break;
    case '<':
      pass = l < rv - tol;
      if (rel) marginPct = ((rv - l) / rel) * 100;
      break;
    case '>=':
      pass = l >= rv - tol;
      if (rel) marginPct = ((l - rv) / rel) * 100;
      break;
    case '>':
      pass = l > rv + tol;
      if (rel) marginPct = ((l - rv) / rel) * 100;
      break;
    case '==':
      pass = Math.abs(l - rv) <= tol;
      if (rel) marginPct = (-Math.abs(l - rv) / rel) * 100;
      break;
    default: {
      const msg = `Unknown comparison operator "${op as string}"`;
      return { ev: { requirementId: r.id, status: 'error', renderedText, message: msg }, originError: msg };
    }
  }
  const warnBand = r.check.warnBandPct ?? 5;
  let status: RequirementEval['status'] = pass ? 'pass' : 'fail';
  if ((L.abs || Rq.abs) && dimEq(L.d, DIMS.temperature)) {
    // Absolute temperatures: a percentage of kelvin is meaningless. Warn when the headroom
    // is below warnBandPct interpreted in kelvin (default 5 K).
    marginPct = undefined;
    const headroom = op === '<=' || op === '<' ? rv - l : l - rv;
    if (pass && op !== '==' && headroom < warnBand) status = 'warn';
  } else if (pass && op !== '==' && marginPct !== undefined && marginPct < warnBand) status = 'warn';
  const blank = pass ? [...new Set([...massGap(left, ctx, op === '>=' || op === '>'), ...massGap(right, ctx, op === '<=' || op === '<')])] : [];
  if (blank.length) {
    status = 'unchecked';
    marginPct = undefined;
  }
  const unit = unitStringOf(L.d);
  const lh = displayHintOfExpr(left, ctx) ?? displayHintOfExpr(right, ctx);
  const rh = rv === 0 ? lh : (displayHintOfExpr(right, ctx) ?? lh);
  const message = `${safeFormat(L, lh)} ${op} ${safeFormat(Rq, rh)}${blank.length ? `, but not final: no mass entered for ${nameList(blank)}` : ''}`;
  const ev: RequirementEval = { requirementId: r.id, status, left: l, right: rv, unit, renderedText, message };
  if (lh) ev.displayUnit = lh;
  if (marginPct !== undefined) ev.marginPct = marginPct;
  return { ev };
}

/* ------------------------------------------------------------------ */
/* Main entry                                                          */
/* ------------------------------------------------------------------ */

function now(): number {
  const p = (globalThis as { performance?: { now(): number } }).performance;
  return p ? p.now() : 0;
}

export function evaluateProjectImpl(project: Project, ext: ExternalInputs): Evaluation {
  return evaluateProjectWithContext(project, ext).evaluation;
}

/** Evaluate and also return the engine context (for evaluating extra expressions cheaply). */
export function evaluateProjectWithContext(project: Project, ext: ExternalInputs): { evaluation: Evaluation; ctx: EngineContext } {
  const t0 = now();
  const ctx = new EngineContext(project, ext ?? {});
  const errors: { where: string; message: string }[] = [...ctx.structuralErrors];
  const seenErr = new Set<string>();
  const pushErr = (where: string, e: unknown) => {
    if (e instanceof DepError) return;
    const message = rootMessage(e);
    const k = e instanceof CycleError ? message : `${where}|${message}`;
    if (seenErr.has(k)) return;
    seenErr.add(k);
    errors.push({ where: e instanceof CycleError ? 'Circular reference' : where, message });
  };

  // Parameters
  const params: Record<string, ParamEval> = {};
  for (const p of project.parameters ?? []) {
    if (ctx.paramBySlug.get(p.slug) !== p) {
      params[p.id] = { si: NaN, unit: '', error: `Duplicate identifier "${p.slug}"` };
      continue;
    }
    try {
      const q = ctx.param(p.slug);
      const pe: ParamEval = { si: q.v, unit: unitStringOf(q.d) };
      const du = displayHintOfExpr(p.expr, ctx);
      if (du !== undefined) pe.displayUnit = du;
      params[p.id] = pe;
    } catch (e) {
      params[p.id] = { si: NaN, unit: '', error: itemMessage(e) };
      pushErr(`Parameter ${p.slug}`, e);
    }
  }

  // Components
  const modes = project.modes ?? [];
  const components: Record<string, ComponentEval> = {};
  const props = project.properties ?? [];
  for (const c of ctx.reachable) {
    const ce: ComponentEval = { componentId: c.id, props: {} };
    for (const prop of props) {
      const unit = unitStringOf(ctx.propDims.get(prop.key) ?? DIMLESS);
      const marginPct = ctx.marginPct(c, prop.key);
      if (!prop.modeDependent) {
        let ownCbe: number | null = null;
        let error: string | undefined;
        try {
          const q = ctx.own(c, prop.key, null);
          ownCbe = q ? q.v : null;
        } catch (e) {
          error = itemMessage(e);
          pushErr(`${c.name} · ${prop.label}`, e);
        }
        let t: Total = { cbe: NaN, mev: NaN };
        try {
          t = ctx.total(c, prop.key, null);
        } catch (e) {
          if (!error) error = rootMessage(e);
          pushErr(`${c.name} · ${prop.label}`, e);
        }
        const pe: PropEval = { unit, modeDependent: false, ownCbe, marginPct, totalCbe: t.cbe, totalMev: t.mev };
        if (error) pe.error = error;
        ce.props[prop.key] = pe;
      } else {
        const ownCbeByMode: Record<string, number | null> = {};
        const totalCbeByMode: Record<string, number> = {};
        const totalMevByMode: Record<string, number> = {};
        let error: string | undefined;
        let maxC = 0;
        let maxM = 0;
        for (const m of modes) {
          try {
            const q = ctx.own(c, prop.key, m.id);
            ownCbeByMode[m.id] = q ? q.v : null;
          } catch (e) {
            ownCbeByMode[m.id] = null;
            if (!error) error = `${m.name}: ${itemMessage(e)}`;
            pushErr(`${c.name} · ${prop.label} (${m.name})`, e);
          }
          try {
            const t = ctx.total(c, prop.key, m.id);
            totalCbeByMode[m.id] = t.cbe;
            totalMevByMode[m.id] = t.mev;
            if (t.cbe > maxC) maxC = t.cbe;
            if (t.mev > maxM) maxM = t.mev;
          } catch (e) {
            totalCbeByMode[m.id] = NaN;
            totalMevByMode[m.id] = NaN;
            if (!error) error = `${m.name}: ${itemMessage(e)}`;
            pushErr(`${c.name} · ${prop.label} (${m.name})`, e);
          }
        }
        const pe: PropEval = {
          unit,
          modeDependent: true,
          ownCbe: null,
          ownCbeByMode,
          marginPct,
          totalCbe: maxC,
          totalMev: maxM,
          totalCbeByMode,
          totalMevByMode,
        };
        if (error) pe.error = error;
        ce.props[prop.key] = pe;
      }
    }
    components[c.id] = ce;
  }

  // Mass budget
  const mass = buildMassBudget(ctx, components);

  // Power budget
  let power: PowerBudget;
  try {
    const pn = ctx.power();
    power = pn.budget;
    for (const e of pn.errors) {
      if (!/is incomplete:/.test(e)) pushErr('Power budget', new EngineError(e));
    }
  } catch (e) {
    pushErr('Power budget', e);
    power = emptyPowerBudget(`Power budget could not be computed: ${rootMessage(e)}`);
  }

  // Data budget
  let data: DataBudget;
  try {
    const dn = ctx.data();
    data = dn.budget;
    for (const e of dn.errors) {
      if (!/is incomplete:/.test(e)) pushErr('Data budget', new EngineError(e));
    }
  } catch (e) {
    pushErr('Data budget', e);
    data = emptyDataBudget(`Data budget could not be computed: ${rootMessage(e)}`);
  }

  // Thermal
  let thermal: ThermalBudget | undefined;
  if (project.thermal) {
    try {
      const tn = ctx.thermal();
      if (tn) {
        thermal = tn.budget;
        for (const e of tn.errors) if (!/is incomplete/.test(e)) pushErr('Thermal budget', new EngineError(e));
      }
    } catch (e) {
      pushErr('Thermal budget', e);
    }
  }

  // Lifetime & delta-v
  let lifetime: LifetimeResult | undefined;
  if (project.lifetime) {
    try {
      const ln = ctx.lifetime();
      if (ln) {
        const missing = massGap('orbit.lifetime', ctx);
        lifetime = missing.length ? { ...ln.result, missingMass: missing } : ln.result;
        for (const e of ln.errors) if (!/incomplete/.test(e)) pushErr('Orbital lifetime', new EngineError(e));
      }
    } catch (e) {
      pushErr('Orbital lifetime', e);
    }
  }
  let deltaV: DeltaVBudget | undefined;
  if (project.propulsion) {
    try {
      const dn = ctx.deltav();
      if (dn) {
        deltaV = dn.budget;
        for (const e of dn.errors) if (!/incomplete/.test(e)) pushErr('Delta-v budget', new EngineError(e));
      }
    } catch (e) {
      pushErr('Delta-v budget', e);
    }
  }

  // Mission simulation (an unavailable simulation only matters to formulas that use it)
  let sim: SimEvaluation | undefined;
  if (ctx.ext.timeline) {
    try {
      sim = ctx.sim();
    } catch (e) {
      if (!(e instanceof DepError)) pushErr('Mission simulation', e);
    }
  }

  // Imaging payload
  let payload: PayloadBudget | null = null;
  try {
    payload = ctx.payload();
    for (const e of payload?.errors ?? []) pushErr('Imaging payload', new EngineError(e));
  } catch (e) {
    pushErr('Imaging payload', e);
  }

  // Mass properties & pointing
  const adcs: Pick<Evaluation, 'massProperties' | 'adcs'> = {};
  try {
    const mp = massPropsNode(ctx);
    if (mp) {
      adcs.massProperties = mp.result;
      for (const e of mp.origin) pushErr('Mass properties', new EngineError(e));
    }
    const an = adcsNode(ctx);
    if (an) {
      adcs.adcs = an.result;
      for (const e of an.origin) pushErr('Pointing', new EngineError(e));
    }
  } catch (e) {
    pushErr('Mass properties', e);
  }

  // Requirements
  const requirements: Record<string, RequirementEval> = {};
  for (const r of project.requirements ?? []) {
    const { ev, originError } = evalRequirement(r, ctx);
    requirements[r.id] = ev;
    if (originError) {
      const k = `${r.identifier}|${originError}`;
      if (!seenErr.has(k)) {
        seenErr.add(k);
        errors.push({ where: `Requirement ${r.identifier}`, message: originError });
      }
    }
  }

  const references = buildReferences(ctx, components, params);

  const out: Evaluation = {
    components,
    params,
    mass,
    power,
    data,
    requirements,
    references,
    errors,
    durationMs: 0,
  };
  if (thermal) out.thermal = thermal;
  if (lifetime) out.lifetime = lifetime;
  if (deltaV) out.deltaV = deltaV;
  if (sim) out.sim = sim;
  if (payload) out.payload = payload;
  Object.assign(out, adcs);
  out.durationMs = now() - t0;
  return { evaluation: out, ctx };
}

function buildMassBudget(ctx: EngineContext, components: Record<string, ComponentEval>): MassBudget {
  const rows: MassBudgetRow[] = [];
  const hasMass = ctx.props.has('mass');
  const rootEval = ctx.root ? components[ctx.root.id]?.props.mass : undefined;
  const totalCbe = hasMass && rootEval ? rootEval.totalCbe : 0;
  const totalMev = hasMass && rootEval ? rootEval.totalMev : 0;
  if (hasMass) {
    for (const c of ctx.reachable) {
      const pe = components[c.id]?.props.mass;
      if (!pe) continue;
      rows.push({
        componentId: c.id,
        depth: ctx.depth.get(c.id) ?? 0,
        name: c.name,
        quantity: c.quantity,
        cbe: pe.totalCbe,
        marginPct: pe.totalCbe !== 0 ? (pe.totalMev / pe.totalCbe - 1) * 100 : 0,
        mev: pe.totalMev,
        percentOfTotal: totalCbe !== 0 ? (pe.totalCbe / totalCbe) * 100 : 0,
      });
    }
  }
  const sys = ctx.project.systemMarginPct ?? 0;
  const totalWithSystemMargin = totalMev * (1 + ctx.sysMargin);
  const missing = ctx.root ? ctx.missingMass(ctx.root) : [];
  return {
    rows,
    totalCbe,
    totalMev,
    systemMarginPct: sys,
    totalWithSystemMargin,
    ...(missing.length ? { missing } : {}),
    effectiveMarginPct: totalCbe !== 0 ? (totalWithSystemMargin / totalCbe - 1) * 100 : 0,
  };
}

function emptyPowerBudget(warning: string): PowerBudget {
  return {
    periodMin: NaN,
    eclipseFractionUsed: NaN,
    eclipseMin: NaN,
    sunlitMin: NaN,
    sunlitGenerationW: NaN,
    perMode: [],
    scenario: {
      avgLoadW: NaN,
      avgGenerationW: NaN,
      energyGeneratedWh: NaN,
      energyConsumedWh: NaN,
      energyBalanceWh: NaN,
      marginPct: NaN,
      eclipseEnergyWh: NaN,
      dodPct: NaN,
      positive: false,
      requiredSunlitGenerationW: NaN,
    },
    battery: { capacityWh: NaN, maxDodPct: NaN },
    profile: [],
    warnings: [warning],
  };
}

function emptyDataBudget(warning: string): DataBudget {
  return {
    generatedBitsPerDay: NaN,
    downlinkRateBps: NaN,
    contactMinPerDay: NaN,
    usableContactFraction: NaN,
    downlinkCapacityBitsPerDay: NaN,
    marginPct: NaN,
    perMode: [],
    warnings: [warning],
  };
}

function buildReferences(ctx: EngineContext, components: Record<string, ComponentEval>, params: Record<string, ParamEval>): RefInfo[] {
  const refs: RefInfo[] = [];
  const project = ctx.project;
  const modes = project.modes ?? [];
  const props = project.properties ?? [];
  const ok = (v: number) => Number.isFinite(v);

  for (const p of project.parameters ?? []) {
    const pe = params[p.id];
    if (!pe || pe.error || !ok(pe.si)) continue;
    const r: RefInfo = { ref: p.slug, label: p.name || p.slug, si: pe.si, unit: pe.unit, group: 'parameter' };
    if (pe.displayUnit) r.displayUnit = pe.displayUnit;
    refs.push(r);
  }

  // system.*
  if (ctx.root) {
    const rootEval = components[ctx.root.id];
    for (const prop of props) {
      const pe = rootEval?.props[prop.key];
      if (!pe || pe.error) continue;
      const sysF = SYSTEM_MARGIN_PROPS.has(prop.key) ? 1 + ctx.sysMargin : 1;
      const group = prop.key === 'mass' ? 'mass' : 'component';
      if (!prop.modeDependent) {
        if (!ok(pe.totalCbe)) continue;
        refs.push({ ref: `system.${prop.key}`, label: `System · ${prop.label} (CBE)`, si: pe.totalCbe, unit: pe.unit, group, displayUnit: prop.displayUnit });
        refs.push({ ref: `system.${prop.key}.mev`, label: `System · ${prop.label} (MEV)`, si: pe.totalMev, unit: pe.unit, group, displayUnit: prop.displayUnit });
        refs.push({ ref: `system.${prop.key}.total`, label: `System · ${prop.label} (incl. system margin)`, si: pe.totalMev * sysF, unit: pe.unit, group, displayUnit: prop.displayUnit });
      } else {
        for (const m of modes) {
          const c = pe.totalCbeByMode?.[m.id];
          const v = pe.totalMevByMode?.[m.id];
          if (c === undefined || v === undefined || !ok(c)) continue;
          refs.push({ ref: `system.${prop.key}.${m.slug}`, label: `System · ${prop.label} · ${m.name} (CBE)`, si: c, unit: pe.unit, group, displayUnit: prop.displayUnit });
          refs.push({ ref: `system.${prop.key}.${m.slug}.mev`, label: `System · ${prop.label} · ${m.name} (MEV)`, si: v, unit: pe.unit, group, displayUnit: prop.displayUnit });
          refs.push({ ref: `system.${prop.key}.${m.slug}.total`, label: `System · ${prop.label} · ${m.name} (incl. system margin)`, si: v * sysF, unit: pe.unit, group, displayUnit: prop.displayUnit });
        }
      }
    }
  }

  // components
  for (const c of ctx.reachable) {
    const ce = components[c.id];
    if (!ce) continue;
    for (const prop of props) {
      const pe = ce.props[prop.key];
      if (!pe || pe.error) continue;
      const base = `${c.slug}.${prop.key}`;
      if (!prop.modeDependent) {
        if (!ok(pe.totalCbe)) continue;
        refs.push({ ref: base, label: `${c.name} · ${prop.label} (CBE)`, si: pe.totalCbe, unit: pe.unit, group: 'component', displayUnit: prop.displayUnit });
        refs.push({ ref: `${base}.mev`, label: `${c.name} · ${prop.label} (MEV)`, si: pe.totalMev, unit: pe.unit, group: 'component', displayUnit: prop.displayUnit });
        if (pe.ownCbe !== null) refs.push({ ref: `${base}.own`, label: `${c.name} · ${prop.label} (own, one unit)`, si: pe.ownCbe, unit: pe.unit, group: 'component', displayUnit: prop.displayUnit });
        refs.push({ ref: `${base}.margin`, label: `${c.name} · ${prop.label} (effective margin)`, si: pe.totalCbe !== 0 ? pe.totalMev / pe.totalCbe - 1 : 0, unit: '', group: 'component', displayUnit: '%' });
      } else {
        for (const m of modes) {
          const cb = pe.totalCbeByMode?.[m.id];
          const mv = pe.totalMevByMode?.[m.id];
          if (cb === undefined || mv === undefined || !ok(cb)) continue;
          refs.push({ ref: `${base}.${m.slug}`, label: `${c.name} · ${prop.label} · ${m.name} (CBE)`, si: cb, unit: pe.unit, group: 'component', displayUnit: prop.displayUnit });
          refs.push({ ref: `${base}.${m.slug}.mev`, label: `${c.name} · ${prop.label} · ${m.name} (MEV)`, si: mv, unit: pe.unit, group: 'component', displayUnit: prop.displayUnit });
        }
      }
    }
  }

  // orbit.*
  const o = ctx.ext.orbit;
  if (o) {
    for (const [k, [get, dim, du, label]] of Object.entries(ORBIT_REFS)) {
      const v = get(o);
      if (ok(v)) refs.push({ ref: `orbit.${k}`, label: `Orbit · ${label}`, si: v, unit: unitStringOf(dim), group: 'orbit', displayUnit: du });
    }
  }

  // power.*
  try {
    const pn = ctx.power();
    if (pn.errors.length === 0) {
      for (const [k, [get, dim, du, label]] of Object.entries(POWER_REFS)) {
        const v = get(pn.budget);
        if (ok(v) && !(NEEDS_LOADS.has(k) && noLoads(pn.budget) && !ctx.complete('power'))) refs.push({ ref: `power.${k}`, label: `Power · ${label}`, si: v, unit: unitStringOf(dim), group: 'power', displayUnit: du });
      }
      for (const pm of pn.budget.perMode) {
        const m = ctx.modeById(pm.modeId);
        if (!m) continue;
        for (const [k, [get, dim, du, label]] of Object.entries(POWER_MODE_REFS)) {
          const v = get(pm);
          if (ok(v) && (k === 'fraction' || pm.loadWithSystemMarginW !== 0 || ctx.complete('power', m.id))) refs.push({ ref: `power.${m.slug}.${k}`, label: `Power · ${m.name} · ${label}`, si: v, unit: unitStringOf(dim), group: 'power', displayUnit: du });
        }
      }
    }
  } catch {
    /* reported elsewhere */
  }

  // data.*
  try {
    const dn = ctx.data();
    if (dn.errors.length === 0) {
      for (const [k, [get, dim, du, label]] of Object.entries(DATA_REFS)) {
        const v = get(dn.budget);
        if (v !== undefined && ok(v) && (k !== 'generated_per_day' || v !== 0 || ctx.complete('data_rate'))) {
          const r: RefInfo = { ref: `data.${k}`, label: `Data · ${label}`, si: v, unit: unitStringOf(dim), group: 'data' };
          if (du) r.displayUnit = du;
          refs.push(r);
        }
      }
    }
  } catch {
    /* reported elsewhere */
  }

  // thermal.*
  try {
    const tn = ctx.thermal();
    if (tn && tn.errors.length === 0) {
      for (const [k, [get, dim, du, , label]] of Object.entries(THERMAL_REFS)) {
        const v = get(tn.budget);
        if (v !== undefined && ok(v)) refs.push({ ref: `thermal.${k}`, label: `Thermal · ${label}`, si: v, unit: unitStringOf(dim), group: 'thermal', displayUnit: du });
      }
    }
  } catch {
    /* reported elsewhere */
  }

  // lifetime.* / deltav.*
  try {
    const ln = ctx.lifetime();
    if (ln && ln.errors.length === 0) {
      for (const [k, [get, dim, du, label]] of Object.entries(LIFETIME_REFS)) {
        const v = get(ln.result, project.lifetime!);
        if (ok(v)) refs.push({ ref: k === 'years' ? 'orbit.lifetime' : `lifetime.${k}`, label: `Lifetime · ${label}`, si: v, unit: unitStringOf(dim), group: 'lifetime', displayUnit: du });
      }
    }
    const dn = ctx.deltav();
    if (dn && dn.errors.length === 0) {
      for (const [k, [get, dim, du, label]] of Object.entries(DELTAV_REFS)) {
        const v = get(dn.budget);
        if (v !== undefined && ok(v)) refs.push({ ref: `deltav.${k}`, label: `Propulsion · ${label}`, si: v, unit: unitStringOf(dim), group: 'deltav', displayUnit: du });
      }
    }
  } catch {
    /* reported elsewhere */
  }

  // sim.*
  if (ctx.ext.timeline) {
    try {
      const s = ctx.sim();
      for (const [k, d] of Object.entries(SIM_REFS)) {
        const v = d.get(s.result, s.inputs);
        if (v !== null && ok(v)) refs.push({ ref: `sim.${k}`, label: `Simulation · ${d.label}`, si: v, unit: unitStringOf(d.dim), group: 'sim', displayUnit: d.displayUnit });
      }
    } catch {
      /* reported elsewhere */
    }
  }

  // payload.*
  try {
    const b = ctx.payload();
    for (const [k, [dim, du, label]] of Object.entries(PAYLOAD_REFS)) {
      const v = b?.values[k];
      if (v !== undefined && ctx.isPayloadRef(['payload', k])) refs.push({ ref: `payload.${k}`, label: `Imager · ${label}`, si: v, unit: unitStringOf(dim), group: 'payload', ...(du ? { displayUnit: du } : {}) });
    }
  } catch {
    /* reported elsewhere */
  }

  // cg.* / inertia.* / adcs.*
  try {
    refs.push(...adcsReferences(ctx));
  } catch {
    /* reported elsewhere */
  }

  // link.*
  for (const l of project.links ?? []) {
    const res = ctx.linkResultBySlug.get(l.slug);
    if (!res) continue;
    for (const [k, [get, dim, du, label]] of Object.entries(LINK_REFS)) {
      const v = get(res, l);
      if (ok(v)) refs.push({ ref: `link.${l.slug}.${k}`, label: `${l.name} · ${label}`, si: v, unit: unitStringOf(dim), group: 'link', displayUnit: du });
    }
  }

  // licensing & debris values (only listed once the Licensing page is in use)
  if (project.regulatory) {
    const tryRef = (ref: string, label: string, group: RefInfo['group'], unit: string, displayUnit: string, get: () => number) => {
      try {
        refs.push({ ref, label, si: get(), unit, group, displayUnit });
      } catch {
        /* inputs missing: shown on the Licensing page */
      }
    };
    for (const [k, r] of Object.entries(REGULATORY_ORBIT_REFS)) tryRef(`orbit.${k}`, `Orbit · ${r.label}`, 'orbit', r.time ? 's' : '', r.displayUnit, () => r.get(ctx));
    for (const l of project.links ?? []) {
      if (l.direction === 'downlink') tryRef(`link.${l.slug}.pfd_margin`, `${l.name} · PFD margin`, 'link', '', 'dB', () => pfdMarginDb(ctx, l.id));
    }
  }
  return refs;
}

/** Evaluate a standalone expression in the context of a project (UI previews). */
export function evaluateExpressionImpl(expr: string, project: Project, ext: ExternalInputs): { si: number; unit: string; displayUnit?: string } | { error: string } {
  try {
    const ctx = new EngineContext(project, ext ?? {});
    const q = ctx.evalExpr(expr, '__preview__');
    const out: { si: number; unit: string; displayUnit?: string } = { si: q.v, unit: unitStringOf(q.d) };
    const du = displayHintOfExpr(expr, ctx);
    if (du) out.displayUnit = du;
    return out;
  } catch (e) {
    return { error: itemMessage(e) };
  }
}
