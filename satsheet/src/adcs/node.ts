/**
 * Connects the mass-property and pointing maths to the project: resolves layout and configuration expressions through
 * the engine, walks the product tree, and exposes cg.*, inertia.* and adcs.* references.
 *
 * Rule for missing inputs: a result that lacks an input is null and says what it waits for. References to it are
 * errors, findings are 'unchecked'. Nothing falls back to a guess.
 */
import type { CheckStatus, Component, RefInfo } from '../model/types';
import { CycleError, DepError, EngineError, RefError, type EngineContext } from '../engine/evaluate';
import type { Quantity } from '../engine/expr';
import { DIMLESS, DIMS, unitStringOf, type Dim } from '../engine/units';
import { atmosphereDensity } from '../orbit/atmosphere';
import { MU_EARTH, R_EARTH_KM } from '../orbit/constants';
import { CDS, CDS_CG_SOURCE, CDS_MASS_SOURCE, CDS_PROTRUSION_MM } from './cds';
import * as D from './disturbance';
import { combineBodies, isPhysical, scaleTensor, shapeInertia, principalAxes, ZERO_TENSOR } from './massprops';
import { combinePointing, groundErrorM, termStats, type PointingTerm } from './pointing';
import type {
  AdcsResult, CgAxisCheck, CgLimitResult, ComponentLayout, Finding, GroupTotal, LayoutShape, LayoutState, MassBasis, MassPropertiesResult,
  MassPropertiesState, MassSummary, MissingItem, PlacedBody, PointingGroup, PointingResult, Tensor, TorqueKey, TorqueRow, Vec3, XyzExpr,
} from './types';

const AXES = ['x', 'y', 'z'] as const;
const MOMENTUM: Dim = Object.freeze([1, 2, -1, 0, 0, 0, 0, 0]);
const DIPOLE: Dim = Object.freeze([0, 2, 0, 1, 0, 0, 0, 0]);
const RATE: Dim = DIMS.frequency;
const TORQUE: Dim = DIMS.energy; // N·m
const DEG = Math.PI / 180;
/** Passing with less than this share of the limit left is a warning (same default as requirement checks). */
const WARN_BAND = 0.05;
/** Mass share below which rounding, not missing input, is the cause. */
const TINY = 1e-9;

export const blank = (s: string | undefined | null): boolean => s === undefined || s === null || String(s).trim() === '';
export const hasXyz = (v: XyzExpr | undefined): boolean => !!v && AXES.some((a) => !blank(v[a]));
const inertiaGiven = (s: LayoutState | undefined) => !!s?.inertia && Object.values(s.inertia).some((v) => !blank(v));
export const hasDeployed = (l: ComponentLayout | undefined): boolean =>
  !!l?.deployed && (!!l.deployed.shape || hasXyz(l.deployed.size) || inertiaGiven(l.deployed) || (l.deployed.placements ?? []).some(hasXyz));

export function wantsMassProperties(ctx: EngineContext): boolean {
  return !!ctx.project.adcs || (ctx.project.components ?? []).some((c) => !!c.layout);
}

/* ------------------------------------------------------------------ */
/* Input reader                                                        */
/* ------------------------------------------------------------------ */

class Inputs {
  errors: string[] = [];
  /** Errors that originate here (not repeats of an error reported elsewhere). */
  origin: string[] = [];
  constructor(private ctx: EngineContext, private prefix: string) {}

  fail(message: string) {
    if (!this.errors.includes(message)) this.errors.push(message);
    if (!this.origin.includes(message)) this.origin.push(message);
  }

  /** Value in SI, or null when blank or wrong (then `missing` names it). */
  num(key: string, src: string | undefined, dim: Dim, label: string, missing: string[], o: { min?: number; max?: number; positive?: boolean; angle?: boolean } = {}): number | null {
    if (blank(src)) {
      missing.push(label);
      return null;
    }
    try {
      const q = this.ctx.cfg(`${this.prefix}.${key}`, src, dim, label);
      if (o.angle && q.v !== 0 && /^\s*[-+]?[\d.]+(e[-+]?\d+)?\s*$/i.test(String(src))) throw new EngineError(`${label}: add an angle unit, e.g. "${String(src).trim()} deg"`);
      if (o.positive && !(q.v > 0)) throw new EngineError(`${label} must be above zero`);
      if (o.min !== undefined && q.v < o.min) throw new EngineError(`${label} cannot be below ${o.min}`);
      if (o.max !== undefined && q.v > o.max) throw new EngineError(`${label} cannot be above ${o.max}`);
      return q.v;
    } catch (e) {
      if (e instanceof CycleError || !(e instanceof EngineError)) throw e;
      if (!this.errors.includes(e.message)) this.errors.push(e.message);
      if (!(e instanceof DepError) && !this.origin.includes(e.message)) this.origin.push(e.message);
      missing.push(`${label} (has an error)`);
      return null;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Mass properties                                                     */
/* ------------------------------------------------------------------ */

export interface MassPropsNode { result: MassPropertiesResult; origin: string[] }

interface Item { c: Component; name: string; units: number; cbe: number; mev: number; layout?: ComponentLayout }

/** Everything that carries mass, with how many physical units exist once parent quantities are multiplied in. */
function collectItems(ctx: EngineContext, inp: Inputs, warnings: string[]): Item[] {
  const items: Item[] = [];
  const visit = (c: Component, parents: number) => {
    const q = Number.isFinite(c.quantity) && c.quantity >= 0 ? c.quantity : 1;
    const units = parents * q;
    if (units === 0) return;
    const kids = ctx.children.get(c.id) ?? [];
    if (c.layout?.scope === 'assembly' && kids.length) {
      const t = ctx.total(c, 'mass', null);
      items.push({ c, name: c.name, units, cbe: t.cbe / q, mev: t.mev / q, layout: c.layout });
      const placedKid = ctx.reachable.find((k) => k !== c && k.layout?.placements?.some(hasXyz) && isUnder(ctx, k, c.id));
      if (placedKid) warnings.push(`${c.name} is placed as one assembly, so the positions of its parts (e.g. ${placedKid.name}) are not used.`);
      return;
    }
    let own: number | null = null;
    try {
      own = ctx.own(c, 'mass', null)?.v ?? null;
    } catch (e) {
      if (e instanceof CycleError || !(e instanceof EngineError)) throw e; // already reported through the mass roll-up
    }
    if (own !== null && own < 0) inp.fail(`${c.name}: negative mass cannot be used for mass properties`);
    if (own) items.push({ c, name: c.name, units, cbe: own, mev: own * (1 + ctx.marginPct(c, 'mass') / 100), layout: c.layout });
    for (const k of kids) visit(k, units);
  };
  if (ctx.root) visit(ctx.root, 1);
  const noMass = ctx.root ? ctx.missingMass(ctx.root) : [];
  if (noMass.length) warnings.push(`No mass entered, so not included: ${listNames(noMass)}.`);
  return items;
}

function isUnder(ctx: EngineContext, c: Component, ancestorId: string): boolean {
  let p = c.parentId;
  for (let i = 0; p && i < 100; i++) {
    if (p === ancestorId) return true;
    p = ctx.compById.get(p)?.parentId ?? null;
  }
  return false;
}

function listNames(names: string[], max = 4): string {
  const u = [...new Set(names)];
  return u.length > max ? `${u.slice(0, max).join(', ')} and ${u.length - max} more` : u.join(', ');
}

/** A body with its inertia per kilogram, so every mass basis can reuse it. */
interface RawBody { body: Omit<PlacedBody, 'massKg' | 'own'>; cbe: number; mev: number; ownPerKg: Tensor | null }

function buildBodies(ctx: EngineContext, inp: Inputs, items: Item[], configuration: 'stowed' | 'deployed') {
  const raw: RawBody[] = [];
  const unplaced: (MissingItem & { mev: number })[] = [];
  const unsized: (MissingItem & { mev: number })[] = [];
  const pick = (a: string | undefined, b: string | undefined) => (blank(a) ? b : a);
  const tag = configuration === 'deployed' ? 'd' : 's';
  for (const it of items) {
    const l = it.layout;
    const together = l?.arrangement === 'together';
    const whole = Math.abs(it.units - Math.round(it.units)) < 1e-9;
    if (!whole && !together) {
      inp.fail(`${it.name}: ${it.units} units cannot be placed one by one; use a whole quantity or place them together`);
      continue;
    }
    const need = together ? 1 : Math.round(it.units);
    const perBody = together ? it.units : 1;
    const dep = configuration === 'deployed' ? l?.deployed : undefined;
    const given = l?.placements ?? [];
    const extra = given.slice(need).filter(hasXyz).length;
    if (extra) inp.fail(`${it.name}: ${need + extra} positions for ${need} ${need === 1 ? 'body' : 'units'}; delete the extra ${extra === 1 ? 'position' : 'positions'}`);

    // Shape and own inertia, per kilogram.
    let shape: LayoutShape | null = null;
    let size: Vec3 | null = null;
    let ownPerKg: Tensor | null = null;
    const sizeExpr: XyzExpr = { x: pick(dep?.size?.x, l?.size?.x), y: pick(dep?.size?.y, l?.size?.y), z: pick(dep?.size?.z, l?.size?.z) };
    const wanted = dep?.shape ?? l?.shape;
    const none: string[] = [];
    if (wanted === 'point') {
      shape = 'point';
      ownPerKg = { ...ZERO_TENSOR };
    } else if (hasXyz(sizeExpr)) {
      const v = AXES.map((a) => inp.num(`layout.${it.c.id}.${tag}.size.${a}`, sizeExpr[a], DIMS.length, `${it.name} · size ${a.toUpperCase()}`, none, { min: 0 }));
      if (v.every((n): n is number => n !== null)) {
        size = v as Vec3;
        shape = wanted ?? 'box';
        try {
          ownPerKg = shapeInertia(1, shape, size);
        } catch (e) {
          inp.fail(`${it.name}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
    const inertiaSrc = inertiaGiven(dep) ? dep!.inertia! : inertiaGiven(l) && !(dep && (dep.shape || hasXyz(dep.size))) ? l!.inertia! : null;
    if (inertiaSrc) {
      const g = (k: keyof Tensor, optional: boolean) =>
        optional && blank(inertiaSrc[k]) ? 0 : inp.num(`layout.${it.c.id}.${tag}.inertia.${k}`, inertiaSrc[k], DIMS.inertia, `${it.name} · inertia I${k}`, none);
      const vals = [g('xx', false), g('yy', false), g('zz', false), g('xy', true), g('xz', true), g('yz', true)];
      ownPerKg = null;
      if (vals.every((n): n is number => n !== null)) {
        const [xx, yy, zz, xy, xz, yz] = vals as number[];
        const T = { xx, yy, zz, xy, xz, yz };
        if (!isPhysical(T)) inp.fail(`${it.name}: this inertia is not possible for a real body (each principal moment must be at most the sum of the other two)`);
        else ownPerKg = scaleTensor(T, 1 / (it.cbe * perBody));
      } else inp.fail(`${it.name}: enter Ixx, Iyy and Izz, or clear the inertia override`);
    }

    let missingUnits = 0;
    let unsizedUnits = 0;
    for (let i = 0; i < need; i++) {
      const p = given[i];
      const dp = dep?.placements?.[i];
      const src: XyzExpr = { x: pick(dp?.x, p?.x), y: pick(dp?.y, p?.y), z: pick(dp?.z, p?.z) };
      const miss: string[] = [];
      const label = need > 1 ? `${it.name} #${i + 1}` : it.name;
      const v = hasXyz(src) ? AXES.map((a) => inp.num(`layout.${it.c.id}.${tag}.${i}.${a}`, src[a], DIMS.length, `${label} · ${a.toUpperCase()}`, miss)) : [null];
      if (!v.every((n): n is number => n !== null)) {
        missingUnits++;
        continue;
      }
      if (!ownPerKg) unsizedUnits++;
      raw.push({
        body: { componentId: it.c.id, name: it.name, unit: need > 1 ? i + 1 : 0, units: it.units, together, position: v as Vec3, shape, size },
        cbe: it.cbe * perBody,
        mev: it.mev * perBody,
        ownPerKg,
      });
    }
    if (missingUnits) unplaced.push({ componentId: it.c.id, name: it.name, units: missingUnits * perBody, massKg: missingUnits * perBody * it.cbe, mev: missingUnits * perBody * it.mev });
    if (unsizedUnits) unsized.push({ componentId: it.c.id, name: it.name, units: unsizedUnits * perBody, massKg: unsizedUnits * perBody * it.cbe, mev: unsizedUnits * perBody * it.mev });
  }
  return { raw, unplaced, unsized };
}

function buildState(ctx: EngineContext, inp: Inputs, items: Item[], configuration: 'stowed' | 'deployed', basis: MassBasis, centre: Vec3): MassPropertiesState {
  const { raw, unplaced, unsized } = buildBodies(ctx, inp, items, configuration);
  const factor = (b: MassBasis, x: { cbe: number; mev: number }) => (b === 'cbe' ? x.cbe : b === 'mev' ? x.mev : x.mev * (1 + ctx.sysMargin));
  const summary = (b: MassBasis): MassSummary => {
    const r = combineBodies(raw.map((x) => ({ massKg: factor(b, x), position: x.body.position, own: x.ownPerKg ? scaleTensor(x.ownPerKg, factor(b, x)) : null })));
    const total = items.reduce((s, it) => s + it.units * factor(b, it), 0);
    return { massKg: total, cg: r?.cg ?? null, inertia: r?.inertia ?? null };
  };
  const byBasis = { cbe: summary('cbe'), mev: summary('mev'), total: summary('total') };
  const main = byBasis[basis];
  const weigh = (list: (MissingItem & { mev: number })[]) =>
    list.map(({ mev, ...m }): MissingItem => ({ ...m, massKg: factor(basis, { cbe: m.massKg, mev }) })).sort((a, b) => b.massKg - a.massKg);
  const un = weigh(unplaced);
  const us = weigh(unsized);
  const unplacedMassKg = un.reduce((s, m) => s + m.massKg, 0);
  const unsizedMassKg = us.reduce((s, m) => s + m.massKg, 0);
  const ok = main.massKg > 0;
  const noMass = ctx.root ? ctx.missingMass(ctx.root) : [];
  const cgFinal = ok && !noMass.length && main.cg !== null && unplacedMassKg <= TINY * main.massKg;
  const pr = main.inertia ? principalAxes(main.inertia) : null;
  return {
    configuration,
    basis,
    totalMassKg: main.massKg,
    unplacedMassKg,
    unplacedFraction: ok ? unplacedMassKg / main.massKg : 0,
    unsizedMassKg,
    cg: main.cg,
    cgOffset: main.cg ? [main.cg[0] - centre[0], main.cg[1] - centre[1], main.cg[2] - centre[2]] : null,
    cgFinal,
    ...(noMass.length ? { noMass } : {}),
    inertia: main.inertia,
    inertiaFinal: cgFinal && unsizedMassKg <= TINY * main.massKg,
    principalMoments: pr?.moments ?? null,
    principalAxes: pr?.axes ?? null,
    byBasis,
    bodies: raw.map((x) => ({ ...x.body, massKg: factor(basis, x), own: x.ownPerKg ? scaleTensor(x.ownPerKg, factor(basis, x)) : null })),
    unplaced: un,
    unsized: us,
  };
}

const mm = (m: number) => `${(m * 1000).toFixed(1)} mm`;
const pct = (f: number) => `${(f * 100).toFixed(f > 0 && f < 0.001 ? 3 : 1)} %`;

const allowed = (min: number | null, max: number | null) => (min === null ? `up to ${mm(max!)}` : max === null ? `at least ${mm(min)}` : `${mm(min)} to ${mm(max)}`);

const RANK: CheckStatus[] = ['fail', 'error', 'unchecked', 'warn', 'pass'];
const worst = (s: CheckStatus[]): CheckStatus => RANK.find((r) => s.includes(r)) ?? 'unchecked';

function axisStatus(v: number | null, min: number | null, max: number | null, final: boolean): CheckStatus {
  if (v === null || !final) return 'unchecked';
  if ((min !== null && v < min - 1e-12) || (max !== null && v > max + 1e-12)) return 'fail';
  const span = Math.max(Math.abs(min ?? 0), Math.abs(max ?? 0));
  const room = Math.min(max === null ? Infinity : max - v, min === null ? Infinity : v - min);
  return room < WARN_BAND * span ? 'warn' : 'pass';
}

export function massPropsNode(ctx: EngineContext): MassPropsNode | null {
  if (!wantsMassProperties(ctx)) return null;
  return ctx.memo('massprops', 'mass properties', () => {
    const cfg = ctx.project.adcs;
    const basis: MassBasis = cfg?.massBasis ?? 'cbe';
    const inp = new Inputs(ctx, 'mp');
    const warnings: string[] = [];
    if (!ctx.props.has('mass')) inp.fail('This project has no mass property');
    else if (ctx.root) {
      const t = ctx.total(ctx.root, 'mass', null);
      if (t.error) inp.errors.push(`Mass roll-up is incomplete: ${t.error}`);
    }
    const items = ctx.props.has('mass') ? collectItems(ctx, inp, warnings) : [];
    const none: string[] = [];
    const centre = AXES.map((a) => (blank(cfg?.centre?.[a]) ? 0 : inp.num(`centre.${a}`, cfg!.centre![a], DIMS.length, `Geometric centre ${a.toUpperCase()}`, none) ?? NaN)) as Vec3;
    const ff = cfg?.formFactor ?? null;
    const cds = ff && ff !== 'custom' ? CDS[ff] : null;
    let envelopeM: Vec3 | null = cds ? (cds.envelopeMm.map((v) => v / 1000) as Vec3) : null;
    if (ff === 'custom' && hasXyz(cfg?.envelope)) {
      const e = AXES.map((a) => inp.num(`envelope.${a}`, cfg!.envelope![a], DIMS.length, `Outer size ${a.toUpperCase()}`, none, { positive: true }));
      if (e.every((n) => n !== null)) envelopeM = e as Vec3;
    }

    const stowed = buildState(ctx, inp, items, 'stowed', basis, centre);
    const deployed = items.some((it) => hasDeployed(it.layout)) ? buildState(ctx, inp, items, 'deployed', basis, centre) : null;

    /* CG limits (launch configuration) */
    const limits: CgLimitResult[] = [];
    type AxisLimit = { label: string; min: number | null; max: number | null; at: (cg: Vec3) => number };
    const addLimit = (id: string, name: string, source: string, axes: AxisLimit[], broken: boolean) => {
      const final = stowed.cgFinal && inp.errors.length === 0 && !broken;
      const rows: CgAxisCheck[] = axes.map((a) => {
        const v = stowed.cg ? a.at(stowed.cg) : null;
        return { label: a.label, valueM: v, minM: a.min, maxM: a.max, status: axisStatus(v, a.min, a.max, final) };
      });
      const r: CgLimitResult = { id, name, source, status: broken ? 'error' : rows.length ? worst(rows.map((x) => x.status)) : 'unchecked', axes: rows };
      if (final && (r.status === 'pass' || r.status === 'warn')) {
        for (const b of ['cbe', 'mev'] as const) {
          const cg = stowed.byBasis[b].cg;
          if (b !== basis && cg && axes.some((a) => axisStatus(a.at(cg), a.min, a.max, true) === 'fail')) {
            r.status = 'warn';
            r.note = `Inside the limits with ${basisLabel(basis)}, outside with ${basisLabel(b)}.`;
          }
        }
      }
      limits.push(r);
    };
    if (cds) {
      addLimit('cds', `CubeSat Design Specification, ${ff}`, CDS_CG_SOURCE,
        AXES.map((a, k) => ({ label: a.toUpperCase(), min: -cds.cgLimitMm[k] / 1000, max: cds.cgLimitMm[k] / 1000, at: (cg: Vec3) => cg[k] - centre[k] })), false);
    }
    for (const l of cfg?.limits ?? []) {
      const before = inp.errors.length;
      const off: Vec3 = l.from === 'datum' ? [0, 0, 0] : centre;
      const get = (k: 'xMin' | 'xMax' | 'yMin' | 'yMax' | 'zMin' | 'zMax' | 'radialMax') => (blank(l[k]) ? null : inp.num(`limit.${l.id}.${k}`, l[k], DIMS.length, `${l.name || 'CG limit'} · ${k}`, none));
      const axes: AxisLimit[] = [];
      AXES.forEach((a, k) => {
        const min = get(`${a}Min`);
        const max = get(`${a}Max`);
        if (min !== null || max !== null) axes.push({ label: a.toUpperCase(), min, max, at: (cg) => cg[k] - off[k] });
        if (min !== null && max !== null && min > max) inp.fail(`${l.name || 'CG limit'}: ${a.toUpperCase()} minimum is above the maximum`);
      });
      const radial = get('radialMax');
      if (radial !== null) axes.push({ label: 'From Z axis', min: null, max: radial, at: (cg) => Math.hypot(cg[0] - off[0], cg[1] - off[1]) });
      addLimit(l.id, l.name || 'CG limit', l.source ?? '', axes, inp.errors.length > before);
    }

    /* Findings */
    const findings: Finding[] = [];
    const total = stowed.totalMassKg;
    if (inp.errors.length) findings.push({ id: 'inputs', title: 'Inputs', status: 'error', detail: inp.errors.join('. ') });
    if (!(total > 0)) findings.push({ id: 'coverage', title: 'Mass with a position', status: 'unchecked', detail: 'No component has a mass yet.' });
    else if (stowed.unplacedMassKg > TINY * total) {
      findings.push({
        id: 'coverage', title: 'Mass with a position', status: 'unchecked',
        detail: `${pct(stowed.unplacedFraction)} of the mass has no position (${listNames(stowed.unplaced.map((u) => u.name))}). CG and inertia are provisional and cannot be checked.`,
      });
    } else findings.push({ id: 'coverage', title: 'Mass with a position', status: 'pass', detail: 'Every component with mass has a position.' });
    if (stowed.unsizedMassKg > TINY * total) {
      findings.push({
        id: 'sizes', title: 'Component sizes', status: 'unchecked',
        detail: `${listNames(stowed.unsized.map((u) => u.name))}: position but no size (${pct(stowed.unsizedMassKg / total)} of the mass). Inertia is too low until a size is entered or the part is set to Point.`,
      });
    }
    for (const l of limits) {
      const shown = l.axes.filter((a) => a.status === 'fail' || a.status === 'warn');
      const detail =
        l.status === 'unchecked' ? (l.axes.length ? 'Not checked until every component has a position.' : 'No limits entered.')
        : l.status === 'error' ? 'A limit has an error.'
        : (shown.length ? shown : l.axes).map((a) => `${a.label} ${a.valueM === null ? '-' : mm(a.valueM)} (allowed ${allowed(a.minM, a.maxM)})`).join('; ') + (l.note ? `. ${l.note}` : '');
      const f: Finding = { id: `cg_${l.id}`, title: `CG: ${l.name}`, status: l.status, detail };
      if (l.source) f.source = l.source;
      findings.push(f);
    }
    if (!limits.length) findings.push({ id: 'cg_none', title: 'CG limits', status: 'unchecked', detail: 'Choose a form factor or enter the limits of your deployer.' });
    if (cds && total > 0) {
      const m = stowed.byBasis.total.massKg;
      const over = m > cds.maxMassKg * (1 + 1e-9);
      findings.push({
        id: 'cds_mass', title: `Mass: CubeSat Design Specification, ${ff}`, status: inp.errors.length ? 'unchecked' : over ? 'warn' : 'pass', source: CDS_MASS_SOURCE,
        detail: `${m.toFixed(3)} kg with all margins; typical maximum ${cds.maxMassKg.toFixed(2)} kg.${over ? ' Heavier CubeSats need the agreement of the deployer or launch provider.' : ''}`,
      });
    }
    if (envelopeM) {
      const half = envelopeM.map((v) => v / 2);
      const slack = [CDS_PROTRUSION_MM / 1000, CDS_PROTRUSION_MM / 1000, 0];
      const outside = stowed.bodies.filter((b) => b.size && AXES.some((_a, k) => Math.abs(b.position[k] - centre[k]) + b.size![k] / 2 > half[k] + (cds ? slack[k] : 0) + 5e-5));
      if (outside.length) {
        findings.push({
          id: 'envelope', title: 'Stowed envelope', status: 'warn', ...(cds ? { source: 'CDS Rev. 14.1 §2.2.3 (6.5 mm beyond the rails on side faces)' } : {}),
          detail: `Outside the outer dimensions while stowed: ${listNames(outside.map((b) => b.name))}.`,
        });
      }
    }
    const perUnit = (it: Item) => (basis === 'cbe' ? it.cbe : basis === 'mev' ? it.mev : it.mev * (1 + ctx.sysMargin));
    const list = items.map((it) => ({ componentId: it.c.id, name: it.name, units: it.units, unitMassKg: perUnit(it) }));
    return { result: { formFactor: ff, envelopeM, items: list, centreM: centre, stowed, deployed, limits, findings, errors: inp.errors, warnings }, origin: inp.origin };
  });
}

export const basisLabel = (b: MassBasis) => (b === 'cbe' ? 'CBE masses' : b === 'mev' ? 'masses with maturity margin' : 'masses with maturity and system margin');

/* ------------------------------------------------------------------ */
/* Disturbances, actuators, pointing                                   */
/* ------------------------------------------------------------------ */

export interface AdcsNode { result: AdcsResult; origin: string[] }

function eccentricity(ctx: EngineContext): number {
  const o = ctx.project.orbit;
  if (o?.source === 'tle' && o.tle?.line2) return Number(`0.${o.tle.line2.slice(26, 33).trim()}`) || 0;
  if (o?.source === 'omm' && o.omm) return Number(o.omm.ECCENTRICITY) || 0;
  return o?.elements?.eccentricity ?? 0;
}

const TORQUE_LABEL: Record<TorqueKey, [string, string]> = {
  gravity: ['Gravity gradient', '3μ/(2R³) · |Imax − Imin| · sin 2θ'],
  aero: ['Aerodynamic drag', '½ ρ Cd A V² · arm'],
  solar: ['Solar pressure', 'Φ/c · A (1 + q) · arm'],
  magnetic: ['Residual magnetic dipole', 'D · B'],
};

export function adcsNode(ctx: EngineContext): AdcsNode | null {
  const cfg = ctx.project.adcs;
  if (!cfg) return null;
  return ctx.memo('adcs', 'pointing and actuators', () => {
    const mp = massPropsNode(ctx)!.result;
    const inp = new Inputs(ctx, 'adcs');
    const warnings: string[] = [];
    const missing: Record<string, string[]> = {};
    const findings: Finding[] = [];
    const S = mp.deployed ?? mp.stowed;
    const bodyOk = mp.errors.length === 0;
    const I = bodyOk && S.inertiaFinal ? S.principalMoments : null;
    const needInertia = bodyOk ? 'inertia (positions and sizes of all components)' : 'inertia (layout inputs have errors)';

    /* Orbit */
    const el = ctx.project.orbit?.elements;
    const o = ctx.ext.orbit;
    const altitudeKm = o && Number.isFinite(o.altitudeKm) ? o.altitudeKm : el && Number.isFinite(el.altitudeKm) ? el.altitudeKm : null;
    const inclination = o && Number.isFinite(o.inclinationDeg) ? o.inclinationDeg : el?.inclinationDeg ?? null;
    const ecc = eccentricity(ctx);
    let R = 0, perigeeKm: number | null = null, periodS: number | null = null, density: number | null = null, speed = 0;
    let field: AdcsResult['field'] = null;
    const dist = cfg.disturbance;
    if (altitudeKm !== null && altitudeKm > 0) {
      const aKm = R_EARTH_KM + altitudeKm;
      perigeeKm = aKm * (1 - ecc) - R_EARTH_KM;
      R = D.orbitRadiusM(perigeeKm);
      periodS = (2 * Math.PI) / D.meanMotion(aKm * 1000);
      density = atmosphereDensity(perigeeKm, dist?.solarActivity ?? 'high');
      speed = Math.sqrt(MU_EARTH * (2 / (aKm * (1 - ecc)) - 1 / aKm)) * 1000;
      if (inclination !== null) field = D.orbitField(R, inclination);
      if (perigeeKm < 150) warnings.push('Perigee is below 150 km: the drag torque estimate is not valid there.');
    }
    const noOrbit = altitudeKm === null || altitudeKm <= 0;

    /* Torques */
    const constant: Record<TorqueKey, boolean> = dist?.attitude === 'inertial' ? { gravity: false, aero: false, solar: true, magnetic: false } : { gravity: true, aero: true, solar: false, magnetic: false };
    const row = (key: TorqueKey, f: (miss: string[]) => number | null): TorqueRow => {
      const miss: string[] = [];
      const v = f(miss);
      return { key, label: TORQUE_LABEL[key][0], formula: TORQUE_LABEL[key][1], constant: constant[key], torqueNm: miss.length || v === null || !Number.isFinite(v) ? null : v, missing: miss };
    };
    const arm = (key: 'aeroArm' | 'solarArm', label: string, miss: string[]): number | null => {
      if (!blank(dist?.[key])) return inp.num(key, dist![key], DIMS.length, label, miss, { min: 0 });
      if (bodyOk && S.cgFinal && S.cgOffset) return Math.hypot(...S.cgOffset);
      miss.push(`${label} (or a final CG)`);
      return null;
    };
    const torques: TorqueRow[] = [
      row('gravity', (m) => {
        const th = inp.num('maxOffNadir', dist?.maxOffNadir, DIMLESS, 'largest angle from local vertical', m, { min: 0, angle: true });
        if (!I) m.push(needInertia);
        if (noOrbit) m.push('orbit');
        return I && th !== null ? D.gravityGradientTorque(R, I[2] - I[0], th) : null;
      }),
      row('aero', (m) => {
        const a = inp.num('ramArea', dist?.ramArea, DIMS.area, 'area facing the flight direction', m, { min: 0 });
        const cd = inp.num('cd', dist?.cd, DIMLESS, 'drag coefficient', m, { positive: true });
        const x = arm('aeroArm', 'drag lever arm', m);
        if (noOrbit) m.push('orbit');
        return a !== null && cd !== null && x !== null && density !== null ? D.aeroTorque(density, cd, a, speed, x) : null;
      }),
      row('solar', (m) => {
        const a = inp.num('sunArea', dist?.sunArea, DIMS.area, 'area facing the Sun', m, { min: 0 });
        const q = inp.num('reflectance', dist?.reflectance, DIMLESS, 'reflectance', m, { min: 0, max: 1 });
        const x = arm('solarArm', 'solar pressure lever arm', m);
        return a !== null && q !== null && x !== null ? D.solarTorque(a, q, x) : null;
      }),
      row('magnetic', (m) => {
        const d = inp.num('residualDipole', dist?.residualDipole, DIPOLE, 'residual magnetic dipole', m, { min: 0 });
        if (!field) m.push('orbit');
        return d !== null && field ? d * field.maxT : null;
      }),
    ];
    for (const t of torques) missing[`torque_${t.key === 'gravity' ? 'gravity_gradient' : t.key}`] = t.missing;
    const allTorques = torques.every((t) => t.torqueNm !== null);
    const totalTorque = allTorques ? torques.reduce((s, t) => s + t.torqueNm!, 0) : null;
    missing.torque_total = [...new Set(torques.flatMap((t) => t.missing))];

    /* Wheels */
    const A = cfg.actuators;
    const base: string[] = [...missing.torque_total];
    const mf = inp.num('marginFactor', A?.marginFactor, DIMLESS, 'margin factor', base, { min: 1 });
    const sum = (c: boolean) => torques.filter((t) => t.constant === c).reduce((s, t) => s + (t.torqueNm ?? NaN), 0);
    const mMom = [...base];
    const orbits = inp.num('orbitsBetweenDumps', A?.orbitsBetweenDumps, DIMLESS, 'orbits between momentum dumps', mMom, { min: 0 });
    const cyclic = allTorques && periodS ? D.cyclicMomentum(sum(false), periodS) : null;
    const secular = allTorques && periodS && orbits !== null ? D.secularMomentum(sum(true), periodS, orbits) : null;
    const noSlew = blank(A?.slewAngle) && blank(A?.slewTime);
    let slewT: number | null = noSlew ? 0 : null;
    let slewH: number | null = noSlew ? 0 : null;
    const mSlew: string[] = [];
    if (noSlew) warnings.push('No slew entered: wheel sizes cover disturbance torques only.');
    else {
      const ang = inp.num('slewAngle', A?.slewAngle, DIMLESS, 'slew angle', mSlew, { min: 0, angle: true });
      const time = inp.num('slewTime', A?.slewTime, DIMS.time, 'slew time', mSlew, { positive: true });
      if (!I) mSlew.push(needInertia);
      if (I && ang !== null && time !== null) {
        slewT = D.slewTorque(ang, I[2], time);
        slewH = D.slewMomentum(ang, I[2], time);
      }
    }
    missing.slew_torque = noSlew ? ['slew angle and time'] : mSlew;
    missing.slew_momentum = missing.slew_torque;
    missing.wheel_momentum_required = [...new Set([...mMom, ...mSlew])];
    missing.wheel_torque_required = [...new Set([...base, ...mSlew])];
    const reqH = mf !== null && cyclic !== null && secular !== null && slewH !== null ? mf * (cyclic + secular) + slewH : null;
    const reqT = mf !== null && totalTorque !== null && slewT !== null ? mf * totalTorque + slewT : null;
    const installed = (key: 'wheelMomentum' | 'wheelTorque' | 'torquerDipole', dim: Dim, label: string, ref: string, reqRef: string, need: number | null): number | null => {
      const m = [...missing[reqRef]];
      const v = inp.num(key, A?.[key], dim, label, m, { min: 0 });
      missing[ref] = m;
      return v !== null && need !== null && need > 0 ? v / need - 1 : null;
    };
    const marginH = installed('wheelMomentum', MOMENTUM, 'installed wheel momentum per axis', 'wheel_momentum_margin', 'wheel_momentum_required', reqH);
    const marginT = installed('wheelTorque', TORQUE, 'installed wheel torque per axis', 'wheel_torque_margin', 'wheel_torque_required', reqT);

    /* Torquers and detumbling */
    missing.torquer_dipole_required = [...base];
    const reqD = mf !== null && totalTorque !== null && field ? D.torquerDipole(mf * totalTorque, field.minT) : null;
    const marginD = installed('torquerDipole', DIPOLE, 'installed magnetorquer dipole per axis', 'torquer_dipole_margin', 'torquer_dipole_required', reqD);
    const none: string[] = [];
    const dip = blank(A?.torquerDipole) ? null : inp.num('torquerDipole', A!.torquerDipole, DIPOLE, 'installed magnetorquer dipole per axis', none, { min: 0 });
    const mDes: string[] = [];
    if (dip === null || dip === 0) mDes.push('installed magnetorquer dipole per axis');
    const duty = inp.num('torquerDuty', A?.torquerDuty, DIMLESS, 'magnetorquer duty cycle', mDes, { positive: true, max: 1 });
    if (!field) mDes.push('orbit');
    const mDet = [...mDes];
    const wheelH = blank(A?.wheelMomentum) ? null : inp.num('wheelMomentum', A!.wheelMomentum, MOMENTUM, 'installed wheel momentum per axis', none, { min: 0 });
    if (wheelH === null) mDes.push('installed wheel momentum per axis');
    const desat = dip && duty && field && wheelH !== null ? D.desaturationTime(wheelH, dip, field.meanT, duty) : null;
    missing.desaturation_time = mDes;
    const from = inp.num('detumbleFrom', A?.detumbleFrom, RATE, 'rate after separation', mDet, { positive: true });
    const to = inp.num('detumbleTo', A?.detumbleTo, RATE, 'target rate', mDet, { positive: true });
    if (!I) mDet.push(needInertia);
    let detumbleS: number | null = null;
    let gain: number | null = null;
    if (I && periodS && inclination !== null) {
      const n = (2 * Math.PI) / periodS;
      const inc = Math.abs(inclination) > 90 ? 180 - Math.abs(inclination) : Math.abs(inclination);
      gain = D.bdotGain(n, inc * DEG, I[0]);
      if (from !== null && to !== null && dip && duty && field && gain > 0) {
        if (to < 2 * n * (1 - 1e-9)) {
          const msg = `Target rate: magnetic detumbling alone only reaches about twice the orbital rate (${((2 * n) / DEG).toFixed(2)} deg/s)`;
          inp.fail(msg);
          mDet.push('a target rate above twice the orbital rate');
        } else detumbleS = D.detumbleTimeS({ iMax: I[2], gain, dipole: dip, meanFieldT: field.meanT, duty, from, to });
      }
      if (inc < 15 && detumbleS !== null) warnings.push('Low inclination: the field direction hardly changes, so magnetic detumbling is slower than estimated and one axis may stay uncontrolled.');
    }
    missing.detumble_time = mDet;

    const sizeFinding = (id: string, title: string, margin: number | null, miss: string[], text: string) => {
      const status: CheckStatus = margin === null ? 'unchecked' : margin < -1e-9 ? 'fail' : margin < WARN_BAND ? 'warn' : 'pass';
      findings.push({ id, title, status, detail: margin === null ? `Needs: ${[...new Set(miss)].join(', ')}.` : `${text} ${margin >= 0 ? '+' : ''}${(margin * 100).toFixed(0)} % margin.`, source: 'New SMAD §19.1, table 19-11' });
    };
    if (A) {
      sizeFinding('wheel_momentum', 'Wheel momentum', marginH, missing.wheel_momentum_margin, `Needs ${((reqH ?? 0) * 1000).toPrecision(3)} mN·m·s per axis.`);
      sizeFinding('wheel_torque', 'Wheel torque', marginT, missing.wheel_torque_margin, `Needs ${((reqT ?? 0) * 1000).toPrecision(3)} mN·m per axis.`);
      sizeFinding('torquer_dipole', 'Magnetorquer dipole', marginD, missing.torquer_dipole_margin, `Needs ${(reqD ?? 0).toPrecision(3)} A·m² per axis.`);
    }

    /* Pointing budget */
    let pointing: PointingResult | null = null;
    if (cfg.pointing) {
      const P = cfg.pointing;
      const n = P.sigmaLevel ?? 3;
      const miss: string[] = [];
      const terms: (PointingTerm & { group: PointingGroup })[] = [];
      const rows: PointingResult['rows'] = P.sources.map((s) => {
        const m: string[] = [];
        const v = inp.num(`src.${s.id}`, s.value, DIMLESS, s.name || 'Error source', m, { angle: true });
        const r: PointingResult['rows'][number] = { id: s.id, name: s.name, group: s.group, kind: s.kind, meanRad: null, sigmaRad: null };
        if (v === null) {
          miss.push(...m);
          r.error = blank(s.value) ? 'no value' : 'error';
          return r;
        }
        const t: PointingTerm & { group: PointingGroup } = { kind: s.kind, valueRad: v, sigma: s.sigma ?? 1, group: s.group };
        terms.push(t);
        const st = termStats(t);
        r.meanRad = st.mean;
        r.sigmaRad = st.sigma;
        return r;
      });
      if (!P.sources.length) miss.push('at least one error source');
      const c = combinePointing(terms, n);
      const total = miss.length ? null : c.total;
      missing.pointing_error = [...miss];
      const mReq = [...miss];
      const req = inp.num('pointing.requirement', P.requirement, DIMLESS, 'pointing requirement', mReq, { positive: true, angle: true });
      missing.pointing_margin = mReq;
      const margin = total !== null && req !== null ? (req - total) / req : null;
      const mGround = [...miss];
      let look: number | null = 0;
      if (!blank(P.lookAngle)) look = inp.num('pointing.lookAngle', P.lookAngle, DIMLESS, 'look angle', mGround, { min: 0, angle: true });
      if (noOrbit) mGround.push('orbit');
      const ground = (e: number | null) => (e !== null && look !== null && !noOrbit ? groundErrorM(e, altitudeKm!, look) : null);
      const ge = ground(total);
      if (ge === null && total !== null && look !== null && !noOrbit) mGround.push('a line of sight that hits the Earth');
      missing.ground_error = mGround;
      const groups: GroupTotal[] = (['knowledge', 'control', 'thermal', 'alignment', 'other'] as PointingGroup[])
        .filter((g) => terms.some((t) => t.group === g))
        .map((g) => {
          const x = combinePointing(terms.filter((t) => t.group === g), n);
          return { group: g, bias: x.bias, sigma: x.sigma, total: x.total };
        });
      const status: CheckStatus = margin === null ? 'unchecked' : margin < -1e-9 ? 'fail' : margin < WARN_BAND ? 'warn' : 'pass';
      pointing = {
        biasRad: c.bias, sigmaRad: c.sigma, sigmaLevel: n, totalRad: total, requirementRad: req, margin, status,
        groundErrorM: ge, requirementGroundM: ground(req), groups, rows, missing: mReq,
      };
      findings.push({
        id: 'pointing', title: 'Pointing error', status, source: 'ECSS-E-HB-60-10A §5.5.4',
        detail: margin === null ? `Needs: ${[...new Set(mReq)].join(', ')}.` : `${(total! / DEG).toPrecision(3)} deg at ${n} sigma against ${(req! / DEG).toPrecision(3)} deg.`,
      });
    }
    if (inp.errors.length) findings.unshift({ id: 'adcs_inputs', title: 'Inputs', status: 'error', detail: inp.errors.join('. ') });

    const result: AdcsResult = {
      altitudeKm, perigeeKm, periodS, densityKgM3: density, field, configuration: S.configuration, torques, totalTorqueNm: totalTorque,
      wheel: { cyclicNms: cyclic, secularNms: secular, slewNms: noSlew ? null : slewH, requiredNms: reqH, slewTorqueNm: noSlew ? null : slewT, requiredTorqueNm: reqT, momentumMargin: marginH, torqueMargin: marginT },
      torquer: { requiredAm2: reqD, margin: marginD, desaturationS: desat },
      detumble: { timeS: detumbleS, gainNms: gain },
      pointing, missing, findings, errors: inp.errors, warnings,
    };
    return { result, origin: inp.origin };
  });
}

/* ------------------------------------------------------------------ */
/* References                                                          */
/* ------------------------------------------------------------------ */

type StateDef = [(s: MassPropertiesState) => number | null, Dim, string, string, 'cg' | 'inertia' | 'none'];
const cgDefs: Record<string, StateDef> = {
  offset_x: [(s) => s.cgOffset?.[0] ?? null, DIMS.length, 'mm', 'CG offset X', 'cg'],
  offset_y: [(s) => s.cgOffset?.[1] ?? null, DIMS.length, 'mm', 'CG offset Y', 'cg'],
  offset_z: [(s) => s.cgOffset?.[2] ?? null, DIMS.length, 'mm', 'CG offset Z', 'cg'],
  offset: [(s) => (s.cgOffset ? Math.hypot(...s.cgOffset) : null), DIMS.length, 'mm', 'CG distance from the geometric centre', 'cg'],
};
const inertiaDefs: Record<string, StateDef> = {
  xx: [(s) => s.inertia?.xx ?? null, DIMS.inertia, 'kg*m^2', 'Ixx about the CG', 'inertia'],
  yy: [(s) => s.inertia?.yy ?? null, DIMS.inertia, 'kg*m^2', 'Iyy about the CG', 'inertia'],
  zz: [(s) => s.inertia?.zz ?? null, DIMS.inertia, 'kg*m^2', 'Izz about the CG', 'inertia'],
  xy: [(s) => s.inertia?.xy ?? null, DIMS.inertia, 'kg*m^2', 'Ixy about the CG (tensor sign)', 'inertia'],
  xz: [(s) => s.inertia?.xz ?? null, DIMS.inertia, 'kg*m^2', 'Ixz about the CG (tensor sign)', 'inertia'],
  yz: [(s) => s.inertia?.yz ?? null, DIMS.inertia, 'kg*m^2', 'Iyz about the CG (tensor sign)', 'inertia'],
  min: [(s) => s.principalMoments?.[0] ?? null, DIMS.inertia, 'kg*m^2', 'Smallest principal moment', 'inertia'],
  max: [(s) => s.principalMoments?.[2] ?? null, DIMS.inertia, 'kg*m^2', 'Largest principal moment', 'inertia'],
};
const UNPLACED: StateDef = [(s) => s.unplacedFraction, DIMLESS, '%', 'Share of mass without a position', 'none'];

type AdcsDef = [(r: AdcsResult) => number | null | undefined, Dim, string, string];
const torqueOf = (k: TorqueKey) => (r: AdcsResult) => r.torques.find((t) => t.key === k)?.torqueNm;
const adcsDefs: Record<string, AdcsDef> = {
  torque_gravity_gradient: [torqueOf('gravity'), TORQUE, 'uN*m', 'Gravity-gradient torque'],
  torque_aero: [torqueOf('aero'), TORQUE, 'uN*m', 'Aerodynamic torque'],
  torque_solar: [torqueOf('solar'), TORQUE, 'uN*m', 'Solar-pressure torque'],
  torque_magnetic: [torqueOf('magnetic'), TORQUE, 'uN*m', 'Residual-dipole torque'],
  torque_total: [(r) => r.totalTorqueNm, TORQUE, 'uN*m', 'Sum of worst-case disturbance torques'],
  wheel_momentum_required: [(r) => r.wheel.requiredNms, MOMENTUM, 'mN*m*s', 'Wheel momentum required per axis'],
  wheel_torque_required: [(r) => r.wheel.requiredTorqueNm, TORQUE, 'mN*m', 'Wheel torque required per axis'],
  wheel_momentum_margin: [(r) => r.wheel.momentumMargin, DIMLESS, '%', 'Wheel momentum margin'],
  wheel_torque_margin: [(r) => r.wheel.torqueMargin, DIMLESS, '%', 'Wheel torque margin'],
  slew_torque: [(r) => r.wheel.slewTorqueNm, TORQUE, 'mN*m', 'Slew torque'],
  slew_momentum: [(r) => r.wheel.slewNms, MOMENTUM, 'mN*m*s', 'Slew momentum'],
  torquer_dipole_required: [(r) => r.torquer.requiredAm2, DIPOLE, 'A*m^2', 'Magnetorquer dipole required per axis'],
  torquer_dipole_margin: [(r) => r.torquer.margin, DIMLESS, '%', 'Magnetorquer dipole margin'],
  desaturation_time: [(r) => r.torquer.desaturationS, DIMS.time, 'min', 'Time to dump full wheels'],
  detumble_time: [(r) => r.detumble.timeS, DIMS.time, 'h', 'Detumble time (estimate)'],
  pointing_error: [(r) => r.pointing?.totalRad, DIMLESS, 'deg', 'Pointing error'],
  pointing_margin: [(r) => r.pointing?.margin, DIMLESS, '%', 'Pointing margin'],
  ground_error: [(r) => r.pointing?.groundErrorM, DIMS.length, 'km', 'Pointing error on the ground'],
};

const withDeployed = (defs: Record<string, StateDef>) => [...Object.keys(defs), ...Object.keys(defs).map((k) => `deployed_${k}`)];
const NAMES: Record<string, Set<string>> = {
  cg: new Set([...withDeployed(cgDefs), 'mass_without_position']),
  inertia: new Set(withDeployed(inertiaDefs)),
  adcs: new Set(Object.keys(adcsDefs)),
};

/**
 * cg, inertia and adcs are NOT reserved words ("adcs" is a common component name). A path such as adcs.mass still means
 * the component; only result names that are not one of its properties resolve here.
 */
export function isAdcsPath(segs: string[], hasComponent: (slug: string) => boolean, hasProperty: (key: string) => boolean): boolean {
  const names = NAMES[segs[0]];
  if (!names || segs.length < 2) return false;
  if (!hasComponent(segs[0])) return true;
  return segs.length === 2 && names.has(segs[1]) && !hasProperty(segs[1]);
}
export const isAdcsResultName = (ns: string, key: string): boolean => !!NAMES[ns]?.has(key);

type Resolved = { q: Quantity; displayUnit?: string };

function stateValue(node: MassPropsNode, def: StateDef, deployed: boolean, name: string): Resolved {
  const r = node.result;
  const s = deployed ? r.deployed ?? r.stowed : r.stowed;
  if (r.errors.length) throw new DepError(`"${name}" is unavailable: mass properties are incomplete (${r.errors[0]})`, r.errors[0]);
  if (!(s.totalMassKg > 0)) throw new EngineError(`${name} is not available: no component has a mass`);
  if (def[4] !== 'none' && !s.cgFinal) throw new EngineError(`${name} is not final: ${s.noMass ? `no mass entered for ${listNames(s.noMass)}` : `${pct(s.unplacedFraction)} of the mass has no position`}`);
  if (def[4] === 'inertia' && !s.inertiaFinal) throw new EngineError(`${name} is not final: ${listNames(s.unsized.map((u) => u.name), 3)} ${s.unsized.length === 1 ? 'has' : 'have'} no size`);
  const v = def[0](s);
  if (v === null || !Number.isFinite(v)) throw new EngineError(`${name} is not available`);
  return { q: { v, d: def[1] }, displayUnit: def[2] };
}

export function lookupAdcs(ctx: EngineContext, segs: string[], name: string): Resolved {
  const [ns, key] = segs;
  if (segs.length !== 2 || !NAMES[ns].has(key)) throw new RefError(`Unknown value "${name}" (available: ${[...NAMES[ns]].map((k) => `${ns}.${k}`).join(', ')})`);
  if (ns !== 'adcs') {
    const node = massPropsNode(ctx);
    if (!node) throw new EngineError(`${name} is not available: no component has a position yet`);
    if (key === 'mass_without_position') return stateValue(node, UNPLACED, false, name);
    const deployed = key.startsWith('deployed_');
    return stateValue(node, (ns === 'cg' ? cgDefs : inertiaDefs)[deployed ? key.slice(9) : key], deployed, name);
  }
  const node = adcsNode(ctx);
  if (!node) throw new EngineError(`${name} is not available: set up Mass & pointing first`);
  const def = adcsDefs[key];
  const v = def[0](node.result);
  if (v === null || v === undefined || !Number.isFinite(v)) {
    const m = node.result.missing[key] ?? [];
    throw new EngineError(m.length ? `${name} needs: ${m.join(', ')}` : `${name} is not available`);
  }
  return { q: { v, d: def[1] }, displayUnit: def[2] };
}

/** Available references for autocomplete, trade studies and comparisons. */
export function adcsReferences(ctx: EngineContext): RefInfo[] {
  if (!wantsMassProperties(ctx)) return [];
  const out: RefInfo[] = [];
  const add = (ns: string, key: string, label: string) => {
    if (!isAdcsPath([ns, key], (s) => ctx.compBySlug.has(s), (k) => ctx.props.has(k))) return;
    try {
      const r = lookupAdcs(ctx, [ns, key], `${ns}.${key}`);
      out.push({ ref: `${ns}.${key}`, label, si: r.q.v, unit: unitStringOf(r.q.d), group: 'adcs', ...(r.displayUnit ? { displayUnit: r.displayUnit } : {}) });
    } catch (e) {
      if (!(e instanceof EngineError)) throw e;
    }
  };
  const hasDep = !!massPropsNode(ctx)?.result.deployed;
  for (const [ns, defs] of [['cg', cgDefs], ['inertia', inertiaDefs]] as const) {
    for (const [k, d] of Object.entries(defs)) {
      add(ns, k, `Mass properties · ${d[3]}`);
      if (hasDep) add(ns, `deployed_${k}`, `Mass properties · ${d[3]} (deployed)`);
    }
  }
  add('cg', 'mass_without_position', `Mass properties · ${UNPLACED[3]}`);
  for (const [k, d] of Object.entries(adcsDefs)) add('adcs', k, `Pointing · ${d[3]}`);
  return out;
}
