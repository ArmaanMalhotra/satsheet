/**
 * Read a project that did not come from this version of the app (an older file, a hand-edited one, or
 * damaged browser storage). Missing parts get defaults and broken tree links are mended, so a file with
 * one bad entry still opens; every change is listed in `notes` for the user. Unknown fields are kept.
 * Values are never guessed: a number without a unit stays as typed and shows up as a formula error.
 */
import type { Component, Mode, Project, Requirement } from '../../model/types';
import { createBlankProject } from '../../samples';
import { makeSlug, SLUG_RE } from './mutations';

export type ReadResult = { ok: true; project: Project; notes: string[] } | { ok: false; error: string };

type Obj = Record<string, any>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const str = (x: unknown): string => (x === undefined || x === null ? '' : String(x));

const LIST_LABEL = { properties: 'properties', modes: 'operating modes', parameters: 'parameters', groundStations: 'ground stations', links: 'links', requirements: 'requirements' } as const;

export function readProject(input: unknown): ReadResult {
  if (!isObj(input)) return { ok: false, error: 'This is not a Satsheet project file.' };
  if (!Array.isArray(input.components)) return { ok: false, error: 'This is not a Satsheet project file (it has no component list).' };
  const version = input.schemaVersion ?? 1;
  if (version !== 1) return { ok: false, error: `This project uses file format ${version}; this version of Satsheet reads format 1. It was probably saved by a newer version.` };

  const blank = createBlankProject();
  const notes: string[] = [];
  const p = { ...input, schemaVersion: 1 } as unknown as Project & Obj;

  if (!str(p.id)) p.id = 'p_opened';
  if (!str(p.name)) p.name = 'Untitled spacecraft';
  p.createdAt = str(p.createdAt) || blank.createdAt;
  p.updatedAt = str(p.updatedAt) || p.createdAt;
  p.marginPolicy = p.marginPolicy ?? blank.marginPolicy;
  if (!Number.isFinite(p.systemMarginPct)) {
    p.systemMarginPct = blank.systemMarginPct;
    notes.push(`system margin was missing, set to ${blank.systemMarginPct} %`);
  }

  for (const k of Object.keys(LIST_LABEL) as (keyof typeof LIST_LABEL)[]) {
    if (!Array.isArray(p[k])) {
      (p as Obj)[k] = k === 'properties' || k === 'modes' ? blank[k] : [];
      notes.push(`${LIST_LABEL[k]} were missing`);
    } else {
      const good = (p[k] as unknown[]).filter(isObj);
      if (good.length !== p[k].length) notes.push(`${p[k].length - good.length} unreadable ${LIST_LABEL[k]} entries left out`);
      (p as Obj)[k] = good;
    }
  }

  // Configuration blocks: fill gaps from a blank project.
  const { sunlitGenerationW: _w, ...powerDefaults } = blank.power; // an array output is never invented
  for (const k of ['power', 'data'] as const) {
    if (!isObj(p[k])) {
      (p as Obj)[k] = blank[k];
      notes.push(`${k} settings were missing, defaults used`);
    } else (p as Obj)[k] = { ...(k === 'power' ? powerDefaults : { usableContactFraction: blank.data.usableContactFraction }), ...p[k] };
  }
  const o = p.orbit as unknown;
  if (!isObj(o)) {
    p.orbit = blank.orbit;
    notes.push('orbit was missing, default 500 km orbit used');
  } else {
    p.orbit = { ...blank.orbit, ...o, analysis: { ...blank.orbit.analysis, ...(isObj(o.analysis) ? o.analysis : {}) } } as Project['orbit'];
    if (p.orbit.source === 'elements') {
      if (!isObj(o.elements)) notes.push('orbit elements were missing, default 500 km orbit used');
      p.orbit.elements = { ...blank.orbit.elements!, ...(isObj(o.elements) ? o.elements : {}) } as Project['orbit']['elements'];
    } else if (!isObj(o.elements)) delete p.orbit.elements;
  }

  p.modes = p.modes.map((m, i): Mode => ({ ...m, id: str(m.id) || `m_${i + 1}`, slug: str(m.slug) || `mode_${i + 1}`, name: str(m.name) || `Mode ${i + 1}`, duty: isObj(m.duty) ? m.duty : { kind: 'none' } }));
  p.parameters = p.parameters.map((x, i) => ({ ...x, id: str(x.id) || `p_${i + 1}`, slug: str(x.slug) || `parameter_${i + 1}`, name: str(x.name), expr: str(x.expr) || '0' }));
  p.requirements = p.requirements.map((r, i): Requirement => {
    const out: Requirement = { ...r, id: str(r.id) || `r_${i + 1}`, identifier: str(r.identifier) || `REQ-${i + 1}`, title: str(r.title), text: str(r.text), status: r.status ?? 'draft', verification: Array.isArray(r.verification) ? r.verification : [] };
    if (isObj(r.check)) out.check = { ...r.check, left: str(r.check.left), op: r.check.op ?? '<=', right: str(r.check.right) };
    else delete out.check;
    return out;
  });

  p.components = readComponents(p.components, p, blank.components[0], notes);

  // Optional sections: drop what cannot be used, and read baseline snapshots with the same rules.
  for (const k of ['tradeStudies', 'targets'] as const) if (p[k] !== undefined && !Array.isArray(p[k])) delete p[k];
  if (p.baselines !== undefined) {
    const list = Array.isArray(p.baselines) ? p.baselines.filter(isObj) : [];
    p.baselines = list.flatMap((b) => {
      const r = readProject(b.snapshot);
      if (r.ok) return [{ ...b, snapshot: r.project } as (typeof list)[number]];
      notes.push(`baseline “${str(b.name)}” could not be read and was left out`);
      return [];
    }) as Project['baselines'];
  }
  return { ok: true, project: p, notes };
}

function readComponents(input: unknown[], p: Project, blankRoot: Component, notes: string[]): Component[] {
  const raw = input.filter(isObj);
  if (raw.length !== input.length) notes.push(`${input.length - raw.length} unreadable components left out`);
  const ids = new Set<string>();
  const slugs = new Set<string>(p.parameters.map((x) => x.slug));
  let repaired = 0;
  const comps = raw.map((c, i): Component => {
    let fixed = false;
    let id = str(c.id);
    if (!id || ids.has(id)) {
      fixed = true;
      for (let n = 1; !id || ids.has(id); n++) id = `${str(c.id) || `c_${i + 1}`}_${n}`;
    }
    ids.add(id);
    const name = str(c.name) || `Component ${i + 1}`;
    let slug = str(c.slug);
    if (!SLUG_RE.test(slug) || slugs.has(slug)) {
      fixed = true;
      slug = makeSlug(slug || name, slugs);
    }
    slugs.add(slug);
    const values: Component['values'] = {};
    if (isObj(c.values)) {
      for (const [k, v] of Object.entries(c.values)) {
        if (!isObj(v)) {
          if (v !== null && v !== undefined && v !== '') values[k] = { expr: String(v) };
          continue;
        }
        const out: Obj = { ...v };
        if (v.expr !== undefined) out.expr = str(v.expr);
        if (v.byMode !== undefined) {
          if (isObj(v.byMode)) out.byMode = Object.fromEntries(Object.entries(v.byMode).map(([m, e]) => [m, str(e)]));
          else delete out.byMode;
        }
        values[k] = out;
      }
    } else fixed = true;
    const quantity = Number(c.quantity ?? 1);
    if (!Number.isFinite(quantity) || quantity < 0) fixed = true;
    if (fixed) repaired++;
    return {
      ...c,
      id,
      parentId: c.parentId === undefined || c.parentId === null ? null : str(c.parentId),
      name,
      slug,
      quantity: Number.isFinite(quantity) && quantity >= 0 ? quantity : 1,
      maturity: c.maturity ?? 'estimate',
      sort: Number.isFinite(c.sort) ? c.sort : i,
      values,
    };
  });

  // Exactly one root; everything else must reach it.
  let root = comps.find((c) => c.parentId === null);
  if (!root) {
    root = { ...blankRoot, id: ids.has(blankRoot.id) ? `${blankRoot.id}_root` : blankRoot.id, slug: slugs.has(blankRoot.slug) ? makeSlug(blankRoot.slug, slugs) : blankRoot.slug };
    comps.unshift(root);
    notes.push('the spacecraft row was missing and was added');
  }
  const byId = new Map(comps.map((c) => [c.id, c]));
  let moved = 0;
  for (const c of comps) {
    if (c === root) continue;
    const seen = new Set<string>();
    let cur: Component | undefined = c;
    while (cur && cur !== root && !seen.has(cur.id)) {
      seen.add(cur.id);
      cur = cur.parentId === null ? undefined : byId.get(cur.parentId);
    }
    if (cur === root) continue;
    c.parentId = root.id;
    moved++;
  }
  if (moved) notes.push(`${moved} component${moved === 1 ? '' : 's'} with a broken parent moved to the top level`);
  if (repaired) notes.push(`${repaired} component${repaired === 1 ? '' : 's'} had missing or duplicate fields`);
  return comps;
}
