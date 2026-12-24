/**
 * Export a project as a scenario for Armaan's Basilisk (github.com/ArmaanMalhotra/armaans-basilisk, scenario schema 1.0.0),
 * which then flies it with numerical orbit propagation, drag and fault injection.
 *
 * The simulator adds loads together and has no path efficiencies, while Satsheet modes exclude each other and
 * use SMAD efficiencies (docs/ENGINE.md). The mapping keeps the energy bookkeeping identical:
 *  - each mode becomes a sunlight load P·(share of sunlit time)/Xd and an eclipse load P·(share of eclipse time)/Xe;
 *  - battery capacity becomes C·n/Xe, so depth of discharge is still (P·Te)/(C·n) while recharge still costs (P·Te)/Xe;
 *  - contact modes become extra transmitter power during real passes, converted with Xe: exact in eclipse, where it
 *    decides the depth of discharge, and slightly pessimistic in sunlight (the scenario has only one transmitter power);
 *  - the array becomes one Sun-facing panel giving the same sunlit output at 1361 W/m².
 * Everything the simulator cannot represent is listed in `notes` and in the scenario description.
 */
import { massPropertiesSummary } from '../adcs';
import type { Evaluation, ExternalInputs, OrbitSpec, Project } from '../model/types';
import { evaluateExpression } from '../engine';
import { EARTH_RADIUS_KM } from '../link/maths';
import { buildSatellite, type BuiltSatellite } from '../orbit/elements';
import { isoToJd } from '../orbit/time';

export class InteropError extends Error {}

export const BASILISK_SCHEMA_VERSION = '1.0.0';
const SOLAR_CONSTANT = 1361; // W/m², Basilisk's solar flux at 1 AU to within 1 %
const MU_KM3S2 = 398600.4418;
const PANEL_EFFICIENCY = 0.3;

/** True anomaly (deg) from mean anomaly (deg): Kepler's equation by Newton iteration (Vallado, Algorithm 2). */
export function trueAnomalyDeg(meanDeg: number, e: number): number {
  const M = (((meanDeg % 360) + 360) % 360) * (Math.PI / 180);
  let E = e > 0.8 ? Math.PI : M;
  for (let i = 0; i < 50; i++) {
    const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-13) break;
  }
  const nu = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
  return ((nu * 180) / Math.PI + 360) % 360;
}

function mapOrbit(spec: OrbitSpec, notes: string[]): Record<string, unknown> {
  if (spec.source === 'tle') {
    if (!spec.tle) throw new InteropError('The orbit is set to TLE but no TLE is entered.');
    return { type: 'tle', line1: spec.tle.line1, line2: spec.tle.line2, ...(spec.tle.name ? { name: spec.tle.name } : {}) };
  }
  if (spec.source === 'omm') {
    const o = spec.omm ?? {};
    const num = (k: string) => {
      const v = Number(o[k]);
      if (o[k] === undefined || o[k] === '' || !Number.isFinite(v)) throw new InteropError(`The OMM orbit has no valid ${k}.`);
      return v;
    };
    const n = (num('MEAN_MOTION') * 2 * Math.PI) / 86400;
    const e = num('ECCENTRICITY');
    notes.push(`OMM mean elements at epoch ${String(o.EPOCH ?? 'unknown')} are used as the starting state at the simulation start, so pass times will not match the real satellite.`);
    return {
      type: 'keplerian', altitude_km: null, semi_major_axis_km: Math.cbrt(MU_KM3S2 / (n * n)), eccentricity: e,
      inclination_deg: num('INCLINATION'), raan_deg: num('RA_OF_ASC_NODE'), arg_perigee_deg: num('ARG_OF_PERICENTER'),
      true_anomaly_deg: trueAnomalyDeg(num('MEAN_ANOMALY'), e),
    };
  }
  const el = spec.elements;
  if (!el) throw new InteropError('No orbital elements are entered.');
  // The simulator starts at the analysis start, so move the elements there with SGP4's secular rates (rad/min).
  let sat: BuiltSatellite;
  try {
    sat = buildSatellite(spec);
  } catch (e) {
    throw new InteropError(`The orbit cannot be exported: ${e instanceof Error ? e.message : String(e)}`);
  }
  const min = (isoToJd(spec.analysis.startUtc) - sat.epochJd) * 1440;
  const at = (deg: number, rate: number) => (((deg + ((rate * min * 180) / Math.PI)) % 360) + 360) % 360;
  const raan = at(sat.raanDeg, sat.satrec.nodedot);
  const argp = at(el.argPerigeeDeg, sat.satrec.argpdot);
  const mean = at(el.meanAnomalyDeg, sat.satrec.mdot);
  if (Math.abs(min) > 1) notes.push(`The orbital elements are moved from their epoch (${el.epoch}) to the simulation start with the average drift of the node, perigee and position.`);
  if (el.ssoLtanHours !== undefined && el.ssoLtanHours !== null && el.eccentricity === 0) {
    // A circular orbit has no perigee: the position is counted from the node.
    return { type: 'sun_synchronous', altitude_km: el.altitudeKm, ltan_hours: ((el.ssoLtanHours % 24) + 24) % 24, true_anomaly_deg: (argp + mean) % 360 };
  }
  return {
    type: 'keplerian', altitude_km: null, semi_major_axis_km: EARTH_RADIUS_KM + el.altitudeKm, eccentricity: el.eccentricity,
    inclination_deg: sat.inclinationDeg, raan_deg: raan, arg_perigee_deg: argp, true_anomaly_deg: trueAnomalyDeg(mean, el.eccentricity),
  };
}

const uniqueNames = () => {
  const seen = new Set<string>();
  return (raw: string) => {
    const base = raw.trim() || 'unnamed';
    let name = base;
    for (let i = 2; seen.has(name); i++) name = `${base} ${i}`;
    seen.add(name);
    return name;
  };
};

export interface BasiliskExport {
  scenario: Record<string, any>;
  notes: string[];
}

export function toBasiliskScenario(project: Project, ev: Evaluation, ext: ExternalInputs): BasiliskExport {
  const notes: string[] = [];
  const pw = ev.power;
  const root = project.components.find((c) => c.parentId === null);
  if (!root) throw new InteropError('The product tree has no root component.');
  // A roll-up with a broken part still shows a partial sum, so any formula error could make the scenario silently wrong.
  if (ev.errors.length) throw new InteropError(`Fix this formula error first: ${ev.errors[0].where}: ${ev.errors[0].message}`);
  if (!(ev.mass.totalWithSystemMargin > 0)) throw new InteropError('Enter component masses first: the spacecraft mass is 0.');
  if (!(pw.battery.capacityWh > 0)) throw new InteropError('Enter a battery capacity first.');
  if (!(pw.sunlitGenerationW > 0)) throw new InteropError('Enter the solar array first: sunlit generation is 0.');
  if (!pw.perMode.every((m) => Number.isFinite(m.loadWithSystemMarginW))) throw new InteropError('Fix the errors in the power budget first.');

  const Te = pw.eclipseMin;
  const Ts = pw.sunlitMin;
  const { daylightPath: xd, eclipsePath: xe, battery: n } = pw.efficiency ?? { daylightPath: NaN, eclipsePath: NaN, battery: NaN };
  if (!(xd > 0 && xe > 0 && n > 0)) throw new InteropError('Fix the efficiencies on Modes & power first.');

  const contact = project.modes.filter((m) => m.duty.kind === 'contact');
  const isContact = new Set(contact.map((m) => m.id));
  const T = pw.periodMin;
  const times = pw.perMode.map((m) => {
    const ecl = m.orbitFraction * T * m.eclipseFraction;
    return { m, ecl, sun: m.orbitFraction * T - ecl };
  });
  const sum = (f: (t: (typeof times)[number]) => number, inContact: boolean) => times.filter((t) => isContact.has(t.m.modeId) === inContact).reduce((a, t) => a + f(t), 0);
  // Without contact, the other modes fill the orbit; contact power is then added on top during real passes.
  const sunFree = Math.max(1e-9, Ts - sum((t) => t.sun, true));
  const eclFree = Math.max(1e-9, Te - sum((t) => t.ecl, true));

  const loadName = uniqueNames();
  const loads: Record<string, unknown>[] = [];
  const rateOf = new Map(ev.data.perMode.map((d) => [d.modeId, d.rateBps]));
  let baseSun = 0;
  let baseEcl = 0;
  for (const { m, sun, ecl } of times) {
    if (isContact.has(m.modeId)) continue;
    const rate = (rateOf.get(m.modeId) ?? 0) / 1000;
    const shareS = Ts > 0 ? sun / sunFree : 0;
    const shareE = Te > 0 ? ecl / eclFree : 0;
    baseSun += m.loadWithSystemMarginW * shareS;
    baseEcl += m.loadWithSystemMarginW * shareE;
    if (shareS > 1e-9) loads.push({ name: loadName(`${m.name} (sunlight)`), power_W: (m.loadWithSystemMarginW * shareS) / xd, when: 'sunlight', data_rate_kbps: rate * shareS });
    if (shareE > 1e-9) loads.push({ name: loadName(`${m.name} (eclipse)`), power_W: (m.loadWithSystemMarginW * shareE) / xe, when: 'eclipse', data_rate_kbps: rate * shareE });
  }
  if (!loads.length) throw new InteropError('No operating mode runs during the orbit. Give at least one mode a duty on Modes & power.');

  const fe = T > 0 ? Te / T : 0;
  const base = baseSun * (1 - fe) + baseEcl * fe;
  let txW = 0;
  let housekeeping = 0;
  for (const c of contact) {
    const pm = pw.perMode.find((x) => x.modeId === c.id);
    if (!pm) continue;
    const duty = Math.min(100, Math.max(0, c.duty.value ?? 100)) / 100;
    const extra = (pm.loadWithSystemMarginW - base) * duty;
    if (extra < 0) notes.push(`"${c.name}" uses less power than the average of the other modes; the simulator cannot lower power during passes, so it is slightly pessimistic.`);
    else txW += extra / xe;
    housekeeping += ((rateOf.get(c.id) ?? 0) / 1000) * pm.orbitFraction;
  }
  const idle = project.modes.filter((m) => m.duty.kind === 'none').map((m) => m.name);
  if (idle.length) notes.push(`Not simulated (not part of the nominal orbit): ${idle.join(', ')}.`);
  if (project.modes.some((m) => m.duty.kind === 'fraction' || m.duty.kind === 'minutesPerOrbit')) notes.push('Modes with a fixed share of the orbit are spread evenly as an average load, not switched on and off.');

  const stationName = uniqueNames();
  const stations = project.groundStations.map((g) => ({ ref: g, name: stationName(g.name) }));
  const dataStations = stations.filter((g) => g.ref.useForData !== false).map((g) => g.name);
  const rateKbps = (ev.data.downlinkRateBps * ev.data.usableContactFraction) / 1000;
  const commsOn = rateKbps > 0 && dataStations.length > 0;
  if (!commsOn) notes.push('Data and transmitter power are not simulated: set a downlink rate and at least one ground station.');
  if (commsOn && !(ev.data.storageBits! > 0)) notes.push('No onboard storage size is set, so storage is treated as unlimited.');

  const targetName = uniqueNames();
  const targets = (project.targets ?? []).map((t) => ({ name: targetName(t.name), lat_deg: t.latDeg, lon_deg: t.lonDeg, min_elevation_deg: minElevation(t.maxOffNadirDeg, ext.orbit?.altitudeKm) }));

  const mass = ev.mass.totalWithSystemMargin;
  const mp = massPropertiesSummary(ev, 'deployed');
  let inertia: number[][];
  if (mp?.inertiaFinal && mp.inertiaKgM2 && mp.massKg > 0) {
    const k = mass / mp.massKg; // the exported mass includes margins: scale the inertia with it
    inertia = mp.inertiaKgM2.map((r) => r.map((x) => x * k));
    notes.push('Inertia comes from the Mass & pointing page, scaled to the mass with margins.');
  } else {
    const i = (mass * 0.01) / 6; // 10 cm cube
    inertia = [[i, 0, 0], [0, i, 0], [0, 0, i]];
    notes.push('Inertia is a placeholder: it does not affect these results because pointing is ideal. Place every part on the Mass & pointing page before studying attitude control.');
  }

  const positive = (expr: string) => {
    const r = evaluateExpression(expr, project, ext);
    return 'si' in r && r.si > 0 ? r.si : null;
  };
  const drag = project.lifetime ? { area: positive(project.lifetime.dragAreaM2), cd: positive(project.lifetime.cd) } : null;
  const orbit = mapOrbit(project.orbit, notes); // before the description, which lists the notes
  const scenario = {
    schema_version: BASILISK_SCHEMA_VERSION,
    name: `${project.name} (from Satsheet)`,
    description: [
      'Generated by Satsheet. Loads include equipment and system margins. Satsheet path efficiencies are folded into load power and battery capacity, so charge percentages match but watts and watt-hours are larger than on the parts list.',
      ...notes,
    ].join(' '),
    simulation: { start_utc: project.orbit.analysis.startUtc, duration_hours: Math.min(720, Math.max(1, project.orbit.analysis.durationDays * 24)), step_s: 10 },
    environment: { gravity: 'j2', sun_gravity: true, moon_gravity: true, drag: false, ...(drag?.area && drag?.cd ? { drag: true, drag_area_m2: drag.area, drag_coefficient: drag.cd } : {}) },
    orbit,
    spacecraft: {
      name: root.name,
      form_factor: 'custom',
      mass_kg: mass,
      inertia_kg_m2: inertia,
      attitude: { mode: 'sun_pointing', pointing_axis_body: [0, 0, 1], control: 'ideal' },
      solar_panels: [{ name: 'equivalent_sun_facing_array', normal_body: [0, 0, 1], area_m2: pw.sunlitGenerationW / (SOLAR_CONSTANT * PANEL_EFFICIENCY), efficiency: PANEL_EFFICIENCY }],
      loads,
      battery: { capacity_Wh: (pw.battery.capacityWh * n) / xe, initial_soc: 1, min_soc_alarm: Math.min(1, Math.max(0, 1 - pw.battery.maxDodPct / 100)) },
      comms: {
        enabled: commsOn,
        ...(commsOn ? { downlink_rate_kbps: rateKbps, stations: dataStations } : {}),
        transmitter_power_W: txW,
        storage_capacity_MB: ev.data.storageBits && ev.data.storageBits > 0 ? ev.data.storageBits / 8e6 : 1e8,
        housekeeping_kbps: housekeeping,
      },
    },
    ground_stations: stations.map((g) => ({ name: g.name, lat_deg: g.ref.latDeg, lon_deg: g.ref.lonDeg, alt_m: g.ref.altM, min_elevation_deg: g.ref.minElevationDeg })),
    targets,
  };
  return { scenario, notes };
}

/** Elevation of the satellite seen from a target at the maximum off-nadir angle: cos(el) = (1 + h/R)·sin(η) (SMAD §5.2). */
function minElevation(offNadirDeg: number, altitudeKm: number | undefined): number {
  if (!altitudeKm) return 60;
  const c = (1 + altitudeKm / EARTH_RADIUS_KM) * Math.sin((offNadirDeg * Math.PI) / 180);
  return c >= 1 ? 0 : Math.min(90, (Math.acos(c) * 180) / Math.PI);
}
