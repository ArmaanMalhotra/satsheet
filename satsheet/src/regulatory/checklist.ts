/**
 * FCC eligibility checklists (US licensing or US market access only).
 *  - 47 CFR 25.122: streamlined small space station authorization, in force.
 *  - 47 CFR 100.111(d)(2): NGSO certifications of the new Part 100, adopted 22 Jul 2026 (FCC 26-47), not in effect.
 *    Part 100 drops the 25.122 procedure, so its 180 kg and ten-satellite limits do not carry over.
 */
import type { RegulatoryConfig } from '../model/types';
import {
  analyseLargeObject, analyseSmallObject, DISPOSAL_SUCCESS_MIN, LARGE_OBJECT_LIMIT,
  type CasualtyResult, type CheckState, type DisposalResult, type OrbitShape, type ProbabilityResult,
} from './debris';
import type { SourceId } from './sources';

export interface ChecklistItem {
  id: string;
  clause: string;
  text: string;
  status: CheckState;
  /** Value from the model or the user, formatted with its unit. */
  value?: string;
  /** Where the value comes from. */
  from?: string;
  /** What is missing, or a caveat. */
  hint?: string;
  /** Attestation the user answers on this row. */
  attest?: AttestationKey;
}

export interface Checklist {
  id: 'fcc-25.122' | 'fcc-100.111';
  title: string;
  source: SourceId;
  inForce: boolean;
  /** Set when the user's answers point to a different FCC route. */
  routeNote?: string;
  items: ChecklistItem[];
  /** 'pass' only when every item passes. */
  status: CheckState;
  counts: Record<'pass' | 'warn' | 'fail' | 'needs-input', number>;
}

export const ATTESTATIONS = {
  telemetryMarker: 'Each satellite has a unique telemetry marker that tells it apart from others',
  noOperationalDebris: 'No operational debris is released',
  explosionsLimited: 'The risk of accidental explosions, during and after the mission, has been assessed and limited',
  storedEnergyRemoved: 'Stored energy (propellant, pressure, batteries) is removed at end of life',
  compatibleOperations: 'Operation is compatible with existing users of the band and does not materially constrain later ones',
  ceaseTransmissions: 'A ground command can stop all transmissions immediately',
  conjunctionResponse: 'Conjunction warnings will be reviewed and the collision risk mitigated if necessary',
} as const;
export type AttestationKey = keyof typeof ATTESTATIONS;

export interface ChecklistInput {
  cfg: RegulatoryConfig;
  /** Satellites planned on the Constellation page. */
  plannedSatellites?: number;
  orbit?: OrbitShape;
  /** Launch mass incl. propellant and margins, kg. */
  massKg?: number;
  massMissing?: string;
  disposal: DisposalResult;
  casualty: CasualtyResult;
}

const attest = (cfg: RegulatoryConfig, id: string, clause: string, key: AttestationKey): ChecklistItem => {
  const a = cfg.attestations?.[key];
  return { id, clause, text: ATTESTATIONS[key], attest: key, status: a === undefined ? 'needs-input' : a ? 'pass' : 'fail', ...(a === undefined ? { hint: 'Answer yes or no.' } : { value: a ? 'Yes' : 'No', from: 'Your statement' }) };
};
const prob = (id: string, clause: string, text: string, p: ProbabilityResult): ChecklistItem => ({
  id, clause, text, status: p.status, ...(p.value !== undefined ? { value: fmtProb(p.value), from: 'DAS result you entered' } : {}), ...(p.message ? { hint: p.message } : {}),
});

/** Probability in a form that reads the same in the UI, PDF and spreadsheet. */
export function fmtProb(p: number): string {
  if (p === 0) return '0';
  return p >= 0.01 ? String(Number(p.toPrecision(3))) : Number(p.toPrecision(3)).toExponential();
}
const yr = (x: number) => (x >= 200 ? 'over 200 yr' : `${x.toFixed(1)} yr`);

const ngso = (orbit: OrbitShape | undefined, clause: string): ChecklistItem => {
  const base = { id: 'ngso', clause, text: 'Operates only in non-geostationary orbit' };
  if (!orbit) return { ...base, status: 'needs-input', hint: 'Define the orbit.' };
  const near = Math.abs(orbit.meanAltitudeKm - 35_786) < 300;
  return { ...base, status: near ? 'needs-input' : 'pass', value: `${orbit.meanAltitudeKm.toFixed(0)} km mean altitude`, from: 'Orbit page', ...(near ? { hint: 'This is near geostationary altitude: decide with your authority.' } : {}) };
};

function minDimension(cfg: RegulatoryConfig, id: string, clause: string, minCm: number, text: string): ChecklistItem {
  const d = cfg.smallestDimensionCm;
  if (d === undefined) return { id, clause, text, status: 'needs-input', hint: 'Enter the smallest dimension.' };
  return { id, clause, text, status: d >= minCm ? 'pass' : 'fail', value: `${d} cm`, from: 'Your input' };
}

/** Success of disposal ≥ 0.9; `exemption` = 25.122(d)(9) waiver for drag-limited orbits. */
function success(i: ChecklistInput, clause: string, exemption: boolean): ChecklistItem {
  const base = { id: 'disposal-success', clause, text: `Probability of successful disposal is ${DISPOSAL_SUCCESS_MIN} or greater` };
  const p = i.cfg.disposalSuccess;
  const drag = i.disposal.times?.low.dragOnly;
  if (exemption && drag !== undefined && drag < 25) {
    return { ...base, status: 'pass', value: `${yr(drag)} by drag alone`, from: 'Lifetime at low solar activity', hint: 'Under 25 years even if the spacecraft fails, so 25.122(d)(9) asks for no extra demonstration.' };
  }
  if (p === undefined) return { ...base, status: 'needs-input', hint: 'Enter the probability from your reliability analysis.' };
  if (!(p >= 0 && p <= 1)) return { ...base, status: 'needs-input', hint: 'A probability must be between 0 and 1.' };
  return { ...base, status: p >= DISPOSAL_SUCCESS_MIN ? 'pass' : 'fail', value: String(p), from: 'Your input' };
}

/** Both lists are for ordinary commercial space station licences. */
function routeNote(cfg: RegulatoryConfig): { routeNote?: string } {
  const a = cfg.answers ?? {};
  if (cfg.administration !== 'us') return {};
  if (a.amateur && a.pecuniary === false) return { routeNote: 'Your answers point to an amateur licence (Part 97), which does not use this list. It is shown for comparison.' };
  if (a.experimental) return { routeNote: 'Your answers point to an experimental licence (Part 5), which does not use this list. It is shown for comparison.' };
  return {};
}

function finish(c: Omit<Checklist, 'status' | 'counts'>): Checklist {
  const counts = { pass: 0, warn: 0, fail: 0, 'needs-input': 0 };
  for (const it of c.items) if (it.status !== 'check-regulator') counts[it.status]++;
  const status: CheckState = counts.fail ? 'fail' : counts['needs-input'] ? 'needs-input' : counts.warn ? 'warn' : 'pass';
  return { ...c, counts, status };
}

/** 47 CFR 25.122(b), (c) and (d)(9), as amended to 18 Dec 2026. */
export function streamlinedChecklist(i: ChecklistInput): Checklist {
  const { cfg, orbit, disposal } = i;
  const items: ChecklistItem[] = [];

  const n = cfg.satelliteCount;
  items.push({
    id: 'count', clause: '25.122(b)', text: 'Ten or fewer space stations in the application',
    ...(n === undefined ? { status: 'needs-input' as const, hint: 'Enter the number of satellites.' } : { status: n >= 1 && n <= 10 ? ('pass' as const) : ('fail' as const), value: String(n), from: 'Your input' }),
    ...(n !== undefined && n <= 10 && (i.plannedSatellites ?? 0) > n
      ? { status: 'warn' as const, hint: `Your Constellation page plans ${i.plannedSatellites} satellites. If this application is for all of them, enter that number.` }
      : {}),
  });
  items.push(ngso(orbit, '25.122(c)(1)'));

  const life: ChecklistItem = { id: 'lifetime', clause: '25.122(c)(2)', text: 'Total in-orbit lifetime of six years or less', status: 'needs-input' };
  const T = disposal.times;
  if (!T) life.hint = disposal.messages[0] ?? 'Lifetime is not available.';
  else if (T[disposal.activity].inOrbit === undefined) life.hint = 'Enter the mission length.';
  else {
    const sel = T[disposal.activity].inOrbit!;
    const low = T.low.inOrbit!;
    life.value = `${yr(sel)} (${yr(T.high.inOrbit!)} to ${yr(low)})`;
    life.from = `Mission length and drag lifetime, ${disposal.activity} solar activity (high to low)`;
    if (sel > 6 && cfg.altitudeControl === undefined && T[disposal.activity].upperBound) life.hint = 'Say whether the altitude is held or decays during the mission.';
    else life.status = sel > 6 ? 'fail' : low > 6 ? 'warn' : 'pass';
    if (life.status === 'warn') life.hint = 'Over six years if solar activity is low.';
  }
  items.push(life);

  const dep: ChecklistItem = { id: 'altitude', clause: '25.122(c)(3)', text: 'Deployed at 600 km or below, or able to make collision-avoidance and de-orbit manoeuvres', status: 'needs-input' };
  if (!orbit) dep.hint = 'Define the orbit.';
  else {
    dep.value = `${orbit.apogeeKm.toFixed(0)} km apogee`;
    dep.from = 'Orbit page (assumes deployment into this orbit)';
    if (orbit.apogeeKm <= 600) dep.status = 'pass';
    else if (cfg.canManeuver === undefined) dep.hint = 'Above 600 km: say whether the spacecraft can manoeuvre.';
    else {
      dep.status = cfg.canManeuver ? 'pass' : 'fail';
      dep.value += cfg.canManeuver ? ', can manoeuvre' : ', cannot manoeuvre';
    }
  }
  items.push(dep);

  items.push(attest(cfg, 'marker', '25.122(c)(4)', 'telemetryMarker'));
  items.push(attest(cfg, 'debris', '25.122(c)(5)', 'noOperationalDebris'));
  items.push(attest(cfg, 'explosions', '25.122(c)(6)', 'explosionsLimited'));

  const large = analyseLargeObject(cfg);
  if (large.value === LARGE_OBJECT_LIMIT) large.status = 'pass'; // this clause says "0.001 or less"
  items.push(prob('large', '25.122(c)(7)', 'Probability of collision with large objects (10 cm or larger) is 0.001 or less', large));

  // Zero casualty risk "as calculated using current NASA software": only a DAS result can pass.
  const cas: ChecklistItem = { id: 'casualty', clause: '25.122(c)(8)', text: 'Disposal by re-entry with a human casualty probability of zero', status: 'needs-input' };
  const das = cfg.das?.casualtyRisk;
  if (das !== undefined && das >= 0 && das <= 1) {
    cas.status = das === 0 ? 'pass' : 'fail';
    cas.value = fmtProb(das);
    cas.from = 'DAS result you entered';
  } else if (i.casualty.calculated !== undefined) {
    cas.status = 'fail';
    cas.value = fmtProb(i.casualty.calculated);
    cas.from = 'Surviving objects you listed';
    cas.hint = 'Any surviving object above 15 J makes this more than zero.';
  } else cas.hint = 'Enter the DAS casualty result. The rule asks for NASA software or a higher-fidelity model.';
  items.push(cas);

  items.push(attest(cfg, 'compatible', '25.122(c)(9)', 'compatibleOperations'));
  items.push(attest(cfg, 'cease', '25.122(c)(10)', 'ceaseTransmissions'));
  items.push(minDimension(cfg, 'dimension', '25.122(c)(11)', 10, 'Smallest dimension is 10 cm or larger'));
  items.push({
    id: 'mass', clause: '25.122(c)(12)', text: 'Mass of 180 kg or less, including propellant',
    ...(i.massKg === undefined ? { status: 'needs-input' as const, hint: i.massMissing ?? 'The mass budget is incomplete.' } : { status: i.massKg <= 180 ? ('pass' as const) : ('fail' as const), value: `${i.massKg.toFixed(2)} kg`, from: 'Mass budget incl. margins (system.mass.total)' }),
  });
  items.push(prob('small', '25.122(c)(13)', 'Probability that small debris or meteoroids prevent disposal is 0.01 or less', analyseSmallObject(cfg)));
  items.push(attest(cfg, 'conjunction', '25.122(c)(14)', 'conjunctionResponse'));
  items.push(success(i, '25.122(d)(9)', true));

  return finish({ id: 'fcc-25.122', title: 'FCC streamlined small satellite process (25.122)', source: 'fcc25_122', inForce: true, ...routeNote(cfg), items });
}

/** 47 CFR 100.111(d)(2) as adopted in FCC 26-47, Appendix A. Applicants state whether each one is met; if not, they explain it. */
export function part100Checklist(i: ChecklistInput): Checklist {
  const { cfg, orbit, disposal, casualty } = i;
  const items: ChecklistItem[] = [];
  const c = (k: string) => `100.111(d)(2)(${k})`;
  items.push(ngso(orbit, c('i')));
  items.push(attest(cfg, 'marker', c('ii'), 'telemetryMarker'));
  if (!orbit) items.push({ id: 'dimension', clause: c('iii'), text: 'Large enough to track', status: 'needs-input', hint: 'Define the orbit.' });
  else {
    const low = orbit.apogeeKm < 2000;
    items.push(minDimension(cfg, 'dimension', c('iii'), low ? 10 : 100, low ? 'Smallest dimension is 10 cm or larger (operates only below 2000 km)' : 'Smallest dimension is 1 m or larger (operates above 2000 km)'));
  }
  items.push(attest(cfg, 'conjunction', c('iv'), 'conjunctionResponse'));
  items.push(prob('small', c('v'), 'Probability that small debris or meteoroids prevent disposal is 0.01 or less', analyseSmallObject(cfg)));
  const large = analyseLargeObject(cfg);
  if (large.value === LARGE_OBJECT_LIMIT) large.status = 'pass';
  items.push(prob('large', c('vi'), 'Probability of collision with large objects, including during de-orbit, is 0.001 or less', large));
  items.push({
    id: 'casualty', clause: c('vii'), text: 'Casualty risk from surviving debris (over 15 J) is 0.0001 or less', status: casualty.status,
    ...(casualty.risk !== undefined ? { value: fmtProb(casualty.risk), from: casualty.riskFrom } : { hint: casualty.messages[0] }),
  });
  items.push(attest(cfg, 'energy', c('viii'), 'storedEnergyRemoved'));
  items.push({
    id: 'reentry', clause: c('ix'), text: 'Disposed of by atmospheric re-entry',
    ...(disposal.times
      ? { status: disposal.times[disposal.activity].postMission < 200 ? ('pass' as const) : ('fail' as const), value: yr(disposal.times[disposal.activity].postMission), from: 'Lifetime analysis' }
      : { status: 'needs-input' as const, hint: disposal.messages[0] }),
  });
  const five = disposal.chosen?.rule.id === 'fcc-5' ? disposal.chosen : disposal.others.find((o) => o.rule.id === 'fcc-5');
  items.push({
    id: 'five-year', clause: c('x'), text: 'De-orbited within five years after the end of the mission', status: five?.status ?? 'needs-input',
    ...(five?.years ? { value: yr(five.years[disposal.activity]), from: `Lifetime analysis, ${disposal.activity} solar activity` } : {}),
    ...(five?.message ? { hint: five.message } : five ? {} : { hint: disposal.messages[0] }),
  });
  items.push(success(i, c('xi'), false));
  return finish({ id: 'fcc-100.111', title: 'FCC Part 100 certifications (100.111)', source: 'fccPart100', inForce: false, ...routeNote(cfg), items });
}
