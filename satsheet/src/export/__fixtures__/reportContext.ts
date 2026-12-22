/**
 * Hand-made, realistic ReportContext for a 3U Earth-observation CubeSat in a 500 km SSO.
 * Independent of the engine/orbit modules (numbers are plausible, internally consistent enough
 * for export tests; they are NOT validation data).
 */
import type {
  Component,
  Evaluation,
  OrbitResults,
  Pass,
  Project,
  ReportContext,
  RequirementEval,
} from '../../model/types';
import { computeLink, defaultLink } from '../../link';

const comp = (
  id: string,
  parentId: string | null,
  name: string,
  slug: string,
  sort: number,
  maturity: Component['maturity'],
  massKg?: number,
  quantity = 1,
): Component => ({
  id,
  parentId,
  name,
  slug,
  sort,
  maturity,
  quantity,
  kind: parentId === null ? 'system' : undefined,
  values: massKg !== undefined ? { mass: { expr: `${massKg} kg` } } : {},
});

const components: Component[] = [
  comp('c_sc', null, 'Demo-3U Spacecraft', 'spacecraft', 0, 'estimate'),
  comp('c_str', 'c_sc', 'Structure (3U frame)', 'structure', 1, 'cots', 0.35),
  comp('c_eps', 'c_sc', 'Electrical Power', 'eps', 2, 'cots'),
  comp('c_bat', 'c_eps', 'Battery Pack 38 Wh', 'battery_pack', 1, 'cots', 0.31),
  comp('c_sa', 'c_eps', 'Deployable Solar Panel', 'solar_panel', 2, 'modified', 0.15, 2),
  comp('c_pcdu', 'c_eps', 'PCDU', 'pcdu', 3, 'cots', 0.12),
  comp('c_obc', 'c_sc', 'On-board Computer', 'obc', 3, 'cots', 0.094),
  comp('c_adcs', 'c_sc', 'ADCS (reaction wheels, magnetorquers, sensors)', 'adcs', 4, 'cots', 0.6),
  comp('c_com', 'c_sc', 'Communications', 'comms', 5, 'cots'),
  comp('c_uhf', 'c_com', 'UHF Transceiver', 'uhf_radio', 1, 'cots', 0.085),
  comp('c_ant', 'c_com', 'UHF Deployable Antenna', 'uhf_antenna', 2, 'cots', 0.1),
  comp('c_pl', 'c_sc', 'Multispectral Camera — prototype', 'camera', 6, 'new', 0.45),
  comp('c_harn', 'c_sc', 'Harness', 'harness', 7, 'estimate', 0.12),
];

export const fixtureProject: Project = {
  schemaVersion: 1,
  id: 'p_demo3u',
  name: 'Demo-3U (Ørsted-style test)',
  description: '3U Earth-observation CubeSat, 500 km sun-synchronous orbit, UHF telemetry downlink.',
  createdAt: '2026-11-02T09:00:00Z',
  updatedAt: '2026-12-20T17:42:00Z',
  marginPolicy: 'cubesat-simple',
  systemMarginPct: 20,
  properties: [
    { key: 'mass', label: 'Mass', unit: 'kg', displayUnit: 'kg', modeDependent: false, applyMargin: true, aggregation: 'sum' },
    { key: 'power', label: 'Power', unit: 'W', displayUnit: 'W', modeDependent: true, applyMargin: true, aggregation: 'sum' },
    { key: 'data_rate', label: 'Data rate', unit: 'bit/s', displayUnit: 'kbit/s', modeDependent: true, applyMargin: false, aggregation: 'sum' },
  ],
  components,
  modes: [
    { id: 'm_safe', slug: 'safe', name: 'Safe', duty: { kind: 'none' } },
    { id: 'm_nom', slug: 'nominal', name: 'Nominal', duty: { kind: 'remainder' } },
    { id: 'm_pl', slug: 'payload', name: 'Payload imaging', duty: { kind: 'minutesPerOrbit', value: 10 } },
    { id: 'm_dl', slug: 'downlink', name: 'Downlink', duty: { kind: 'contact' } },
  ],
  parameters: [
    { id: 'p_maxm', slug: 'max_mass', name: 'Maximum launch mass (CDS 3U)', expr: '4 kg', notes: 'CubeSat Design Specification rev. 14' },
    { id: 'p_maxdod', slug: 'max_dod', name: 'Maximum depth of discharge', expr: '30 %' },
    { id: 'p_img', slug: 'image_size', name: 'Image size', expr: '24 Mbit' },
    { id: 'p_bad', slug: 'broken', name: 'Broken parameter', expr: 'foo * 2' },
  ],
  orbit: {
    source: 'elements',
    elements: {
      altitudeKm: 500,
      eccentricity: 0,
      inclinationDeg: 97.4,
      raanDeg: 0,
      argPerigeeDeg: 0,
      meanAnomalyDeg: 0,
      epoch: '2027-03-01T00:00:00Z',
      ssoLtanHours: 10.5,
    },
    analysis: { startUtc: '2027-03-01T00:00:00Z', durationDays: 7, missionDays: 365, shadowModel: 'conical-umbra' },
  },
  groundStations: [
    { id: 'gs_chi', name: 'Chicago (UChicago)', latDeg: 41.7897, lonDeg: -87.5997, altM: 180, minElevationDeg: 10 },
    { id: 'gs_svb', name: 'Svalbard', latDeg: 78.2297, lonDeg: 15.4078, altM: 450, minElevationDeg: 5, useForData: false },
  ],
  links: [
    defaultLink('l_uhf', 'uhf_downlink'),
    {
      ...defaultLink('l_weak', 'sband_draft'),
      name: 'S-band downlink — draft',
      frequencyMHz: 2245,
      dataRateBps: 1_000_000,
      txPowerW: 1,
      txAntennaGainDbi: 6,
      polarizationLossDb: 0.5,
      rxAntennaGainDbi: 30,
      systemNoiseTempK: 250,
      requiredEbN0Db: 4.8,
      ionosphericLossDb: 0.1,
    },
  ],
  power: {
    arrayMode: 'direct',
    sunlitGenerationW: '9.2 W',
    batteryCapacityWh: '38.5 Wh',
    maxDodPct: '30 %',
    eclipsePathEfficiency: '0.6',
    daylightPathEfficiency: '0.8',
    eclipseCase: 'max',
  },
  data: { downlinkLinkId: 'l_uhf', usableContactFraction: '0.7', storageExpr: '8 GB' },
  requirements: [
    {
      id: 'r1',
      identifier: 'SYS-001',
      title: 'Launch mass',
      text: 'The spacecraft mass including margins shall not exceed {{max_mass}}.',
      status: 'approved',
      verification: ['analysis', 'auto'],
      check: { left: 'spacecraft.mass.total', op: '<=', right: 'max_mass' },
    },
    {
      id: 'r2',
      identifier: 'EPS-001',
      title: 'Power positive',
      text: 'The spacecraft shall be power-positive over the nominal orbit scenario.',
      status: 'approved',
      verification: ['analysis', 'auto'],
      check: { left: 'power.scenario.energy_balance', op: '>=', right: '0 Wh' },
    },
    {
      id: 'r3',
      identifier: 'EPS-002',
      title: 'Battery DoD',
      text: 'Battery depth of discharge shall not exceed {{max_dod}} per orbit.',
      status: 'in-review',
      verification: ['analysis'],
      check: { left: 'power.scenario.dod', op: '<=', right: 'max_dod' },
    },
    {
      id: 'r4',
      identifier: 'COM-001',
      title: 'UHF link margin',
      text: 'The UHF downlink shall close with at least 3 dB margin at 10° elevation.',
      status: 'approved',
      verification: ['analysis', 'test'],
      check: { left: 'link.uhf_downlink.margin', op: '>=', right: '3 dB' },
    },
    {
      id: 'r5',
      identifier: 'DAT-001',
      title: 'Data downlink',
      text: 'All payload data generated per day shall be downlinked within the same day.',
      status: 'draft',
      verification: ['analysis'],
      check: { left: 'data.capacity_per_day', op: '>=', right: 'data.generated_per_day' },
    },
    {
      id: 'r6',
      identifier: 'PAY-001',
      title: 'Ground sampling distance',
      text: 'The payload shall achieve a GSD ≤ 5 m at nadir from 500 km.',
      status: 'draft',
      verification: ['test'],
    },
    {
      id: 'r7',
      identifier: 'SYS-009',
      title: 'Broken check',
      text: 'Example of a requirement whose check has an error.',
      status: 'draft',
      verification: ['auto'],
      check: { left: 'broken', op: '<=', right: '1' },
    },
  ],
};

const massRows = [
  { componentId: 'c_sc', depth: 0, name: 'Demo-3U Spacecraft', quantity: 1, cbe: 2.719, mev: 2.9822 },
  { componentId: 'c_str', depth: 1, name: 'Structure (3U frame)', quantity: 1, cbe: 0.35, mev: 0.3675 },
  { componentId: 'c_eps', depth: 1, name: 'Electrical Power', quantity: 1, cbe: 0.73, mev: 0.7815 },
  { componentId: 'c_bat', depth: 2, name: 'Battery Pack 38 Wh', quantity: 1, cbe: 0.31, mev: 0.3255 },
  { componentId: 'c_sa', depth: 2, name: 'Deployable Solar Panel', quantity: 2, cbe: 0.3, mev: 0.33 },
  { componentId: 'c_pcdu', depth: 2, name: 'PCDU', quantity: 1, cbe: 0.12, mev: 0.126 },
  { componentId: 'c_obc', depth: 1, name: 'On-board Computer', quantity: 1, cbe: 0.094, mev: 0.0987 },
  { componentId: 'c_adcs', depth: 1, name: 'ADCS (reaction wheels, magnetorquers, sensors)', quantity: 1, cbe: 0.6, mev: 0.63 },
  { componentId: 'c_com', depth: 1, name: 'Communications', quantity: 1, cbe: 0.185, mev: 0.19425 },
  { componentId: 'c_uhf', depth: 2, name: 'UHF Transceiver', quantity: 1, cbe: 0.085, mev: 0.08925 },
  { componentId: 'c_ant', depth: 2, name: 'UHF Deployable Antenna', quantity: 1, cbe: 0.1, mev: 0.105 },
  { componentId: 'c_pl', depth: 1, name: 'Multispectral Camera — prototype', quantity: 1, cbe: 0.45, mev: 0.54 },
  { componentId: 'c_harn', depth: 1, name: 'Harness', quantity: 1, cbe: 0.12, mev: 0.15 },
].map((r) => ({ ...r, marginPct: (r.mev / r.cbe - 1) * 100, percentOfTotal: (r.mev / 2.9822) * 100 }));

const req = (id: string, status: RequirementEval['status'], extra: Partial<RequirementEval> = {}): RequirementEval => ({
  requirementId: id,
  status,
  renderedText: fixtureProject.requirements.find((r) => r.id === id)!.text.replace('{{max_mass}}', '4.000 kg').replace('{{max_dod}}', '30 %'),
  ...extra,
});

export const fixtureEvaluation: Evaluation = {
  components: {},
  params: {
    p_maxm: { si: 4, unit: 'kg' },
    p_maxdod: { si: 0.3, unit: '' },
    p_img: { si: 24e6, unit: 'bit' },
    p_bad: { si: NaN, unit: '', error: "Unknown reference 'foo'" },
  },
  mass: {
    rows: massRows,
    totalCbe: 2.719,
    totalMev: 2.9822,
    systemMarginPct: 20,
    totalWithSystemMargin: 3.57864,
    effectiveMarginPct: (3.57864 / 2.719 - 1) * 100,
  },
  power: {
    periodMin: 94.62,
    eclipseFractionUsed: 0.3801,
    eclipseMin: 35.97,
    sunlitMin: 58.65,
    sunlitGenerationW: 9.2,
    perMode: [
      {
        modeId: 'm_safe', name: 'Safe', loadCbeW: 1.4, loadMevW: 1.54, loadWithSystemMarginW: 1.848, orbitFraction: 0, eclipseFraction: 0.38,
        continuous: { loadW: 1.848, avgGenerationW: 5.703, marginW: 2.71, marginPct: 146.6, eclipseEnergyWh: 1.11, dodPct: 2.9, positive: true },
      },
      {
        modeId: 'm_nom', name: 'Nominal', loadCbeW: 2.6, loadMevW: 2.86, loadWithSystemMarginW: 3.432, orbitFraction: 0.75, eclipseFraction: 0.33,
        continuous: { loadW: 3.432, avgGenerationW: 5.703, marginW: 0.98, marginPct: 28.6, eclipseEnergyWh: 2.06, dodPct: 5.3, positive: true },
      },
      {
        modeId: 'm_pl', name: 'Payload imaging', loadCbeW: 7.8, loadMevW: 9.36, loadWithSystemMarginW: 11.232, orbitFraction: 0.1057, eclipseFraction: 0,
        continuous: { loadW: 11.232, avgGenerationW: 5.703, marginW: -6.67, marginPct: -59.4, eclipseEnergyWh: 6.73, dodPct: 17.5, positive: false },
      },
      {
        modeId: 'm_dl', name: 'Downlink', loadCbeW: 5.1, loadMevW: 5.61, loadWithSystemMarginW: 6.732, orbitFraction: 0.1443, eclipseFraction: 0.38,
        continuous: { loadW: 6.732, avgGenerationW: 5.703, marginW: -2.1, marginPct: -31.2, eclipseEnergyWh: 4.04, dodPct: 10.5, positive: false },
      },
    ],
    scenario: {
      avgLoadW: 4.73,
      avgGenerationW: 5.703,
      energyGeneratedWh: 7.20,
      energyConsumedWh: 7.46,
      energyBalanceWh: 0.42,
      marginPct: 5.6,
      eclipseEnergyWh: 2.83,
      dodPct: 7.4,
      positive: true,
      requiredSunlitGenerationW: 8.71,
    },
    battery: { capacityWh: 38.5, maxDodPct: 30 },
    profile: Array.from({ length: 20 }, (_, i) => {
      const tMin = i * 4.731;
      const sunlit = tMin < 58.65;
      return { tMin, loadW: i === 5 ? 11.232 : 3.432, generationW: sunlit ? 9.2 : 0, socPct: sunlit ? 100 : 100 - (tMin - 58.65) * 0.2, modeId: i === 5 ? 'm_pl' : 'm_nom', sunlit };
    }),
    warnings: ['Payload imaging mode is not power-positive if run continuously (−6.67 W).'],
  },
  data: {
    generatedBitsPerDay: 365e6,
    downlinkRateBps: 9600,
    contactMinPerDay: 38.4,
    usableContactFraction: 0.7,
    downlinkCapacityBitsPerDay: 9600 * 38.4 * 60 * 0.7,
    marginPct: ((9600 * 38.4 * 60 * 0.7 - 365e6) / 365e6) * 100,
    storageBits: 8 * 8e9,
    daysOfStorage: (8 * 8e9) / 365e6,
    perMode: [
      { modeId: 'm_nom', rateBps: 200, orbitFraction: 0.75, bitsPerDay: 200 * 0.75 * 86400 },
      { modeId: 'm_pl', rateBps: 38000, orbitFraction: 0.1057, bitsPerDay: 38000 * 0.1057 * 86400 },
      { modeId: 'm_dl', rateBps: 200, orbitFraction: 0.1443, bitsPerDay: 200 * 0.1443 * 86400 },
    ],
    warnings: ['Daily downlink capacity is below the data generated: data will accumulate on board.'],
  },
  requirements: {
    r1: req('r1', 'pass', { left: 3.57864, right: 4, unit: 'kg', marginPct: 10.53 }),
    r2: req('r2', 'pass', { left: 0.42 * 3600, right: 0, unit: 'J', marginPct: undefined }),
    r3: req('r3', 'pass', { left: 0.074, right: 0.3, unit: '', marginPct: 75.3 }),
    r4: req('r4', 'warn', { left: 3.2, right: 3, unit: 'dB', marginPct: 6.7 }),
    r5: req('r5', 'fail', { left: 15.48e6, right: 365e6, unit: 'bit', marginPct: -95.8 }),
    r6: req('r6', 'unchecked'),
    r7: req('r7', 'error', { message: "Unknown reference 'foo'" }),
  },
  references: [],
  errors: [{ where: 'parameter broken', message: "Unknown reference 'foo'" }],
  durationMs: 3.4,
};

function makePasses(startIso: string, count: number, offsetMin: number): Pass[] {
  const t0 = Date.parse(startIso);
  return Array.from({ length: count }, (_, i) => {
    const aos = t0 + (offsetMin + i * 97.3 + (i % 3) * 610) * 60_000;
    const dur = 300 + ((i * 137) % 360);
    return {
      aos: new Date(aos).toISOString(),
      los: new Date(aos + dur * 1000).toISOString(),
      tca: new Date(aos + (dur / 2) * 1000).toISOString(),
      maxElevationDeg: 12 + ((i * 23) % 70),
      durationSec: dur,
      sunlitFraction: i % 4 === 0 ? 0 : 1,
      stationDark: i % 4 === 0,
    };
  });
}

export const fixtureOrbit: OrbitResults = {
  computedAt: '2026-12-21T10:00:00Z',
  model: 'SGP4 (satellite.js 7.2.0), conical umbra, spherical Earth, analytic Sun',
  epoch: '2027-03-01T00:00:00Z',
  periodMin: 94.62,
  meanAltitudeKm: 500.3,
  perigeeAltitudeKm: 495.1,
  apogeeAltitudeKm: 505.6,
  inclinationDeg: 97.4,
  raanDeg: 340.2,
  raanRateDegPerDay: 0.9856,
  envelope: {
    samples: Array.from({ length: 30 }, (_, i) => ({
      t: new Date(Date.parse('2027-03-01T00:00:00Z') + i * 86400_000).toISOString(),
      betaDeg: 20 + i * 0.3,
      eclipseFraction: 0.375 - i * 0.0005,
      eclipseMin: 35.5 - i * 0.05,
    })),
    eclipseFractionMin: 0.3104,
    eclipseFractionMean: 0.3552,
    eclipseFractionMax: 0.3801,
    eclipseDurationMaxMin: 35.97,
    eclipseDurationMeanMin: 33.6,
    betaMinDeg: 12.4,
    betaMaxDeg: 38.9,
    noEclipseDays: 0,
  },
  eclipseEvents: [],
  groundTrack: [],
  stations: [
    { stationId: 'gs_chi', passesPerDay: 4.1, meanPassMin: 9.4, contactMinPerDay: 38.4, maxGapHours: 11.8, passes: makePasses('2027-03-01T00:00:00Z', 28, 35) },
    { stationId: 'gs_svb', passesPerDay: 14.2, meanPassMin: 10.1, contactMinPerDay: 143.4, maxGapHours: 1.7, passes: makePasses('2027-03-01T00:00:00Z', 6, 12) },
  ],
  contactMinPerDay: 38.4,
  passesPerDay: 4.1,
  maxGapHours: 11.8,
  warnings: [],
};

export function makeFixtureContext(opts: { withOrbit?: boolean } = {}): ReportContext {
  const withOrbit = opts.withOrbit ?? true;
  const links = fixtureProject.links.map((l) => computeLink(l, { altitudeKm: withOrbit ? fixtureOrbit.meanAltitudeKm : null }));
  return {
    project: fixtureProject,
    evaluation: fixtureEvaluation,
    orbit: withOrbit ? fixtureOrbit : null,
    links,
    generatedAt: '2026-12-21T14:05:00Z',
    appVersion: '0.1.0',
  };
}

/* ------------------------------------------------------------------ */
/* Phase 2 fixture: thermal, delta-v, lifetime, targets, trades,       */
/* baseline comparison, review metadata, validation                    */
/* ------------------------------------------------------------------ */

import type { GoldenResult, ImpactReport, ProjectDiff, TargetAccessResult, TradeStudy, TradeStudyResult } from '../../model/types';
import { runLinkGoldenCases } from '../../link';

function makeAccesses(count: number, everyH: number, startIso: string): TargetAccessResult['accesses'] {
  const t0 = Date.parse(startIso);
  return Array.from({ length: count }, (_, i) => {
    const s = t0 + (i * everyH + (i % 3) * 1.7) * 3600_000;
    return { start: new Date(s).toISOString(), end: new Date(s + 75_000).toISOString(), minOffNadirDeg: 3 + ((i * 7) % 25), sunElevationDeg: 25 + ((i * 11) % 40) };
  });
}

export const fixtureTradeStudy: TradeStudy = {
  id: 'ts_bat',
  name: 'Battery capacity',
  variable: { kind: 'config', path: 'power.batteryCapacityWh' },
  range: { from: '10 Wh', to: '50 Wh', steps: 9 },
  outputs: ['power.scenario.dod', 'system.mass.total'],
};

export const fixtureTradeResult: TradeStudyResult = {
  studyId: 'ts_bat',
  points: Array.from({ length: 9 }, (_, i) => {
    const wh = 10 + i * 5;
    const dod = 2.83 / wh; // fraction
    const mass = 3.4 + wh * 0.0047;
    const fail = dod > 0.3 ? 1 : 0;
    return { input: wh * 3600, inputUnit: 'J', outputs: { 'power.scenario.dod': dod, 'system.mass.total': mass }, pass: 4 - fail, warn: i === 0 ? 1 : 0, fail };
  }),
  outputUnits: { 'power.scenario.dod': '', 'system.mass.total': 'kg' },
  feasibleMin: 10 * 3600,
  feasibleMax: 50 * 3600,
};

const fixtureDiff: ProjectDiff = {
  components: {
    added: [{ id: 'c_heater', name: 'Battery heater' }],
    removed: [{ id: 'c_old_ant', name: 'VHF monopole' }],
    changed: [
      { id: 'c_bat', name: 'Battery Pack 38 Wh', changes: [{ path: 'values.mass.expr', label: 'Mass', before: '0.27 kg', after: '0.31 kg' }, { path: 'maturity', label: 'Maturity', before: 'new', after: 'cots' }] },
      { id: 'c_pl', name: 'Multispectral Camera — prototype', changes: [{ path: 'values.power.byMode.m_pl', label: 'Power (Payload imaging)', before: '6.5 W', after: '7.8 W' }] },
    ],
  },
  parameters: [{ path: 'max_mass', label: 'Maximum launch mass (CDS 3U)', before: '4 kg', after: '4 kg' }].slice(1),
  modes: [{ path: 'm_pl.duty', label: 'Payload imaging duty', before: '8 min/orbit', after: '10 min/orbit' }],
  orbit: [{ path: 'elements.altitudeKm', label: 'Altitude', before: '550 km', after: '500 km' }],
  links: [{ path: 'l_uhf.txPowerW', label: 'UHF downlink · Tx power', before: '0.5 W', after: '1 W' }],
  requirements: [{ path: 'r4.check.right', label: 'COM-001 limit', before: '6 dB', after: '3 dB' }],
  other: [],
};

const fixtureImpact: ImpactReport = {
  metrics: [
    { ref: 'system.mass.total', label: 'Total mass (with system margin)', unit: 'kg', before: 3.462, after: 3.57864, delta: 0.11664, deltaPct: 3.37 },
    { ref: 'power.scenario.margin', label: 'Power margin', unit: '', displayUnit: '%', before: 0.121, after: 0.056, delta: -0.065, deltaPct: -53.7 },
    { ref: 'power.scenario.dod', label: 'Depth of discharge', unit: '', displayUnit: '%', before: 0.081, after: 0.074, delta: -0.007, deltaPct: -8.6 },
    { ref: 'data.margin', label: 'Data margin', unit: '', displayUnit: '%', before: -0.97, after: -0.958, delta: 0.012, deltaPct: 1.2 },
    { ref: 'link.uhf_downlink.margin', label: 'UHF downlink margin', unit: 'dB', before: 2.1, after: 5.88, delta: 3.78, deltaPct: 180 },
    { ref: 'thermal.hot', label: 'Hot case temperature', unit: '°C', before: 31.2, after: 34.6, delta: 3.4, deltaPct: 10.9 },
  ],
  changedRefs: [
    { ref: 'battery_pack.mass.cbe', label: 'Battery Pack · Mass (CBE)', unit: 'kg', before: 0.27, after: 0.31, delta: 0.04, deltaPct: 14.8 },
    { ref: 'camera.power.payload', label: 'Camera · Power (Payload imaging)', unit: 'W', before: 6.5, after: 7.8, delta: 1.3, deltaPct: 20 },
    { ref: 'orbit.period', label: 'Orbit period', unit: 's', before: 5735, after: 5677, delta: -58, deltaPct: -1.0 },
  ],
  requirementChanges: [
    { requirementId: 'r4', identifier: 'COM-001', title: 'UHF link margin', before: 'fail', after: 'warn', beforeMarginPct: -65, afterMarginPct: 6.7 },
    { requirementId: 'r2', identifier: 'EPS-001', title: 'Power positive', before: 'pass', after: 'pass', beforeMarginPct: 12.1, afterMarginPct: 5.6 },
    { requirementId: 'r3', identifier: 'EPS-002', title: 'Battery DoD', before: 'warn', after: 'pass' },
    { requirementId: 'r1', identifier: 'SYS-001', title: 'Launch mass', before: 'pass', after: 'warn', beforeMarginPct: 13.5, afterMarginPct: 10.5 },
  ],
};

export function makePhase2Context(): ReportContext {
  const base = makeFixtureContext();
  const project: Project = {
    ...base.project,
    components: base.project.components.map((c) =>
      c.id === 'c_bat' ? { ...c, thermal: { opMinC: 0, opMaxC: 45 } } : c.id === 'c_pl' ? { ...c, thermal: { opMinC: -10, opMaxC: 30 } } : c.id === 'c_obc' ? { ...c, thermal: { opMinC: -40, opMaxC: 85 } } : c,
    ),
    lifetime: { dragAreaM2: '0.03 m^2', cd: '2.2', solarActivity: 'moderate', limitYears: 5 },
    propulsion: {
      ispS: '220 s',
      propellantMassExpr: '0.12 kg',
      maneuvers: [
        { id: 'mv1', name: 'Orbit insertion trim', kind: 'custom', dvExpr: '10 m/s', marginPct: 10 },
        { id: 'mv2', name: 'Drag make-up (2 years)', kind: 'dragMakeup', years: 2, marginPct: 20 },
        { id: 'mv3', name: 'Deorbit to 300 km perigee', kind: 'deorbit', targetAltitudeKm: 300, marginPct: 10 },
      ],
    },
    targets: [
      { id: 't_chi', name: 'Chicago', latDeg: 41.88, lonDeg: -87.63, maxOffNadirDeg: 30, minSunElevationDeg: 10 },
      { id: 't_nbo', name: 'Nairobi', latDeg: -1.29, lonDeg: 36.82, maxOffNadirDeg: 30, minSunElevationDeg: 10 },
    ],
  };
  const lifeSamples = Array.from({ length: 31 }, (_, i) => {
    const tYears = i * 0.12;
    return { tYears, altitudeKm: 500 - 300 * Math.pow(tYears / 3.62, 2.2) };
  }).filter((s) => s.altitudeKm > 180);
  const validation: GoldenResult[] = [
    ...runLinkGoldenCases(),
    { id: 'orbit-iss-eclipse', area: 'orbit', title: 'ISS eclipse fraction, beta 0', source: 'Closed form (Rickman, NASA TFAWS 2014)', quantity: 'Eclipse fraction', expected: 0.3866, actual: 0.38657, unit: '', tolerance: 0.001, pass: true },
    { id: 'engine-estcube-mass', area: 'engine', title: 'ESTCube-1 mass roll-up', source: 'ESTCube-1 mass budget (Pajusalu et al. 2014)', quantity: 'Total mass', expected: 1.048, actual: 1.048, unit: 'kg', tolerance: 1e-9, pass: true },
  ];
  return {
    ...base,
    project,
    evaluation: {
      ...base.evaluation,
      thermal: {
        hotCaseC: 24.6,
        coldCaseC: -2.4,
        coldEclipseC: -6.8,
        uncertaintyC: 10,
        hotDissipationW: 10.1,
        coldDissipationW: 1.66,
        heaterRequiredW: 1.4,
        perComponent: [
          { componentId: 'c_bat', name: 'Battery Pack 38 Wh', opMinC: 0, opMaxC: 45, predictedMinC: -16.8, predictedMaxC: 34.6, marginColdC: -16.8, marginHotC: 10.4, status: 'fail' },
          { componentId: 'c_pl', name: 'Multispectral Camera — prototype', opMinC: -10, opMaxC: 30, predictedMinC: -16.8, predictedMaxC: 34.6, marginColdC: -6.8, marginHotC: -4.6, status: 'fail' },
          { componentId: 'c_obc', name: 'On-board Computer', opMinC: -40, opMaxC: 85, predictedMinC: -16.8, predictedMaxC: 34.6, marginColdC: 23.2, marginHotC: 50.4, status: 'pass' },
        ],
        model: 'Single-node orbit-average radiative balance, hot/cold cases (ECSS-E-ST-31C uncertainty 10 °C), lumped eclipse transient',
        warnings: ['Single-node model: component temperatures can differ from the spacecraft average by 10–20 °C.'],
      },
      deltaV: {
        maneuvers: [
          { id: 'mv1', name: 'Orbit insertion trim', dvMs: 10, dvWithMarginMs: 11, propellantKg: 0.0182 },
          { id: 'mv2', name: 'Drag make-up (2 years)', dvMs: 14.2, dvWithMarginMs: 17.04, propellantKg: 0.0281 },
          { id: 'mv3', name: 'Deorbit to 300 km perigee', dvMs: 55.6, dvWithMarginMs: 61.16, propellantKg: 0.0995 },
        ],
        totalDvMs: 79.8,
        totalDvWithMarginMs: 89.2,
        requiredPropellantKg: 0.1458,
        availableDvMs: 73.6,
        propellantMarginPct: -17.7,
        warnings: [],
      },
      lifetime: {
        lifetimeYears: 3.62,
        samples: lifeSamples,
        ballisticCoefficientKgM2: 54.2,
        model: 'King-Hele semi-analytic decay, exponential atmosphere scaled for moderate solar activity (F10.7 = 140)',
        compliant: true,
        warnings: ['Lifetime is sensitive to solar activity: ×0.5 to ×2 between high and low activity.'],
      },
    },
    orbit: {
      ...base.orbit!,
      targets: [
        { targetId: 't_chi', accesses: makeAccesses(11, 15.2, '2027-03-01T02:00:00Z'), accessesPerDay: 1.57, meanRevisitHours: 15.3, maxRevisitHours: 38.1 },
        { targetId: 't_nbo', accesses: makeAccesses(6, 27.5, '2027-03-01T05:00:00Z'), accessesPerDay: 0.86, meanRevisitHours: 27.9, maxRevisitHours: 71.4 },
      ],
    },
    tradeStudies: [{ study: fixtureTradeStudy, result: fixtureTradeResult }],
    comparison: { baselineName: 'PDR', baselineCreatedAt: '2026-09-15T12:00:00Z', diff: fixtureDiff, impact: fixtureImpact },
    review: { phase: 'CDR', documentId: 'D3U-SYS-DRP-002', revision: 'B', author: 'A. Engineer', organisation: 'Demo Space Lab' },
    validation,
  };
}
