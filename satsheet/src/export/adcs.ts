/** Export sections for mass properties and pointing. Values come from evaluation.massProperties / evaluation.adcs. */
import type { CheckStatus, ReportContext } from '../model/types';
import { basisLabel, BODY_FRAME, type Finding, type MassBasis, type MassPropertiesState } from '../adcs';
import { fmtNumber } from './format';
import { kvTable, n, pct, statusCell, t, warningsTable, type Cell, type Kpi, type Section, type Table } from './report-model';

const mm = (m: number | null | undefined) => n(m === null || m === undefined ? null : m * 1000, 1);
const DEG = 180 / Math.PI;
const deg = (r: number | null | undefined, d = 4) => n(r === null || r === undefined ? null : r * DEG, d);
const scaled = (v: number | null | undefined, k: number, d: number) => n(v === null || v === undefined ? null : v * k, d);

function findingsTable(id: string, list: Finding[]): Table {
  return {
    id, title: 'Checks',
    columns: [{ header: 'Check', width: 34 }, { header: 'Status', align: 'center', width: 11 }, { header: 'Detail', width: 70 }, { header: 'Source', width: 40 }],
    rows: list.map((f) => [t(f.title), statusCell(f.status), t(f.detail), t(f.source ?? '')]),
  };
}

const finality = (s: MassPropertiesState, errors: boolean): string =>
  errors ? 'NOT VALID: layout inputs have errors.'
  : s.noMass ? `PROVISIONAL: no mass entered for ${s.noMass.slice(0, 4).join(', ')}${s.noMass.length > 4 ? ` and ${s.noMass.length - 4} more` : ''}.`
  : !s.cgFinal ? `PROVISIONAL: ${fmtNumber(s.unplacedFraction * 100, 1)} % of the mass has no position.`
  : !s.inertiaFinal ? 'CG final. Inertia PROVISIONAL: some parts have no size.'
  : 'Every part with mass has a position and a size.';

export function buildMassProperties(ctx: ReportContext): Section | null {
  const r = ctx.evaluation.massProperties;
  if (!r) return null;
  const states = [r.stowed, ...(r.deployed ? [r.deployed] : [])];
  const name = (s: MassPropertiesState) => (s.configuration === 'stowed' ? 'Stowed (launch)' : 'Deployed');
  const cg: Table = {
    id: 'massprops_cg', title: 'Mass and centre of gravity, from the geometric centre',
    columns: [
      { header: 'Configuration', width: 18 }, { header: 'Masses used', width: 42 }, { header: 'Mass (kg)', align: 'right', decimals: 3, width: 12 },
      { header: 'CG X (mm)', align: 'right', decimals: 1, width: 11 }, { header: 'CG Y (mm)', align: 'right', decimals: 1, width: 11 }, { header: 'CG Z (mm)', align: 'right', decimals: 1, width: 11 },
    ],
    rows: states.flatMap((s) =>
      (['cbe', 'mev', 'total'] as MassBasis[]).map((b) => {
        const m = s.byBasis[b];
        const bold = b === s.basis ? { bold: true } : {};
        return [t(name(s), bold), t(basisLabel(b), bold), n(m.massKg, 3, bold), ...[0, 1, 2].map((k): Cell => ({ ...mm(m.cg ? m.cg[k] - r.centreM[k] : null), ...bold }))];
      }),
    ),
    note: `Bold: masses used for the checks. ${states.map((s) => `${name(s)}: ${finality(s, r.errors.length > 0)}`).join(' ')}`,
  };
  const inertia: Table = {
    id: 'massprops_inertia', title: 'Inertia about the centre of gravity (kg·m²)',
    columns: [{ header: 'Configuration', width: 18 }, ...['Ixx', 'Iyy', 'Izz', 'Ixy', 'Ixz', 'Iyz', 'Principal 1', 'Principal 2', 'Principal 3'].map((h) => ({ header: h, align: 'right' as const, decimals: 6, width: 12 }))],
    rows: states.map((s) => [t(name(s)), ...(['xx', 'yy', 'zz', 'xy', 'xz', 'yz'] as const).map((k) => n(s.inertia?.[k] ?? null)), ...[0, 1, 2].map((i) => n(s.principalMoments?.[i] ?? null))]),
    note: `Uses ${basisLabel(r.stowed.basis)}. ${BODY_FRAME} Products are tensor elements (Ixy = -integral of x·y dm); some CAD tools print the opposite sign.`,
  };
  const limits: Table = {
    id: 'massprops_limits', title: 'Centre-of-gravity limits, launch configuration',
    columns: [
      { header: 'Limit', width: 40 }, { header: 'Axis', width: 12 }, { header: 'CG (mm)', align: 'right', decimals: 1, width: 10 },
      { header: 'Min (mm)', align: 'right', decimals: 1, width: 10 }, { header: 'Max (mm)', align: 'right', decimals: 1, width: 10 }, { header: 'Status', align: 'center', width: 11 }, { header: 'Source', width: 50 },
    ],
    rows: r.limits.flatMap((l) => l.axes.map((a) => [t(l.name), t(a.label), mm(a.valueM), mm(a.minM), mm(a.maxM), statusCell(a.status), t(l.source)])),
  };
  const parts: Table = {
    id: 'massprops_parts', title: 'Component positions, stowed',
    columns: [
      { header: 'Component', width: 40 }, { header: 'Unit', width: 9 }, { header: 'Mass (kg)', align: 'right', decimals: 4, width: 11 },
      ...['X', 'Y', 'Z', 'Size X', 'Size Y', 'Size Z'].map((h) => ({ header: `${h} (mm)`, align: 'right' as const, decimals: 1, width: 11 })), { header: 'Shape', width: 10 },
    ],
    rows: [
      ...r.stowed.bodies.map((b) => [t(b.name), t(b.unit ? `#${b.unit}` : b.together && b.units > 1 ? 'all' : ''), n(b.massKg), ...b.position.map((v) => mm(v)), ...[0, 1, 2].map((k) => mm(b.size?.[k])), t(b.shape ?? 'no size')]),
      ...r.stowed.unplaced.map((u) => [t(u.name), t(u.units > 1 ? `${fmtNumber(u.units, 0)} units` : ''), n(u.massKg), ...Array.from({ length: 6 }, () => n(null)), t('no position', { status: 'unchecked' })]),
    ],
  };
  const note = ctx.project.adcs?.layoutNote;
  return {
    id: 'massprops', sheetName: 'Mass properties', title: 'Mass properties',
    tables: [cg, inertia, ...(limits.rows.length ? [limits] : []), findingsTable('massprops_findings', r.findings), ...(parts.rows.length ? [parts] : []), ...warningsTable('massprops_warnings', r.warnings)],
    paragraphs: [
      ...(note ? [note] : []),
      'Model limits: parts are uniform solids aligned with the spacecraft axes unless their inertia was entered; propellant does not move; system margin is spread evenly over all parts.',
    ],
  };
}

export function buildPointing(ctx: ReportContext): Section | null {
  const a = ctx.evaluation.adcs;
  if (!a) return null;
  const needs = (k: string) => (a.missing[k]?.length ? `Needs ${[...new Set(a.missing[k])].join(', ')}` : '');
  const torques: Table = {
    id: 'adcs_torques', title: 'Worst-case disturbance torques',
    columns: [{ header: 'Source', width: 30 }, { header: 'Torque (µN·m)', align: 'right', decimals: 4, width: 14 }, { header: 'Momentum', width: 16 }, { header: 'Missing input', width: 60 }],
    rows: [
      ...a.torques.map((x) => [t(x.label), scaled(x.torqueNm, 1e6, 4), t(x.constant ? 'builds up' : 'averages out'), t(x.missing.join(', '))]),
      [t('Sum', { bold: true }), scaled(a.totalTorqueNm, 1e6, 4), t(''), t('')],
    ],
    note: `${a.configuration === 'deployed' ? 'Deployed' : 'Stowed'} layout at perigee ${fmtNumber(a.perigeeKm, 0)} km, all torques at their worst case together. First-order estimates, New SMAD section 19.1.`,
  };
  const act: Table = {
    id: 'adcs_actuators', title: 'Wheels and magnetorquers, per spacecraft axis',
    columns: [{ header: 'Quantity', width: 38 }, { header: 'Value', align: 'right', width: 13 }, { header: 'Unit', width: 10 }, { header: 'Margin of installed hardware (%)', align: 'right', decimals: 0, width: 18 }, { header: 'Missing input', width: 60 }],
    rows: [
      [t('Wheel momentum required'), scaled(a.wheel.requiredNms, 1e3, 3), t('mN·m·s'), n(pct(a.wheel.momentumMargin)), t(needs('wheel_momentum_margin'))],
      [t('Wheel torque required'), scaled(a.wheel.requiredTorqueNm, 1e3, 4), t('mN·m'), n(pct(a.wheel.torqueMargin)), t(needs('wheel_torque_margin'))],
      [t('Magnetorquer dipole required'), n(a.torquer.requiredAm2, 4), t('A·m²'), n(pct(a.torquer.margin)), t(needs('torquer_dipole_margin'))],
      [t('Time to dump full wheels (estimate)'), scaled(a.torquer.desaturationS, 1 / 60, 0), t('min'), n(null), t(needs('desaturation_time'))],
      [t('Detumble time (estimate)'), scaled(a.detumble.timeS, 1 / 3600, 1), t('h'), n(null), t(needs('detumble_time'))],
    ],
    note: 'Dumping and detumble times are good to about a factor of two; confirm with a simulation.',
  };
  const tables: Table[] = [findingsTable('adcs_findings', a.findings), torques, act];
  const p = a.pointing;
  if (p) {
    tables.push(
      kvTable('pointing_kv', 'Pointing budget', [
        [`Pointing error, ${p.sigmaLevel} sigma`, deg(p.totalRad), 'deg'],
        ['Requirement', deg(p.requirementRad), 'deg'],
        ['Margin', n(pct(p.margin), 1), '%'],
        ['Error on the ground', scaled(p.groundErrorM, 1e-3, 3), 'km'],
        ['Status', statusCell(p.status), ''],
      ], p.missing.length ? `Needs ${[...new Set(p.missing)].join(', ')}.` : undefined),
      {
        id: 'pointing_sources', title: 'Pointing error sources, one axis',
        columns: [{ header: 'Source', width: 44 }, { header: 'Group', width: 14 }, { header: 'Behaviour', width: 14 }, { header: 'Bias (deg)', align: 'right', decimals: 4, width: 12 }, { header: '1 sigma (deg)', align: 'right', decimals: 4, width: 13 }],
        rows: [
          ...p.rows.map((s) => [t(s.name), t(s.group), t(s.kind), s.error ? t(s.error, { status: 'error' as CheckStatus }) : deg(s.meanRad), s.error ? t('') : deg(s.sigmaRad)]),
          [t('All sources', { bold: true }), t(''), t(''), deg(p.biasRad), deg(p.sigmaRad)],
        ],
        note: 'ECSS-E-HB-60-10A section 5.5.4: biases add up, random errors add as root sum square, a repeating error counts as amplitude / sqrt(2); total = bias + N x sigma. Sources are treated as independent and close to normally distributed. Ground error uses a spherical Earth.',
      },
    );
  }
  const note = ctx.project.adcs?.layoutNote;
  return { id: 'pointing', sheetName: 'Pointing', title: 'Pointing, wheels and magnetorquers', tables: [...tables, ...warningsTable('adcs_warnings', a.warnings)], ...(note ? { paragraphs: [note] } : {}) };
}

export function adcsKpis(ctx: ReportContext): Kpi[] {
  const out: Kpi[] = [];
  const r = ctx.evaluation.massProperties;
  if (r) {
    const o = r.stowed.cgOffset;
    const final = r.stowed.cgFinal && !r.errors.length;
    out.push({
      id: 'cg_offset', label: 'CG from geometric centre (stowed)', value: o ? Math.hypot(...o) * 1000 : null, unit: 'mm', decimals: 1, status: r.limits.length ? r.limits[0].status : 'unchecked',
      detail: final && o ? `X ${fmtNumber(o[0] * 1000, 1)}, Y ${fmtNumber(o[1] * 1000, 1)}, Z ${fmtNumber(o[2] * 1000, 1)} mm` : finality(r.stowed, r.errors.length > 0),
    });
  }
  const p = ctx.evaluation.adcs?.pointing;
  if (p) out.push({ id: 'pointing', label: `Pointing error (${p.sigmaLevel} sigma)`, value: p.totalRad === null ? null : p.totalRad * DEG, unit: 'deg', decimals: 3, status: p.status, detail: p.groundErrorM === null ? undefined : `${fmtNumber(p.groundErrorM / 1000, 2)} km on the ground` });
  return out;
}

export function adcsIssues(ctx: ReportContext): Array<[string, string, CheckStatus, string]> {
  const list = [...(ctx.evaluation.massProperties?.findings ?? []).map((f) => ['Mass properties', f] as const), ...(ctx.evaluation.adcs?.findings ?? []).map((f) => ['Pointing', f] as const)];
  return list.filter(([, f]) => f.status !== 'pass').map(([area, f]) => [area, f.title, f.status, f.detail]);
}
