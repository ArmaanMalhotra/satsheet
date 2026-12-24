/**
 * Static dependency analysis ("used by" / "depends on") and change previews.
 *
 * Nodes:
 *   param:<slug>                 parameter
 *   own:<comp>.<prop>[.<mode>]   a component's own value (one unit)
 *   tot:<comp>.<prop>[.<mode>]   a component's roll-up (cbe/mev/margin share one node)
 *   power | data | thermal | lifetime | deltav | sim | payload | massprops | adcs   budgets (power.* etc.)
 *   orbit                        orbit results (orbit.*)
 *   link:<slug>                  link results (link.<slug>.*)
 *   req:<id>                     requirement (check + {{text}})
 * Edges come from the formulas written in the project plus the built-in structure
 * (roll-ups, budgets). Orbit-dependent effects are listed, but previewChange does not
 * recompute orbit results (the orbit worker owns those).
 */
import type { Component, ExternalInputs, ImpactReport, Project } from '../model/types';
import { collectRefs, parseExpression } from './expr';
import { compareEvaluations } from './diff';
import { evaluateProjectImpl } from './evaluate';
import { isAdcsPath } from '../adcs/node';

export type DependencyKind = 'parameter' | 'component' | 'system' | 'budget' | 'orbit' | 'link' | 'requirement';

export interface DependencyInfo {
  /** Node key, e.g. "tot:battery.mass", "param:max_mass", "power", "req:r_mass". */
  node: string;
  /** Formula-style reference for display, e.g. "battery.mass", "power.*", "SYS-001". */
  ref: string;
  label: string;
  kind: DependencyKind;
  componentId?: string;
  requirementId?: string;
  /** Hops from the queried reference (1 = direct). */
  depth: number;
}

interface Graph {
  deps: Map<string, Set<string>>;
  rdeps: Map<string, Set<string>>;
  info: Map<string, Omit<DependencyInfo, 'depth'>>;
}

const BUDGETS = new Set(['power', 'data', 'thermal', 'lifetime', 'deltav', 'sim']);
/** orbit.* values that come from the lifetime analysis (mass, drag area), not from the orbit alone. */
const LIFETIME_BACKED = new Set(['lifetime', 'disposal_time', 'time_in_orbit', 'casualty_risk']);

function refsOf(src: string | undefined | null): string[] {
  if (!src || typeof src !== 'string') return [];
  try {
    return collectRefs(parseExpression(src));
  } catch {
    return [];
  }
}

function refsInText(text: string | undefined): string[] {
  const out: string[] = [];
  for (const m of (text ?? '').matchAll(/\{\{([\s\S]*?)\}\}/g)) out.push(...refsOf(m[1].trim()));
  return out;
}

function stringLeaves(x: unknown, out: string[] = []): string[] {
  if (typeof x === 'string') out.push(x);
  else if (Array.isArray(x)) x.forEach((v) => stringLeaves(v, out));
  else if (x && typeof x === 'object') Object.values(x).forEach((v) => stringLeaves(v, out));
  return out;
}

class Resolver {
  compBySlug = new Map<string, Component>();
  params = new Set<string>();
  modeSlugs = new Set<string>();
  propMode = new Map<string, boolean>();
  root: Component | undefined;
  constructor(public p: Project) {
    for (const c of p.components) this.compBySlug.set(c.slug, c);
    for (const x of p.parameters) this.params.add(x.slug);
    for (const m of p.modes) this.modeSlugs.add(m.slug);
    for (const pr of p.properties) this.propMode.set(pr.key, pr.modeDependent);
    this.root = p.components.find((c) => c.parentId === null);
  }

  /** Map a formula reference (or a node key) to graph node(s). */
  nodesFor(ref: string): string[] {
    if (/^(req|param|own|tot|link):/.test(ref)) return [ref];
    const segs = ref.split('.');
    const first = segs[0];
    if (BUDGETS.has(first)) return [first];
    // payload.* is the imager unless a component called "payload" has that property (see EngineContext.isPayloadRef).
    if (first === 'payload' && this.p.payload && segs.length > 1 && !(this.compBySlug.has(first) && this.propMode.has(segs[1]))) return [first];
    if (isAdcsPath(segs, (s) => this.compBySlug.has(s), (k) => this.propMode.has(k))) return [first === 'adcs' ? 'adcs' : 'massprops'];
    if (first === 'orbit') return LIFETIME_BACKED.has(segs[1]) ? ['orbit', 'lifetime'] : ['orbit'];
    if (first === 'link') return segs[1] ? [`link:${segs[1]}`] : [];
    if (first === 'system') {
      if (!this.root || !segs[1]) return [];
      return this.compNodes(this.root.slug, segs.slice(1), true);
    }
    if (segs.length === 1) {
      if (this.params.has(first)) return [`param:${first}`];
      const c = this.compBySlug.get(first);
      if (!c) return [];
      const out: string[] = [];
      for (const pr of this.p.properties) {
        const modes = pr.modeDependent ? this.p.modes.map((m) => '.' + m.slug) : [''];
        for (const m of modes) out.push(`own:${c.slug}.${pr.key}${m}`, `tot:${c.slug}.${pr.key}${m}`);
      }
      return out;
    }
    if (!this.compBySlug.has(first)) return [];
    return this.compNodes(first, segs.slice(1), false);
  }

  private compNodes(slug: string, rest: string[], system: boolean): string[] {
    const prop = rest[0];
    if (!this.propMode.has(prop)) return [];
    let i = 1;
    let mode = '';
    if (this.propMode.get(prop)) {
      if (!rest[1] || !this.modeSlugs.has(rest[1])) return this.p.modes.map((m) => `tot:${slug}.${prop}.${m.slug}`);
      mode = '.' + rest[1];
      i = 2;
    }
    if (rest[i] === 'own' && !system) return [`own:${slug}.${prop}${mode}`];
    return [`tot:${slug}.${prop}${mode}`];
  }
}

const graphCache = new WeakMap<Project, Graph>();

function buildGraph(p: Project): Graph {
  const cached = graphCache.get(p);
  if (cached) return cached;
  const R = new Resolver(p);
  const deps = new Map<string, Set<string>>();
  const info = new Map<string, Omit<DependencyInfo, 'depth'>>();
  const ensure = (node: string) => {
    let s = deps.get(node);
    if (!s) deps.set(node, (s = new Set()));
    return s;
  };
  const add = (node: string, dep: string) => {
    const s = ensure(node);
    if (dep !== node) s.add(dep);
  };
  const addRefs = (node: string, refs: string[]) => {
    ensure(node);
    for (const r of refs) for (const n of R.nodesFor(r)) add(node, n);
  };
  const children = new Map<string, Component[]>();
  for (const c of p.components) {
    if (!c.parentId) continue;
    const arr = children.get(c.parentId);
    if (arr) arr.push(c);
    else children.set(c.parentId, [c]);
  }

  for (const x of p.parameters) {
    const node = `param:${x.slug}`;
    info.set(node, { node, ref: x.slug, label: x.name || x.slug, kind: 'parameter' });
    addRefs(node, refsOf(x.expr));
  }
  for (const c of p.components) {
    for (const pr of p.properties) {
      const modes = pr.modeDependent ? p.modes : [null];
      for (const m of modes) {
        const sfx = m ? '.' + m.slug : '';
        const own = `own:${c.slug}.${pr.key}${sfx}`;
        const tot = `tot:${c.slug}.${pr.key}${sfx}`;
        const mname = m ? ` · ${m.name}` : '';
        info.set(own, { node: own, ref: `${c.slug}.${pr.key}${sfx}.own`, label: `${c.name} · ${pr.label}${mname} (own)`, kind: 'component', componentId: c.id });
        info.set(tot, { node: tot, ref: `${c.slug}.${pr.key}${sfx}`, label: `${c.name} · ${pr.label}${mname}`, kind: c.parentId === null ? 'system' : 'component', componentId: c.id });
        const entry = c.values?.[pr.key];
        const src = m ? (entry?.byMode?.[m.id] ?? entry?.expr) : entry?.expr;
        addRefs(own, refsOf(src));
        add(tot, own);
        for (const k of children.get(c.id) ?? []) add(tot, `tot:${k.slug}.${pr.key}${sfx}`);
      }
    }
  }
  const rootSlug = R.root?.slug;
  const rootTot = (prop: string): string[] =>
    !rootSlug || !R.propMode.has(prop) ? [] : R.propMode.get(prop) ? p.modes.map((m) => `tot:${rootSlug}.${prop}.${m.slug}`) : [`tot:${rootSlug}.${prop}`];

  info.set('orbit', { node: 'orbit', ref: 'orbit.*', label: 'Orbit results', kind: 'orbit' });
  ensure('orbit');
  for (const l of p.links ?? []) {
    const n = `link:${l.slug}`;
    info.set(n, { node: n, ref: `link.${l.slug}.*`, label: `${l.name} (link budget)`, kind: 'link' });
    add(n, 'orbit');
  }
  const budget = (name: string, label: string, extra: string[], cfg: unknown) => {
    info.set(name, { node: name, ref: `${name}.*`, label, kind: 'budget' });
    ensure(name);
    for (const n of extra) add(name, n);
    addRefs(name, stringLeaves(cfg).flatMap(refsOf));
  };
  budget('power', 'Power budget', [...rootTot('power'), 'orbit'], p.power);
  const dl = (p.links ?? []).find((l) => l.id === p.data?.downlinkLinkId);
  budget('data', 'Data budget', [...rootTot('data_rate'), 'orbit', ...(dl ? [`link:${dl.slug}`] : [])], p.data);
  budget('sim', 'Mission simulation', ['power', 'data', 'orbit'], undefined);
  if (p.thermal) budget('thermal', 'Thermal budget', ['power', 'orbit'], p.thermal);
  if (p.lifetime) budget('lifetime', 'Orbital lifetime', [...rootTot('mass'), 'orbit'], p.lifetime);
  if (p.payload) budget('payload', 'Imaging payload', ['orbit'], p.payload);
  if (p.propulsion) budget('deltav', 'Delta-v budget', [...rootTot('mass'), 'orbit'], p.propulsion);
  if (p.adcs || p.components.some((c) => c.layout)) budget('massprops', 'Mass properties', rootTot('mass'), [p.components.map((c) => c.layout), p.adcs?.centre, p.adcs?.limits]);
  if (p.adcs) budget('adcs', 'Pointing & actuators', ['massprops', 'orbit'], [p.adcs.disturbance, p.adcs.actuators, p.adcs.pointing]);

  for (const r of p.requirements) {
    const node = `req:${r.id}`;
    info.set(node, { node, ref: r.identifier, label: `${r.identifier} ${r.title}`.trim(), kind: 'requirement', requirementId: r.id });
    addRefs(node, [...refsOf(r.check?.left), ...refsOf(r.check?.right), ...refsInText(r.text)]);
  }

  const rdeps = new Map<string, Set<string>>();
  for (const [n, ds] of deps) {
    for (const d of ds) {
      const s = rdeps.get(d);
      if (s) s.add(n);
      else rdeps.set(d, new Set([n]));
    }
  }
  const g = { deps, rdeps, info };
  graphCache.set(p, g);
  return g;
}

function walk(g: Graph, starts: string[], edges: Map<string, Set<string>>, maxDepth: number): DependencyInfo[] {
  const seen = new Set(starts);
  const out: DependencyInfo[] = [];
  let frontier = starts;
  let depth = 0;
  while (frontier.length && depth < maxDepth) {
    depth++;
    const next: string[] = [];
    for (const n of frontier) {
      for (const m of edges.get(n) ?? []) {
        if (seen.has(m)) continue;
        seen.add(m);
        next.push(m);
        const i = g.info.get(m);
        if (i) out.push({ ...i, depth });
      }
    }
    frontier = next;
  }
  return out;
}

export interface DepOptions {
  /** Only direct (one-hop) relations. */
  direct?: boolean;
  /** Hide component 'own' nodes (usually noise in the UI). */
  hideOwn?: boolean;
}

function finish(list: DependencyInfo[], opts: DepOptions): DependencyInfo[] {
  return opts.hideOwn ? list.filter((d) => !d.node.startsWith('own:')) : list;
}

/** Everything that (transitively) depends on `ref`: "used by / impacts". */
export function dependentsOf(project: Project, ref: string, opts: DepOptions = {}): DependencyInfo[] {
  const g = buildGraph(project);
  return finish(walk(g, new Resolver(project).nodesFor(ref), g.rdeps, opts.direct ? 1 : Infinity), opts);
}

/** Everything `ref` (transitively) depends on. */
export function dependenciesOf(project: Project, ref: string, opts: DepOptions = {}): DependencyInfo[] {
  const g = buildGraph(project);
  return finish(walk(g, new Resolver(project).nodesFor(ref), g.deps, opts.direct ? 1 : Infinity), opts);
}

/** Component ids whose roll-ups are affected by a change to `ref` (for cascading highlights). */
export function impactedComponentIds(project: Project, ref: string): string[] {
  const ids = new Set<string>();
  for (const d of dependentsOf(project, ref)) if (d.componentId && d.node.startsWith('tot:')) ids.add(d.componentId);
  return [...ids];
}

function clone<T>(x: T): T {
  return typeof structuredClone === 'function' ? structuredClone(x) : JSON.parse(JSON.stringify(x));
}

/**
 * Evaluate the project before and after `mutate` (which receives a deep copy and may
 * modify it in place or return a new project) and report the impact. Orbit and link
 * results in `ext` are reused as-is (not recomputed).
 */
export function previewChange(project: Project, ext: ExternalInputs, mutate: (p: Project) => Project | void): ImpactReport & { project: Project } {
  const before = evaluateProjectImpl(project, ext);
  const copy = clone(project);
  const changed = mutate(copy) ?? copy;
  const after = evaluateProjectImpl(changed, ext);
  return { ...compareEvaluations(before, after, changed, project), project: changed };
}
