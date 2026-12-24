/**
 * Technical annex / ODAR-input data sheet as a renderer-neutral ReportModel (PDF and XLSX share it).
 * Every row names where its value comes from. Anything missing is written as BLANK, coloured, and counted.
 */
import type { CheckStatus, Evaluation, Project } from '../model/types';
import { cell, n, t, type Cell, type ChartSpec, type ReportModel, type Section, type Table } from '../export/report-model';
import type { RegulatoryReport } from './index';
import { fmtProb, type ChecklistItem } from './checklist';
import { ACTIVITIES, DISPOSAL_SUCCESS_MIN, LARGE_OBJECT_LIMIT, SMALL_OBJECT_LIMIT, type CheckState } from './debris';
import { CASUALTY_LIMIT } from './casualty';
import type { FilingState } from './filings';
import type { PfdStatus } from './pfd';
import { NOT_LEGAL_ADVICE, RULES_CHECKED, SOURCES, type RuleSource, type SourceId } from './sources';

export const BLANK = 'BLANK';

export const STATE_LABEL: Record<CheckState | 'no-limit', string> = {
  pass: 'Pass', warn: 'Marginal', fail: 'Fail', 'needs-input': 'Needs your input', 'check-regulator': 'Check with the regulator', 'no-limit': 'Check with the regulator',
};
export const STATE_STATUS: Record<CheckState | 'no-limit', CheckStatus> = {
  pass: 'pass', warn: 'warn', fail: 'fail', 'needs-input': 'unchecked', 'check-regulator': 'unchecked', 'no-limit': 'unchecked',
};
export const FILING_LABEL: Record<FilingState, string> = { likely: 'Probably applies', unlikely: 'Probably not', question: 'Answer a question', 'check-regulator': 'Check with the regulator' };
export const SERVICE_LABEL: Record<string, string> = {
  eess: 'Earth exploration-satellite', metsat: 'Meteorological-satellite', 'space-operation': 'Space operation', 'space-research': 'Space research',
  fss: 'Fixed-satellite', mss: 'Mobile-satellite', bss: 'Broadcasting-satellite', amateur: 'Amateur-satellite', other: 'Other',
};

const state = (s: CheckState | PfdStatus): Cell => t(STATE_LABEL[s], { status: STATE_STATUS[s], bold: true });
const blank = (): Cell => t(BLANK, { status: 'warn', bold: true });

export interface AnnexMeta {
  generatedAt: string;
  appVersion: string;
}

export function buildAnnexModel(project: Project, evaluation: Evaluation, r: RegulatoryReport, meta: AnnexMeta): ReportModel {
  const { cfg, orbit, activity } = r.inputs;
  const blanks: { item: string; where: string }[] = [];
  /** [item, value, unit, source]; an undefined value becomes BLANK and is listed at the front. */
  const row = (item: string, value: number | string | undefined | null, decimals: number | null, unit: string, source: string): Cell[] => {
    const missing = value === undefined || value === null || value === '' || (typeof value === 'number' && !Number.isFinite(value));
    if (missing) blanks.push({ item, where: source });
    return [t(item), missing ? blank() : typeof value === 'number' ? n(value, decimals ?? 2) : cell(value), t(unit), t(source)];
  };
  const COLS = [{ header: 'Item', width: 44 }, { header: 'Value', width: 24 }, { header: 'Unit', width: 12 }, { header: 'Source', width: 56 }];
  const table = (id: string, title: string, rows: Cell[][], note?: string): Table => ({ id, title, columns: COLS, rows, ...(note ? { note } : {}) });
  const yesNo = (b: boolean | undefined) => (b === undefined ? undefined : b ? 'Yes' : 'No');
  const HERE = 'Entered on the Licensing page';
  const NOT_HELD = 'Not held in this model: add by hand';

  /* ---- spacecraft & orbit ---- */
  const life = evaluation.lifetime;
  const hasPropulsion = !!project.propulsion;
  const B = r.inputs.ballisticKgM2;
  const spacecraft = table('sc', 'Spacecraft', [
    row('Launch mass, including propellant and margins', r.massKg, 3, 'kg', 'Mass budget: system.mass.total'),
    row('Propellant mass at launch', hasPropulsion ? r.propellantKg : 'None', 3, hasPropulsion ? 'kg' : '', 'Propulsion page'),
    row('Dry mass, including margins', r.massKg !== undefined && hasPropulsion ? (r.propellantKg !== undefined ? r.massKg - r.propellantKg : undefined) : r.massKg, 3, 'kg', 'Launch mass less propellant'),
    row('Number of spacecraft', cfg.satelliteCount, 0, '', HERE),
    row('Smallest dimension', cfg.smallestDimensionCm, 1, 'cm', HERE),
    row('Ballistic coefficient m/(Cd·A)', B, 2, 'kg/m²', 'Lifetime analysis: mass, drag area and Cd'),
    row('Average cross-section / mass inputs', project.lifetime ? `${project.lifetime.dragAreaM2}, Cd ${project.lifetime.cd}` : undefined, null, '', 'Propulsion & lifetime page'),
    row('Can make collision-avoidance and de-orbit manoeuvres', yesNo(cfg.canManeuver), null, '', HERE),
    row('Battery capacity (stored energy)', evaluation.power.battery.capacityWh > 0 ? evaluation.power.battery.capacityWh : undefined, 1, 'Wh', 'Power budget'),
  ]);
  const orbitT = table('orbit', 'Orbit and mission', [
    row('Perigee altitude', orbit?.perigeeKm, 1, 'km', 'Orbit page'),
    row('Apogee altitude', orbit?.apogeeKm, 1, 'km', 'Orbit page'),
    row('Inclination', orbit?.inclinationDeg, 2, 'deg', 'Orbit page'),
    row('Mission length', cfg.missionYears, 1, 'yr', HERE),
    row('Altitude during the mission', cfg.altitudeControl === undefined ? undefined : cfg.altitudeControl === 'natural' ? 'Decays naturally' : 'Held until end of mission', null, '', HERE),
    row('Perigee after disposal burn', cfg.disposalPerigeeKm ?? 'No disposal burn entered', 0, cfg.disposalPerigeeKm !== undefined ? 'km' : '', HERE),
    row('Licensing administration', cfg.administration === 'us' ? 'United States (FCC)' : cfg.administration === 'uk' ? 'United Kingdom (Ofcom, CAA)' : cfg.administrationName, null, '', HERE),
  ]);
  const manual = table('manual', 'Descriptions a debris report also asks for', [
    row('Launch vehicle, launch site and date', undefined, null, '', NOT_HELD),
    row('Other objects released (covers, deployers, clamp bands)', undefined, null, '', NOT_HELD),
    row('Attitude control and tumbling assumptions', undefined, null, '', NOT_HELD),
    row('Fluids and pressure vessels: type, amount, pressure', undefined, null, '', NOT_HELD),
    row('Passivation plan for batteries, propellant and pressure', undefined, null, '', NOT_HELD),
    row('Failure modes that could cause an explosion', undefined, null, '', NOT_HELD),
  ], 'Headings follow NASA-STD-8719.14C practice for an orbital debris assessment report. Check your authority\'s own template.');

  /* ---- PFD ---- */
  const pfdTables: Table[] = [];
  const charts: ChartSpec[] = [];
  const LIMIT_COLORS = ['#b91c1c', '#d97706', '#0891b2', '#64748b'];
  for (const d of r.downlinks) {
    const p = `Link budget: ${d.name}`;
    const noLimit = d.status === 'no-limit';
    pfdTables.push(table(`pfd_${d.slug}`, `${d.name} (link.${d.slug})`, [
      row('Frequency', d.frequencyMHz, 3, 'MHz', p),
      row('Radio service', d.service ? SERVICE_LABEL[d.service] : undefined, null, '', HERE),
      row('EIRP, peak antenna gain', d.eirpDbw, 2, 'dBW', p),
      row('Emission bandwidth', d.emissionBandwidthHz === undefined ? undefined : d.emissionBandwidthHz / 1000, 2, 'kHz', HERE),
      row('Peak above a flat spectrum', d.spectralPeakDb, 1, 'dB', cfg.downlinks?.[d.linkId]?.spectralPeakDb === undefined ? 'Assumed 0 dB (flat spectrum)' : HERE),
      row('Altitude used', d.altitudeKm, 1, 'km', cfg.lowestTransmitAltitudeKm !== undefined ? 'Lowest transmitting altitude, entered' : 'Perigee of the current orbit, or link override'),
      [t('Smallest margin over all applied limits'), noLimit ? t('Check with the regulator', { status: 'unchecked' }) : d.marginDb === undefined ? blank() : n(d.marginDb, 2, { status: STATE_STATUS[d.status] }), t(d.marginDb === undefined ? '' : 'dB'), t(d.worst && d.marginDb !== undefined ? `${SOURCES[d.worst.source].cite}, ${d.worst.label}, at ${d.worst.worstElevationDeg}° arrival angle` : (d.messages[0] ?? ''))],
    ], d.messages.join(' ') || undefined));
    if (d.marginDb === undefined && !noLimit) blanks.push({ item: `PFD margin of ${d.name}`, where: d.messages[0] ?? '' });
    if (d.curves.length) {
      const el = [0, 5, 10, 15, 20, 25, 30, 45, 60, 75, 90];
      pfdTables.push({
        id: `pfd_angles_${d.slug}`,
        title: 'PFD by angle of arrival, dB(W/m²) in the reference bandwidth',
        columns: [{ header: 'Angle (deg)', align: 'right', decimals: 0 }, ...d.curves.flatMap((c) => [{ header: `PFD per ${fmtBw(c.refBandwidthHz)}`, align: 'right' as const, decimals: 1 }, { header: `Limit, ${SOURCES[c.source].cite}`, align: 'right' as const, decimals: 1 }])],
        rows: el.map((e) => [n(e, 0), ...d.curves.flatMap((c) => [n(c.points[e].pfd, 1, c.points[e].pfd > c.points[e].limit ? { status: 'fail' } : {}), n(c.points[e].limit, 1)])]),
      });
      const w = d.worst!;
      charts.push({
        id: `pfd_chart_${d.slug}`, title: `${d.name}: PFD against the tightest limit`, xLabel: 'Angle of arrival (deg)', yLabel: `dB(W/m²) per ${fmtBw(w.refBandwidthHz)}`,
        series: [
          { name: 'PFD', color: '#4338ca', points: w.points.map((q) => [q.elevationDeg, q.pfd]) },
          { name: `Limit (${SOURCES[w.source].cite})`, color: LIMIT_COLORS[0], dashed: true, points: w.points.map((q) => [q.elevationDeg, q.limit]) },
        ],
        xMin: 0, xMax: 90,
      });
    }
  }

  /* ---- debris ---- */
  const D = r.disposal;
  const debrisTables: Table[] = [];
  if (D.times) {
    debrisTables.push({
      id: 'disposal_times', title: 'Time to re-entry by solar activity',
      columns: [{ header: 'Quantity', width: 44 }, ...ACTIVITIES.map((a) => ({ header: `${a[0].toUpperCase()}${a.slice(1)} (yr)`, align: 'right' as const, decimals: 2 }))],
      rows: [
        [t('Drag only, from the mission orbit'), ...ACTIVITIES.map((a) => n(D.times![a].dragOnly, 2))],
        [t('End of mission to re-entry'), ...ACTIVITIES.map((a) => n(D.times![a].postMission, 2))],
        [t('Deployment to re-entry'), ...ACTIVITIES.map((a) => (D.times![a].inOrbit === undefined ? blank() : n(D.times![a].inOrbit, 2)))],
      ],
      note: `Orbit-averaged drag with NRLMSIS 2.1 mean density at constant solar activity. Real lifetimes can differ by a factor of about two. 200 means 200 years or more. The selected level is ${activity}.`,
    });
    if (D.times[activity].inOrbit === undefined) blanks.push({ item: 'Time from deployment to re-entry', where: 'Enter the mission length' });
  }
  debrisTables.push({
    id: 'disposal_rules', title: 'Disposal time against each encoded rule',
    columns: [{ header: 'Rule', width: 24 }, { header: 'Result', width: 16 }, { header: 'Years', align: 'right', decimals: 2, width: 10 }, { header: 'Limit', align: 'right', decimals: 0, width: 8 }, { header: 'Text', width: 60 }],
    rows: [...(D.chosen ? [D.chosen] : []), ...D.others].map((o, i) => [
      t(`${o.rule.name}${i === 0 && D.chosen ? ' (applied)' : ' (reference)'}`, { bold: i === 0 && !!D.chosen }), state(o.status),
      o.years ? n(o.rule.conservativeSolar ? o.years.low : o.years[activity], 2) : blank(), n(o.rule.limitYears, 0), t(o.rule.id === 'custom' ? `Source entered: ${o.rule.sourceText}` : o.rule.text),
    ]),
    ...(D.messages.length ? { note: D.messages.join(' ') } : {}),
  });
  if (!D.chosen && D.status !== 'check-regulator') blanks.push({ item: 'Disposal rule that applies', where: D.messages[0] ?? '' });
  const objects = cfg.survivingDebris ?? [];
  if (objects.length) {
    debrisTables.push({
      id: 'objects', title: 'Objects surviving re-entry with more than 15 J',
      columns: [{ header: 'Object', width: 36 }, { header: 'Count', align: 'right', decimals: 0 }, { header: 'Area each (m²)', align: 'right', decimals: 4 }, { header: 'Casualty area (m²)', align: 'right', decimals: 3 }],
      rows: objects.map((o) => [t(o.name || 'Unnamed object'), n(o.count, 0), n(o.areaM2, 4), n(o.areaM2 > 0 ? o.count * (0.6 + Math.sqrt(o.areaM2)) ** 2 : null, 3)]),
      note: 'Casualty area per object = (0.6 + square root of area)² (NASA-STD-8719.14C Eq. 4.7-1). The list is an input; this tool does not predict what survives.',
    });
  }
  const C = r.casualty;
  debrisTables.push(table('casualty', 'Re-entry casualty expectation', [
    row('Total debris casualty area', C.casualtyAreaM2 ?? (C.riskFrom === 'no surviving objects (your statement)' ? 0 : undefined), 3, 'm²', 'Surviving objects listed above'),
    ...(C.densityPerKm2 !== undefined ? [row('Population density under the orbit', C.densityPerKm2, 2, 'per km²', `${C.densityFrom}${C.reentryYear ? `, ${C.reentryYear}` : ''}`)] : []),
    ...(C.calculated !== undefined ? [row('Casualty expectation, calculated here', fmtProb(C.calculated), null, '', 'Casualty area x population density')] : []),
    row('Casualty risk compared with the limit', C.risk === undefined ? undefined : fmtProb(C.risk), null, '', C.riskFrom ?? C.messages[0] ?? ''),
    [t('Limit'), t(`${fmtProb(CASUALTY_LIMIT)} (1 in 10,000)`), t(''), t('47 CFR 25.114(d)(14), NASA-STD-8719.14C 4.7-1, ESSB-ST-U-007 5.5')],
    [t('Result'), state(C.status), t(''), t(C.messages.join(' '))],
  ]));
  debrisTables.push(table('das', 'Results from NASA DAS or a higher-fidelity tool', [
    row('Tool and version', cfg.das?.version, null, '', HERE),
    row(`Collision with objects of 10 cm or larger (limit ${LARGE_OBJECT_LIMIT})`, r.largeObject.value === undefined ? undefined : fmtProb(r.largeObject.value), null, '', HERE),
    row(`Small debris or meteoroids prevent disposal (limit ${SMALL_OBJECT_LIMIT})`, r.smallObject.value === undefined ? undefined : fmtProb(r.smallObject.value), null, '', HERE),
    row('Casualty risk from the tool', cfg.das?.casualtyRisk === undefined ? undefined : fmtProb(cfg.das.casualtyRisk), null, '', HERE),
    row(`Probability of successful disposal (at least ${DISPOSAL_SUCCESS_MIN})`, cfg.disposalSuccess, 3, '', HERE),
  ]));

  /* ---- checklists, filings, sources ---- */
  const checklistSections: Section[] = r.checklists.map((c) => ({
    id: `reg_${c.id}`, sheetName: c.inForce ? 'FCC 25.122' : 'FCC Part 100', title: c.title,
    paragraphs: [c.inForce ? 'In force on the date checked. The streamlined process is open only if every line passes.' : 'Adopted 22 Jul 2026 but not in effect on the date checked. Part 25 controls until the FCC announces the date. If a line is not met, the applicant explains it in the debris plan.', ...(c.routeNote ? [c.routeNote] : [])],
    tables: [{
      id: `${c.id}_items`,
      columns: [{ header: 'Clause', width: 20 }, { header: 'Criterion', width: 52 }, { header: 'Result', width: 16 }, { header: 'Value', width: 24 }, { header: 'Source or what is missing', width: 44 }],
      rows: c.items.map((it: ChecklistItem) => {
        if (it.status === 'needs-input') blanks.push({ item: `${it.clause}: ${it.text}`, where: it.hint ?? '' });
        return [t(it.clause), t(it.text), state(it.status), it.value ? t(it.value) : it.status === 'needs-input' ? blank() : t(''), t([it.from, it.hint].filter(Boolean).join('. '))];
      }),
    }],
  }));
  const filingSection: Section = {
    id: 'reg_filings', sheetName: 'Filings', title: 'Filings that probably apply',
    tables: [{
      id: 'filings',
      columns: [{ header: 'Filing', width: 40 }, { header: 'Assessment', width: 18 }, { header: 'Why', width: 60 }, { header: 'Timing', width: 40 }, { header: 'Reference', width: 24 }],
      rows: r.filings.map((f) => [t(f.title), t(FILING_LABEL[f.state], { bold: true, ...(f.state === 'likely' ? { status: 'warn' as const } : f.state === 'question' ? { status: 'unchecked' as const } : {}) }), t(f.why), t(f.timing ?? ''), t(f.source ? SOURCES[f.source].cite : '')]),
    }],
  };
  const sourceSection: Section = {
    id: 'reg_sources', sheetName: 'Rule sources', title: 'Rule texts and dates checked',
    paragraphs: ['Rules change. Read the current text before you rely on a limit.'],
    tables: [{
      id: 'sources',
      columns: [{ header: 'Reference', width: 30 }, { header: 'Subject', width: 50 }, { header: 'Checked', width: 12 }, { header: 'Note', width: 44 }, { header: 'Link', width: 60 }],
      rows: (Object.keys(SOURCES) as SourceId[]).map((k) => { const s: RuleSource = SOURCES[k]; return [t(s.cite), t(s.title), t(s.basis === 'text' ? s.checked : 'Text not read'), t(s.note ?? ''), t(s.url)]; }),
    }],
  };

  const links = r.downlinks.filter((d) => d.marginDb !== undefined);
  const worstLink = links.length ? links.reduce((a, b) => (b.marginDb! < a.marginDb! ? b : a)) : undefined;
  const glance: Table = {
    id: 'glance', title: 'Checks at a glance',
    columns: [{ header: 'Check', width: 44 }, { header: 'Result', width: 18 }, { header: 'Detail', width: 60 }],
    rows: [
      ...r.downlinks.map((d) => [t(`Power flux density: ${d.name}`), state(d.status), t(d.marginDb !== undefined ? `${d.marginDb.toFixed(1)} dB margin` : (d.messages[0] ?? ''))]),
      [t(`Disposal time${D.chosen ? `: ${D.chosen.rule.name}` : ''}`), state(D.status), t(D.chosen?.years ? `${D.chosen.years[activity].toFixed(1)} yr after ${D.chosen.countedFrom}` : (D.messages[0] ?? ''))],
      [t('Re-entry casualty risk'), state(C.status), t(C.risk !== undefined ? `${fmtProb(C.risk)} (${C.riskFrom})` : (C.messages[0] ?? ''))],
      [t('Collision with large objects'), state(r.largeObject.status), t(r.largeObject.value !== undefined ? fmtProb(r.largeObject.value) : (r.largeObject.message ?? ''))],
      [t('Small debris preventing disposal'), state(r.smallObject.status), t(r.smallObject.value !== undefined ? fmtProb(r.smallObject.value) : (r.smallObject.message ?? ''))],
      ...r.checklists.map((c) => [t(c.title), state(c.status), t(`${c.counts.pass} pass, ${c.counts.warn} marginal, ${c.counts.fail} fail, ${c.counts['needs-input']} need input${c.inForce ? '' : ' (not in effect yet)'}`)]),
    ],
  };
  const blankTable: Table = {
    id: 'blanks', title: `Blanks to complete (${blanks.length})`,
    columns: [{ header: 'Item', width: 60 }, { header: 'Where or why', width: 60 }],
    rows: blanks.length ? blanks.map((b) => [t(b.item), t(b.where)]) : [[t('None'), t('')]],
  };

  return {
    title: 'Licensing & debris technical annex',
    projectName: project.name,
    projectDescription: `${NOT_LEGAL_ADVICE} Rule texts checked ${RULES_CHECKED}. Values marked ${BLANK} are missing, not zero.`,
    generatedAt: meta.generatedAt,
    appVersion: meta.appVersion,
    kpis: [
      { id: 'pfd', label: 'Smallest PFD margin', value: worstLink?.marginDb ?? null, unit: 'dB', decimals: 1, status: worstLink ? STATE_STATUS[worstLink.status] : 'unchecked', detail: worstLink?.name ?? 'No downlink fully checked' },
      { id: 'disposal', label: 'End of mission to re-entry', value: D.times?.[activity].postMission ?? null, unit: 'yr', decimals: 1, status: STATE_STATUS[D.status], detail: D.chosen ? `${D.chosen.rule.name}, ${activity} solar activity` : 'No disposal rule chosen' },
      { id: 'blanks', label: 'Blanks to complete', value: blanks.length, unit: '', decimals: 0, status: blanks.length ? 'warn' : 'pass', detail: 'Listed below' },
    ],
    requirementCounts: { pass: 0, warn: 0, fail: 0, error: 0, unchecked: 0 },
    review: { documentId: 'LICENSING-ANNEX' },
    sections: [
      { id: 'reg_summary', sheetName: 'Summary', title: 'Summary', paragraphs: [NOT_LEGAL_ADVICE], tables: [glance, blankTable] },
      { id: 'reg_data', sheetName: 'Spacecraft & orbit', title: 'Spacecraft, orbit and mission data', tables: [spacecraft, orbitT, manual], ...(life ? {} : { paragraphs: ['The lifetime analysis is not enabled.'] }) },
      {
        id: 'reg_pfd', sheetName: 'Power flux density', title: 'Power flux density at the Earth\'s surface', tables: pfdTables, charts,
        paragraphs: r.downlinks.length ? ['Free-space spreading from the satellite altitude over a spherical Earth, power spread evenly over the emission bandwidth, peak EIRP at every angle. Limits are for non-geostationary satellites.'] : ['The project has no downlink.'],
      },
      { id: 'reg_debris', sheetName: 'Debris', title: 'Orbital debris', tables: debrisTables },
      ...checklistSections,
      filingSection,
      sourceSection,
    ],
  };
}

export function fmtBw(hz: number): string {
  if (hz >= 1e6) return `${Number((hz / 1e6).toPrecision(4))} MHz`;
  return `${Number((hz / 1e3).toPrecision(4))} kHz`;
}
