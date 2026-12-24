/**
 * Demo projects and project templates.
 *
 * Numbers are representative of publicly available datasheets for CubeSat-class
 * hardware (2020s commercial off-the-shelf parts), rounded, with generic names.
 * They are for demonstration only — not a real mission and not endorsed by any vendor.
 *
 * All ids are stable so tests are deterministic.
 */
import type { ComponentLayout, XyzExpr } from '../adcs/types';
import type {
  Component,
  GroundStation,
  LinkBudgetInput,
  MaturityClass,
  Mode,
  Parameter,
  Project,
  PropertyDef,
  Requirement,
  ValueEntry,
} from '../model/types';
import { examplePayload } from '../payload/templates';

export interface SampleInfo {
  id: string;
  name: string;
  description: string;
  build(): Project;
}

const FIXED_TIME = '2027-01-15T00:00:00Z';
const ANALYSIS = {
  startUtc: '2027-01-15T00:00:00Z',
  durationDays: 7,
  missionDays: 365,
  shadowModel: 'conical-umbra' as const,
};

/** The three built-in properties every project starts with. */
export function defaultProperties(): PropertyDef[] {
  return [
    { key: 'mass', label: 'Mass', unit: 'kg', displayUnit: 'kg', modeDependent: false, applyMargin: true, aggregation: 'sum' },
    { key: 'power', label: 'Power', unit: 'W', displayUnit: 'W', modeDependent: true, applyMargin: true, aggregation: 'sum' },
    { key: 'data_rate', label: 'Data rate', unit: 'bit/s', displayUnit: 'kbit/s', modeDependent: true, applyMargin: false, aggregation: 'sum' },
  ];
}

/* ------------------------------------------------------------------ */
/* Small builders                                                      */
/* ------------------------------------------------------------------ */

type ModeMap = Record<string, string>; // mode slug -> expr

interface CompOpts {
  kind?: Component['kind'];
  qty?: number;
  maturity?: MaturityClass;
  mass?: string;
  /** Power: either one expression for all modes, or per mode slug. */
  power?: string | ModeMap;
  data?: string | ModeMap;
  volume?: string;
  partNumber?: string;
  supplier?: string;
  notes?: string;
  marginPct?: number;
  /** Operating temperature range, °C. */
  op?: [number, number];
  layout?: ComponentLayout;
}

type P3 = [number, number, number];
const mm3 = (v: P3): XyzExpr => ({ x: `${v[0]} mm`, y: `${v[1]} mm`, z: `${v[2]} mm` });
/** Box with one position per unit (mm). */
const box = (size: P3, ...at: P3[]): ComponentLayout => ({ shape: 'box', size: mm3(size), placements: at.map(mm3) });
const point = (...at: P3[]): ComponentLayout => ({ shape: 'point', placements: at.map(mm3) });
/** All units spread through one volume (harness, fasteners, tapes). */
const spread = (size: P3, at: P3): ComponentLayout => ({ ...box(size, at), arrangement: 'together' });
const LAYOUT_NOTE = 'Illustrative positions, sizes and pointing inputs for this demo, not a real design.';

function makeBuilder(modes: Mode[]) {
  const idBySlug = new Map(modes.map((m) => [m.slug, m.id]));
  let sort = 0;
  const modeEntry = (v: string | ModeMap, marginPct?: number): ValueEntry => {
    if (typeof v === 'string') return { expr: v, ...(marginPct !== undefined ? { marginPct } : {}) };
    const byMode: Record<string, string> = {};
    for (const [slug, e] of Object.entries(v)) {
      const id = idBySlug.get(slug);
      if (!id) throw new Error(`sample: unknown mode slug ${slug}`);
      byMode[id] = e;
    }
    return { byMode, ...(marginPct !== undefined ? { marginPct } : {}) };
  };
  return function comp(id: string, parentId: string | null, name: string, slug: string, o: CompOpts = {}): Component {
    const values: Record<string, ValueEntry> = {};
    if (o.mass !== undefined) values.mass = { expr: o.mass, ...(o.marginPct !== undefined ? { marginPct: o.marginPct } : {}) };
    if (o.power !== undefined) values.power = modeEntry(o.power, o.marginPct);
    if (o.data !== undefined) values.data_rate = modeEntry(o.data);
    if (o.volume !== undefined) values.volume = { expr: o.volume };
    const c: Component = {
      id,
      parentId,
      name,
      slug,
      kind: o.kind ?? (parentId === null ? 'system' : 'unit'),
      quantity: o.qty ?? 1,
      maturity: o.maturity ?? 'cots',
      sort: sort++,
      values,
    };
    if (o.partNumber) c.partNumber = o.partNumber;
    if (o.supplier) c.supplier = o.supplier;
    if (o.notes) c.notes = o.notes;
    if (o.layout) c.layout = o.layout;
    if (o.op) c.thermal = { opMinC: o.op[0], opMaxC: o.op[1] };
    return c;
  };
}

function req(
  id: string,
  identifier: string,
  title: string,
  text: string,
  check?: Requirement['check'],
  extra: Partial<Requirement> = {},
): Requirement {
  return {
    id,
    identifier,
    title,
    text,
    status: 'approved',
    parentId: null,
    verification: check ? ['analysis', 'auto'] : ['analysis'],
    ...(check ? { check } : {}),
    ...extra,
  };
}

function param(id: string, slug: string, name: string, expr: string, notes?: string): Parameter {
  return { id, slug, name, expr, ...(notes ? { notes } : {}) };
}

/* ------------------------------------------------------------------ */
/* Blank project                                                       */
/* ------------------------------------------------------------------ */

export function createBlankProject(): Project {
  return {
    schemaVersion: 1,
    id: 'p_blank',
    name: 'New spacecraft',
    description: '',
    createdAt: FIXED_TIME,
    updatedAt: FIXED_TIME,
    marginPolicy: 'cubesat-simple',
    systemMarginPct: 20,
    properties: defaultProperties(),
    components: [
      { id: 'c_spacecraft', parentId: null, name: 'Spacecraft', slug: 'spacecraft', kind: 'system', quantity: 1, maturity: 'estimate', sort: 0, values: {} },
    ],
    modes: [
      { id: 'm_safe', slug: 'safe', name: 'Safe', color: '#d97706', duty: { kind: 'none' } },
      { id: 'm_nominal', slug: 'nominal', name: 'Nominal', color: '#2563eb', duty: { kind: 'remainder' } },
    ],
    parameters: [],
    orbit: {
      source: 'elements',
      elements: { altitudeKm: 500, eccentricity: 0, inclinationDeg: 51.6, raanDeg: 0, argPerigeeDeg: 0, meanAnomalyDeg: 0, epoch: FIXED_TIME },
      analysis: { ...ANALYSIS },
    },
    groundStations: [],
    links: [],
    power: {
      arrayMode: 'direct',
      sunlitGenerationW: '10 W',
      batteryCapacityWh: '20 Wh',
      maxDodPct: '30 %',
      eclipsePathEfficiency: '0.6',
      daylightPathEfficiency: '0.8',
      eclipseCase: 'max',
    },
    data: { downlinkRateExpr: '9600 bit/s', usableContactFraction: '0.7' },
    requirements: [],
  };
}

/* ------------------------------------------------------------------ */
/* Demo 1 — 3U technology-demonstration CubeSat                        */
/* ------------------------------------------------------------------ */

function build3U(): Project {
  const modes: Mode[] = [
    { id: 'm_safe', slug: 'safe', name: 'Safe', color: '#d97706', description: 'Minimum loads, detumble/sun-pointing, beacon only.', duty: { kind: 'none' } },
    { id: 'm_nominal', slug: 'nominal', name: 'Nominal', color: '#2563eb', description: 'Sun-pointing, housekeeping, payload in standby.', duty: { kind: 'remainder' } },
    { id: 'm_payload', slug: 'payload', name: 'Payload on', color: '#7c3aed', description: 'Payload experiment runs during eclipse (night-side operation).', duty: { kind: 'eclipse', value: 90 } },
    { id: 'm_downlink', slug: 'downlink', name: 'Downlink', color: '#059669', description: 'UHF transmitter on during ground-station passes.', duty: { kind: 'contact', value: 100 } },
  ];
  const c = makeBuilder(modes);
  const R = 'c_spacecraft';
  const components: Component[] = [
    c(R, null, 'Demo 3U CubeSat', 'spacecraft', { kind: 'system', maturity: 'estimate' }),

    c('c_structure', R, 'Structure', 'structure', { kind: 'subsystem' }),
    c('c_frame', 'c_structure', '3U primary structure', 'frame', { mass: '0.30 kg', maturity: 'cots', layout: { ...box([100, 100, 340.5], [0, 0, 0]), inertia: { xx: '3.4e-3 kg*m^2', yy: '3.4e-3 kg*m^2', zz: '1.0e-3 kg*m^2' } }, notes: 'Aluminium 6082 rail frame, typical 3U COTS structure.' }),
    c('c_fasteners', 'c_structure', 'Fasteners, brackets & spacers', 'fasteners', { mass: '45 g', layout: spread([95, 95, 320], [0, 0, 0]), maturity: 'estimate' }),

    c('c_eps', R, 'Electrical power system', 'eps', { kind: 'subsystem' }),
    c('c_solar_body', 'c_eps', 'Body-mounted 3U solar panel', 'solar_body', { qty: 2, mass: '135 g', maturity: 'cots', layout: box([82, 2, 325], [0, 51, 0], [0, -51, 0]), notes: '7 triple-junction cells (30.18 cm², ~29.5 % BOL) per 0.034 m² panel → 62 % packing.' }),
    c('c_solar_deploy', 'c_eps', 'Deployable 3U solar panel', 'solar_deploy', { qty: 2, mass: '150 g', maturity: 'modified', layout: { ...box([3, 82, 325], [52, 0, 0], [-52, 0, 0]), deployed: { size: mm3([82, 3, 325]), placements: [mm3([93, 51, 0]), mm3([-93, 51, 0])] } }, notes: 'Hinged wing incl. hold-down & release mechanism.' }),
    c('c_battery', 'c_eps', 'Battery pack 38.5 Wh (2s2p Li-ion)', 'battery', { mass: '310 g', maturity: 'cots', layout: box([90, 90, 25], [0, 0, -78]), power: '0.05 W', volume: '0.2 U', op: [-20, 45], notes: '4 × 18650 cells (2s2p, 7.2 V × 5.35 Ah), integrated heaters & protection. Op range: discharge −20 °C; charging limited to 0…45 °C by the pack thermostat heater.' }),
    c('c_pcdu', 'c_eps', 'Power conditioning & distribution unit', 'pcdu', { mass: '100 g', maturity: 'cots', layout: box([90, 90, 15], [0, 0, -105]), power: '0.2 W', volume: '0.15 U', op: [-40, 85], notes: 'MPPT converters, switched outputs, telemetry.' }),

    c('c_adcs', R, 'Attitude determination & control', 'adcs', { kind: 'subsystem' }),
    c('c_adcs_unit', 'c_adcs', 'Integrated ADCS (3 wheels, torquers, magnetometer)', 'adcs_unit', {
      mass: '250 g', maturity: 'cots', volume: '0.5 U', op: [-20, 60], layout: box([95, 95, 55], [-2, 0, -12]),
      power: { safe: '0.5 W', nominal: '1.0 W', payload: '1.3 W', downlink: '1.0 W' },
      data: '20 bit/s',
    }),
    c('c_sun_sensors', 'c_adcs', 'Fine sun sensor', 'sun_sensor', { qty: 6, mass: '5 g', layout: point([50, 0, 167], [-50, 0, 167], [0, 50, 167], [0, -50, 167], [40, 40, 170], [40, 40, -170]), maturity: 'cots', power: '10 mW' }),
    c('c_gnss', 'c_adcs', 'GNSS receiver & patch antenna', 'gnss', { mass: '30 g', maturity: 'cots', layout: box([45, 45, 12], [0, 20, -52]), power: { payload: '0.9 W' }, volume: '0.05 U', notes: 'On only during payload operations (time tagging).' }),

    c('c_cdh', R, 'Command & data handling', 'cdh', { kind: 'subsystem' }),
    c('c_obc', 'c_cdh', 'On-board computer', 'obc', { mass: '60 g', maturity: 'cots', layout: box([90, 90, 12], [0, 0, -125]), power: '0.4 W', volume: '0.1 U', op: [-40, 85], data: { safe: '30 bit/s', nominal: '60 bit/s', payload: '60 bit/s', downlink: '60 bit/s' }, notes: 'ARM Cortex-M7 class, 4 GB storage.' }),

    c('c_comms', R, 'Communications', 'comms', { kind: 'subsystem' }),
    c('c_uhf_trx', 'c_comms', 'UHF transceiver (1 W RF)', 'uhf_trx', {
      mass: '90 g', maturity: 'cots', volume: '0.1 U', op: [-30, 70], layout: box([90, 90, 15], [0, 0, -145]),
      power: { safe: '0.25 W', nominal: '0.25 W', payload: '0.25 W', downlink: '3.6 W' },
    }),
    c('c_uhf_ant', 'c_comms', 'UHF deployable antenna', 'uhf_antenna', { mass: '85 g', maturity: 'cots', layout: box([98, 98, 7], [0, 0, -165]), power: '0 W' }),

    c('c_payload', R, 'Payload', 'payload', { kind: 'subsystem' }),
    c('c_payload_exp', 'c_payload', 'Technology-demonstration experiment', 'experiment', {
      mass: '600 g', maturity: 'new', volume: '1.0 U', op: [-20, 50], layout: box([95, 95, 100], [4, -3, 98]),
      power: { safe: '0 W', nominal: '0.2 W', payload: '3.0 W', downlink: '0.2 W' },
      data: { payload: '150 bit/s' },
    }),
    c('c_payload_proc', 'c_payload', 'Payload processor board', 'payload_proc', {
      mass: '50 g', maturity: 'modified', volume: '0.1 U', layout: box([90, 90, 15], [0, 0, 32]),
      power: { safe: '0 W', nominal: '0.3 W', payload: '1.5 W', downlink: '0.3 W' },
    }),

    c('c_thermal', R, 'Thermal control', 'thermal_control', { kind: 'subsystem' }),
    c('c_heater', 'c_thermal', 'Battery heater (thermostat-averaged)', 'heater', { mass: '10 g', maturity: 'cots', layout: box([80, 80, 1], [0, 0, -64]), power: { safe: '0.5 W', nominal: '0.2 W', payload: '0.2 W', downlink: '0.2 W' } }),
    c('c_mli', 'c_thermal', 'Tapes & coatings', 'tapes', { mass: '20 g', layout: spread([100, 100, 340], [0, 0, 0]), maturity: 'estimate' }),

    c('c_harness', R, 'Harness', 'harness', { mass: '120 g', layout: spread([80, 80, 280], [0, 0, -20]), maturity: 'estimate', notes: 'Rule of thumb ~5 % of dry mass.' }),
  ];

  const properties = defaultProperties();
  properties.push({ key: 'volume', label: 'Volume', unit: 'm^3', displayUnit: 'U', modeDependent: false, applyMargin: false, aggregation: 'sum' });

  const parameters: Parameter[] = [
    param('p_max_mass', 'max_mass', 'Maximum launch mass (launch agreement)', '4 kg', 'Example of a contracted limit. The CubeSat Design Specification Rev. 14.1 itself allows 6 kg for a 3U; use the number in your own launch agreement.'),
    param('p_max_dod', 'max_dod', 'Maximum battery depth of discharge', '30 %', 'Cycle-life limit for ~5,500 LEO cycles/year.'),
    param('p_min_link_margin', 'min_link_margin', 'Minimum RF link margin', '3 dB', 'GSFC-STD-1000 guideline for direct-to-Earth links.'),
    param('p_usable_volume', 'usable_volume', 'Usable internal volume for the board stack', '2.6 U'),
    param('p_pcdu_max', 'pcdu_max_output', 'PCDU maximum continuous output', '20 W'),
    param('p_max_eclipse', 'max_eclipse', 'Max eclipse duration the thermal design tolerates', '40 min'),
  ];

  const groundStations: GroundStation[] = [
    { id: 'gs_chicago', name: 'Chicago (university station)', latDeg: 41.79, lonDeg: -87.6, altM: 180, minElevationDeg: 10, useForData: true },
  ];

  const links: LinkBudgetInput[] = [
    {
      id: 'l_uhf_down', slug: 'uhf_downlink', name: 'UHF downlink (435 MHz, 9600 bps GMSK)', direction: 'downlink',
      frequencyMHz: 435.3, dataRateBps: 9600, txPowerW: 1.0, txLineLossDb: 0.7, txAntennaGainDbi: 0.0,
      txPointingLossDb: 0.3, polarizationLossDb: 3.0, atmosphericLossDb: null, ionosphericLossDb: 0.8, rainLossDb: 0,
      rxAntennaGainDbi: 14.0, rxLineLossDb: 2.0, rxPointingLossDb: 1.0, systemNoiseTempK: 500,
      requiredEbN0Db: 9.6, implementationLossDb: 1.0, elevationDeg: 10, slantRangeKmOverride: null, altitudeKmOverride: null,
      notes: 'Structure follows the AMSAT/IARU annotated link model (NEUTRON-1 example). Ground: crossed Yagi, LNA at mast.',
    },
    {
      id: 'l_vhf_up', slug: 'vhf_uplink', name: 'VHF uplink (145.9 MHz, 1200 bps AFSK)', direction: 'uplink',
      frequencyMHz: 145.9, dataRateBps: 1200, txPowerW: 50, txLineLossDb: 2.0, txAntennaGainDbi: 12.0,
      txPointingLossDb: 1.0, polarizationLossDb: 3.0, atmosphericLossDb: null, ionosphericLossDb: 1.0, rainLossDb: 0,
      rxAntennaGainDbi: 0.0, rxLineLossDb: 0.5, rxPointingLossDb: 0.3, systemNoiseTempK: 1000,
      requiredEbN0Db: 12.0, implementationLossDb: 1.0, elevationDeg: 10, slantRangeKmOverride: null, altitudeKmOverride: null,
    },
  ];

  const requirements: Requirement[] = [
    req('r_mass', 'SYS-001', 'Launch mass',
      'The spacecraft mass including equipment and system margins shall not exceed {{max_mass}}. Currently {{system.mass.total}}.',
      { left: 'system.mass.total', op: '<=', right: 'max_mass' }, { rationale: 'Mass limit in the launch agreement (example value).' }),
    req('r_power', 'SYS-002', 'Power-positive nominal scenario',
      'The nominal mission scenario shall be power-positive over one orbit at end of life in the worst-case eclipse. Current balance {{power.energy_balance}} per orbit.',
      { left: 'power.energy_balance', op: '>=', right: '0 J' }),
    req('r_dod', 'SYS-003', 'Battery depth of discharge',
      'The battery depth of discharge in the nominal scenario shall not exceed {{max_dod}}.',
      { left: 'power.dod', op: '<=', right: 'max_dod' }),
    req('r_safe_power', 'SYS-004', 'Safe mode power-positive',
      'The spacecraft shall be power-positive when continuously in safe mode (load {{power.safe.load}}).',
      { left: 'power.safe.margin', op: '>=', right: '0' }),
    req('r_uhf_margin', 'SYS-005', 'UHF downlink margin',
      'The UHF downlink shall close with at least {{min_link_margin}} margin at 10° elevation.',
      { left: 'link.uhf_downlink.margin', op: '>=', right: 'min_link_margin' }),
    req('r_vhf_margin', 'SYS-006', 'VHF uplink margin',
      'The VHF command uplink shall close with at least {{min_link_margin}} margin at 10° elevation.',
      { left: 'link.vhf_uplink.margin', op: '>=', right: 'min_link_margin' }),
    req('r_data', 'SYS-007', 'Daily data return',
      'All data generated per day ({{data.generated_per_day}}) shall be downlinked the same day (capacity {{data.capacity_per_day}}).',
      { left: 'data.capacity_per_day', op: '>=', right: 'data.generated_per_day' }),
    req('r_volume', 'SYS-008', 'Internal volume',
      'The internal board stack and units shall fit within {{usable_volume}}.',
      { left: 'spacecraft.volume', op: '<=', right: 'usable_volume' }),
    req('r_peak_power', 'SYS-009', 'Peak load within PCDU rating',
      'The worst-case mode load including margins shall not exceed the PCDU rating of {{pcdu_max_output}}.',
      { left: 'max(system.power.safe.total, system.power.nominal.total, system.power.payload.total, system.power.downlink.total)', op: '<=', right: 'pcdu_max_output' }),
    req('r_array', 'SYS-010', 'Solar array sizing',
      'The end-of-life sunlit array output ({{power.sunlit_generation}}) shall meet the required array output for the nominal scenario ({{power.required_generation}}).',
      { left: 'power.sunlit_generation', op: '>=', right: 'power.required_generation' }),
    req('r_eclipse', 'SYS-011', 'Maximum eclipse duration',
      'The longest eclipse over the mission shall not exceed {{max_eclipse}}.',
      { left: 'orbit.eclipse_duration_max', op: '<=', right: 'max_eclipse' }),
    req('r_thermal_cold', 'THM-001', 'Cold-case temperature',
      'With ±{{thermal.uncertainty}} uncertainty, every unit shall stay above its minimum operating temperature in the cold case (predicted minimum {{thermal.cold_case_min}}).',
      { left: 'thermal.margin_cold', op: '>=', right: '0 K' }),
    req('r_thermal_hot', 'THM-002', 'Hot-case temperature',
      'With ±{{thermal.uncertainty}} uncertainty, every unit shall stay below its maximum operating temperature in the hot case (predicted maximum {{thermal.hot_case_max}}).',
      { left: 'thermal.margin_hot', op: '>=', right: '0 K' }),
    req('r_deorbit', 'SYS-012', 'Post-mission disposal',
      'The spacecraft shall re-enter within {{lifetime.limit}} by natural decay (FCC 22-74). Estimated lifetime {{orbit.lifetime}}.',
      { left: 'orbit.lifetime', op: '<=', right: 'lifetime.limit' }, { rationale: 'FCC Second Report and Order 22-74 (2022): 5-year post-mission disposal rule for LEO.' }),
    req('r_cg', 'MEC-001', 'Centre of gravity',
      'The centre of gravity shall lie within 20 mm of the geometric centre in launch configuration. Currently {{cg.offset}} (X {{cg.offset_x}}, Y {{cg.offset_y}}, Z {{cg.offset_z}}).',
      { left: 'cg.offset', op: '<=', right: '20 mm' }, { rationale: 'Stricter than CubeSat Design Specification Rev. 14.1 Table 2, which allows 70 mm along Z for a 3U. Demo positions are illustrative.' }),
    req('r_wheels', 'ADCS-001', 'Reaction wheel momentum',
      'The wheels shall store the momentum of one orbit of disturbances plus a slew ({{adcs.wheel_momentum_required}} per axis, margin factor 2).',
      { left: 'adcs.wheel_momentum_margin', op: '>=', right: '0 %' }),
    req('r_pointing', 'ADCS-002', 'Pointing error',
      'The pointing error (3 sigma) shall not exceed 5 deg. Budget {{adcs.pointing_error}}, {{adcs.ground_error}} on the ground.',
      { left: 'adcs.pointing_error', op: '<=', right: '5 deg' }),
    req('r_ops', 'OPS-001', 'Operations handbook',
      'An operations handbook covering safe-mode recovery shall be delivered before launch.',
      undefined, { status: 'draft' }),
  ];

  return {
    schemaVersion: 1,
    id: 'p_demo_3u',
    name: 'Demo 3U CubeSat (tech demo)',
    description:
      'DEMO (illustrative numbers) — a 3U university/tech-demo CubeSat in a 500 km, 51.6° ISS-like orbit with UHF/VHF amateur-band links to a Chicago ground station. ' +
      'Shows the basics: product tree with live mass roll-up and CubeSat maturity margins, four operating modes with a per-orbit power and battery depth-of-discharge budget ' +
      '(the payload runs in eclipse, so the battery carries it), UHF/VHF link budgets, a daily data budget, a single-node thermal check, orbital-lifetime compliance (FCC 5-year rule), ' +
      'and requirements that turn green/red live. Try: raise the battery mass, or set the payload duty to 100 %.',
    createdAt: FIXED_TIME,
    updatedAt: FIXED_TIME,
    marginPolicy: 'cubesat-simple',
    systemMarginPct: 20,
    properties,
    components,
    modes,
    parameters,
    orbit: {
      source: 'elements',
      elements: { altitudeKm: 500, eccentricity: 0.0005, inclinationDeg: 51.6, raanDeg: 120, argPerigeeDeg: 0, meanAnomalyDeg: 0, epoch: FIXED_TIME },
      analysis: { ...ANALYSIS, missionDays: 730 },
    },
    groundStations,
    links,
    power: {
      arrayMode: 'panels',
      panels: {
        areaM2: '0.136 m^2',
        cellEfficiency: '29.5 %',
        packingFactor: '62 %',
        avgCosineFactor: '0.6',
        degradationPerYearPct: '2.75 %',
        missionYears: '2',
        solarFluxWm2: '1361 W/m^2',
      },
      batteryCapacityWh: '38.5 Wh',
      batteryEfficiency: '0.9',
      maxDodPct: '30 %',
      eclipsePathEfficiency: '0.6',
      daylightPathEfficiency: '0.8',
      eclipseCase: 'max',
    },
    data: { downlinkLinkId: 'l_uhf_down', usableContactFraction: '0.7', storageExpr: '4 GB' },
    thermal: {
      // α = area-weighted effective absorptivity: cells α−η ≈ 0.92−0.29 on 62 % of the face, white anodize elsewhere.
      // ε = 0.85 (cell cover glass / black anodize). Radiating area = effective radiator (side panels partly taped).
      absorptivity: '0.46',
      emissivity: '0.85',
      sunAreaM2: '0.034 m^2',
      earthAreaM2: '0.034 m^2',
      radiatingAreaM2: '0.09 m^2',
      heaterPowerW: '1.5 W',
      solarFluxHot: '1414 W/m^2',
      solarFluxCold: '1322 W/m^2',
      albedoHot: '0.35',
      albedoCold: '0.25',
      earthIrHot: '258 W/m^2',
      earthIrCold: '216 W/m^2',
      coldModeId: 'm_nominal',
      dissipationFraction: '0.9',
      uncertaintyC: 5,
    },
    lifetime: { dragAreaM2: '0.05 m^2', cd: '2.2', solarActivity: 'moderate', limitYears: 5 },
    // Demo assumptions; the DAS results and most statements are left open on purpose.
    regulatory: {
      administration: 'us',
      answers: { amateur: true, pecuniary: false, experimental: false, imagesEarth: 'no' },
      missionYears: 1,
      satelliteCount: 1,
      smallestDimensionCm: 10,
      altitudeControl: 'natural',
      canManeuver: false,
      downlinks: { l_uhf_down: { service: 'amateur', emissionBandwidthHz: 25_000 } },
    },
    adcs: {
      formFactor: '3U',
      massBasis: 'cbe',
      layoutNote: LAYOUT_NOTE,
      disturbance: { attitude: 'inertial', maxOffNadir: '45 deg', ramArea: '0.1 m^2', sunArea: '0.1 m^2', cd: '2.2', reflectance: '0.6', aeroArm: '20 mm', solarArm: '20 mm', residualDipole: '0.01 A*m^2', solarActivity: 'high' },
      actuators: { marginFactor: '2', slewAngle: '90 deg', slewTime: '3 min', orbitsBetweenDumps: '1', wheelMomentum: '10 mN*m*s', wheelTorque: '1 mN*m', torquerDipole: '0.2 A*m^2', torquerDuty: '60 %', detumbleFrom: '10 deg/s', detumbleTo: '0.5 deg/s' },
      pointing: {
        requirement: '5 deg', sigmaLevel: 3,
        sources: [
          { id: 'ps_know', name: 'Sun sensor and magnetometer', group: 'knowledge', kind: 'random', value: '0.7 deg', sigma: 1 },
          { id: 'ps_mag', name: 'Magnetometer bias from on-board currents', group: 'knowledge', kind: 'bias', value: '0.8 deg' },
          { id: 'ps_ctrl', name: 'Wheel control', group: 'control', kind: 'random', value: '0.3 deg', sigma: 1 },
          { id: 'ps_align', name: 'Sensor mounting', group: 'alignment', kind: 'bias', value: '0.5 deg' },
          { id: 'ps_therm', name: 'Thermal bending over an orbit', group: 'thermal', kind: 'harmonic', value: '0.1 deg' },
        ],
      },
    },
    requirements,
  };
}

/* ------------------------------------------------------------------ */
/* Demo 2 — 6U Earth-observation startup satellite                     */
/* ------------------------------------------------------------------ */

function build6U(): Project {
  const modes: Mode[] = [
    { id: 'm_safe', slug: 'safe', name: 'Safe', color: '#d97706', description: 'Sun-pointing, S-band beacon, payload off.', duty: { kind: 'none' } },
    { id: 'm_nominal', slug: 'nominal', name: 'Nominal', color: '#2563eb', description: 'Sun-pointing, payload standby.', duty: { kind: 'remainder' } },
    { id: 'm_imaging', slug: 'imaging', name: 'Imaging', color: '#7c3aed', description: 'Target pointing, imager and payload processor on.', duty: { kind: 'minutesPerOrbit', value: 3 } },
    { id: 'm_downlink', slug: 'downlink', name: 'Downlink', color: '#059669', description: 'X-band transmitter on during passes, ground-station tracking.', duty: { kind: 'contact', value: 100 } },
  ];
  const c = makeBuilder(modes);
  const R = 'c_spacecraft';
  const components: Component[] = [
    c(R, null, 'Demo 6U EO satellite', 'spacecraft', { kind: 'system', maturity: 'estimate' }),

    c('c_structure', R, 'Structure', 'structure', { kind: 'subsystem' }),
    c('c_frame', 'c_structure', '6U primary structure', 'frame', { mass: '1.10 kg', maturity: 'cots', layout: { ...box([226.3, 100, 366], [0, 0, 0]), inertia: { xx: '0.0145 kg*m^2', yy: '0.0199 kg*m^2', zz: '0.0098 kg*m^2' } } }),
    c('c_brackets', 'c_structure', 'Payload interface brackets', 'brackets', { mass: '150 g', maturity: 'new', layout: box([96, 96, 10], [58, 0, -39]) }),

    c('c_eps', R, 'Electrical power system', 'eps', { kind: 'subsystem' }),
    c('c_wings', 'c_eps', 'Deployable 6U solar wing (double)', 'solar_wing', { qty: 2, mass: '450 g', maturity: 'cots', layout: { ...box([226, 5, 340], [0, 53.5, 0], [0, -53.5, 0]), deployed: { size: mm3([452, 2.5, 340]), placements: [mm3([339, 51, 0]), mm3([-339, 51, 0])] } } }),
    c('c_solar_body', 'c_eps', 'Body-mounted 6U solar panel', 'solar_body', { mass: '230 g', maturity: 'cots', layout: box([226, 2, 340], [0, 49, 0]) }),
    c('c_battery', 'c_eps', 'Battery pack 77 Wh', 'battery', { mass: '620 g', maturity: 'cots', layout: box([60, 90, 95], [-80, 0, -110]), power: '0.1 W', op: [-20, 45], notes: 'Op range: discharge −20 °C; charging 0…45 °C kept by the pack heater.' }),
    c('c_pcdu', 'c_eps', 'Power conditioning & distribution unit', 'pcdu', { mass: '200 g', maturity: 'cots', layout: box([60, 90, 25], [80, 0, -90]), power: '0.4 W', op: [-40, 85] }),

    c('c_adcs', R, 'Attitude determination & control', 'adcs', { kind: 'subsystem' }),
    c('c_star_tracker', 'c_adcs', 'Star tracker', 'star_tracker', { mass: '120 g', maturity: 'cots', layout: box([50, 50, 60], [-80, 20, 147]), op: [-30, 60], power: { safe: '0 W', nominal: '1.0 W', imaging: '1.0 W', downlink: '1.0 W' } }),
    c('c_wheels', 'c_adcs', 'Reaction wheel', 'wheel', { qty: 4, mass: '180 g', maturity: 'cots', layout: box([45, 45, 25], [-85, 24, -45], [-85, -24, -45], [-35, 24, -45], [-35, -24, -45]), power: { safe: '0.3 W', nominal: '0.6 W', imaging: '1.8 W', downlink: '1.2 W' }, notes: 'Pyramid of 4 wheels, ~30 mNms each.' }),
    c('c_mtq', 'c_adcs', 'Magnetorquer', 'magnetorquer', { qty: 3, mass: '60 g', maturity: 'cots', layout: point([-60, 40, -20], [-100, 0, 20], [-15, -40, 20]), power: { safe: '0.4 W', nominal: '0.2 W', imaging: '0 W', downlink: '0.2 W' } }),
    c('c_adcs_cpu', 'c_adcs', 'ADCS computer, magnetometer & sun sensors', 'adcs_computer', { mass: '150 g', maturity: 'cots', layout: box([90, 90, 20], [-60, 0, -10]), power: '0.6 W', data: '50 bit/s' }),
    c('c_gnss', 'c_adcs', 'GNSS receiver', 'gnss', { mass: '40 g', maturity: 'cots', layout: box([60, 40, 12], [80, 0, -120]), power: { safe: '0 W', nominal: '1.0 W', imaging: '1.0 W', downlink: '1.0 W' } }),

    c('c_cdh', R, 'Command & data handling', 'cdh', { kind: 'subsystem' }),
    c('c_obc', 'c_cdh', 'On-board computer', 'obc', { mass: '90 g', maturity: 'cots', layout: box([90, 90, 15], [-60, 0, 12]), power: '0.8 W', op: [-40, 85], data: { safe: '100 bit/s', nominal: '400 bit/s', imaging: '1 kbit/s', downlink: '400 bit/s' } }),

    c('c_comms', R, 'Communications', 'comms', { kind: 'subsystem' }),
    c('c_sband', 'c_comms', 'S-band TT&C transceiver', 'sband_trx', { mass: '130 g', maturity: 'cots', layout: box([90, 90, 18], [-60, 0, 32]), power: { safe: '1.0 W', nominal: '1.0 W', imaging: '1.0 W', downlink: '5.0 W' } }),
    c('c_sband_ant', 'c_comms', 'S-band patch antenna', 'sband_antenna', { qty: 2, mass: '50 g', maturity: 'cots', layout: box([70, 70, 6], [70, 0, 179], [75, 0, -179]) }),
    c('c_xband', 'c_comms', 'X-band transmitter (DVB-S2, 2 W RF)', 'xband_tx', { mass: '270 g', maturity: 'cots', layout: box([90, 90, 22], [-60, 0, 104]), op: [-25, 60], power: { safe: '0 W', nominal: '0.5 W', imaging: '0.5 W', downlink: '13 W' } }),
    c('c_xband_ant', 'c_comms', 'X-band 4×4 patch array', 'xband_antenna', { mass: '60 g', maturity: 'cots', layout: box([80, 80, 6], [-60, 0, 180]) }),

    c('c_payload', R, 'Payload', 'payload', { kind: 'subsystem' }),
    c('c_imager', 'c_payload', 'Multispectral imager (5 m GSD class)', 'imager', {
      mass: '1.35 kg', maturity: 'modified', op: [-20, 50], layout: box([96, 96, 210], [58, 0, 72]),
      power: { safe: '0 W', nominal: '0.5 W', imaging: '8 W', downlink: '0.5 W' },
      data: { imaging: '60 Mbit/s' },
      notes: 'Compressed output rate while imaging.',
    }),
    c('c_pdhu', 'c_payload', 'Payload data processor & 256 GB mass memory', 'pdhu', { mass: '220 g', maturity: 'modified', layout: box([90, 90, 18], [-60, 0, 78]), op: [-30, 70], power: { safe: '0 W', nominal: '1.5 W', imaging: '6 W', downlink: '4 W' } }),

    c('c_thermal', R, 'Thermal control', 'thermal_control', { kind: 'subsystem' }),
    c('c_heaters', 'c_thermal', 'Heaters (imager & battery, averaged)', 'heaters', { mass: '30 g', maturity: 'cots', layout: spread([200, 90, 200], [0, 0, 0]), power: { safe: '1.5 W', nominal: '0.8 W', imaging: '0.5 W', downlink: '0.8 W' } }),
    c('c_mli', 'c_thermal', 'MLI, tapes & radiator coating', 'mli', { mass: '120 g', maturity: 'estimate', layout: spread([226, 100, 366], [0, 0, 0]) }),

    c('c_propulsion', R, 'Propulsion', 'propulsion_sys', { kind: 'subsystem' }),
    c('c_prop_module', 'c_propulsion', 'Green monopropellant module (1U, dry)', 'prop_module', {
      mass: '1.1 kg', maturity: 'cots', op: [-20, 50], layout: box([96, 96, 100], [0, 0, -125]),
      power: { safe: '0.5 W', nominal: '0.5 W', imaging: '0.5 W', downlink: '0.5 W' },
      notes: 'Catalyst-bed heater averaged; firing power not in the nominal scenario.',
    }),
    c('c_propellant', 'c_propulsion', 'Propellant (loaded)', 'propellant', { mass: 'propellant_mass', maturity: 'measured', layout: box([80, 80, 60], [0, 0, -115]), marginPct: 0 }),
    c('c_harness', R, 'Harness', 'harness', { mass: '350 g', maturity: 'estimate', layout: spread([200, 80, 300], [0, 0, 0]) }),
    c('c_balance', R, 'Balance mass', 'balance_mass', { mass: '100 g', maturity: 'estimate', layout: box([20, 60, 11], [-3, 0, 160]) }),
  ];

  const parameters: Parameter[] = [
    param('p_max_mass', 'max_mass', 'Maximum launch mass (6U dispenser)', '12 kg'),
    param('p_max_dod', 'max_dod', 'Maximum battery depth of discharge', '25 %'),
    param('p_min_link_margin', 'min_link_margin', 'Minimum RF link margin', '3 dB'),
    param('p_pixel_pitch', 'pixel_pitch', 'Detector pixel pitch', '5.5 um'),
    param('p_focal_length', 'focal_length', 'Telescope focal length', '0.6 m'),
    param('p_gsd', 'gsd', 'Ground sample distance at nadir (hand check of payload.gsd)', 'pixel_pitch * orbit.altitude / focal_length'),
    param('p_max_gsd', 'max_gsd', 'Required ground sample distance', '5.5 m'),
    param('p_imager_alloc', 'imager_mass_alloc', 'Imager mass allocation', '1.6 kg'),
    param('p_pcdu_max', 'pcdu_max_output', 'PCDU maximum continuous output', '60 W'),
    param('p_max_gap', 'max_contact_gap', 'Maximum time between contacts', '12 h'),
    param('p_prop_mass', 'propellant_mass', 'Loaded propellant mass', '0.6 kg'),
    param('p_max_pointing', 'max_pointing_error', 'Allowed pointing error while imaging (3 sigma)', '0.1 deg'),
    param('p_min_prop_margin', 'min_propellant_margin', 'Minimum propellant margin', '10 %'),
  ];

  const groundStations: GroundStation[] = [
    { id: 'gs_svalbard', name: 'High-latitude station (Svalbard)', latDeg: 78.23, lonDeg: 15.39, altM: 500, minElevationDeg: 10, useForData: true },
    { id: 'gs_punta', name: 'Southern station (Punta Arenas)', latDeg: -52.94, lonDeg: -70.85, altM: 50, minElevationDeg: 10, useForData: true },
    { id: 'gs_midlat', name: 'Mid-latitude station (Portugal)', latDeg: 38.7, lonDeg: -9.15, altM: 100, minElevationDeg: 10, useForData: true },
  ];

  const links: LinkBudgetInput[] = [
    {
      id: 'l_xband', slug: 'xband_downlink', name: 'X-band payload downlink (8.2 GHz, 50 Mbit/s)', direction: 'downlink',
      frequencyMHz: 8200, dataRateBps: 50e6, txPowerW: 2.0, txLineLossDb: 1.0, txAntennaGainDbi: 16.0,
      txPointingLossDb: 1.0, polarizationLossDb: 0.5, atmosphericLossDb: null, ionosphericLossDb: 0, rainLossDb: 1.0,
      rxAntennaGainDbi: 43.0, rxLineLossDb: 0.5, rxPointingLossDb: 0.5, systemNoiseTempK: 150,
      requiredEbN0Db: 4.0, implementationLossDb: 2.0, elevationDeg: 10, slantRangeKmOverride: null, altitudeKmOverride: null,
      notes: '2.4 m ground dish, DVB-S2 8PSK-class MODCOD.',
    },
    {
      id: 'l_sband_down', slug: 'sband_downlink', name: 'S-band TT&C downlink (2245 MHz, 64 kbit/s)', direction: 'downlink',
      frequencyMHz: 2245, dataRateBps: 64000, txPowerW: 1.0, txLineLossDb: 1.0, txAntennaGainDbi: 6.0,
      txPointingLossDb: 2.0, polarizationLossDb: 0.5, atmosphericLossDb: null, ionosphericLossDb: 0.1, rainLossDb: 0,
      rxAntennaGainDbi: 32.0, rxLineLossDb: 0.5, rxPointingLossDb: 0.5, systemNoiseTempK: 250,
      requiredEbN0Db: 9.6, implementationLossDb: 2.0, elevationDeg: 10, slantRangeKmOverride: null, altitudeKmOverride: null,
    },
    {
      id: 'l_sband_up', slug: 'sband_uplink', name: 'S-band TT&C uplink (2050 MHz, 64 kbit/s)', direction: 'uplink',
      frequencyMHz: 2050, dataRateBps: 64000, txPowerW: 10, txLineLossDb: 1.0, txAntennaGainDbi: 32.0,
      txPointingLossDb: 0.5, polarizationLossDb: 0.5, atmosphericLossDb: null, ionosphericLossDb: 0.1, rainLossDb: 0,
      rxAntennaGainDbi: 6.0, rxLineLossDb: 1.0, rxPointingLossDb: 2.0, systemNoiseTempK: 600,
      requiredEbN0Db: 9.6, implementationLossDb: 2.0, elevationDeg: 10, slantRangeKmOverride: null, altitudeKmOverride: null,
    },
  ];

  const requirements: Requirement[] = [
    req('r_mass', 'SYS-001', 'Launch mass',
      'The satellite mass including all margins shall not exceed {{max_mass}}. Currently {{system.mass.total}}.',
      { left: 'system.mass.total', op: '<=', right: 'max_mass' }),
    req('r_power', 'SYS-002', 'Power-positive nominal scenario',
      'The nominal scenario (imaging + downlink) shall be power-positive at end of life in the worst-case eclipse. Current balance {{power.energy_balance}} per orbit.',
      { left: 'power.energy_balance', op: '>=', right: '0 J' }),
    req('r_dod', 'SYS-003', 'Battery depth of discharge',
      'Battery depth of discharge shall not exceed {{max_dod}}.',
      { left: 'power.dod', op: '<=', right: 'max_dod' }),
    req('r_safe_power', 'SYS-004', 'Safe mode power-positive',
      'The satellite shall be power-positive when continuously in safe mode.',
      { left: 'power.safe.margin', op: '>=', right: '0' }),
    req('r_x_margin', 'SYS-005', 'X-band link margin',
      'The X-band payload downlink shall close with at least {{min_link_margin}} margin at 10° elevation.',
      { left: 'link.xband_downlink.margin', op: '>=', right: 'min_link_margin' }),
    req('r_s_down', 'SYS-006', 'S-band downlink margin',
      'The S-band TT&C downlink shall close with at least {{min_link_margin}} margin at 10° elevation (the contact mask used for the data budget).',
      { left: 'link.sband_downlink.margin', op: '>=', right: 'min_link_margin' }),
    req('r_s_up', 'SYS-007', 'S-band uplink margin',
      'The S-band TT&C uplink shall close with at least {{min_link_margin}} margin at 10° elevation.',
      { left: 'link.sband_uplink.margin', op: '>=', right: 'min_link_margin' }),
    req('r_data', 'SYS-008', 'Daily image downlink',
      'All imagery acquired per day ({{data.generated_per_day}}) shall be downlinked within the same day (capacity {{data.capacity_per_day}}).',
      { left: 'data.capacity_per_day', op: '>=', right: 'data.generated_per_day' }),
    req('r_gsd', 'PL-001', 'Ground sample distance',
      'The imager ground sample distance at nadir shall be at most {{max_gsd}} (currently {{payload.gsd}}).',
      { left: 'payload.gsd', op: '<=', right: 'max_gsd' }),
    req('r_imager_mass', 'PL-002', 'Imager mass allocation',
      'The imager mass including maturity margin shall not exceed its allocation of {{imager_mass_alloc}}.',
      { left: 'imager.mass.mev', op: '<=', right: 'imager_mass_alloc' }),
    req('r_peak_power', 'SYS-009', 'Peak load within PCDU rating',
      'The worst-case mode load including margins shall not exceed {{pcdu_max_output}}.',
      { left: 'max(system.power.imaging.total, system.power.downlink.total)', op: '<=', right: 'pcdu_max_output' }),
    req('r_gap', 'OPS-001', 'Contact gap',
      'The longest gap between ground contacts shall not exceed {{max_contact_gap}}.',
      { left: 'orbit.max_gap', op: '<=', right: 'max_contact_gap' }),
    req('r_thermal_cold', 'THM-001', 'Cold-case temperature',
      'Every unit shall stay above its minimum operating temperature in the cold case including ±{{thermal.uncertainty}} (predicted minimum {{thermal.cold_case_min}}).',
      { left: 'thermal.margin_cold', op: '>=', right: '0 K' }),
    req('r_thermal_hot', 'THM-002', 'Imager hot case',
      'The predicted hot-case temperature including uncertainty ({{thermal.hot_case_max}}) shall not exceed the imager limit of 50 °C.',
      { left: 'thermal.hot_case_max', op: '<=', right: '50 degC' }),
    req('r_prop_margin', 'PROP-001', 'Propellant margin',
      'Loaded propellant ({{propellant_mass}}) shall exceed the propellant required for all manoeuvres ({{deltav.propellant_required}}, Δv {{deltav.total_with_margin}}) by at least {{min_propellant_margin}}.',
      { left: 'deltav.propellant_margin', op: '>=', right: 'min_propellant_margin' }),
    req('r_cg', 'MEC-001', 'Centre of gravity',
      'The centre of gravity shall lie within 20 mm of the geometric centre in launch configuration. Currently {{cg.offset}} (X {{cg.offset_x}}, Y {{cg.offset_y}}, Z {{cg.offset_z}}).',
      { left: 'cg.offset', op: '<=', right: '20 mm' }, { rationale: 'Stricter than CubeSat Design Specification Rev. 14.1 Table 2, which allows 45 mm along X and 70 mm along Z for a 6U. Demo positions are illustrative.' }),
    req('r_wheels', 'ADCS-001', 'Reaction wheel momentum',
      'The wheels shall store the momentum of one orbit of disturbances plus a slew ({{adcs.wheel_momentum_required}} per axis, margin factor 2).',
      { left: 'adcs.wheel_momentum_margin', op: '>=', right: '0 %' }),
    req('r_pointing', 'ADCS-002', 'Pointing error',
      'The pointing error (3 sigma) shall not exceed {{max_pointing_error}}. Budget {{adcs.pointing_error}}, {{adcs.ground_error}} on the ground.',
      { left: 'adcs.pointing_error', op: '<=', right: 'max_pointing_error' }),
    req('r_debris', 'SYS-010', 'Post-mission disposal',
      'The satellite shall be disposed of within 5 years of end of mission (FCC 22-74) by a deorbit burn; natural-decay lifetime from {{orbit.altitude}} is {{orbit.lifetime}}, and {{orbit.disposal_time}} after the burn.',
      { left: 'orbit.disposal_time', op: '<=', right: '5 yr' }, { status: 'draft', rationale: 'Natural decay from 550 km exceeds 5 years, so a deorbit manoeuvre is budgeted (PROP-001).' }),
  ];

  return {
    schemaVersion: 1,
    id: 'p_demo_6u_eo',
    name: 'Demo 6U Earth-observation startup',
    description:
      'DEMO (illustrative numbers) — a 6U Earth-observation startup satellite: multispectral imager in a 550 km sun-synchronous orbit (LTAN 10:30), X-band payload downlink and S-band TT&C through three ground stations. ' +
      'Shows the startup workflow: ESA-style maturity margins, an imaging duty cycle driving a 60 Mbit/s data budget, an imaging payload page (ground sample distance, swath, data rate and the NOAA licence workings), ' +
      'a propulsion Δv and propellant budget (drag make-up, collision avoidance, deorbit), thermal hot/cold cases in °C, imaging targets, and payload allocations as requirements. ' +
      'Try: a trade study on altitude vs GSD, lifetime and propellant margin.',
    createdAt: FIXED_TIME,
    updatedAt: FIXED_TIME,
    marginPolicy: 'esa-sre-pa',
    systemMarginPct: 20,
    properties: defaultProperties(),
    components,
    modes,
    parameters,
    orbit: {
      source: 'elements',
      elements: { altitudeKm: 550, eccentricity: 0.001, inclinationDeg: 97.6, raanDeg: 0, argPerigeeDeg: 0, meanAnomalyDeg: 0, epoch: FIXED_TIME, ssoLtanHours: 10.5 },
      analysis: { ...ANALYSIS, missionDays: 1095 },
    },
    groundStations,
    links,
    power: {
      arrayMode: 'panels',
      panels: {
        areaM2: '0.34 m^2',
        cellEfficiency: '29.5 %',
        packingFactor: '70 %',
        avgCosineFactor: '0.5',
        degradationPerYearPct: '2.75 %',
        missionYears: '3',
        solarFluxWm2: '1361 W/m^2',
      },
      batteryCapacityWh: '77 Wh',
      batteryEfficiency: '0.9',
      maxDodPct: '25 %',
      eclipsePathEfficiency: '0.6',
      daylightPathEfficiency: '0.8',
      eclipseCase: 'max',
    },
    data: { downlinkLinkId: 'l_xband', usableContactFraction: '0.8', storageExpr: '256 GB' },
    thermal: {
      // Body mostly cell-covered: effective α ≈ α_cell − η ≈ 0.6; ε = 0.85. Effective radiator 0.2 m² (rest under MLI).
      absorptivity: '0.6',
      emissivity: '0.85',
      sunAreaM2: '0.068 m^2',
      earthAreaM2: '0.068 m^2',
      radiatingAreaM2: '0.2 m^2',
      solarFluxHot: '1414 W/m^2',
      solarFluxCold: '1322 W/m^2',
      albedoHot: '0.35',
      albedoCold: '0.25',
      earthIrHot: '258 W/m^2',
      earthIrCold: '216 W/m^2',
      coldModeId: 'm_nominal',
      dissipationFraction: '0.85',
      uncertaintyC: 5,
    },
    lifetime: { dragAreaM2: '0.1 m^2', cd: '2.2', solarActivity: 'moderate', limitYears: 5 },
    // Demo assumptions (bandwidths, surviving parts, services); the DAS results are left open on purpose.
    regulatory: {
      administration: 'us',
      answers: { amateur: false, experimental: false, imagesEarth: 'yes' },
      missionYears: 3,
      satelliteCount: 1,
      smallestDimensionCm: 10,
      altitudeControl: 'maintained',
      canManeuver: true,
      disposalPerigeeKm: 330,
      survivingDebris: [
        { id: 'sd_optics', name: 'Telescope mirror (example)', areaM2: 0.008, count: 1 },
        { id: 'sd_tank', name: 'Titanium propellant tank (example)', areaM2: 0.012, count: 1 },
      ],
      attestations: { telemetryMarker: true, noOperationalDebris: true, ceaseTransmissions: true },
      downlinks: {
        l_xband: { service: 'eess', emissionBandwidthHz: 45_000_000 },
        l_sband_down: { service: 'space-operation', emissionBandwidthHz: 100_000 },
      },
    },
    adcs: {
      formFactor: '6U',
      massBasis: 'cbe',
      layoutNote: LAYOUT_NOTE,
      disturbance: { attitude: 'inertial', maxOffNadir: '45 deg', ramArea: '0.35 m^2', sunArea: '0.35 m^2', cd: '2.2', reflectance: '0.6', aeroArm: '30 mm', solarArm: '30 mm', residualDipole: '0.03 A*m^2', solarActivity: 'high' },
      actuators: { marginFactor: '2', slewAngle: '60 deg', slewTime: '2 min', orbitsBetweenDumps: '1', wheelMomentum: '30 mN*m*s', wheelTorque: '3 mN*m', torquerDipole: '0.6 A*m^2', torquerDuty: '60 %', detumbleFrom: '10 deg/s', detumbleTo: '0.3 deg/s' },
      pointing: {
        requirement: 'max_pointing_error', sigmaLevel: 3,
        sources: [
          { id: 'ps_st', name: 'Star tracker noise (worst axis)', group: 'knowledge', kind: 'random', value: '40 arcsec', sigma: 1 },
          { id: 'ps_eph', name: 'Orbit and time knowledge', group: 'knowledge', kind: 'random', value: '10 arcsec', sigma: 1 },
          { id: 'ps_ctrl', name: 'Wheel control and jitter', group: 'control', kind: 'random', value: '30 arcsec', sigma: 1 },
          { id: 'ps_align', name: 'Imager to star tracker after calibration', group: 'alignment', kind: 'bias', value: '60 arcsec' },
          { id: 'ps_therm', name: 'Thermal bending over an orbit', group: 'thermal', kind: 'harmonic', value: '45 arcsec' },
        ],
      },
    },
    propulsion: {
      ispS: '220 s',
      propellantMassExpr: 'propellant_mass',
      maneuvers: [
        { id: 'mv_makeup', name: 'Drag make-up (3 years)', kind: 'dragMakeup', years: 3, marginPct: 20 },
        { id: 'mv_cam', name: 'Collision avoidance allowance', kind: 'custom', dvExpr: '5 m/s', marginPct: 0 },
        { id: 'mv_deorbit', name: 'Deorbit: lower perigee to 330 km (< 5-year decay)', kind: 'deorbit', targetAltitudeKm: 330, marginPct: 10 },
      ],
    },
    // Same pixel pitch and focal length parameters as the hand formula in "gsd".
    payload: {
      ...examplePayload(),
      name: 'Multispectral imager',
      pixelPitch: 'pixel_pitch',
      focalLength: 'focal_length',
      lowestAltitude: '500 km',
      integrationTime: '0.6 ms',
      collection: 'mode',
      collectionModeId: 'm_imaging',
    },
    targets: [
      { id: 't_chicago', name: 'Chicago', latDeg: 41.88, lonDeg: -87.63, maxOffNadirDeg: 30, minSunElevationDeg: 10 },
      { id: 't_nairobi', name: 'Nairobi', latDeg: -1.29, lonDeg: 36.82, maxOffNadirDeg: 30, minSunElevationDeg: 10 },
      { id: 't_saopaulo', name: 'São Paulo', latDeg: -23.55, lonDeg: -46.63, maxOffNadirDeg: 30, minSunElevationDeg: 10 },
    ],
    requirements,
  };
}

/* ------------------------------------------------------------------ */
/* Mission 1 — ESTCube-1, rebuilt from its published budgets            */
/* ------------------------------------------------------------------ */

/**
 * ESTCube-1 (Estonia, launched on Vega VV02, 7 May 2013), rebuilt from
 * S. Lätt et al., "ESTCube-1 nanosatellite for electric solar wind sail in-orbit technology
 * demonstration", Proc. Estonian Acad. Sci. 63(2S), 200–209 (2014), doi:10.3176/proc.2014.2S.01.
 *
 * Published inputs: Table 1 (mass), Table 2 (peak & mission-average power), §2 (orbit 660 km / 98°,
 * payload peak < 6 W, polar pass 470 s), §3.2 (12 cells ≥ 2.4 W BOL in direct sunlight; 2 × 18650
 * cells = 15.5 Wh), §3.4 (UHF 437.505 MHz downlink, 9600 baud 2-FSK, 500 mW PA, quarter-wave monopoles).
 * Everything NOT in the paper is marked "assumption" in the notes and listed in docs/ENGINE.md §18.
 */
export const ESTCUBE1_PUBLISHED = {
  massG: { structure: 287, eps: 291, cdhs: 49, com: 75, payload: 206, cam: 30, adcs: 112, total: 1050 },
  /** Table 2, mW. Mission-average column (only CDHS, COM, EPS have values; the rest are scheduled). */
  peakMw: { adcsSensors: 300, adcsCoils: 840, cam: 300, cdhs: 300, com: 2000, eps: 150, payload: 4200, antennaDeploy: 4200 },
  averageMw: { cdhs: 220, com: 550, eps: 150 },
  frameMassG: 78,
  arrayMinW: 2.4,
  batteryWh: 15.5,
  altitudeKm: 660,
  inclinationDeg: 98,
  naturalDecayYears: 23,
} as const;

function buildESTCube1(): Project {
  const P = ESTCUBE1_PUBLISHED;
  const modes: Mode[] = [
    { id: 'm_baseline', slug: 'baseline', name: 'Mission baseline', color: '#2563eb', description: 'Table 2 "mission average" column: CDHS 220 mW, COM 550 mW, EPS 150 mW (beacon and downlinks averaged in). Everything else off.', duty: { kind: 'remainder' } },
    { id: 'm_spinup', slug: 'spinup', name: 'Spin-up', color: '#d97706', description: 'Baseline + attitude sensors and magnetic coils at peak (spin-up to 1 rev/s takes < 8 orbits). Scheduled, not continuous.', duty: { kind: 'none' } },
    { id: 'm_imaging', slug: 'imaging', name: 'Tether imaging', color: '#0891b2', description: 'Baseline + tether end-mass camera at peak.', duty: { kind: 'none' } },
    { id: 'm_esail', slug: 'esail', name: 'E-sail experiment', color: '#7c3aed', description: 'Baseline + attitude sensors + payload (tether reel, 500 V source, electron guns) at peak, run for ±15° polar passes.', duty: { kind: 'none' } },
    { id: 'm_deploy', slug: 'deploy', name: 'Antenna deployment', color: '#059669', description: 'Baseline + burn-wire antenna deployment (one-off after separation).', duty: { kind: 'none' } },
    { id: 'm_peak', slug: 'peak', name: 'All at peak (coincident)', color: '#dc2626', description: 'Every Table 2 line at its peak simultaneously — a bounding case the operations plan never allows.', duty: { kind: 'none' } },
  ];
  const c = makeBuilder(modes);
  const mw = (n: number) => `${n} mW`;
  /** Power map: baseline-type value in the 5 operational modes, a mode-specific peak, and the peak column. */
  const always = (avg: number, peak: number) => ({ baseline: mw(avg), spinup: mw(avg), imaging: mw(avg), esail: mw(avg), deploy: mw(avg), peak: mw(peak) });
  const only = (peak: number, ...inModes: string[]) => {
    const m: Record<string, string> = { baseline: '0 mW', spinup: '0 mW', imaging: '0 mW', esail: '0 mW', deploy: '0 mW', peak: mw(peak) };
    for (const s of inModes) m[s] = mw(peak);
    return m;
  };
  const FM = { maturity: 'measured' as const, marginPct: 0 };
  const R = 'c_spacecraft';
  const components: Component[] = [
    c(R, null, 'ESTCube-1 (1U)', 'spacecraft', { kind: 'system', maturity: 'measured' }),

    c('c_str', R, 'Structure (STR)', 'structure', { kind: 'subsystem', ...FM }),
    c('c_frame', 'c_str', 'Mono-block frame, Al AW 6082-T6 (anodized rails)', 'frame', { mass: `${P.frameMassG} g`, ...FM, notes: '§3.1: frame mass 78 g.' }),
    c('c_str_other', 'c_str', 'Side panels, antenna deployment structure & fasteners', 'str_other', { mass: `${P.massG.structure - P.frameMassG} g`, ...FM, notes: '§3.1: structural components 287 g in total; this line is 287 − 78 g (split derived, not published).' }),
    c('c_ant_deploy', 'c_str', 'Antenna deployment subsystem (burn wire)', 'antenna_deploy', { mass: '0 g', power: only(P.peakMw.antennaDeploy, 'deploy'), ...FM, notes: 'Table 2 power line. Its mass is part of the structure (§3.1), so no separate mass.' }),

    c('c_eps', R, 'Electrical power subsystem (EPS)', 'eps', { kind: 'subsystem', mass: `${P.massG.eps} g`, power: always(P.averageMw.eps, P.peakMw.eps), ...FM, notes: '12 solar cells (≥ 2.4 W BOL), 3 × SPV1040 MPPT, 2 × Panasonic CGR18650C (15.5 Wh), ATmega1280.' }),
    c('c_cdhs', R, 'Command & data handling (CDHS)', 'cdhs', { kind: 'subsystem', mass: `${P.massG.cdhs} g`, power: always(P.averageMw.cdhs, P.peakMw.cdhs), ...FM, notes: '2 × STM32F103 (cold redundant), FreeRTOS.' }),
    c('c_com', R, 'Communication subsystem (COM)', 'com', { kind: 'subsystem', mass: `${P.massG.com} g`, power: always(P.averageMw.com, P.peakMw.com), ...FM, notes: 'ADF7021 transceivers; UHF 437.505 MHz 9600 baud downlink, VHF 145 MHz 1200 baud uplink, CW beacon 437.250 MHz.' }),
    c('c_pl', R, 'Payload (PL): E-sail tether, reel, HV source, electron guns', 'esail_payload', { kind: 'subsystem', mass: `${P.massG.payload} g`, power: only(P.peakMw.payload, 'esail'), ...FM }),
    c('c_cam', R, 'Tether end-mass imaging subsystem (CAM)', 'cam', { kind: 'subsystem', mass: `${P.massG.cam} g`, power: only(P.peakMw.cam, 'imaging'), ...FM, notes: '640 × 480, 10-bit, Aptina MT9V011.' }),

    c('c_adcs', R, 'Attitude determination & control (ADCS)', 'adcs', { kind: 'subsystem', mass: `${P.massG.adcs} g`, ...FM, notes: 'Mass is published for the whole subsystem only; the two power lines below carry no separate mass.' }),
    c('c_adcs_sens', 'c_adcs', 'Attitude sensors (sun sensors, magnetometers, gyros)', 'adcs_sensors', { power: only(P.peakMw.adcsSensors, 'spinup', 'esail'), ...FM }),
    c('c_adcs_coils', 'c_adcs', 'Magnetic coils', 'adcs_coils', { power: only(P.peakMw.adcsCoils, 'spinup'), ...FM }),
  ];

  const parameters: Parameter[] = [
    param('p_max_mass', 'max_mass', 'Maximum mass of a 1U CubeSat (CDS Rev. 12)', '1.33 kg', 'CubeSat Design Specification Rev. 12 (2009), the version ESTCube-1 was built to.'),
    param('p_pl_peak', 'payload_peak_limit', 'Payload peak power limit', '6 W', 'Lätt et al. 2014 §2: "The peak power consumption should be less than 6 W."'),
    param('p_polar_pass', 'polar_pass_time', 'Duration of one ±15° polar pass', '470 s', 'Lätt et al. 2014 §2.'),
    param('p_esail_energy', 'esail_pass_energy', 'Energy for one E-sail polar pass', 'system.power.esail * polar_pass_time', 'Derived: experiment-mode load × pass duration.'),
    param('p_esail_battery', 'esail_pass_battery_fraction', 'Battery fraction used by one E-sail pass', 'esail_pass_energy / power.battery_capacity'),
    param('p_min_link_margin', 'min_link_margin', 'Minimum RF link margin', '3 dB'),
  ];

  const groundStations: GroundStation[] = [
    { id: 'gs_tartu', name: 'Tartu Observatory (Tõravere)', latDeg: 58.265, lonDeg: 26.466, altM: 70, minElevationDeg: 10, useForData: true },
  ];

  const links: LinkBudgetInput[] = [
    {
      id: 'l_uhf_down', slug: 'uhf_downlink', name: 'UHF downlink (437.505 MHz, 9600 baud 2-FSK)', direction: 'downlink',
      frequencyMHz: 437.505, dataRateBps: 9600, txPowerW: 0.5, txLineLossDb: 0.5, txAntennaGainDbi: 0.0,
      txPointingLossDb: 0.0, polarizationLossDb: 3.0, atmosphericLossDb: null, ionosphericLossDb: 0.5, rainLossDb: 0,
      rxAntennaGainDbi: 16.0, rxLineLossDb: 0.5, rxPointingLossDb: 1.0, systemNoiseTempK: 400,
      requiredEbN0Db: 13.4, implementationLossDb: 1.0, elevationDeg: 10, slantRangeKmOverride: null, altitudeKmOverride: null,
      notes: 'Published (§3.4): 437.505 MHz, 9600 baud 2-FSK, 500 mW PA, quarter-wave monopole. Assumptions: 0 dBi monopole, 0.5 dB coax/matching, ground crossed-Yagi 16 dBic with mast LNA, Tsys 400 K, 3 dB linear→circular polarisation loss. Required Eb/N0 13.4 dB = non-coherent 2-FSK at BER 1e-5 (Sklar, Digital Communications, eq. 4.98: Pb = ½·exp(−Eb/2N0)).',
    },
  ];

  const requirements: Requirement[] = [
    req('r_mass', 'SYS-001', '1U mass limit',
      'The satellite shall not exceed {{max_mass}} (CDS Rev. 12). Flight-model total {{system.mass.total}}.',
      { left: 'system.mass.total', op: '<=', right: 'max_mass' }, { rationale: 'Published flight-model mass 1050 g (Table 1); roll-up reproduces it exactly.' }),
    req('r_power', 'SYS-002', 'Baseline power-positive',
      'The mission baseline ({{power.avg_load}} average) shall be power-positive over an orbit in the worst-case eclipse. Balance {{power.energy_balance}} per orbit.',
      { left: 'power.energy_balance', op: '>=', right: '0 J' }, { rationale: 'Table 2 mission-average power 220 + 550 + 150 mW = 920 mW against ≥ 2.4 W sunlit array output (§3.2).' }),
    req('r_array', 'SYS-003', 'Array sizing',
      'The sunlit array output ({{power.sunlit_generation}}) shall cover the baseline requirement ({{power.required_generation}}).',
      { left: 'power.sunlit_generation', op: '>=', right: 'power.required_generation' }),
    req('r_pl_peak', 'PL-001', 'Payload peak power',
      'The payload peak power ({{esail_payload.power.esail}}) shall be less than {{payload_peak_limit}}.',
      { left: 'esail_payload.power.esail', op: '<', right: 'payload_peak_limit' }, { rationale: 'Lätt et al. 2014 §2.' }),
    req('r_esail_pass', 'PL-002', 'E-sail pass energy',
      'One E-sail polar pass ({{esail_pass_energy}}) shall use less than 10 % of the battery ({{power.battery_capacity}}); currently {{esail_pass_battery_fraction}}.',
      { left: 'esail_pass_battery_fraction', op: '<', right: '10 %' }, { rationale: 'Demonstrates a derived parameter: the scheduled experiment is battery-powered, not array-powered. The 10 % threshold is illustrative, not from the paper.' }),
    req('r_link', 'COM-001', 'UHF downlink margin',
      'The UHF downlink to Tartu shall close with at least {{min_link_margin}} at 10° elevation.',
      { left: 'link.uhf_downlink.margin', op: '>=', right: 'min_link_margin' }, { rationale: 'Ground-segment figures are assumptions (see link notes); only the spacecraft side is published.' }),
    req('r_decay', 'SYS-004', 'Natural decay (25-year guideline)',
      'The satellite shall re-enter within {{lifetime.limit}} (IADC guideline in force at launch). Estimate {{orbit.lifetime}}; the paper estimates 23 years.',
      { left: 'orbit.lifetime', op: '<=', right: 'lifetime.limit' }),
  ];

  return {
    schemaVersion: 1,
    id: 'p_estcube1',
    name: 'ESTCube-1 (published design, Lätt et al. 2014)',
    description:
      'VALIDATION SAMPLE — a real, flown 1U CubeSat rebuilt from its published budgets (Lätt et al., Proc. Estonian Acad. Sci. 63(2S), 2014, Tables 1–2). ' +
      'Shows that Satsheet reproduces a published mass budget exactly (1050 g) and the published mission-average power (920 mW), and how scheduled high-power modes ' +
      '(spin-up, E-sail experiment, antenna deployment) are checked against the battery instead of the array. Flight-model masses, so no maturity or system margins. ' +
      'Ground-station and link figures beyond the paper are labelled assumptions.',
    createdAt: FIXED_TIME,
    updatedAt: FIXED_TIME,
    marginPolicy: 'none',
    systemMarginPct: 0,
    properties: defaultProperties(),
    components,
    modes,
    parameters,
    orbit: {
      source: 'elements',
      elements: { altitudeKm: P.altitudeKm, eccentricity: 0, inclinationDeg: P.inclinationDeg, raanDeg: 0, argPerigeeDeg: 0, meanAnomalyDeg: 0, epoch: FIXED_TIME },
      analysis: { ...ANALYSIS },
    },
    groundStations,
    links,
    power: {
      arrayMode: 'direct',
      sunlitGenerationW: `${P.arrayMinW} W`,
      batteryCapacityWh: `${P.batteryWh} Wh`,
      batteryEfficiency: '0.9',
      maxDodPct: '30 %',
      eclipsePathEfficiency: '0.6',
      daylightPathEfficiency: '0.8',
      eclipseCase: 'max',
    },
    data: { downlinkLinkId: 'l_uhf_down', usableContactFraction: '0.7' },
    lifetime: { dragAreaM2: '0.015 m^2', cd: '2.2', solarActivity: 'moderate', limitYears: 25 },
    requirements,
  };
}

export function listSamples(): SampleInfo[] {
  return [
    {
      id: 'demo-3u',
      name: 'Demo 3U CubeSat (tech demo)',
      description: 'Demo: 3U tech demo (500 km / 51.6°, UHF to Chicago). The basics: live mass and power roll-ups, modes, battery DoD, link and data budgets, green/red requirements.',
      build: build3U,
    },
    {
      id: 'demo-6u-eo',
      name: 'Demo 6U Earth-observation startup',
      description: 'Demo: 6U Earth-observation startup (550 km SSO, X-band + S-band, 3 stations). Adds imaging data volume, Δv/propellant, thermal in °C, targets and trade studies.',
      build: build6U,
    },
    {
      id: 'estcube-1',
      name: 'ESTCube-1 (published design, Lätt et al. 2014)',
      description: 'Validation: a real flown 1U CubeSat rebuilt from its published mass and power tables; Satsheet reproduces 1050 g and 920 mW.',
      build: buildESTCube1,
    },
  ];
}
