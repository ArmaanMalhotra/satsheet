/** Inputs that several pages ask for and that must agree. Only disagreements that make a result too good are reported. */
import type { Evaluation, ExternalInputs, Project } from '../model/types';
import { deorbitDv } from '../orbit/deltav';
import { evaluateExpression } from '.';
import { nameList } from './evaluate';

const DAYS_PER_YEAR = 365.25;
const days = (y: number) => Math.round(y * 365);
const years = (y: number) => `${Number(y.toFixed(2))} year${y === 1 ? '' : 's'}`;

export function missionLengthNotes(project: Project): string[] {
  const plain = (e?: string): number | undefined => {
    if (!e?.trim()) return undefined;
    const v = evaluateExpression(e, project, {});
    if (!('si' in v) || !(v.si > 0)) return undefined;
    return v.unit === '' ? v.si : v.unit === 's' ? v.si / (DAYS_PER_YEAR * 86400) : undefined;
  };
  const array = project.power?.arrayMode === 'panels' ? plain(project.power.panels?.missionYears) : undefined;
  const licensing = project.regulatory?.missionYears;
  const makeup = Math.max(0, ...(project.propulsion?.maneuvers ?? []).map((m) => (m.kind === 'dragMakeup' ? (m.years ?? 0) : 0)));
  const plans = ([[licensing, 'Licensing & debris'], [array, 'solar array ageing'], [makeup, 'drag make-up']] as [number | undefined, string][]).flatMap(([y, page]) => (y ? [[y, page] as const] : []));
  if (!plans.length) return [];
  const longest = plans.reduce((a, b) => (b[0] > a[0] ? b : a));
  const out: string[] = [];
  const orbitYears = project.orbit.analysis.missionDays / DAYS_PER_YEAR;
  if (orbitYears < longest[0] * 0.99 && orbitYears < 9.9) // the Orbit page looks at most 3650 days ahead
    out.push(`The Orbit page looks ${project.orbit.analysis.missionDays} days ahead, but ${longest[1]} uses ${years(longest[0])}. The longest eclipse may come later: set the mission length there to ${Math.min(3650, days(longest[0]))} days.`);
  const flown = Math.max(licensing ?? 0, makeup);
  if (array !== undefined && array < flown * 0.99)
    out.push(`The solar array is aged for ${years(array)}, but ${flown === licensing ? 'Licensing & debris says the mission lasts' : 'drag make-up is planned for'} ${years(flown)}, so end-of-life power is too high.`);
  if (makeup && licensing !== undefined && makeup < licensing * 0.99 && project.regulatory?.altitudeControl !== 'natural')
    out.push(`Drag make-up covers ${years(makeup)}, but Licensing & debris says the mission lasts ${years(licensing)}, so propellant may be missing.`);
  return out;
}

export interface DisposalPlan {
  /** A deorbit burn is in the design. */
  planned: boolean;
  /** Re-entry time after the burn, when Licensing & debris can work it out. */
  years: number | null;
  /** Does natural decay alone meet the limit? */
  drag: 'pass' | 'fail' | 'unchecked';
  /** Does the planned burn meet it? Null without a burn. */
  burn: 'pass' | 'fail' | 'unchecked' | null;
  /** Why the burn or the decay cannot be relied on yet. */
  problem: string | null;
}

/** The burn counts only when the propulsion budget holds it: a manoeuvre at least that deep, and propellant for all manoeuvres. */
export function disposalPlan(project: Project, ext: ExternalInputs, ev: Evaluation): DisposalPlan {
  const lt = ev.lifetime;
  const limit = project.lifetime?.limitYears ?? 5;
  const noMass = (names?: string[]) => (names?.length ? `No mass entered for ${nameList(names)}` : null);
  const blank = noMass(ev.mass.missing);
  const decayBlank = noMass(lt?.missingMass);
  const drag = !lt || !Number.isFinite(lt.lifetimeYears) ? 'unchecked' : !lt.compliant ? 'fail' : decayBlank ? 'unchecked' : 'pass';
  const perigee = project.regulatory?.disposalPerigeeKm;
  const maneuvers = project.propulsion?.maneuvers ?? [];
  const burns = maneuvers.filter((m) => m.kind === 'deorbit');
  const planned = perigee !== undefined || burns.length > 0;
  if (!planned) return { planned, years: null, drag, burn: null, problem: drag === 'unchecked' ? decayBlank : null };
  if (perigee === undefined) return { planned, years: null, drag, burn: 'unchecked', problem: 'Set the perigee after the deorbit burn on Licensing & debris' };
  const value = (ref: string) => {
    const v = evaluateExpression(ref, project, ext);
    return 'si' in v && Number.isFinite(v.si) ? v.si : null;
  };
  const t = value('orbit.disposal_time');
  const years = t === null ? null : t / (DAYS_PER_YEAR * 86400);
  const deepest = Math.min(...burns.map((m) => m.targetAltitudeKm ?? 50)); // the Δv budget uses 50 km when it is left empty
  // A burn entered as plain Δv counts when it is named so and large enough for this perigee.
  const typed = maneuvers.filter((m) => m.kind === 'custom' && /de-?orbit|disposal|re-?entry/i.test(m.name));
  const from = Math.max(ext.orbit?.altitudeKm ?? NaN, ...maneuvers.flatMap((m) => (m.kind === 'hohmann' && m.targetAltitudeKm !== undefined ? [m.targetAltitudeKm] : [])));
  const need = deorbitDv(from, perigee);
  const have = typed.reduce((a, m) => a + (ev.deltaV?.maneuvers.find((x) => x.id === m.id)?.dvMs ?? 0), 0);
  const enough = typed.length > 0 && have >= need * 0.999;
  const propellant = value('deltav.propellant_margin');
  const fail = years !== null && years > limit ? null : propellant !== null && propellant < 0 ? 'The loaded propellant does not cover all manoeuvres' : undefined;
  if (fail !== undefined) return { planned, years, drag, burn: 'fail', problem: fail };
  const problem = years === null ? 'The time after the burn cannot be calculated: see Licensing & debris'
    : !burns.length && typed.length && !enough ? `Lowering the perigee to ${perigee} km takes ${need.toFixed(0)} m/s, but “${typed[0].name}” has ${have.toFixed(0)} m/s`
    : !burns.length && !enough ? `Licensing & debris counts on a burn to ${perigee} km, but the Propulsion page has no manoeuvre of type Deorbit`
    : !enough && deepest > perigee + 0.5 ? `Licensing & debris counts on a burn to ${perigee} km, but the deorbit manoeuvre on the Propulsion page goes to ${deepest} km`
    : propellant === null ? 'Enter the loaded propellant on the Propulsion page to check that the burn is possible'
    : blank;
  return { planned, years, drag, burn: problem ? 'unchecked' : 'pass', problem };
}
