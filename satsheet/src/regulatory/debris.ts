/**
 * Debris checks: time to re-entry after the mission against the applicable disposal rule, re-entry casualty
 * expectation, and results the user brings from NASA DAS (collision probabilities).
 *
 * Collision probability is not computed here: NASA-STD-8719.14C Eq. 4.5-1 (P = F·A·T) needs the debris flux F,
 * which NASA publishes only inside DAS/ORDEM. The user enters the DAS result instead.
 */
import type { RegulatoryConfig } from '../model/types';
import { estimateLifetime, MAX_LIFETIME_YEARS } from '../orbit/lifetime';
import type { SolarActivity } from '../orbit/atmosphere';
import { CASUALTY_LIMIT, casualtyExpectation, debrisCasualtyAreaM2, LATITUDE_BIAS_FACTOR, populationDensity } from './casualty';
import type { SourceId } from './sources';

/** 'check-regulator' = outside what the encoded rule texts cover, or a limit we could not confirm. It is never a pass. */
export type CheckState = 'pass' | 'warn' | 'fail' | 'needs-input' | 'check-regulator';

export const ACTIVITIES: SolarActivity[] = ['low', 'moderate', 'high'];
/** Upper edge of the LEO protected region used by all the encoded rules (km). */
export const LEO_LIMIT_KM = 2000;
export const LARGE_OBJECT_LIMIT = 1e-3;
export const SMALL_OBJECT_LIMIT = 1e-2;
export const DISPOSAL_SUCCESS_MIN = 0.9;

export type DisposalRuleId = NonNullable<RegulatoryConfig['disposalRule']>;

export interface DisposalRule {
  id: DisposalRuleId;
  name: string;
  limitYears: number;
  source?: SourceId;
  sourceText?: string;
  /** What the clock starts from. */
  basis: 'end-of-mission' | 'injection-unless-manoeuvrable';
  /** Rule asks for conservative solar activity: the low-activity result decides. */
  conservativeSolar?: boolean;
  text: string;
}

export const DISPOSAL_RULES: Record<Exclude<DisposalRuleId, 'custom'>, DisposalRule> = {
  'fcc-5': {
    id: 'fcc-5', name: 'FCC 5 years', limitYears: 5, source: 'fcc25_114', basis: 'end-of-mission',
    text: '47 CFR 25.114(d)(14)(vii)(D)(1): re-entry as soon as practicable, no later than five years after completion of the mission. The same limit is in 5.64 (experimental) and 97.207 (amateur), and in the adopted Part 100.',
  },
  'esa-5': {
    id: 'esa-5', name: 'ESA 5 years', limitYears: 5, source: 'esa', basis: 'injection-unless-manoeuvrable',
    text: 'ESSB-ST-U-007 §5.4.2.3a: under 5 years, counted from injection if the spacecraft cannot perform recurrent manoeuvres, otherwise from end of life. A cumulative collision probability limit also applies.',
  },
  'uk-25': {
    id: 'uk-25', name: 'UK CAA 25 years', limitYears: 25, source: 'ukCaa', basis: 'end-of-mission',
    text: 'CAP 2210: LEO disposal as soon as practicable and within no more than 25 years.',
  },
  'nasa-25': {
    id: 'nasa-25', name: 'NASA 25 years', limitYears: 25, source: 'nasaStd', basis: 'end-of-mission', conservativeSolar: true,
    text: 'NASA-STD-8719.14C Requirement 4.6-1a: as short as practicable but no more than 25 years after completion of mission, using conservative projections for solar activity.',
  },
};

/** Rule picked by the user, else the one that follows from the licensing country; undefined when neither is known. */
export function disposalRuleFor(cfg: RegulatoryConfig): DisposalRule | undefined {
  const id = cfg.disposalRule ?? (cfg.administration === 'us' ? 'fcc-5' : cfg.administration === 'uk' ? 'uk-25' : undefined);
  if (!id) return undefined;
  if (id !== 'custom') return DISPOSAL_RULES[id];
  if (!((cfg.customDisposalYears ?? 0) > 0)) return undefined;
  return {
    id: 'custom', name: `${cfg.customDisposalYears} years (entered)`, limitYears: cfg.customDisposalYears!, basis: 'end-of-mission',
    sourceText: cfg.customDisposalSource?.trim() || 'No source entered', text: 'Limit entered by you. Record where it comes from.',
  };
}

export interface OrbitShape {
  meanAltitudeKm: number;
  eccentricity: number;
  perigeeKm: number;
  apogeeKm: number;
  inclinationDeg: number;
  /** Year of the orbit epoch, used only to estimate the re-entry year. */
  epochYear?: number;
}

/** Pure memo: lifetime depends only on the orbit, B and the activity level. */
const cache = new Map<string, number>();
export function decayYears(orbit: { altitudeKm: number; eccentricity: number } | { perigeeKm: number; apogeeKm: number }, ballisticKgM2: number, activity: SolarActivity): number {
  const key = JSON.stringify([orbit, ballisticKgM2, activity]);
  let v = cache.get(key);
  if (v === undefined) {
    // Lifetime depends on mass, area and Cd only through B = m/(Cd·A).
    v = estimateLifetime({ ...orbit, massKg: ballisticKgM2, dragAreaM2: 1, cd: 1, solarActivity: activity }).lifetimeYears;
    if (cache.size > 256) cache.clear();
    cache.set(key, v);
  }
  return v;
}

export interface DisposalTimes {
  /** Drag-only lifetime from the mission orbit. */
  dragOnly: number;
  /** Years from end of mission to re-entry. */
  postMission: number;
  /** postMission is an upper bound because an input is missing. */
  upperBound: boolean;
  /** Years from deployment to re-entry; undefined when the mission length is needed and missing. */
  inOrbit?: number;
}

/** Times for one solar-activity level. `capped` lifetimes (≥ 200 yr) are never reduced by the mission length. */
export function disposalTimes(orbit: OrbitShape, ballisticKgM2: number, cfg: RegulatoryConfig, activity: SolarActivity): DisposalTimes {
  const dragOnly = decayYears({ altitudeKm: orbit.meanAltitudeKm, eccentricity: orbit.eccentricity }, ballisticKgM2, activity);
  const capped = dragOnly >= MAX_LIFETIME_YEARS;
  const mission = cfg.missionYears !== undefined && cfg.missionYears >= 0 ? cfg.missionYears : undefined;
  if (cfg.disposalPerigeeKm !== undefined && cfg.disposalPerigeeKm < orbit.perigeeKm) {
    const after = decayYears({ perigeeKm: cfg.disposalPerigeeKm, apogeeKm: orbit.apogeeKm }, ballisticKgM2, activity);
    const total = mission === undefined ? undefined : mission + after;
    return { dragOnly, postMission: after, upperBound: false, inOrbit: total === undefined ? undefined : cfg.altitudeControl === 'natural' ? Math.min(dragOnly, total) : total };
  }
  if (cfg.altitudeControl === 'natural') {
    if (mission === undefined || capped) return { dragOnly, postMission: dragOnly, upperBound: mission === undefined, inOrbit: dragOnly };
    return { dragOnly, postMission: Math.max(0, dragOnly - mission), upperBound: false, inOrbit: dragOnly };
  }
  return { dragOnly, postMission: dragOnly, upperBound: cfg.altitudeControl === undefined, inOrbit: mission === undefined ? undefined : mission + dragOnly };
}

export interface RuleOutcome {
  rule: DisposalRule;
  status: CheckState;
  /** Years counted by this rule at each activity level. */
  years: Record<SolarActivity, number> | null;
  countedFrom: 'end of mission' | 'deployment';
  message?: string;
}

export interface DisposalResult {
  status: CheckState;
  chosen?: RuleOutcome;
  others: RuleOutcome[];
  times?: Record<SolarActivity, DisposalTimes>;
  activity: SolarActivity;
  messages: string[];
}

const byActivity = <T,>(f: (a: SolarActivity) => T): Record<SolarActivity, T> => ({ low: f('low'), moderate: f('moderate'), high: f('high') });

function applyRule(rule: DisposalRule, times: Record<SolarActivity, DisposalTimes>, activity: SolarActivity, cfg: RegulatoryConfig): RuleOutcome {
  const fromInjection = rule.basis === 'injection-unless-manoeuvrable' && cfg.canManeuver !== true;
  const countedFrom = fromInjection ? 'deployment' : 'end of mission';
  if (fromInjection && ACTIVITIES.some((a) => times[a].inOrbit === undefined)) {
    return { rule, status: 'needs-input', years: null, countedFrom, message: 'Enter the mission length: this rule counts from deployment.' };
  }
  const years = byActivity((a) => (fromInjection ? times[a].inOrbit! : times[a].postMission));
  const governing = rule.conservativeSolar ? years.low : years[activity];
  // An upper bound can prove a pass, never a failure.
  const unheld = cfg.altitudeControl === undefined && times[activity].postMission === times[activity].dragOnly;
  const upper = fromInjection ? cfg.canManeuver === undefined || unheld : times[activity].upperBound;
  if (governing > rule.limitYears) {
    return upper
      ? { rule, status: 'needs-input', years, countedFrom, message: 'Over the limit if nothing is done. Say whether the altitude is held, how long the mission lasts and whether there is a disposal burn.' }
      : { rule, status: 'fail', years, countedFrom };
  }
  if (years.low > rule.limitYears) return { rule, status: 'warn', years, countedFrom, message: 'Meets the limit at the selected solar activity but not if activity is low.' };
  if (rule.id === 'custom') return { rule, status: 'check-regulator', years, countedFrom, message: 'Within the limit you entered, but that limit is not confirmed here. Check it with the regulator.' };
  return { rule, status: 'pass', years, countedFrom };
}

export interface DebrisInput {
  cfg: RegulatoryConfig;
  orbit?: OrbitShape;
  /** m/(Cd·A) from the lifetime configuration, kg/m². */
  ballisticKgM2?: number;
  /** Why the ballistic coefficient is missing. */
  ballisticMissing?: string;
  activity: SolarActivity;
}

export function analyseDisposal(i: DebrisInput): DisposalResult {
  const { cfg, orbit, ballisticKgM2: B, activity } = i;
  const messages: string[] = [];
  if (!orbit) messages.push('No orbit yet: define it on the Orbit page.');
  if (B === undefined || !(B > 0)) messages.push(i.ballisticMissing ?? 'Drag area, Cd or mass is missing: enable the lifetime analysis on the Propulsion & lifetime page.');
  if (!orbit || B === undefined || !(B > 0)) return { status: 'needs-input', others: [], activity, messages };
  if (orbit.perigeeKm > LEO_LIMIT_KM) {
    return { status: 'check-regulator', others: [], activity, messages: ['The orbit stays above 2000 km. The LEO re-entry rules checked here do not cover it; look up the storage-orbit rules of your authority.'] };
  }
  const times = byActivity((a) => disposalTimes(orbit, B, cfg, a));
  const t = times[activity];
  if (cfg.missionYears !== undefined && cfg.altitudeControl === 'natural' && t.dragOnly < cfg.missionYears) {
    messages.push(`The orbit decays in ${t.dragOnly.toFixed(1)} years, before the planned ${cfg.missionYears}-year mission ends.`);
  }
  if (cfg.disposalPerigeeKm !== undefined && cfg.disposalPerigeeKm >= orbit.perigeeKm) messages.push('The disposal perigee is not below the current perigee, so it is ignored.');
  if (cfg.disposalPerigeeKm !== undefined && cfg.disposalPerigeeKm < orbit.perigeeKm) {
    messages.push(`If the disposal burn fails, drag alone takes ${t.dragOnly >= MAX_LIFETIME_YEARS ? `over ${MAX_LIFETIME_YEARS}` : t.dragOnly.toFixed(1)} years.`);
    if (cfg.canManeuver === false) messages.push('You answered that the spacecraft cannot manoeuvre, but a disposal burn is entered.');
  }
  if (cfg.canManeuver === false && cfg.altitudeControl === 'maintained') messages.push('You answered that the spacecraft cannot manoeuvre, but its altitude is held.');
  const rule = disposalRuleFor(cfg);
  const others = Object.values(DISPOSAL_RULES).filter((r) => r.id !== rule?.id).map((r) => applyRule(r, times, activity, cfg));
  if (!rule) {
    messages.push('Choose the licensing country or the disposal rule your authority applies.');
    return { status: 'needs-input', others, times, activity, messages };
  }
  const chosen = applyRule(rule, times, activity, cfg);
  if (chosen.message) messages.push(chosen.message);
  return { status: chosen.status, chosen, others, times, activity, messages };
}

export interface CasualtyResult {
  status: CheckState;
  /** Value compared with the limit: the DAS result if entered, else the hand calculation. */
  risk?: number;
  riskFrom?: 'DAS result' | 'calculated here' | 'no surviving objects (your statement)';
  casualtyAreaM2?: number;
  densityPerKm2?: number;
  densityFrom?: string;
  reentryYear?: number;
  reentryYearFrom?: string;
  calculated?: number;
  limit: number;
  messages: string[];
}

const isProb = (x: number | undefined): x is number => x !== undefined && Number.isFinite(x) && x >= 0 && x <= 1;

export function analyseCasualty(i: DebrisInput, disposal: DisposalResult): CasualtyResult {
  const { cfg, orbit } = i;
  const out: CasualtyResult = { status: 'needs-input', limit: CASUALTY_LIMIT, messages: [] };
  const objects = cfg.survivingDebris ?? [];
  const bad = objects.filter((o) => !(o.areaM2 > 0) || !(o.count >= 1));
  if (bad.length) out.messages.push('Every surviving object needs an area above zero and a count of at least 1.');
  if (objects.length && !bad.length) {
    out.casualtyAreaM2 = debrisCasualtyAreaM2(objects);
    if (cfg.noSurvivingDebris) out.messages.push('Objects are listed, so the "nothing survives" statement is ignored.');
    if (cfg.populationDensityKm2 !== undefined && cfg.populationDensityKm2 > 0) {
      out.densityPerKm2 = cfg.populationDensityKm2;
      out.densityFrom = 'entered by you';
    } else {
      const inOrbit = disposal.times?.[i.activity].inOrbit;
      if (cfg.reentryYear !== undefined) {
        out.reentryYear = cfg.reentryYear;
        out.reentryYearFrom = 'entered by you';
      } else if (orbit?.epochYear !== undefined && inOrbit !== undefined) {
        out.reentryYear = Math.ceil(orbit.epochYear + inOrbit);
        out.reentryYearFrom = 'orbit epoch + time in orbit';
      } else out.messages.push('Enter the expected re-entry year (or the mission length) so the population density can be looked up.');
      const d = orbit && out.reentryYear !== undefined ? populationDensity(orbit.inclinationDeg, out.reentryYear) : null;
      if (d) {
        out.densityPerKm2 = d.perKm2;
        out.densityFrom = 'NASA curve by inclination and year';
        out.messages.push(...d.warnings);
      } else if (orbit && out.reentryYear !== undefined) out.messages.push('No tabulated population density below 5° inclination: enter a value.');
    }
    if (out.densityPerKm2 !== undefined) out.calculated = casualtyExpectation(out.casualtyAreaM2, out.densityPerKm2);
  }

  const das = cfg.das?.casualtyRisk;
  if (das !== undefined && !isProb(das)) out.messages.push('The DAS casualty risk must be between 0 and 1.');
  if (isProb(das)) {
    out.risk = das;
    out.riskFrom = 'DAS result';
  } else if (das === undefined && out.calculated !== undefined) {
    out.risk = out.calculated;
    out.riskFrom = 'calculated here';
  } else if (das === undefined && objects.length === 0 && cfg.noSurvivingDebris) {
    out.risk = 0;
    out.riskFrom = 'no surviving objects (your statement)';
  }
  if (out.risk === undefined) {
    if (!objects.length && das === undefined) out.messages.push('List the objects that survive re-entry with more than 15 J, or enter the DAS result. Ask DAS (free) or your thermal analyst.');
    return out;
  }
  if (out.risk >= CASUALTY_LIMIT) out.status = 'fail';
  else if (out.riskFrom === 'calculated here' && out.risk * LATITUDE_BIAS_FACTOR >= CASUALTY_LIMIT) {
    out.status = 'warn';
    out.messages.push('Within 14 % of the limit. Newer NASA work finds risks up to about that much higher at high inclination.');
  } else out.status = 'pass';
  if (out.riskFrom !== 'DAS result') out.messages.push('A regulator will expect this number from NASA DAS or a higher-fidelity tool.');
  return out;
}

export interface ProbabilityResult {
  status: CheckState;
  value?: number;
  limit: number;
  message?: string;
}

function probability(v: number | undefined, limit: number, inclusive: boolean, what: string): ProbabilityResult {
  if (v === undefined) return { status: 'needs-input', limit, message: `Enter the ${what} from NASA DAS or a higher-fidelity tool.` };
  if (!isProb(v)) return { status: 'needs-input', limit, message: 'A probability must be between 0 and 1.' };
  return { status: v < limit || (inclusive && v === limit) ? 'pass' : 'fail', value: v, limit };
}

export const analyseLargeObject = (cfg: RegulatoryConfig) => probability(cfg.das?.largeObjectProbability, LARGE_OBJECT_LIMIT, false, 'probability of collision with objects of 10 cm or larger');
export const analyseSmallObject = (cfg: RegulatoryConfig) => probability(cfg.das?.smallObjectProbability, SMALL_OBJECT_LIMIT, true, 'probability that small debris or meteoroids prevent disposal');
