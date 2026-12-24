/**
 * Launch provider and deployer rules checked against the live design. Pure TS.
 *
 * Limits are facts read from the documents below on 2026-12-23; requirement wording is ours. Each row carries its clause
 * so the team can read the original. Guides are revised often: the document supplied under the launch agreement always wins.
 *  [CDS]    CubeSat Design Specification Rev. 14.1 (Cal Poly, Feb 2022)
 *  [SPX]    SpaceX Rideshare Payload User's Guide, Version 11 (Aug 2026)
 *  [NOVA]   Exolaunch EXOpod Nova User Manual, Rev. 1.2 (June 2024)
 */
import { budgetProblem } from '../model/incomplete';
import { massPropertiesSummary } from '../adcs';
import type { CheckStatus, Evaluation, FormFactor, LaunchConfig, LaunchGuideId, LinkResult, Project } from '../model/types';

export interface LaunchGuide {
  id: LaunchGuideId;
  name: string;
  revision: string;
  url: string;
}

export const GUIDES_CHECKED_ON = '2026-12-23';
export const LAUNCH_GUIDES: LaunchGuide[] = [
  { id: 'cds-14.1', name: 'CubeSat Design Specification', revision: 'Rev. 14.1, Feb 2022', url: 'https://static1.squarespace.com/static/5418c831e4b0fa4ecac1bacd/t/62193b7fc9e72e0053f00910/1645820809779/CDS+REV14_1+2022-02-09.pdf' },
  { id: 'spacex-v11', name: 'SpaceX Rideshare', revision: 'Version 11, Aug 2026', url: 'https://storage.googleapis.com/rideshare-static/Rideshare_Payload_Users_Guide.pdf' },
  { id: 'exopod-nova-1.2', name: 'Exolaunch EXOpod Nova', revision: 'Rev. 1.2, June 2024', url: 'https://exolaunch.com/documents/EXOpod_Nova_User_Manual_June_2024.pdf' },
];

/** [CDS] Table 1, kg ("typical maximum mass"; heavier is decided with the dispenser provider, 2.2.10.1). */
export const CDS_MASS_KG: Partial<Record<FormFactor, number>> = { '1U': 2, '1.5U': 3, '2U': 4, '3U': 6, '6U': 12, '12U': 24 };
/** [CDS] Table 2, ± mm from the geometric centre on X, Y, Z. */
export const CDS_CG_MM: Partial<Record<FormFactor, [number, number, number]>> = {
  '1U': [20, 20, 20], '1.5U': [20, 20, 30], '2U': [20, 20, 45], '3U': [20, 20, 70], '6U': [45, 20, 70], '12U': [45, 45, 70],
};
/** [NOVA] Table 1, kg. The 16U value is not listed per form factor, so it is left out. */
export const NOVA_MASS_KG: Partial<Record<FormFactor, number>> = { '1U': 2.5, '2U': 4.5, '3U': 7, '4U': 9, '6U': 14, '6UXL': 16, '8U': 18, '12U': 26 };
/** [NOVA] Table 2, ± mm (a guideline, not a firm limit). */
export const NOVA_CG_MM: Partial<Record<FormFactor, [number, number, number]>> = {
  '1U': [20, 20, 20], '2U': [20, 20, 45], '3U': [20, 20, 70], '4U': [20, 20, 90], '6U': [45, 20, 70], '6UXL': [45, 20, 70], '8U': [45, 20, 90], '12U': [45, 45, 70], '16U': [45, 45, 90],
};

/** [SPX] Table 4-10: minimum transmitter turn-on delay (s) by EIRP (W) and separation speed (m/s). */
const TX_EIRP_W = [0.001, 0.01, 0.1, 1, 10, 20, 100, 1000];
const TX_SPEED = [0.3, 0.5, 1, 2, 5];
const TX_DELAY_S = [
  [1, 2, 6, 19, 58, 82, 183, 578],
  [1, 2, 4, 11, 35, 49, 110, 347],
  [1, 1, 2, 6, 18, 25, 55, 174],
  [1, 1, 1, 3, 9, 13, 28, 87],
  [1, 1, 1, 2, 4, 5, 11, 35],
];
/** [SPX] 4.1.7.3: transmitters centred here wait until the end of the launch mission (MHz). */
const SPX_HOLD_BANDS_MHZ: [number, number][] = [[2206, 2216], [2227.5, 2237.5], [2242.5, 2260.5], [2267.5, 2277.5], [2365.5, 2375.5], [2377.5, 2387.5]];

/** Index below x and the log fraction to the next point; null outside the table. */
function bracket(xs: number[], x: number): [number, number] | null {
  if (!(x >= xs[0] && x <= xs[xs.length - 1])) return null;
  let i = 0;
  while (i < xs.length - 2 && x > xs[i + 1]) i++;
  return [i, Math.log(x / xs[i]) / Math.log(xs[i + 1] / xs[i])];
}

/** Table 4-10 with log interpolation, rounded up to a whole second. null when outside the published table. */
export function transmitterDelaySec(eirpW: number, speedMps: number): number | null {
  const e = bracket(TX_EIRP_W, Math.max(eirpW, TX_EIRP_W[0]));
  const v = bracket(TX_SPEED, speedMps);
  if (!e || !v || !(eirpW >= 0)) return null;
  const at = (row: number) => Math.log(TX_DELAY_S[row][e[0]]) * (1 - e[1]) + Math.log(TX_DELAY_S[row][e[0] + 1]) * e[1];
  return Math.ceil(Math.exp(at(v[0]) * (1 - v[1]) + at(v[0] + 1) * v[1]) - 1e-9);
}

/** Centre of gravity from the mass-properties module: offset from the geometric centre (mm). */
export interface CgInput {
  offsetMm: [number, number, number];
  /** Share of the mass with no position entered, percent. Above zero the CG is not final. */
  unplacedPct: number;
}

export interface LaunchRow {
  id: string;
  guide: LaunchGuideId;
  clause: string;
  requirement: string;
  /** pass | warn (guideline exceeded, or passes but not final) | fail | unchecked (not provided or needs confirming). */
  status: CheckStatus;
  value: string;
  limit: string;
  note?: string;
  /** Present when the team answers yes/no itself. */
  confirm?: boolean;
}

const f = (x: number, d = 2) => String(Number(x.toFixed(d)));

/** Stowed centre of gravity from the Mass & pointing page; null when no layout exists or it has errors. */
export function launchCg(ev: Evaluation): CgInput | null {
  const s = massPropertiesSummary(ev, 'stowed');
  return s?.cgOffsetMm ? { offsetMm: [s.cgOffsetMm.x, s.cgOffsetMm.y, s.cgOffsetMm.z], unplacedPct: s.unplacedPct } : null;
}

export function checkLaunch(project: Project, ev: Evaluation, links: LinkResult[], cg: CgInput | null): LaunchRow[] {
  const L = project.launch;
  if (!L) return [];
  const rows: LaunchRow[] = [];
  const has = (g: LaunchGuideId) => L.guides.includes(g);
  const add = (guide: LaunchGuideId, id: string, clause: string, requirement: string, r: Pick<LaunchRow, 'status' | 'value' | 'limit'> & { note?: string }) =>
    rows.push({ guide, id: `${guide}/${id}`, clause, requirement, ...r });
  const confirm = (guide: LaunchGuideId, id: string, clause: string, requirement: string, note?: string) => {
    const key = `${guide}/${id}`;
    const a = L.confirmed?.[key];
    rows.push({ guide, id: key, clause, requirement, confirm: true, limit: 'Confirm', value: a ? (a.answer === 'yes' ? 'Confirmed' : 'Not met') : 'Not confirmed', status: a ? (a.answer === 'yes' ? 'pass' : 'fail') : 'unchecked', note: a?.note || note });
  };
  const atLeast = (x: number | undefined, min: number, unit: string) => ({
    status: (x === undefined || !Number.isFinite(x) ? 'unchecked' : x >= min ? 'pass' : 'fail') as CheckStatus,
    value: x === undefined || !Number.isFinite(x) ? 'Not provided' : `${f(x)} ${unit}`,
    limit: `at least ${f(min)} ${unit}`,
  });

  const massErr = budgetProblem(ev, 'mass');
  const blank = ev.mass.missing ?? [];
  const blankNote = blank.length ? `Not final: no mass entered for ${blank.slice(0, 4).join(', ')}${blank.length > 4 ? ` and ${blank.length - 4} more` : ''}.` : undefined;
  const mass = ev.mass.totalWithSystemMargin;
  const massKnown = mass > 0 && !massErr;
  const massRow = (limit: number | undefined, soft: string | null) => {
    if (limit === undefined) return { status: 'unchecked' as const, value: massKnown ? `${f(mass, 3)} kg` : 'Not provided', limit: `no value listed for ${L.formFactor}`, note: 'Ask the provider for the limit.' };
    if (!massKnown) return { status: 'unchecked' as const, value: 'Not provided', limit: `${f(limit)} kg`, note: massErr ? `Fix the formula error first. ${massErr}` : 'Enter component masses.' };
    const over = mass > limit;
    return { status: (over ? (soft ? 'warn' : 'fail') : blankNote ? 'unchecked' : 'pass') as CheckStatus, value: `${f(mass, 3)} kg with margins`, limit: `${f(limit)} kg`, note: over && soft ? soft : over ? undefined : blankNote };
  };
  const cgRow = (limit: [number, number, number] | undefined, guideline: boolean) => {
    if (!limit) return { status: 'unchecked' as const, value: 'Not provided', limit: `no value listed for ${L.formFactor}` };
    const lim = `±${limit.join(' / ±')} mm (X/Y/Z)`;
    if (!cg || !cg.offsetMm.every(Number.isFinite)) return { status: 'unchecked' as const, value: 'Not provided', limit: lim, note: 'Enter component positions on the Mass & pointing page.' };
    const over = cg.offsetMm.some((x, i) => Math.abs(x) > limit[i]);
    const partial = cg.unplacedPct > 0 || !!blankNote;
    return {
      status: (over ? (guideline ? 'warn' : 'fail') : partial ? 'unchecked' : 'pass') as CheckStatus,
      value: `${cg.offsetMm.map((x) => f(x, 1)).join(' / ')} mm`,
      limit: lim,
      note: blankNote ? blankNote : partial ? `Not final: ${f(cg.unplacedPct, 1)} % of the mass has no position.` : over && guideline ? 'Guideline exceeded: agree the offset with the provider.' : undefined,
    };
  };
  const down = project.links.filter((l) => l.direction === 'downlink');

  if (has('cds-14.1')) {
    const g = 'cds-14.1';
    add(g, 'mass', '2.2.10, Table 1', 'Typical maximum mass for the form factor', massRow(CDS_MASS_KG[L.formFactor], 'Above the typical maximum: the dispenser or launch provider decides.'));
    add(g, 'cg', '2.2.11, Table 2', 'Centre of gravity close to the geometric centre', cgRow(CDS_CG_MM[L.formFactor], false));
    add(g, 'tx', '2.4.5', 'No transmission for 45 minutes after deployment', atLeast(L.transmitDelayMin, 45, 'min'));
    add(g, 'deploy', '2.4.4', 'Booms, antennas and panels stay stowed for 30 minutes', atLeast(L.deployDelayMin, 30, 'min'));
    confirm(g, 'off', '2.3.1', 'Everything is powered off from delivery until deployment');
    confirm(g, 'switch', '2.3.2', 'A deployment switch disconnects power while in the dispenser');
    confirm(g, 'rbf', '2.3.5', 'A remove-before-flight pin cuts all power');
    confirm(g, 'cells', '2.3.6', 'The battery has charge and discharge protection');
    confirm(g, 'rf-inhibit', '2.3.7', 'Three independent inhibits prevent RF transmission', 'A timer does not count as an inhibit.');
    confirm(g, 'dep-inhibit', '2.3.8', 'Three independent inhibits prevent early release of deployables');
    if (project.propulsion) confirm(g, 'prop-inhibit', '2.1.4', 'Three inhibits prevent propulsion activation');
    confirm(g, 'outgas', '2.1.7', 'Materials meet the outgassing limits (TML 1.0 %, CVCM 0.1 %)');
    confirm(g, 'licence', '2.4.1', 'Radio licences are in hand and documented');
  }

  if (has('spacex-v11')) {
    const g = 'spacex-v11';
    add(g, 'mode', '4.1.1', 'No elastic natural frequency below 40 Hz (fixed base)', atLeast(L.firstModeHz, 40, 'Hz'));
    add(g, 'attitude', '3.3.4', 'No attitude manoeuvre for 120 seconds after separation', atLeast(L.attitudeDelayMin, 2, 'min'));
    add(g, 'deploy', '3.3.4', 'No appendage deployment for 120 seconds after separation', atLeast(L.deployDelayMin, 2, 'min'));
    if (project.propulsion) add(g, 'propulsion', '3.3.4', 'No propulsive manoeuvre for 7 days after separation', atLeast(L.propulsionDelayDays, 7, 'days'));
    if (!down.length) add(g, 'tx', '4.1.7.3', 'Transmitter delay after separation', { status: 'unchecked', value: L.transmitDelayMin === undefined ? 'Not provided' : `${f(L.transmitDelayMin)} min`, limit: 'from Table 4-10', note: 'Add your downlink on the Link budget page: the wait depends on its power and frequency.' });
    for (const l of down) {
      const r = links.find((x) => x.linkId === l.id);
      const eirp = r && Number.isFinite(r.eirpDbw) ? 10 ** (r.eirpDbw / 10) : null;
      const band = SPX_HOLD_BANDS_MHZ.find(([a, b]) => l.frequencyMHz >= a && l.frequencyMHz <= b);
      const need = eirp !== null && L.separationSpeedMps !== undefined ? transmitterDelaySec(eirp, L.separationSpeedMps) : null;
      const have = L.transmitDelayMin;
      const what = `Transmitter delay for ${l.name}`;
      const value = have === undefined ? 'Not provided' : `${f(have)} min`;
      if (band) {
        add(g, `tx-${l.id}`, '4.1.7.3', what, { status: 'unchecked', value, limit: 'end of the launch mission', note: `${f(l.frequencyMHz)} MHz is in a protected band (${band[0]}–${band[1]} MHz). The wait is set per mission, usually at least 60 min after the first deployment.` });
      } else if (need === null) {
        add(g, `tx-${l.id}`, '4.1.7.3', what, { status: 'unchecked', value, limit: 'from Table 4-10', note: eirp === null ? 'The link budget has an error.' : L.separationSpeedMps === undefined ? 'Enter the separation speed.' : `EIRP ${f(eirp)} W at ${f(L.separationSpeedMps)} m/s is outside the published table: ask SpaceX.` });
      } else {
        add(g, `tx-${l.id}`, '4.1.7.3', what, { status: have === undefined ? 'unchecked' : have * 60 >= need ? 'pass' : 'fail', value, limit: `at least ${need} s`, note: `EIRP ${f(eirp!)} W at ${f(L.separationSpeedMps!)} m/s, dedicated rideshare missions only.` });
      }
    }
    const life = ev.lifetime;
    const years = life && Number.isFinite(life.lifetimeYears) ? life.lifetimeYears : null;
    const low = life?.lowActivityYears;
    const slow = low !== undefined && low > 5 ? `Only with an active Sun: near solar minimum the same orbit lasts ${low >= 200 ? 'more than 200' : f(low, 1)} years.` : undefined;
    add(g, 'disposal', '1.2', 'Deorbit within 5 years of the end of the mission', years === null
      ? { status: 'unchecked', value: 'Not provided', limit: '5 years', note: 'Enable the lifetime analysis on Propulsion & lifetime.' }
      : { status: years > 5 || slow ? 'warn' : life?.missingMass ? 'unchecked' : 'pass', value: `${f(years, 1)} years from launch without manoeuvres`, limit: '5 years after end of mission', note: years <= 5 ? (slow ?? (life?.missingMass ? blankNote : undefined)) :  'Natural decay alone may not be enough: show a deorbit manoeuvre, or that the mission is long enough.' });
    const sub = L.submittedMass;
    const tol = mass < 10 ? 5 : 1;
    if (!sub || !(sub.massKg > 0) || !massKnown) add(g, 'drift', 'Table G-3', 'Mass stays within the tolerance of the last submission', { status: 'unchecked', value: 'Not provided', limit: '±15 % early, then ±1 % (10 kg or more) or ±5 %', note: 'Enter the mass you last submitted.' });
    else {
      const d = (mass / sub.massKg - 1) * 100;
      const a = Math.abs(d);
      const open = blankNote && d <= tol ? blankNote : undefined; // the missing mass can only add to an excess
      add(g, 'drift', 'Table G-3', 'Mass stays within the tolerance of the last submission', { status: open ? 'unchecked' : a <= tol ? 'pass' : a <= 15 ? 'warn' : 'fail', value: `${d >= 0 ? '+' : ''}${f(d, 1)} % since ${sub.date}`, limit: `±15 % for the first estimate, ±${tol} % for the final one`, note: open ? open : a > tol && a <= 15 ? 'Fine for the first estimate, too large for the final one.' : undefined });
    }
    if (L.formFactor === 'other') confirm(g, 'masscg', '3.1', 'Mass and centre of gravity are inside the interface curve (Figures 3-1 and 3-2)', 'The guide gives these limits only as graphs.');
    confirm(g, 'register', '9.5.7', 'Registered with the 18th Space Defense Squadron by 2 months before launch');
    confirm(g, 'licence', 'Appendix F', 'Licences obtained and the certification letter is signed');
  }

  if (has('exopod-nova-1.2')) {
    const g = 'exopod-nova-1.2';
    add(g, 'mass', 'Table 1', 'Maximum qualified mass for the form factor', massRow(NOVA_MASS_KG[L.formFactor], null));
    add(g, 'cg', 'Table 2', 'Centre of gravity close to the geometric centre', cgRow(NOVA_CG_MM[L.formFactor], true));
    confirm(g, 'fit', '2.3.1', 'Virtual fit check done and rail dimensions measured');
  }
  return rows;
}

/** CSV of the table for the provider or a review. */
export function launchCsv(rows: LaunchRow[]): string {
  const q = (s: string) => `"${(/^[=+\-@\t]/.test(s) && !/^[+-]?[\d.]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
  const name = (id: LaunchGuideId) => LAUNCH_GUIDES.find((x) => x.id === id)!;
  const word: Record<CheckStatus, string> = { pass: 'Met', warn: 'Discuss', fail: 'Not met', unchecked: 'Open', error: 'Error' };
  return [['Document', 'Revision', 'Clause', 'Requirement', 'Limit', 'Design', 'Status', 'Note'], ...rows.map((r) => [name(r.guide).name, name(r.guide).revision, r.clause, r.requirement, r.limit, r.value, word[r.status], r.note ?? ''])]
    .map((r) => r.map(q).join(','))
    .join('\r\n');
}
