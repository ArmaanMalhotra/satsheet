/**
 * Structural edits on a Project draft (no maths): tree operations, slug handling, reference renames.
 * All functions mutate the draft passed in (called inside store.update()).
 */
import type { Component, Id, Project } from '../../model/types';
import { isUnitAtom, parseExpression, refPositions, slugify as engineSlugify, RESERVED_SLUGS } from '../../engine';
import { PAYLOAD_REFS } from '../../payload';
import { isAdcsResultName } from '../../adcs/node';
import { uid } from '../lib/ids';

export const RESERVED: string[] = (() => {
  try {
    return [...RESERVED_SLUGS];
  } catch {
    return ['system', 'orbit', 'power', 'data', 'link'];
  }
})();

export function takenSlugs(p: Project, exceptId?: Id): Set<string> {
  const s = new Set<string>(RESERVED);
  for (const c of p.components) if (c.id !== exceptId) s.add(c.slug);
  for (const x of p.parameters) if (x.id !== exceptId) s.add(x.slug);
  return s;
}

function localSlugify(name: string, taken: Iterable<string>): string {
  const t = new Set(taken);
  let base = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!base || !/^[a-z]/.test(base)) base = 'c_' + (base || 'item');
  let s = base;
  let i = 2;
  while (t.has(s)) s = `${base}_${i++}`;
  return s;
}

export function makeSlug(name: string, taken: Iterable<string>): string {
  // An identifier that is also a unit is ambiguous in "6 W/m", so it gets a number: "m_2".
  const used = new Set(taken);
  for (;;) {
    let slug: string;
    try {
      slug = engineSlugify(name, used);
    } catch {
      slug = localSlugify(name, used);
    }
    if (!isUnitAtom(slug)) return slug;
    used.add(slug);
  }
}

export const SLUG_RE = /^[a-z][a-z0-9_]*$/;

export function children(p: Project, parentId: Id | null): Component[] {
  return p.components.filter((c) => c.parentId === parentId).sort((a, b) => a.sort - b.sort);
}

export function root(p: Project): Component | undefined {
  return p.components.find((c) => c.parentId === null);
}

function renumber(p: Project, parentId: Id | null) {
  children(p, parentId).forEach((c, i) => (c.sort = i));
}

export function descendantIds(p: Project, id: Id): Id[] {
  const out: Id[] = [];
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const c of p.components) if (c.parentId === cur) {
      out.push(c.id);
      stack.push(c.id);
    }
  }
  return out;
}

/** Add a new component under parentId, after `afterId` (sibling) or at the end. Returns new id. */
export function addComponent(p: Project, parentId: Id, afterId?: Id | null, name = 'New component'): Id {
  const sibs = children(p, parentId);
  const id = uid('c');
  const idx = afterId ? sibs.findIndex((s) => s.id === afterId) + 1 : sibs.length;
  const comp: Component = {
    id,
    parentId,
    name,
    slug: makeSlug(name, takenSlugs(p)),
    kind: 'unit',
    quantity: 1,
    maturity: 'estimate',
    sort: idx - 0.5,
    values: {},
  };
  p.components.push(comp);
  renumber(p, parentId);
  const parent = p.components.find((c) => c.id === parentId);
  if (parent && parent.parentId !== null && parent.kind === 'unit') parent.kind = 'subsystem';
  return id;
}

export function deleteComponent(p: Project, id: Id) {
  const c = p.components.find((x) => x.id === id);
  if (!c || c.parentId === null) return;
  const kill = new Set([id, ...descendantIds(p, id)]);
  p.components = p.components.filter((x) => !kill.has(x.id));
  renumber(p, c.parentId);
}

export function duplicateComponent(p: Project, id: Id): Id | null {
  const src = p.components.find((x) => x.id === id);
  if (!src || src.parentId === null) return null;
  const taken = takenSlugs(p);
  const map = new Map<Id, Id>();
  const toCopy = [src, ...descendantIds(p, id).map((d) => p.components.find((x) => x.id === d)!)];
  for (const c of toCopy) map.set(c.id, uid('c'));
  const copies: Component[] = toCopy.map((c) => {
    const slug = makeSlug(c.slug.replace(/_\d+$/, ''), taken);
    taken.add(slug);
    const copy = structuredClone(c);
    // A copy must be placed by hand: keeping the positions would stack it inside the original.
    if (copy.layout) {
      delete copy.layout.placements;
      delete copy.layout.deployed?.placements;
    }
    return {
      ...copy,
      id: map.get(c.id)!,
      parentId: c.id === src.id ? src.parentId : map.get(c.parentId!)!,
      name: c.id === src.id ? `${c.name} (copy)` : c.name,
      slug,
      sort: c.id === src.id ? src.sort + 0.5 : c.sort,
    };
  });
  p.components.push(...copies);
  renumber(p, src.parentId);
  return map.get(src.id)!;
}

export function moveComponent(p: Project, id: Id, dir: -1 | 1) {
  const c = p.components.find((x) => x.id === id);
  if (!c || c.parentId === null) return;
  const sibs = children(p, c.parentId);
  const i = sibs.findIndex((s) => s.id === id);
  const j = i + dir;
  if (j < 0 || j >= sibs.length) return;
  const other = sibs[j];
  const t = c.sort;
  c.sort = other.sort;
  other.sort = t;
  renumber(p, c.parentId);
}

/** Make the component the last child of its previous sibling. */
export function indentComponent(p: Project, id: Id) {
  const c = p.components.find((x) => x.id === id);
  if (!c || c.parentId === null) return;
  const sibs = children(p, c.parentId);
  const i = sibs.findIndex((s) => s.id === id);
  if (i <= 0) return;
  const newParent = sibs[i - 1];
  const oldParent = c.parentId;
  c.parentId = newParent.id;
  c.sort = children(p, newParent.id).length + 1;
  if (newParent.kind === 'unit') newParent.kind = 'subsystem';
  renumber(p, oldParent);
  renumber(p, newParent.id);
}

/** Move the component to be the next sibling of its parent. */
export function outdentComponent(p: Project, id: Id) {
  const c = p.components.find((x) => x.id === id);
  if (!c || c.parentId === null) return;
  const parent = p.components.find((x) => x.id === c.parentId);
  if (!parent || parent.parentId === null) return;
  const oldParent = c.parentId;
  c.parentId = parent.parentId;
  c.sort = parent.sort + 0.5;
  renumber(p, oldParent);
  renumber(p, parent.parentId);
}

/** Move a component to a new parent (drag & drop). Refuses cycles. */
export function reparentComponent(p: Project, id: Id, newParentId: Id, beforeId?: Id | null) {
  const c = p.components.find((x) => x.id === id);
  if (!c || c.parentId === null || id === newParentId) return;
  if (descendantIds(p, id).includes(newParentId)) return;
  const oldParent = c.parentId;
  c.parentId = newParentId;
  const sibs = children(p, newParentId).filter((s) => s.id !== id);
  const before = beforeId ? sibs.find((s) => s.id === beforeId) : null;
  c.sort = before ? before.sort - 0.5 : sibs.length + 1;
  renumber(p, oldParent);
  renumber(p, newParentId);
}

/* ---------------- Reference renaming ---------------- */

/**
 * Replace references to `from` (as a first path segment) with `to` in an expression. `keep` lists second segments left alone.
 * Only what the parser reads as a reference changes: with a parameter called m, "3 W/m^2" and "min(m, 2)" keep their unit and
 * function. An expression that cannot be read is searched as text, leaving anything directly after a number alone.
 */
export function renameInExpr(expr: string, from: string, to: string, keep: string[] = []): string {
  if (!expr) return expr;
  // "adcs.pointing_error" is a pointing result, not the component "adcs" (docs/SYNTAX.md).
  const stays = (rest: string[]) => rest.length > 0 && (keep.includes(rest[0]) || (rest.length === 1 && isAdcsResultName(from, rest[0])));
  let refs: { name: string; pos: number }[];
  try {
    refs = refPositions(parseExpression(expr));
  } catch {
    const re = new RegExp(`(^|[^A-Za-z0-9_.])(${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})((?:\\.[A-Za-z0-9_]+)*)(?![A-Za-z0-9_(])`, 'g');
    return expr.replace(re, (m, pre: string, _f, rest: string, at: number) => (/\d\s*$/.test(expr.slice(0, at) + pre) || stays(rest.split('.').slice(1)) ? m : `${pre}${to}${rest}`));
  }
  let out = expr;
  for (const r of refs.sort((a, b) => b.pos - a.pos)) {
    const [first, ...rest] = r.name.split('.');
    if (first === from && !stays(rest)) out = out.slice(0, r.pos) + to + out.slice(r.pos + from.length);
  }
  return out;
}

/** Keys that hold names, choices or ids rather than expressions. */
const NOT_EXPRESSIONS = /^(id|name|kind|group|source|layoutNote|solarActivity|attitude|formFactor|massBasis|from|shape|scope|arrangement|collection)$|Id$/;

function mapDeep(o: unknown, fn: (e: string) => string) {
  if (!o || typeof o !== 'object') return;
  const r = o as Record<string, unknown>;
  for (const [k, v] of Object.entries(r)) {
    if (typeof v === 'object') mapDeep(v, fn);
    else if (typeof v === 'string' && !NOT_EXPRESSIONS.test(k)) r[k] = fn(v);
  }
}

/** Every formula in the project, passed through `fn`: components, layout, configurations, budgets, requirements, trade studies. */
function mapExpressions(p: Project, fn: (e: string) => string) {
  for (const c of p.components) {
    for (const v of Object.values(c.values)) {
      if (v.expr) v.expr = fn(v.expr);
      if (v.byMode) for (const k of Object.keys(v.byMode)) v.byMode[k] = fn(v.byMode[k]);
    }
    mapDeep(c.layout, fn);
  }
  for (const cfg of [p.thermal, p.lifetime, p.propulsion, p.adcs, p.payload]) mapDeep(cfg, fn);
  for (const x of p.parameters) x.expr = fn(x.expr);
  const pw = p.power;
  for (const k of ['sunlitGenerationW', 'batteryCapacityWh', 'batteryEfficiency', 'maxDodPct', 'eclipsePathEfficiency', 'daylightPathEfficiency'] as const) {
    if (pw[k]) (pw as unknown as Record<string, string>)[k] = fn(pw[k] as string);
  }
  if (pw.panels) for (const k of Object.keys(pw.panels) as (keyof typeof pw.panels)[]) pw.panels[k] = fn(pw.panels[k]);
  if (p.data.downlinkRateExpr) p.data.downlinkRateExpr = fn(p.data.downlinkRateExpr);
  p.data.usableContactFraction = fn(p.data.usableContactFraction);
  if (p.data.storageExpr) p.data.storageExpr = fn(p.data.storageExpr);
  for (const r of p.requirements) {
    r.text = r.text.replace(/\{\{([^}]*)\}\}/g, (_m, inner) => `{{${fn(inner)}}}`);
    if (r.check) {
      r.check.left = fn(r.check.left);
      r.check.right = fn(r.check.right);
    }
  }
  for (const t of p.tradeStudies ?? []) {
    t.range.from = fn(t.range.from);
    t.range.to = fn(t.range.to);
    t.outputs = t.outputs.map(fn);
  }
}

/** Rename a slug everywhere it is referenced (components, parameters, power/data config, requirements). */
export function renameReferences(p: Project, from: string, to: string) {
  if (from === to) return;
  // payload.gsd and friends belong to the imaging payload, not to a component that happens to be called "payload".
  const keep = from === 'payload' ? Object.keys(PAYLOAD_REFS).filter((k) => !p.properties.some((x) => x.key === k)) : [];
  mapExpressions(p, (e) => renameInExpr(e, from, to, keep));
  for (const t of p.tradeStudies ?? []) if (t.variable.kind === 'parameter' && t.variable.slug === from) t.variable.slug = to;
}

/** Rename a mode slug inside `x.power.<mode>` style references, for every property that has a value per mode. */
export function renameModeReferences(p: Project, from: string, to: string) {
  if (from === to) return;
  const keys = [...new Set(['power', 'data_rate', ...p.properties.filter((x) => x.modeDependent).map((x) => x.key)])].join('|');
  const re = new RegExp(`(\\.(?:${keys})\\.|(?:^|[^A-Za-z0-9_.])power\\.)${from}(?![A-Za-z0-9_])`, 'g');
  mapExpressions(p, (e) => e.replace(re, (_m, pre) => `${pre}${to}`));
}

/** A new parameter gets its identifier from the first name it is given, so formulas read `max_mass`, not `new_parameter`. */
export function nameParameter(p: Project, id: Id) {
  const q = p.parameters.find((x) => x.id === id);
  if (!q || !/^new_parameter(_\d+)?$/.test(q.slug) || !q.name.trim() || q.name.trim() === 'New parameter') return;
  const next = makeSlug(q.name, takenSlugs(p, id));
  renameReferences(p, q.slug, next);
  q.slug = next;
}

/**
 * Rename a component. If its slug was auto-derived from the old name (e.g. "new_component"),
 * the slug follows the new name and every formula reference is updated.
 */
export function renameComponent(p: Project, id: Id, name: string) {
  const c = p.components.find((x) => x.id === id);
  if (!c || !name.trim()) return;
  const taken = takenSlugs(p, id);
  const auto = makeSlug(c.name, taken) === c.slug || /^new_component(_\d+)?$/.test(c.slug);
  c.name = name.trim();
  if (auto && c.parentId !== null) {
    const next = makeSlug(c.name, taken);
    if (next !== c.slug) {
      renameReferences(p, c.slug, next);
      c.slug = next;
    }
  }
}
